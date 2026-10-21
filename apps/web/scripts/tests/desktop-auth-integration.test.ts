import assert from 'node:assert/strict'
import test from 'node:test'
import { randomBytes, randomUUID } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { PrismaClient } from '@prisma/client'
import { createDesktopAuthService } from '../../lib/desktop-auth/service'
import { createPostgresDesktopAuthRepository } from '../../lib/desktop-auth/postgres-repository'
import { tokenHash } from '../../lib/desktop-auth/crypto'
import { createDesktopAuthHttp, listenDesktopAuthHttp } from '../../lib/desktop-auth-http'
import type { AuthView, OpenIntent } from '../../../desktop-harness/packages/lampstage/desktop-auth/src/types'
import { withIsolatedAgentPostgres } from './helpers/isolated-agent-postgres'

const initialTime = 1_700_000_000_000
const clone = <T>(value: T): T => value === undefined ? value : structuredClone(value)

// 两个独立TypeScript workspace在运行时联合验证；Host本身由其严格构建单独检查。
interface AuthStore {
  read(): Promise<unknown>
  modify(mutate: (current: unknown) => unknown | undefined): Promise<unknown>
}
interface BrokerPort {
  getState(): Promise<AuthView>
  start(): Promise<AuthView>
  restore(): Promise<AuthView>
  signOut(): Promise<AuthView>
  getAccess(): Promise<string>
  dispose(): Promise<void>
}

function memoryStore(): AuthStore {
  let record: unknown
  return {
    async read() { return clone(record) },
    async modify(change) {
      const next = change(clone(record))
      if (next !== undefined) record = clone(next)
      return clone(record)
    },
  }
}

async function signedIn(broker: BrokerPort): Promise<void> {
  const deadline = Date.now() + 10_000
  while (Date.now() < deadline) {
    const view = await broker.getState()
    if (view.status === 'signed-in') return
    if (view.status === 'error' || view.status === 'sign-in-required') assert.fail(`login failed: ${view.issue}`)
    await new Promise(resolve => setTimeout(resolve, 20))
  }
  assert.fail('desktop login did not finish')
}

test('隔离PG与真实HTTP/loopback：桌面授权、重启、轮换和账户隔离', { timeout: 180_000 }, async t => {
  const moduleUrl = new URL('../../../desktop-harness/packages/lampstage/desktop-auth/src/broker.ts', import.meta.url).href
  const { DesktopAuthBroker } = await import(moduleUrl) as { DesktopAuthBroker: new (options: {
    origin: string; store: AuthStore; now(): number; openBrowser(intent: OpenIntent): Promise<void>
  }) => BrokerPort }
  await withIsolatedAgentPostgres(async databaseUrl => {
    const prisma = new PrismaClient({ datasourceUrl: databaseUrl, log: [] })
    let server: Awaited<ReturnType<typeof listenDesktopAuthHttp>> | undefined
    const brokers: BrokerPort[] = []
    try {
      // 与既有隔离PG测试使用同一完整迁移链；绝不读取项目环境文件。
      const migrations = path.resolve('prisma/migrations')
      for (const name of (await readdir(migrations)).filter(name => /^\d/.test(name)).sort()) {
        const sql = (await readFile(path.join(migrations, name, 'migration.sql'), 'utf8')).replace(/^\s*--.*$/gm, '')
        for (const statement of sql.split(';').map(part => part.trim()).filter(Boolean)) {
          try { await prisma.$executeRawUnsafe(statement) }
          catch { throw new Error('isolated_full_migration_chain_failed') }
        }
      }
      const accountA = randomUUID(), accountB = randomUUID()
      await prisma.user.createMany({ data: [{ id: accountA }, { id: accountB }] })
      const sessions = new Map<string, string>([
        [randomBytes(32).toString('base64url'), accountA],
        [randomBytes(32).toString('base64url'), accountB],
      ])
      const cookieFor = (accountId: string) => {
        const session = [...sessions].find(([, id]) => id === accountId)?.[0]
        assert.ok(session)
        return `fixture_session=${session}`
      }
      let activeAccount = accountA
      let now = initialTime
      const account = async (id: string) => {
        if (id !== accountA && id !== accountB) return null
        const user = await prisma.user.findUnique({ where: { id }, select: { id: true } })
        return user ? { accountId: user.id, allowedScopes: ['account.read' as const] } : null
      }
      const repository = createPostgresDesktopAuthRepository(prisma)
      const service = createDesktopAuthService({
        repository, now: () => now,
        authenticateBrowser: async context => typeof context === 'string' ? account(context) : null,
        resolveAccount: account,
      })
      server = await listenDesktopAuthHttp(origin => createDesktopAuthHttp({
        origin, service, now: () => now,
        browserIdentity: async request => {
          const matches = (request.headers.get('cookie') ?? '').split(';').map(part => part.trim())
            .map(part => /^fixture_session=([A-Za-z0-9_-]{43})$/.exec(part)).filter((part): part is RegExpExecArray => part !== null)
          const subject = matches.length === 1 ? sessions.get(matches[0][1]) : undefined
          return subject ? { subject, context: subject, label: subject === accountA ? '模拟商家A' : '模拟商家B' } : null
        },
      }))
      const origin = server.origin
      const store = memoryStore()
      let browserChecks = 0
      const openBrowser = async ({ url }: { attemptId: string; url: string }) => {
        const authorization = new URL(url)
        assert.equal(authorization.origin, origin)
        assert.equal(authorization.pathname, '/desktop-auth/authorize')
        const browserCookie = cookieFor(activeAccount)
        const page = await fetch(url, { headers: { Cookie: browserCookie }, redirect: 'manual' })
        assert.equal(page.status, 200)
        const html = await page.text()
        const intent = /name="intent" value="([A-Za-z0-9_-]{43})"/.exec(html)?.[1]
        const csrf = /name="csrf" value="([A-Za-z0-9_-]{43})"/.exec(html)?.[1]
        const binding = page.headers.get('set-cookie')?.split(';', 1)[0]
        assert.ok(intent && csrf && binding)
        const form = new URLSearchParams({ intent, csrf, decision: 'approve' })
        const confirm = (body: URLSearchParams, overrides: Record<string, string> = {}) => fetch(`${origin}/desktop-auth/confirm`, {
          method: 'POST', redirect: 'manual',
          headers: { Cookie: `${browserCookie}; ${binding}`, Origin: origin,
            'Content-Type': 'application/x-www-form-urlencoded', ...overrides },
          body,
        })
        if (browserChecks++ === 0) {
          const wrongCsrf = await confirm(new URLSearchParams({ intent, csrf: 'Z'.repeat(43), decision: 'approve' }))
          assert.equal(wrongCsrf.status, 403)
          const wrongOrigin = await confirm(form, { Origin: 'http://127.0.0.1:1' })
          assert.equal(wrongOrigin.status, 403)
          const wrongSubject = await fetch(`${origin}/desktop-auth/confirm`, {
            method: 'POST', redirect: 'manual',
            headers: { Cookie: `${cookieFor(accountB)}; ${binding}`, Origin: origin,
              'Content-Type': 'application/x-www-form-urlencoded' }, body: form,
          })
          assert.equal(wrongSubject.status, 403)
          const callback = new URL(authorization.searchParams.get('redirectUri')!)
          callback.searchParams.set('state', 'Z'.repeat(43))
          callback.searchParams.set('code', `dca_${'A'.repeat(43)}`)
          const wrongState = await fetch(callback, { redirect: 'manual' })
          assert.equal(wrongState.status, 400)
        }
        const approved = await confirm(form)
        assert.equal(approved.status, 303)
        const location = approved.headers.get('location')
        assert.ok(location)
        const callback = new URL(location)
        assert.equal(callback.origin, new URL(authorization.searchParams.get('redirectUri')!).origin)
        assert.equal(callback.searchParams.get('state') === authorization.searchParams.get('state'), true)
        const received = await fetch(location, { redirect: 'manual' })
        assert.equal(received.status, 200)
      }
      const newBroker = () => {
        const broker = new DesktopAuthBroker({ origin, store, now: () => now, openBrowser })
        brokers.push(broker)
        return broker
      }
      let broker = newBroker()
      let firstAccess = ''
      let firstRefresh = ''
      let familyId = ''

      await t.test('浏览器保护失败后同一intent仍可完成A登录，真实loopback接收回调', async () => {
        assert.equal(['signing-in', 'signed-in'].includes((await broker.start()).status), true)
        await signedIn(broker)
        assert.equal((await broker.getState()).accountId, accountA)
        firstAccess = await broker.getAccess()
        const saved = await store.read() as { phase: string; grant: { refreshToken: string; familyId: string } }
        assert.equal(saved.phase, 'ready')
        firstRefresh = saved.grant.refreshToken
        familyId = saved.grant.familyId
        assert.equal(browserChecks, 1)
      })
      await t.test('PG只持久化token摘要且家族归属A', async () => {
        const family = await repository.transact(tx => tx.getFamily(familyId))
        assert.equal(family?.accountId, accountA)
        const access = await repository.transact(tx => tx.getAccess(tokenHash('access', firstAccess)))
        const refresh = await repository.transact(tx => tx.getRefresh(tokenHash('refresh', firstRefresh)))
        assert.equal(access?.familyId, familyId)
        assert.equal(refresh?.familyId, familyId)
        assert.equal(access?.hash === firstAccess, false)
        assert.equal(refresh?.hash === firstRefresh, false)
        assert.equal(/^[0-9a-f]{64}$/.test(access?.hash ?? ''), true)
        assert.equal(/^[0-9a-f]{64}$/.test(refresh?.hash ?? ''), true)
      })
      await t.test('同一私有store重建broker，/me认证后才显示已登录', async () => {
        await broker.dispose()
        broker = newBroker()
        assert.equal((await broker.getState()).status, 'unverified')
        const restored = await broker.restore()
        assert.equal(restored.status, 'signed-in')
        assert.equal(restored.accountId, accountA)
      })
      await t.test('服务与客户端时钟前进后一次刷新轮换，旧access失效', async () => {
        now += 300_001
        const secondAccess = await broker.getAccess()
        assert.equal(secondAccess === firstAccess, false)
        const principal = await service.authenticate(secondAccess, ['account.read'])
        assert.equal(principal.accountId, accountA)
        assert.equal(principal.generation, 2)
        // 过期access允许被prune，行为依据是实际拒绝旧凭据。
        await assert.rejects(service.authenticate(firstAccess), error => error instanceof Error && error.message === 'unauthenticated')
        const oldRefresh = await repository.transact(tx => tx.getRefresh(tokenHash('refresh', firstRefresh)))
        assert.equal(oldRefresh?.used, true)
      })
      await t.test('登出写入无token墓碑并撤销PG家族', async () => {
        const result = await broker.signOut()
        assert.equal(result.status, 'signed-out')
        const saved = await store.read() as Record<string, unknown>
        assert.equal(saved.phase, 'signed-out')
        assert.equal(Object.hasOwn(saved, 'grant'), false)
        const family = await repository.transact(tx => tx.getFamily(familyId))
        assert.equal(family?.revokedAt !== null, true)
        await assert.rejects(broker.getAccess(), error => error instanceof Error && error.message === 'sign_in_required')
      })
      await t.test('退出后B独立登录并绑定新PG家族', async () => {
        activeAccount = accountB
        assert.equal(['signing-in', 'signed-in'].includes((await broker.start()).status), true)
        await signedIn(broker)
        const view = await broker.getState()
        assert.equal(view.accountId, accountB)
        const saved = await store.read() as { grant: { familyId: string } }
        assert.equal(saved.grant.familyId === familyId, false)
        const family = await repository.transact(tx => tx.getFamily(saved.grant.familyId))
        assert.equal(family?.accountId, accountB)
        assert.equal(browserChecks, 2)
      })
    } finally {
      await Promise.allSettled(brokers.map(broker => broker.dispose()))
      await server?.close()
      await prisma.$disconnect()
    }
  })
})
