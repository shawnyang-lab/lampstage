import { randomUUID } from 'node:crypto'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { PrismaClient } from '@prisma/client'
import type { DesktopScope } from '../../lib/desktop-auth/contracts'
import { createDesktopAuthService } from '../../lib/desktop-auth/service'
import { createPostgresDesktopAuthRepository } from '../../lib/desktop-auth/postgres-repository'
import { createLocalDesktopAuthFixture } from '../../lib/desktop-auth-http/fixture'
import { listenDesktopAuthHttp } from '../../lib/desktop-auth-http/node-server'
import { DESKTOP_MODEL_ROUTE, type ModelPolicy } from '../../lib/desktop-model/contracts'
import { createPostgresModelRepository } from '../../lib/desktop-model-postgres/repository'
import { createDesktopModelGateway } from '../../lib/desktop-model-gateway/runtime'
import { createFakeModelProvider } from '../../lib/desktop-model-gateway/fake-provider'
import { listenDesktopModelHttp } from '../../lib/desktop-model-gateway/node-server'
import type { DesktopModelGateway, GatewayProvider } from '../../lib/desktop-model-gateway/contracts'
import { withIsolatedAgentPostgres } from '../tests/helpers/isolated-agent-postgres'

const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const accounts = [{ id: 'fixture-merchant-a', label: '模拟商家A', tag: 'A' },
  { id: 'fixture-merchant-b', label: '模拟商家B', tag: 'B' }] as const
const phases = ['prepared', 'submitting', 'completed', 'not_sent', 'unknown'] as const
type Phase = typeof phases[number]
type AuthRoute = '/desktop-auth/authorize' | '/desktop-auth/confirm' | '/desktop-auth/exchange'
  | '/desktop-auth/refresh' | '/desktop-auth/revoke' | '/desktop-auth/me'
  | '/fixture/login' | '/fixture/continue' | 'other'
type AuthMethod = 'GET' | 'POST' | 'other'
type AuthOrigin = 'same' | 'missing' | 'opaque' | 'other'
type AuthSite = 'none' | 'same-origin' | 'same-site' | 'cross-site' | 'missing' | 'other'
export interface DesktopCombinedFixtureSnapshot {
  model: { creates: number; reads: number; eventSubscriptions: number; cancels: number; providerCalls: number }
  accounts: Array<{ label: 'A' | 'B'; requests: number; inputUsed: number; outputUsed: number;
    inputReserved: number; outputReserved: number; blocked: boolean;
    operations: Record<Phase, number> & { unsettled: number; count: number } }>
  auth: Array<{ route: AuthRoute; method: AuthMethod; status: number; origin: AuthOrigin; site: AuthSite }>
}
export interface DesktopCombinedFixture {
  authOrigin: string
  modelOrigin: string
  snapshot(): Promise<DesktopCombinedFixtureSnapshot>
}

function safePort(origin: string): void {
  const url = new URL(origin)
  const port = Number(url.port)
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || url.origin !== origin ||
      !Number.isSafeInteger(port) || port < 1024 || port > 65535) throw new Error('combined_fixture_origin_invalid')
}

async function installSchema(client: PrismaClient): Promise<void> {
  const migrations = path.join(webRoot, 'prisma/migrations')
  for (const name of (await readdir(migrations)).filter(name => /^\d/.test(name)).sort()) {
    const sql = (await readFile(path.join(migrations, name, 'migration.sql'), 'utf8')).replace(/^\s*--.*$/gm, '')
    for (const statement of sql.split(';').map(part => part.trim()).filter(Boolean)) {
      try { await client.$executeRawUnsafe(statement) } catch { throw new Error('combined_fixture_migration_failed') }
    }
  }
  const schema = await readFile(path.join(webRoot, 'lib/desktop-model-postgres/schema.sql'), 'utf8')
  for (const statement of schema.replace(/^\s*--.*$/gm, '').split(';').map(part => part.trim()).filter(Boolean)) {
    try { await client.$executeRawUnsafe(statement) } catch { throw new Error('combined_fixture_model_schema_failed') }
  }
}

function authRoute(pathname: string): AuthRoute {
  switch (pathname) {
    case '/desktop-auth/authorize': case '/desktop-auth/confirm': case '/desktop-auth/exchange':
    case '/desktop-auth/refresh': case '/desktop-auth/revoke': case '/desktop-auth/me':
    case '/fixture/login': case '/fixture/continue': return pathname
    default: return 'other'
  }
}

/** Only uses a fresh embedded PostgreSQL instance, fake provider, and two loopback listeners. */
export async function withDesktopCombinedFixture<T>(run: (fixture: DesktopCombinedFixture) => Promise<T>,
  options: { delayMs?: number; auditFile?: string } = {}): Promise<T> {
  const delayMs = options.delayMs ?? 25
  if (!Number.isSafeInteger(delayMs) || delayMs < 0 || delayMs > 2000) throw new Error('combined_fixture_delay_invalid')
  return withIsolatedAgentPostgres(async databaseUrl => {
    const client = new PrismaClient({ datasourceUrl: databaseUrl, log: [] })
    let authServer: Awaited<ReturnType<typeof listenDesktopAuthHttp>> | undefined
    let modelServer: Awaited<ReturnType<typeof listenDesktopModelHttp>> | undefined
    let gateway: DesktopModelGateway | undefined
    let auditTimer: ReturnType<typeof setInterval> | undefined
    let writes = Promise.resolve()
    const auth: DesktopCombinedFixtureSnapshot['auth'] = []
    const model: DesktopCombinedFixtureSnapshot['model'] = {
      creates: 0, reads: 0, eventSubscriptions: 0, cancels: 0, providerCalls: 0,
    }
    const policyIds = new Map<string, string>()
    const modelRepo = createPostgresModelRepository(client)
    const snapshot = async (): Promise<DesktopCombinedFixtureSnapshot> => {
      const rows = await Promise.all(accounts.map(async account => {
        const budgetId = policyIds.get(account.id)
        if (!budgetId) throw new Error('combined_fixture_policy_missing')
        const budget = await modelRepo.transact(account.id, records => records.getBudget(budgetId))
        const aggregate = await client.$queryRaw<Array<{ phase: Phase; unsettled: boolean; count: bigint }>>`
          SELECT "phase", "unsettled", COUNT(*)::bigint AS "count" FROM "DesktopModelOperation"
          WHERE "accountId"=${account.id} GROUP BY "phase", "unsettled"`
        const operations: DesktopCombinedFixtureSnapshot['accounts'][number]['operations'] = {
          prepared: 0, submitting: 0, completed: 0, not_sent: 0, unknown: 0, unsettled: 0, count: 0,
        }
        for (const row of aggregate) {
          if (!phases.includes(row.phase)) throw new Error('combined_fixture_phase_invalid')
          const count = Number(row.count)
          if (!Number.isSafeInteger(count) || count < 0) throw new Error('combined_fixture_count_invalid')
          operations[row.phase] += count
          operations.count += count
          if (row.unsettled) operations.unsettled += count
        }
        return { label: account.tag, requests: budget?.requests ?? 0, inputUsed: budget?.inputUsed ?? 0,
          outputUsed: budget?.outputUsed ?? 0, inputReserved: budget?.inputReserved ?? 0,
          outputReserved: budget?.outputReserved ?? 0, blocked: budget?.blocked ?? false, operations }
      }))
      return { model: { ...model }, accounts: rows, auth: auth.map(entry => ({ ...entry })) }
    }
    const writeAudit = async (): Promise<void> => {
      if (!options.auditFile) return
      writes = writes.then(async () => {
        const safe = await snapshot()
        await writeFile(path.resolve(options.auditFile!), JSON.stringify(safe, null, 2),
          { encoding: 'utf8', mode: 0o600 })
      })
      await writes
    }
    let result: T | undefined
    let primary: unknown
    try {
      await installSchema(client)
      await client.user.createMany({ data: accounts.map(account => ({ id: account.id })) })
      const resolveAccount = async (id: string) => {
        if (!accounts.some(account => account.id === id)) return null
        const user = await client.user.findUnique({ where: { id }, select: { id: true } })
        return user ? { accountId: id, allowedScopes: ['account.read', 'model.execute'] as DesktopScope[] } : null
      }
      const authService = createDesktopAuthService({ repository: createPostgresDesktopAuthRepository(client),
        authenticateBrowser: async context => typeof context === 'string' ? resolveAccount(context) : null,
        resolveAccount })
      for (const account of accounts) {
        const budgetId = randomUUID()
        policyIds.set(account.id, budgetId)
        const policy: ModelPolicy = { accountId: account.id, budgetId, revision: 1, enabled: true,
          expiresAt: Date.now() + 3_600_000 * 2, route: DESKTOP_MODEL_ROUTE, maxRequests: 100,
          maxInputTokens: 50_000, maxOutputTokens: 50_000, inputReservation: 200, outputReservation: 200 }
        await modelRepo.setPolicy(policy)
      }
      authServer = await listenDesktopAuthHttp(origin => {
        const fixture = createLocalDesktopAuthFixture({ origin, service: authService, accounts })
        return {
          async handle(request) {
            const response = await fixture.handle(request)
            if (auth.length < 1024) {
              const supplied = request.headers.get('origin')
              const site = request.headers.get('sec-fetch-site')
              auth.push({ route: authRoute(new URL(request.url).pathname),
                method: request.method === 'GET' || request.method === 'POST' ? request.method : 'other',
                status: response.status,
                origin: supplied === origin ? 'same' : supplied === null ? 'missing' : supplied === 'null' ? 'opaque' : 'other',
                site: site === null ? 'missing' : ['none', 'same-origin', 'same-site', 'cross-site'].includes(site)
                  ? site as AuthSite : 'other' })
            }
            return response
          },
          dispose() { fixture.dispose() },
        }
      })
      safePort(authServer.origin)
      const onCall = () => { model.providerCalls++ }
      const fakeText = createFakeModelProvider({ mode: 'text', delayMs, onCall })
      const fakeTool = createFakeModelProvider({ mode: 'tool', delayMs, onCall })
      const provider: GatewayProvider = {
        stream(request, signal) {
          const last = request.messages.at(-1)
          const tool = last?.role === 'user' && last.content.length === 1 &&
            last.content[0]?.type === 'text' && last.content[0].text === '生成演示图片'
          return (tool ? fakeTool : fakeText).stream(request, signal)
        },
      }
      gateway = createDesktopModelGateway({ repository: modelRepo, auth: authService, provider })
      const counted: DesktopModelGateway = {
        create(token, input, signal) { model.creates++; return gateway!.create(token, input, signal) },
        read(token, id, signal) { model.reads++; return gateway!.read(token, id, signal) },
        cancel(token, id, signal) { model.cancels++; return gateway!.cancel(token, id, signal) },
        events(token, id, after, signal) { model.eventSubscriptions++; return gateway!.events(token, id, after, signal) },
        close() { return gateway!.close() },
      }
      modelServer = await listenDesktopModelHttp(counted)
      safePort(modelServer.origin)
      if (modelServer.origin === authServer.origin) throw new Error('combined_fixture_origins_equal')
      if (options.auditFile) {
        await writeAudit()
        auditTimer = setInterval(() => { void writeAudit().catch(() => { /* final write reports the failure */ }) }, 1000)
      }
      result = await run({ authOrigin: authServer.origin, modelOrigin: modelServer.origin, snapshot })
    } catch (error) { primary = error }
    if (auditTimer) clearInterval(auditTimer)
    const failures: unknown[] = []
    if (primary) failures.push(primary)
    try { if (modelServer) await modelServer.close(); else await gateway?.close() } catch (error) { failures.push(error) }
    try { await writeAudit() } catch (error) { failures.push(error) }
    try { await authServer?.close() } catch (error) { failures.push(error) }
    try { await client.$disconnect() } catch (error) { failures.push(error) }
    if (failures.length) throw failures.length === 1 ? failures[0] : new AggregateError(failures, 'combined_fixture_failed')
    return result as T
  })
}
