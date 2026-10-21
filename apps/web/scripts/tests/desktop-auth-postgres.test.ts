import assert from 'node:assert/strict'
import test from 'node:test'
import { createHash, randomUUID } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { PrismaClient } from '@prisma/client'
import {
  DESKTOP_CLIENT_ID, DesktopAuthError, type DesktopAccount,
  type DesktopAuthErrorCode, type DesktopAuthPolicy, type DesktopScope,
} from '../../lib/desktop-auth/contracts'
import { createDesktopAuthService } from '../../lib/desktop-auth/service'
import { createPostgresDesktopAuthRepository } from '../../lib/desktop-auth/postgres-repository'
import { tokenHash } from '../../lib/desktop-auth/crypto'
import type { DesktopAuthRecordTransaction } from '../../lib/desktop-auth/records'
import { withIsolatedAgentPostgres } from './helpers/isolated-agent-postgres'

const verifier = 'A'.repeat(43)
const state = 'B'.repeat(43)
const redirectUri = 'http://127.0.0.1:49152/oauth/callback'
const challenge = createHash('sha256').update(verifier).digest('base64url')
const scopes: DesktopScope[] = ['account.read', 'model.execute']
const start = 1_700_000_000_000

function error(code: DesktopAuthErrorCode) {
  return (caught: unknown) => {
    assert.ok(caught instanceof DesktopAuthError)
    assert.equal(caught.code, code)
    assert.equal(caught.message, code)
    assert.equal('cause' in caught, false)
    return true
  }
}

function gate() {
  let release!: () => void
  const wait = new Promise<void>(resolve => { release = resolve })
  return { wait, release }
}

test('真实隔离 PostgreSQL：桌面身份持久协议', { timeout: 180_000 }, async t => {
  await withIsolatedAgentPostgres(async url => {
    const clients: PrismaClient[] = []
    const client = () => {
      const result = new PrismaClient({ datasourceUrl: url, log: [] })
      clients.push(result)
      return result
    }
    const a = client(), b = client()
    const repoA = createPostgresDesktopAuthRepository(a)
    const repoB = createPostgresDesktopAuthRepository(b)

    async function fixture(policy: Partial<DesktopAuthPolicy> = {}) {
      const owner = randomUUID(), other = randomUUID()
      await a.user.createMany({ data: [{ id: owner }, { id: other }] })
      let now = start
      const allowed = new Map<string, DesktopScope[]>([
        [owner, [...scopes, 'images.approve']], [other, [...scopes]],
      ])
      const account = async (id: string): Promise<DesktopAccount | null> => {
        if (!allowed.has(id)) return null
        const exists = await a.user.findUnique({ where: { id }, select: { id: true } })
        return exists ? { accountId: exists.id, allowedScopes: [...allowed.get(id)!] } : null
      }
      const service = (repository: typeof repoA, updatedPolicy: Partial<DesktopAuthPolicy> = {}) => createDesktopAuthService({
        repository, policy: { ...policy, ...updatedPolicy }, now: () => now,
        authenticateBrowser: async context => typeof context === 'string' ? account(context) : null,
        resolveAccount: account,
      })
      const first = service(repoA), second = service(repoB)
      const request = (overrides: Record<string, unknown> = {}) => ({
        clientId: DESKTOP_CLIENT_ID, redirectUri, state, codeChallenge: challenge,
        codeChallengeMethod: 'S256', scopes: [...scopes], deviceLabel: '测试设备', ...overrides,
      })
      const exchange = (code: string, overrides: Record<string, unknown> = {}) => ({
        clientId: DESKTOP_CLIENT_ID, redirectUri, code, codeVerifier: verifier, ...overrides,
      })
      const refresh = (refreshToken: string) => ({ clientId: DESKTOP_CLIENT_ID, refreshToken })
      const grant = async () => first.exchange(exchange((await first.authorize(request(), owner)).code))
      return { owner, other, allowed, first, second, service, request, exchange, refresh, grant,
        advance(ms: number) { now += ms }, get now() { return now },
      }
    }

    try {
      const migrations = path.resolve('prisma/migrations')
      for (const name of (await readdir(migrations)).filter(name => /^\d/.test(name)).sort()) {
        const sql = (await readFile(path.join(migrations, name, 'migration.sql'), 'utf8')).replace(/^\s*--.*$/gm, '')
        for (const statement of sql.split(';').map(part => part.trim()).filter(Boolean)) {
          try { await a.$executeRawUnsafe(statement) }
          catch { throw new Error('isolated_full_migration_chain_failed') }
        }
      }

      await t.test('跨连接错误证明不消耗code；正确并发仅一个成功且重放撤销', async () => {
        const f = await fixture()
        const code = (await f.first.authorize(f.request(), f.owner)).code
        await assert.rejects(f.second.exchange(f.exchange(code, { codeVerifier: 'C'.repeat(43) })), error('invalid_grant'))
        await assert.rejects(f.second.exchange(f.exchange(code, { redirectUri: 'http://[::1]:49152/oauth/callback' })), error('invalid_grant'))
        const outcomes = await Promise.allSettled([f.first.exchange(f.exchange(code)), f.second.exchange(f.exchange(code))])
        const successful = outcomes.filter((item): item is PromiseFulfilledResult<Awaited<ReturnType<typeof f.first.exchange>>> => item.status === 'fulfilled')
        assert.equal(successful.length, 1)
        assert.equal(outcomes.filter(item => item.status === 'rejected').length, 1)
        await assert.rejects(f.second.authenticate(successful[0].value.accessToken), error('unauthenticated'))
        const rows = await a.$queryRaw<{ consumedFamilyId: string | null }[]>`SELECT "consumedFamilyId" FROM "DesktopAuthCode" WHERE hash = ${tokenHash('code', code)}`
        assert.equal(rows.length, 1)
        assert.equal(rows[0].consumedFamilyId, successful[0].value.familyId)
      })

      await t.test('refresh轮换跨连接持久化、旧access generation失效及重建恢复', async () => {
        const f = await fixture()
        const first = await f.grant()
        const next = await f.second.refresh(f.refresh(first.refreshToken))
        assert.equal(next.familyId, first.familyId)
        await assert.rejects(f.first.authenticate(first.accessToken), error('unauthenticated'))
        assert.equal((await f.service(repoA).authenticate(next.accessToken)).generation, 2)
        assert.equal((await f.service(repoB).authenticate(next.accessToken, ['model.execute'])).accountId, f.owner)
        const persisted = await a.$queryRaw<{ generation: number; used: boolean }[]>`SELECT generation, used FROM "DesktopAuthRefresh" WHERE hash = ${tokenHash('refresh', first.refreshToken)}`
        assert.equal(persisted.length, 1)
        assert.equal(persisted[0].used, true)
      })

      await t.test('并发refresh仅一次成功；已用重用撤销在失败后持久提交', async () => {
        const f = await fixture()
        const first = await f.grant()
        const outcomes = await Promise.allSettled([f.first.refresh(f.refresh(first.refreshToken)), f.second.refresh(f.refresh(first.refreshToken))])
        const successful = outcomes.filter((item): item is PromiseFulfilledResult<Awaited<ReturnType<typeof f.first.refresh>>> => item.status === 'fulfilled')
        assert.equal(successful.length, 1)
        assert.equal(outcomes.filter(item => item.status === 'rejected').length, 1)
        await assert.rejects(f.service(repoB).authenticate(successful[0].value.accessToken), error('unauthenticated'))
        await assert.rejects(f.service(repoA).refresh(f.refresh(successful[0].value.refreshToken)), error('invalid_grant'))
        const rows = await a.$queryRaw<{ revokedAt: bigint | null }[]>`SELECT "revokedAt" FROM "DesktopAuthFamily" WHERE id = ${first.familyId}`
        assert.equal(rows.length, 1)
        assert.equal(rows[0].revokedAt !== null, true)
      })

      await t.test('设备owner隔离与scope撤回不会被新service复活', async () => {
        const f = await fixture()
        const first = await f.grant()
        assert.equal((await f.second.listDevices(f.owner)).length, 1)
        assert.equal((await f.second.listDevices(f.other)).length, 0)
        await f.second.revokeDevice(first.familyId, f.other)
        assert.equal((await f.first.authenticate(first.accessToken)).accountId, f.owner)
        await f.second.revokeDevice(first.familyId, f.owner)
        await assert.rejects(f.first.authenticate(first.accessToken), error('unauthenticated'))

        const next = await f.grant()
        f.allowed.set(f.owner, ['account.read'])
        await assert.rejects(f.second.authenticate(next.accessToken), error('unauthenticated'))
        f.allowed.set(f.owner, [...scopes])
        await assert.rejects(f.service(repoA).refresh(f.refresh(next.refreshToken)), error('invalid_grant'))
      })

      await t.test('每账户pending及active上限在跨连接竞争下原子执行', async () => {
        const pending = await fixture({ maxPendingCodesPerAccount: 1 })
        const offered = await Promise.allSettled([
          pending.first.authorize(pending.request(), pending.owner),
          pending.second.authorize(pending.request(), pending.owner),
        ])
        assert.equal(offered.filter(item => item.status === 'fulfilled').length, 1)
        const accepted = offered.find((item): item is PromiseFulfilledResult<Awaited<ReturnType<typeof pending.first.authorize>>> => item.status === 'fulfilled')!
        await pending.second.exchange(pending.exchange(accepted.value.code))

        const active = await fixture({ maxActiveFamiliesPerAccount: 1 })
        const codes = await Promise.all([
          active.first.authorize(active.request(), active.owner),
          active.second.authorize(active.request(), active.owner),
        ])
        const exchanges = await Promise.allSettled([
          active.first.exchange(active.exchange(codes[0].code)),
          active.second.exchange(active.exchange(codes[1].code)),
        ])
        assert.equal(exchanges.filter(item => item.status === 'fulfilled').length, 1)
        assert.equal(exchanges.filter(item => item.status === 'rejected').length, 1)
        const winner = exchanges.find((item): item is PromiseFulfilledResult<Awaited<ReturnType<typeof active.first.exchange>>> => item.status === 'fulfilled')!
        await active.second.revokeDevice(winner.value.familyId, active.owner)
        const rejectedCode = exchanges[0].status === 'rejected' ? codes[0].code : codes[1].code
        const recovered = await active.first.exchange(active.exchange(rejectedCode))
        assert.equal(recovered.familyId !== winner.value.familyId, true)
      })

      await t.test('prune保留已用refresh到绝对期，并不复活code', async () => {
        const f = await fixture({ codeTtlMs: 1_000, accessTtlMs: 1_000, refreshIdleTtlMs: 2_000, familyTtlMs: 3_000 })
        const first = await f.grant()
        const expired = await f.first.authorize(f.request(), f.owner)
        const next = await f.second.refresh(f.refresh(first.refreshToken))
        f.advance(1_000)
        await f.first.listDevices(f.owner)
        await assert.rejects(f.second.exchange(f.exchange(expired.code)), error('invalid_grant'))
        const before = await a.$queryRaw<{ hash: string }[]>`SELECT hash FROM "DesktopAuthRefresh" WHERE hash = ${tokenHash('refresh', first.refreshToken)}`
        assert.equal(before.length, 1)
        await assert.rejects(f.first.refresh(f.refresh(first.refreshToken)), error('invalid_grant'))
        await assert.rejects(f.second.authenticate(next.accessToken), error('unauthenticated'))
        f.advance(2_000)
        await f.first.listDevices(f.owner)
        const after = await a.$queryRaw<{ hash: string }[]>`SELECT hash FROM "DesktopAuthRefresh" WHERE hash = ${tokenHash('refresh', first.refreshToken)}`
        assert.equal(after.length, 0)
        await assert.rejects(f.second.exchange(f.exchange(expired.code)), error('invalid_grant'))
      })

      await t.test('事务抛错与等待锁超时均不提交；abort在获得锁后提交前回滚', async () => {
        const f = await fixture()
        const hash = 'a'.repeat(64)
        await assert.rejects(repoA.transact(async records => {
          await records.putCode({ hash, accountId: f.owner, redirectUri, challenge, scopes,
            deviceLabel: null, expiresAt: f.now + 1_000, consumedFamilyId: null })
          throw new Error('rollback_fixture')
        }), error('storage_unavailable'))
        assert.equal(await repoB.transact(records => records.getCode(hash)), null)

        const entered = gate(), release = gate()
        const blocker = repoA.transact(async () => { entered.release(); await release.wait })
        await entered.wait
        try {
          await assert.rejects(f.second.authorize(f.request(), f.owner), error('storage_unavailable'))
        } finally { release.release(); await blocker }

        const beforeCommit = gate(), proceed = gate()
        const controlled = {
          transact: <T>(operation: (records: DesktopAuthRecordTransaction) => Promise<T>) =>
            repoB.transact(async records => {
              beforeCommit.release()
              await proceed.wait
              return operation(records)
            }),
        }
        const controller = new AbortController()
        const pending = f.service(controlled).authorize(f.request(), f.owner, controller.signal)
        await beforeCommit.wait
        controller.abort()
        proceed.release()
        await assert.rejects(pending, error('aborted'))
        assert.equal(await repoA.transact(records => records.countPendingCodes(f.owner)), 0)

        const poisoned = { transact: async <T>(_operation: (records: DesktopAuthRecordTransaction) => Promise<T>): Promise<T> => {
          throw new Error('private_storage_detail')
        } }
        await assert.rejects(f.service(poisoned).authorize(f.request(), f.owner), error('storage_unavailable'))
      })

      await t.test('User删除级联清理四表；仅摘要落库且错误固定', async () => {
        const f = await fixture()
        const authorization = await f.first.authorize(f.request(), f.owner)
        const issued = await f.second.exchange(f.exchange(authorization.code))
        const serialized = JSON.stringify(await a.$queryRaw<Array<Record<string, unknown>>>`
          SELECT c.hash AS code_hash, r.hash AS refresh_hash, x.hash AS access_hash
          FROM "DesktopAuthCode" c JOIN "DesktopAuthFamily" f ON f.id = c."consumedFamilyId"
          JOIN "DesktopAuthRefresh" r ON r."familyId" = f.id
          JOIN "DesktopAuthAccess" x ON x."familyId" = f.id WHERE f.id = ${issued.familyId}`)
        assert.equal(serialized.includes(authorization.code), false)
        assert.equal(serialized.includes(issued.refreshToken), false)
        assert.equal(serialized.includes(issued.accessToken), false)
        assert.equal(serialized.includes(tokenHash('code', authorization.code)), true)
        await a.user.delete({ where: { id: f.owner } })
        const counts = await a.$queryRaw<{ codes: bigint; families: bigint; refresh: bigint; access: bigint }[]>`
          SELECT (SELECT count(*) FROM "DesktopAuthCode" WHERE "accountId" = ${f.owner}) AS codes,
          (SELECT count(*) FROM "DesktopAuthFamily" WHERE "accountId" = ${f.owner}) AS families,
          (SELECT count(*) FROM "DesktopAuthRefresh" WHERE "familyId" = ${issued.familyId}) AS refresh,
          (SELECT count(*) FROM "DesktopAuthAccess" WHERE "familyId" = ${issued.familyId}) AS access`
        assert.equal(Object.values(counts[0]).every(value => value === 0n), true)
        await assert.rejects(f.second.authenticate(issued.accessToken), error('unauthenticated'))
        await assert.rejects(f.first.refresh(f.refresh(issued.refreshToken)), error('invalid_grant'))
      })

      await t.test('缩短刷新闲置策略后，持久服务仍可轮换且采用更短有效期', async () => {
        const f = await fixture()
        const issued = await f.grant()
        const shorter = f.service(repoB, { refreshIdleTtlMs: 1_000 })
        const next = await shorter.refresh(f.refresh(issued.refreshToken))
        assert.equal(next.refreshExpiresAt, f.now + 1_000)
        assert.equal((await shorter.authenticate(next.accessToken)).familyId, issued.familyId)
      })

      await t.test('family先于code绝对到期时级联删除已消费code，不能恢复为待消费', async () => {
        const f = await fixture({ familyTtlMs: 10, codeTtlMs: 1_000 })
        const authorization = await f.first.authorize(f.request(), f.owner)
        await f.first.exchange(f.exchange(authorization.code))
        f.advance(10)
        await f.second.listDevices(f.owner)
        assert.equal(await repoA.transact(records => records.getCode(tokenHash('code', authorization.code))), null)
        await assert.rejects(f.first.exchange(f.exchange(authorization.code)), error('invalid_grant'))
      })

      await t.test('非法upsert不能换绑账号、退代际、恢复code或refresh，失败后授权保持一致', async () => {
        const f = await fixture()
        const authorization = await f.first.authorize(f.request(), f.owner)
        const first = await f.first.exchange(f.exchange(authorization.code))
        const next = await f.second.refresh(f.refresh(first.refreshToken))
        const family = (await repoA.transact(records => records.getFamily(first.familyId)))!
        await assert.rejects(repoB.transact(records => records.putFamily({ ...family, accountId: f.other })), error('storage_unavailable'))
        await assert.rejects(repoB.transact(records => records.putFamily({ ...family, generation: 1 })), error('storage_unavailable'))
        const code = (await repoA.transact(records => records.getCode(tokenHash('code', authorization.code))))!
        await assert.rejects(repoB.transact(records => records.putCode({ ...code, consumedFamilyId: null })), error('storage_unavailable'))
        const refresh = (await repoA.transact(records => records.getRefresh(tokenHash('refresh', first.refreshToken))))!
        await assert.rejects(repoB.transact(records => records.putRefresh({ ...refresh, used: false })), error('storage_unavailable'))
        const access = (await repoA.transact(records => records.getAccess(tokenHash('access', next.accessToken))))!
        await assert.rejects(repoB.transact(records => records.putAccess({ ...access, expiresAt: access.expiresAt + 1 })), error('storage_unavailable'))
        assert.equal((await f.first.authenticate(next.accessToken)).generation, 2)
      })

      await t.test('实际写入code后触发取消，提交前检查回滚写入', async () => {
        const f = await fixture()
        const controller = new AbortController()
        let wrote = false
        const controlled = {
          transact: <T>(operation: (records: DesktopAuthRecordTransaction) => Promise<T>) => repoA.transact(records => operation({
            ...records,
            putCode: async row => { await records.putCode(row); wrote = true; controller.abort() },
          })),
        }
        await assert.rejects(f.service(controlled).authorize(f.request(), f.owner, controller.signal), error('aborted'))
        assert.equal(wrote, true)
        assert.equal(await repoB.transact(records => records.countPendingCodes(f.owner)), 0)
      })

      await t.test('全局maxRows跨账户竞争只允许剩余额度内一个code', async () => {
        // 仅测试实例四张新表；避免此前场景占用全局行数。
        await a.$executeRaw`DELETE FROM "DesktopAuthCode"`
        await a.$executeRaw`DELETE FROM "DesktopAuthFamily"`
        const f = await fixture({ maxRows: 4 })
        for (let i = 0; i < 3; i++) await f.first.authorize(f.request(), f.owner)
        const outcomes = await Promise.allSettled([
          f.first.authorize(f.request(), f.owner), f.second.authorize(f.request(), f.other),
        ])
        assert.equal(outcomes.filter(item => item.status === 'fulfilled').length, 1)
        assert.equal(outcomes.filter(item => item.status === 'rejected').length, 1)
        assert.equal(await repoA.transact(records => records.countRows()), 4)
      })
    } finally {
      for (const connected of clients) await connected.$disconnect()
    }
  })
})
