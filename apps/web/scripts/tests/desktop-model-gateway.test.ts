import assert from 'node:assert/strict'
import test from 'node:test'
import { createHash, randomUUID } from 'node:crypto'
import { request as httpRequest } from 'node:http'
import { createConnection } from 'node:net'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { PrismaClient } from '@prisma/client'
import { DESKTOP_CLIENT_ID, type DesktopAccount, type DesktopScope } from '../../lib/desktop-auth/contracts'
import { createDesktopAuthService } from '../../lib/desktop-auth/service'
import { createPostgresDesktopAuthRepository } from '../../lib/desktop-auth/postgres-repository'
import { DESKTOP_MODEL_ROUTE, DesktopModelError, type ModelAdmission, type ModelPolicy } from '../../lib/desktop-model/contracts'
import { canonicalJson } from '../../lib/desktop-model/validation'
import { createDesktopModelService } from '../../lib/desktop-model/service'
import { createPostgresModelRepository } from '../../lib/desktop-model-postgres/repository'
import { createDesktopModelGateway } from '../../lib/desktop-model-gateway/runtime'
import { createGatewayProtocol } from '../../lib/desktop-model-gateway/protocol'
import { createFakeModelProvider } from '../../lib/desktop-model-gateway/fake-provider'
import { listenDesktopModelHttp } from '../../lib/desktop-model-gateway/node-server'
import type { DesktopModelGateway, GatewayEnvelope, GatewayProvider, GatewayRepository } from '../../lib/desktop-model-gateway/contracts'
import { withIsolatedAgentPostgres } from './helpers/isolated-agent-postgres'

const start = 1_800_000_000_000
const verifier = 'A'.repeat(43)
const state = 'B'.repeat(43)
const redirectUri = 'http://127.0.0.1:49152/oauth/callback'
const challenge = createHash('sha256').update(verifier).digest('base64url')
const collection = '/desktop-model/operations'
const usage = { inputTokens: 8, outputTokens: 12, reasoningTokens: 4, cacheReadTokens: 0, cacheWriteTokens: 0, totalTokens: 20 }

function admission(): ModelAdmission {
  return { operationId: randomUUID(), requestKey: randomUUID(), request: {
    version: 1, route: DESKTOP_MODEL_ROUTE, sessionId: randomUUID(), boundaryId: randomUUID(),
    messages: [{ id: randomUUID(), role: 'user', content: [{ type: 'text', text: 'gateway-fixture' }] }],
  } }
}
function policy(accountId: string): ModelPolicy {
  return { accountId, budgetId: randomUUID(), revision: 1, enabled: true, expiresAt: start + 60_000,
    route: DESKTOP_MODEL_ROUTE, maxRequests: 20, maxInputTokens: 1000, maxOutputTokens: 1000,
    inputReservation: 100, outputReservation: 100 }
}
function invalid(operation: () => unknown): void {
  assert.throws(operation, (error: unknown) => error instanceof DesktopModelError && error.code === 'invalid_request')
}
function deferred() {
  let release!: () => void
  const wait = new Promise<void>(resolve => { release = resolve })
  return { wait, release }
}

test('协议：交错 block、工具原始参数、用量与终态摘要', () => {
  const protocol = createGatewayProtocol()
  const chunks = [
    { type: 'block-start', index: 0, blockType: 'reasoning' },
    { type: 'block-start', index: 1, blockType: 'tool-call' },
    { type: 'reasoning-delta', index: 0, text: '想法' },
    { type: 'tool-call-delta', index: 1, id: 'tool-1', name: 'demo', argumentsDelta: '{"a":' },
    { type: 'tool-call-delta', index: 1, id: 'tool-1', argumentsDelta: '1}' },
    { type: 'block-end', index: 1, block: { type: 'tool-call', id: 'tool-1', name: 'demo', arguments: '{"a":1}' } },
    { type: 'block-end', index: 0, block: { type: 'reasoning', text: '想法' } },
    { type: 'usage', usage }, { type: 'finish', reason: { kind: 'tool-calls' } },
  ]
  const accepted = chunks.map(chunk => protocol.push(chunk))
  assert.equal(protocol.finish().usage?.totalTokens, 20)
  assert.equal(protocol.finish().outputDigest, createHash('sha256').update(accepted.map(chunk => `${canonicalJson(chunk)}\n`).join('')).digest('hex'))
  invalid(() => protocol.push({ type: 'usage', usage }))
})

test('协议：拒绝不一致、重复终态、超帧、代理；失败固定投影', () => {
  const mismatched = createGatewayProtocol()
  mismatched.push({ type: 'block-start', index: 0, blockType: 'text' })
  mismatched.push({ type: 'text-delta', index: 0, text: 'a' })
  invalid(() => mismatched.push({ type: 'block-end', index: 0, block: { type: 'text', text: 'b' } }))
  invalid(() => mismatched.push({ type: 'reasoning-delta', index: 0, text: 'x' }))
  invalid(() => mismatched.push({ type: 'block-start', index: 2, blockType: 'text' }))
  invalid(() => mismatched.push({ type: 'finish', reason: { kind: 'stop' } }))
  const repeated = createGatewayProtocol()
  repeated.push({ type: 'usage', usage })
  invalid(() => repeated.push({ type: 'usage', usage }))
  repeated.push({ type: 'finish', reason: { kind: 'stop' } })
  invalid(() => repeated.push({ type: 'finish', reason: { kind: 'stop' } }))
  const large = createGatewayProtocol()
  large.push({ type: 'block-start', index: 0, blockType: 'text' })
  invalid(() => large.push({ type: 'text-delta', index: 0, text: 'x'.repeat(65_536) }))
  invalid(() => createGatewayProtocol().push(new Proxy({ type: 'finish', reason: { kind: 'stop' } }, {})))
  invalid(() => createGatewayProtocol().push({ type: 'usage', usage: { ...usage, inputTokens: '8' } }))
  const projected = createGatewayProtocol()
  assert.deepEqual(projected.push({ type: 'finish', reason: { kind: 'error', failure: {
    code: 'private-key', message: 'private-provider-exception',
  } } }), { type: 'finish', reason: { kind: 'error', failure: { code: 'GATEWAY_PROVIDER_FAILED', message: 'Provider failed' } } })
})

interface HttpResult { status: number; body: string; json: any }
function http(origin: string, method: string, target: string, token: string, body?: string,
  extraHeaders: string[] = []): Promise<HttpResult> {
  const address = new URL(origin)
  const headers = ['Host', address.host, 'Authorization', `Bearer ${token}`, ...extraHeaders]
  if (body !== undefined) headers.push('Content-Length', String(Buffer.byteLength(body)))
  if (body !== undefined && !extraHeaders.some((value, index) => index % 2 === 0 && value.toLowerCase() === 'content-type')) {
    headers.push('Content-Type', 'application/json')
  }
  return new Promise((resolve, reject) => {
    const request = httpRequest({ hostname: '127.0.0.1', port: Number(address.port), method, path: target,
      headers, agent: false }, response => {
      const chunks: Buffer[] = []
      response.on('data', chunk => chunks.push(Buffer.from(chunk)))
      response.once('end', () => {
        const text = Buffer.concat(chunks).toString('utf8')
        let json: any = null
        try { json = text ? JSON.parse(text) : null } catch { /* NDJSON 在测试端读取。 */ }
        resolve({ status: response.statusCode!, body: text, json })
      })
      response.once('error', () => reject(new Error('test_http_response_failed')))
    })
    request.setTimeout(15_000, () => request.destroy(new Error('test_http_timeout')))
    request.once('error', reject)
    request.end(body)
  })
}
const frames = (result: HttpResult): GatewayEnvelope[] => result.body.trim().split('\n').filter(Boolean).map(line => JSON.parse(line) as GatewayEnvelope)
async function eventually<T>(read: () => Promise<T>, predicate: (value: T) => boolean, timeoutMs = 5000): Promise<T> {
  const until = Date.now() + timeoutMs
  while (Date.now() < until) {
    const value = await read()
    if (predicate(value)) return value
    await new Promise(resolve => setTimeout(resolve, 20))
  }
  throw new Error('test_eventually_timeout')
}
async function portClosed(origin: string): Promise<boolean> {
  return new Promise(resolve => {
    const socket = createConnection({ host: '127.0.0.1', port: Number(new URL(origin).port) })
    socket.once('connect', () => { socket.destroy(); resolve(false) })
    socket.once('error', () => resolve(true))
    socket.setTimeout(1000, () => { socket.destroy(); resolve(false) })
  })
}

test('原生 HTTP 写入背压超时会关闭 iterator 和 socket', { timeout: 10_000 }, async () => {
  // 此桩只验证HTTP传输的drain超时；真实网关另有2MiB持久流上限。
  const ended = deferred()
  let emitted = 0
  const operationId = randomUUID()
  const gateway: DesktopModelGateway = {
    create: async () => { throw new Error('unused') },
    read: async () => { throw new Error('unused') },
    cancel: async () => { throw new Error('unused') }, close: async () => undefined,
    async *events() {
      try {
        for (let seq = 0; seq < 4096; seq++) {
          emitted++
          yield { version: 1, operationId, seq, chunk: { type: 'text-delta', index: 0, text: 'x'.repeat(60_000) } }
        }
      } finally { ended.release() }
    },
  }
  const listener = await listenDesktopModelHttp(gateway, { writeTimeoutMs: 50 })
  const address = new URL(listener.origin)
  const socket = createConnection({ host: '127.0.0.1', port: Number(address.port) })
  socket.on('error', () => undefined)
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    await new Promise<void>(resolve => socket.once('connect', resolve))
    socket.pause()
    socket.write(`GET ${collection}/${operationId}/events?after=-1 HTTP/1.1\r\nHost: ${address.host}\r\nAuthorization: Bearer synthetic-transport-only\r\n\r\n`)
    await Promise.race([ended.wait, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('backpressure_did_not_terminate')), 5000)
    })])
    assert.equal(emitted > 0 && emitted < 4096, true)
  } finally {
    clearTimeout(timer)
    socket.destroy()
    await listener.close()
  }
  assert.equal(await portClosed(listener.origin), true)
})

test('真实隔离 PostgreSQL 与原生 HTTP：D2C2 网关', { timeout: 180_000 }, async t => {
  await withIsolatedAgentPostgres(async url => {
    const clients: PrismaClient[] = []
    const client = () => { const item = new PrismaClient({ datasourceUrl: url, log: [] }); clients.push(item); return item }
    const db = client()
    const authRepo = createPostgresDesktopAuthRepository(db)
    const modelRepo = createPostgresModelRepository(db)
    const listeners: Array<{ origin: string; close(): Promise<void> }> = []
    const owners: string[] = []
    const allowed = new Map<string, DesktopScope[]>()
    const account = async (id: string): Promise<DesktopAccount | null> => {
      const scopes = allowed.get(id)
      if (!scopes || !(await db.user.findUnique({ where: { id }, select: { id: true } }))) return null
      return { accountId: id, allowedScopes: [...scopes] }
    }
    const auth = createDesktopAuthService({ repository: authRepo, now: () => start,
      authenticateBrowser: async context => typeof context === 'string' ? account(context) : null,
      resolveAccount: account })
    async function owner(scopes: DesktopScope[] = ['account.read', 'model.execute']) {
      const id = randomUUID()
      owners.push(id)
      await db.user.create({ data: { id } })
      allowed.set(id, scopes)
      await modelRepo.setPolicy(policy(id))
      const code = (await auth.authorize({ clientId: DESKTOP_CLIENT_ID, redirectUri, state,
        codeChallenge: challenge, codeChallengeMethod: 'S256', scopes, deviceLabel: '网关测试' }, id)).code
      const grant = await auth.exchange({ clientId: DESKTOP_CLIENT_ID, redirectUri, code, codeVerifier: verifier })
      return { id, token: grant.accessToken, familyId: grant.familyId }
    }
    async function server(options: Parameters<typeof createFakeModelProvider>[0] = {}, runtime: {
      runTimeoutMs?: number; streamTimeoutMs?: number
    } = {}) {
      const gateway = createDesktopModelGateway({ repository: modelRepo, auth,
        provider: createFakeModelProvider(options), pollIntervalMs: 10,
        runTimeoutMs: runtime.runTimeoutMs ?? 10_000, streamTimeoutMs: runtime.streamTimeoutMs ?? 2000 })
      const listener = await listenDesktopModelHttp(gateway)
      listeners.push(listener)
      return { ...listener, gateway }
    }
    const post = (origin: string, token: string, input: ModelAdmission) =>
      http(origin, 'POST', collection, token, JSON.stringify(input))
    const read = (origin: string, token: string, id: string) =>
      http(origin, 'GET', `${collection}/${id}`, token)
    const events = (origin: string, token: string, id: string, after = -1) =>
      http(origin, 'GET', `${collection}/${id}/events?after=${after}`, token)
    try {
      const migrations = path.resolve('prisma/migrations')
      for (const name of (await readdir(migrations)).filter(name => /^\d/.test(name)).sort()) {
        const sql = (await readFile(path.join(migrations, name, 'migration.sql'), 'utf8')).replace(/^\s*--.*$/gm, '')
        for (const statement of sql.split(';').map(part => part.trim()).filter(Boolean)) {
          try { await db.$executeRawUnsafe(statement) } catch { throw new Error('isolated_full_migration_chain_failed') }
        }
      }
      const gatewaySchema = await readFile(path.resolve('lib/desktop-model-postgres/schema.sql'), 'utf8')
      for (const statement of gatewaySchema.replace(/^\s*--.*$/gm, '').split(';').map(part => part.trim()).filter(Boolean)) {
        await db.$executeRawUnsafe(statement)
      }

      await t.test('text/reasoning/usage/finish、重试与恢复只发送一次', async () => {
        const a = await owner()
        let calls = 0
        const listener = await server({ onCall: () => { calls++ } })
        const input = admission()
        const first = await post(listener.origin, a.token, input)
        assert.equal(first.status, 200)
        const done = await events(listener.origin, a.token, input.operationId)
        assert.equal(done.status, 200)
        const chunks = frames(done).map(frame => frame.chunk.type)
        assert.deepEqual(chunks, ['block-start', 'reasoning-delta', 'block-end', 'block-start', 'text-delta', 'block-end', 'usage', 'finish'])
        assert.deepEqual(frames(done).map(frame => frame.seq), chunks.map((_, index) => index))
        assert.equal((await post(listener.origin, a.token, input)).status, 200)
        assert.equal((await events(listener.origin, a.token, input.operationId, 5)).status, 200)
        assert.equal(calls, 1)
        const final = await read(listener.origin, a.token, input.operationId)
        assert.equal(final.json.operation.phase, 'completed')
        assert.equal(final.json.operation.unsettled, false)
        assert.equal(final.json.operation.usage.totalTokens, 20)
      })

      await t.test('tool-call 只传原始参数；missing usage 阻止新请求', async () => {
        const a = await owner()
        const tool = await server({ mode: 'tool' })
        const input = admission()
        assert.equal((await post(tool.origin, a.token, input)).status, 200)
        const result = await events(tool.origin, a.token, input.operationId)
        assert.deepEqual(frames(result).map(frame => frame.chunk.type), ['block-start', 'tool-call-delta', 'block-end', 'usage', 'finish'])
        assert.equal((frames(result)[2].chunk as any).block.arguments, JSON.stringify({ actionId: input.request.boundaryId }))
        assert.equal((await read(tool.origin, a.token, input.operationId)).json.operation.finishKind, 'tool-calls')
        const b = await owner()
        const missing = await server({ mode: 'missing-usage' })
        const pending = admission()
        assert.equal((await post(missing.origin, b.token, pending)).status, 200)
        assert.equal((await events(missing.origin, b.token, pending.operationId)).status, 200)
        const final = await read(missing.origin, b.token, pending.operationId)
        assert.equal(final.json.operation.phase, 'completed')
        assert.equal(final.json.operation.unsettled, true)
        assert.equal((await post(missing.origin, b.token, admission())).json.error, 'request_unsettled')
      })

      await t.test('provider 抛错为 unknown，重试与只读恢复不重发', async () => {
        const a = await owner()
        let calls = 0
        const listener = await server({ mode: 'throw', onCall: () => { calls++ } })
        const input = admission()
        assert.equal((await post(listener.origin, a.token, input)).status, 200)
        const result = await events(listener.origin, a.token, input.operationId)
        assert.equal((frames(result).at(-1)?.chunk as any).reason.failure.code, 'GATEWAY_RESULT_UNKNOWN')
        assert.equal((await read(listener.origin, a.token, input.operationId)).json.operation.phase, 'unknown')
        assert.equal((await post(listener.origin, a.token, input)).status, 200)
        assert.equal(calls, 1)
      })

      await t.test('取消会 abort provider 并等真实任务排空', async () => {
        const a = await owner()
        let calls = 0
        const listener = await server({ delayMs: 1000, onCall: () => { calls++ } })
        const input = admission()
        assert.equal((await post(listener.origin, a.token, input)).status, 200)
        await eventually(async () => calls, value => value === 1)
        const cancelled = await http(listener.origin, 'POST', `${collection}/${input.operationId}/cancel`, a.token, '{}')
        assert.equal(cancelled.status, 200)
        const result = await read(listener.origin, a.token, input.operationId)
        assert.equal(result.json.operation.phase, 'unknown')
        assert.equal(result.json.stream.terminal, true)
        assert.equal(calls, 1)
      })

      await t.test('finish 尚未提交时本地与持久取消都不能记为成功', async () => {
        for (const persistedOnly of [false, true]) {
          const a = await owner()
          const ending = deferred(), release = deferred()
          const provider: GatewayProvider = { async *stream() {
            yield { type: 'usage', usage }
            yield { type: 'finish', reason: { kind: 'stop' } }
            ending.release()
            await release.wait
          } }
          const gateway = createDesktopModelGateway({ repository: modelRepo, auth, provider,
            pollIntervalMs: 1000, runTimeoutMs: 10_000, streamTimeoutMs: 2000 })
          const input = admission()
          try {
            await gateway.create(a.token, input)
            await ending.wait
            const cancellation = persistedOnly
              ? createDesktopModelService({ repository: modelRepo, auth }).cancel(a.token, input.operationId)
              : gateway.cancel(a.token, input.operationId)
            await eventually(() => modelRepo.transact(a.id, records => records.getOperation(input.operationId)),
              row => row?.cancelRequestedAt !== null)
            release.release()
            await cancellation
            const result = await eventually(() => gateway.read(a.token, input.operationId), value => value.stream.terminal)
            assert.equal(result.operation.phase, 'unknown')
            assert.equal(result.operation.unsettled, true)
            assert.equal(result.operation.cancelRequested, true)
          } finally { release.release(); await gateway.close() }
        }
      })

      await t.test('终态事务等待中关闭必须回滚成功并保留 unknown', async () => {
        for (const stage of ['before-evidence', 'after-append']) {
          const a = await owner()
          const startProvider = deferred(), entered = deferred(), release = deferred()
          let ended = false, gated = false, calls = 0
          const gate = async () => { gated = true; entered.release(); await release.wait }
          const repository: GatewayRepository = { ...modelRepo,
            transactStream: (id, callback) => modelRepo.transactStream(id, records => callback({ ...records,
              getStream: async operationId => {
                const current = await records.getStream(operationId)
                if (stage === 'before-evidence' && ended && !gated && !current?.terminal) await gate()
                return current
              },
              appendEvent: async (operationId, chunk) => {
                const result = await records.appendEvent(operationId, chunk)
                if (stage === 'after-append' && chunk.type === 'finish' && !gated) await gate()
                return result
              },
            })),
          }
          const gateway = createDesktopModelGateway({ repository, auth, pollIntervalMs: 1000,
            runTimeoutMs: 10_000, provider: { async *stream() {
              calls++
              await startProvider.wait
              yield { type: 'usage', usage }
              yield { type: 'finish', reason: { kind: 'stop' } }
              ended = true
            } },
          })
          const input = admission()
          try {
            await gateway.create(a.token, input)
            startProvider.release()
            await entered.wait
            const closing = gateway.close()
            release.release()
            await closing
            const row = await modelRepo.transactStream(a.id, records => records.getOperation(input.operationId))
            const saved = await modelRepo.transactStream(a.id, records => records.readEvents(input.operationId, -1, 64))
            assert.equal(row?.phase, 'unknown', stage)
            assert.equal(row?.unsettled, true)
            assert.equal(saved.filter(event => event.chunk.type === 'finish').length, 1)
            assert.equal((saved.at(-1)?.chunk as any).reason.kind, 'aborted')
            assert.equal(calls, 1)
          } finally { startProvider.release(); release.release(); await gateway.close() }
        }
      })

      await t.test('成功终态提交后丢响应只幂等落账且不重发', async () => {
        const a = await owner()
        let lost = false, calls = 0
        const repository: GatewayRepository = { ...modelRepo,
          async transactStream(id, callback) {
            let terminalWrite = false
            const result = await modelRepo.transactStream(id, records => callback({ ...records,
              appendEvent: async (operationId, chunk) => {
                const result = await records.appendEvent(operationId, chunk)
                terminalWrite ||= chunk.type === 'finish'
                return result
              },
            }))
            if (terminalWrite && !lost) { lost = true; throw new Error('synthetic_response_lost') }
            return result
          },
        }
        const gateway = createDesktopModelGateway({ repository, auth,
          provider: createFakeModelProvider({ onCall: () => { calls++ } }), pollIntervalMs: 10 })
        const input = admission()
        try {
          await gateway.create(a.token, input)
          const completed = await eventually(() => gateway.read(a.token, input.operationId), value => value.stream.terminal)
          await gateway.create(a.token, input)
          const saved = await modelRepo.transactStream(a.id, records => records.readEvents(input.operationId, -1, 64))
          assert.equal(lost, true)
          assert.equal(completed.operation.phase, 'completed')
          assert.equal(completed.operation.unsettled, false)
          assert.equal(saved.filter(event => event.chunk.type === 'finish').length, 1)
          assert.equal(calls, 1)
        } finally { await gateway.close() }
      })

      await t.test('无效恢复游标返回400且不能取消原活跃请求', async () => {
        const a = await owner()
        const listener = await server({ delayMs: 100 })
        const input = admission()
        assert.equal((await post(listener.origin, a.token, input)).status, 200)
        await assert.rejects(listener.gateway.events(a.token, input.operationId, 4095)[Symbol.asyncIterator]().next(),
          (error: unknown) => error instanceof DesktopModelError && error.code === 'invalid_request')
        const rejected = await events(listener.origin, a.token, input.operationId, 4095)
        assert.equal(rejected.status, 400)
        assert.equal(rejected.json.error, 'invalid_request')
        const current = await read(listener.origin, a.token, input.operationId)
        assert.equal(current.json.operation.cancelRequested, false)
        const completed = await events(listener.origin, a.token, input.operationId)
        assert.equal((frames(completed).at(-1)?.chunk as any).reason.kind, 'stop')
      })

      await t.test('背压跨越已知access到期时间后不能再输出下一帧', async () => {
        const a = await owner()
        const listener = await server()
        const input = admission()
        await post(listener.origin, a.token, input)
        await events(listener.origin, a.token, input.operationId)
        let now = start
        const gateway = createDesktopModelGateway({ repository: modelRepo, provider: createFakeModelProvider(),
          now: () => now, pollIntervalMs: 1000, streamTimeoutMs: 2000,
          auth: { authenticate: async (token, scopes, signal) => ({
            ...await auth.authenticate(token, scopes, signal), expiresAt: start + 100,
          }) },
        })
        try {
          const iterator = gateway.events(a.token, input.operationId, -1)[Symbol.asyncIterator]()
          assert.equal((await iterator.next()).done, false)
          now += 150
          await assert.rejects(iterator.next(), (error: unknown) =>
            error instanceof DesktopModelError && error.code === 'unauthenticated')
        } finally { await gateway.close() }
      })

      await t.test('events 客户端断连后取消已发送 job 并落 unknown', async () => {
        const a = await owner()
        let calls = 0
        const listener = await server({ delayMs: 100, onCall: () => { calls++ } })
        const input = admission()
        assert.equal((await post(listener.origin, a.token, input)).status, 200)
        await new Promise<void>((resolve, reject) => {
          const address = new URL(listener.origin)
          const request = httpRequest({ hostname: '127.0.0.1', port: Number(address.port), method: 'GET',
            path: `${collection}/${input.operationId}/events?after=-1`,
            headers: ['Host', address.host, 'Authorization', `Bearer ${a.token}`], agent: false }, response => {
            response.once('data', () => { request.destroy(); resolve() })
            response.once('error', reject)
          })
          request.setTimeout(10_000, () => request.destroy(new Error('test_disconnect_timeout')))
          request.once('error', reject)
          request.end()
        })
        const final = await eventually(() => read(listener.origin, a.token, input.operationId),
          result => result.json?.operation?.phase === 'unknown')
        assert.equal(final.json.stream.terminal, true)
        assert.equal(calls, 1)
      })

      await t.test('首次事件鉴权期间断连也会取消合法订阅并排空', async () => {
        const a = await owner()
        const entered = deferred(), release = deferred()
        let gateNext = false, calls = 0
        const gateway = createDesktopModelGateway({ repository: modelRepo,
          auth: { authenticate: async (token, scopes, signal) => {
            const result = await auth.authenticate(token, scopes, signal)
            if (gateNext) { gateNext = false; entered.release(); await release.wait }
            return result
          } },
          provider: createFakeModelProvider({ delayMs: 500, onCall: () => { calls++ } }),
          pollIntervalMs: 1000, runTimeoutMs: 10_000,
        })
        const listener = await listenDesktopModelHttp(gateway)
        listeners.push(listener)
        const input = admission()
        await gateway.create(a.token, input)
        gateNext = true
        const address = new URL(listener.origin)
        const request = httpRequest({ hostname: '127.0.0.1', port: Number(address.port), method: 'GET',
          path: `${collection}/${input.operationId}/events?after=-1`,
          headers: ['Host', address.host, 'Authorization', `Bearer ${a.token}`], agent: false })
        request.on('error', () => undefined)
        request.end()
        try {
          await entered.wait
          await new Promise<void>(resolve => { request.once('close', resolve); request.destroy() })
          release.release()
          const final = await eventually(() => gateway.read(a.token, input.operationId), value => value.stream.terminal)
          assert.equal(final.operation.phase, 'unknown')
          assert.equal(final.operation.cancelRequested, true)
          assert.equal(calls, 1)
        } finally { request.destroy(); release.release(); await listener.close() }
      })

      await t.test('取消标记存储故障仍 abort provider 并等待排空', async () => {
        const a = await owner()
        const started = deferred()
        let rejectCancel = false, aborted = false, settled = false
        const repository: GatewayRepository = { ...modelRepo,
          transact: (id, callback) => modelRepo.transact(id, records => callback({ ...records,
            putOperation: async row => {
              if (rejectCancel && row.cancelRequestedAt !== null) throw new DesktopModelError('backend_unavailable')
              await records.putOperation(row)
            },
          })),
        }
        const gateway = createDesktopModelGateway({ repository, auth, pollIntervalMs: 1000,
          provider: { async *stream(_request, signal) {
            started.release()
            try {
              await new Promise<void>(resolve => {
                if (signal.aborted) resolve()
                else signal.addEventListener('abort', () => resolve(), { once: true })
              })
              aborted = signal.aborted
              throw new Error('synthetic_aborted')
            } finally { settled = true }
          } },
        })
        const input = admission()
        try {
          await gateway.create(a.token, input)
          await started.wait
          rejectCancel = true
          await assert.rejects(gateway.cancel(a.token, input.operationId), (error: unknown) =>
            error instanceof DesktopModelError && error.code === 'backend_unavailable')
          assert.equal(aborted, true)
          assert.equal(settled, true)
          const current = await gateway.read(a.token, input.operationId)
          assert.equal(current.operation.phase, 'unknown')
          assert.equal(current.operation.unsettled, true)
          assert.equal(current.stream.terminal, true)
        } finally { await gateway.close() }
      })

      await t.test('丢失 handle 的持久 submitting 只能读前缀且不重新调用', async () => {
        const a = await owner()
        const input = admission()
        const service = createDesktopModelService({ repository: modelRepo, auth })
        await service.admit(a.token, input)
        await service.beginDispatch(a.token, input.operationId)
        await modelRepo.transactStream(a.id, records => records.appendEvent(input.operationId,
          { type: 'block-start', index: 0, blockType: 'text' }))
        let calls = 0
        const gateway = createDesktopModelGateway({ repository: modelRepo, auth,
          provider: createFakeModelProvider({ onCall: () => { calls++ } }), streamTimeoutMs: 100, pollIntervalMs: 10 })
        const listener = await listenDesktopModelHttp(gateway)
        listeners.push(listener)
        try {
          await gateway.create(a.token, input)
          const result = await events(listener.origin, a.token, input.operationId)
          assert.equal(result.status, 200)
          assert.deepEqual(frames(result).map(event => event.chunk.type), ['block-start'])
          const current = await gateway.read(a.token, input.operationId)
          assert.equal(current.operation.phase, 'submitting')
          assert.equal(current.operation.unsettled, true)
          assert.equal(current.stream.terminal, false)
          assert.equal(calls, 0)
        } finally { await listener.close() }
      })

      await t.test('无 scope、跨账户、撤销后不能读取事件', async () => {
        const a = await owner(), b = await owner(), limited = await owner(['account.read'])
        const listener = await server()
        const input = admission()
        assert.equal((await post(listener.origin, a.token, input)).status, 200)
        assert.equal((await events(listener.origin, a.token, input.operationId)).status, 200)
        assert.equal((await events(listener.origin, b.token, input.operationId)).json.error, 'not_found')
        assert.equal((await events(listener.origin, limited.token, input.operationId)).json.error, 'forbidden')
        await auth.revokeDevice(a.familyId, a.id)
        assert.equal((await events(listener.origin, a.token, input.operationId)).json.error, 'unauthenticated')
      })

      await t.test('恶意 HTTP body、origin、cookie、fetch、host 和重复 Authorization 拒绝', async () => {
        const a = await owner()
        const listener = await server()
        const input = admission()
        const cases = [
          http(listener.origin, 'POST', collection, a.token, '{'),
          http(listener.origin, 'POST', collection, a.token, JSON.stringify(input) + ' '.repeat(256 * 1024)),
          http(listener.origin, 'POST', collection, a.token, '{}', ['Origin', 'http://evil.test']),
          http(listener.origin, 'POST', collection, a.token, '{}', ['Cookie', 'session=x']),
          http(listener.origin, 'POST', collection, a.token, '{}', ['Sec-Fetch-Mode', 'cors']),
          http(listener.origin, 'POST', collection, a.token, '{}', ['Host', 'localhost:1']),
          http(listener.origin, 'POST', collection, a.token, '{}', ['Authorization', 'Bearer duplicate']),
          http(listener.origin, 'GET', `${collection}/${input.operationId}?extra=1`, a.token),
          http(listener.origin, 'GET', `${collection}/${input.operationId}`, a.token, '{}'),
        ]
        for (const [index, result] of (await Promise.all(cases)).entries()) assert.equal(result.status, 400, `HTTP case ${index}`)
      })

      await t.test('close abort await 中的 provider，等待真实 settle 后才返回', async () => {
        const a = await owner()
        const entered = deferred(), release = deferred()
        let aborted = false, settled = false
        const provider: GatewayProvider = { async *stream(_request, signal) {
          entered.release()
          await release.wait
          aborted = signal.aborted
          try { if (aborted) throw new Error('synthetic aborted') }
          finally { settled = true }
        } }
        const gateway = createDesktopModelGateway({ repository: modelRepo, auth, provider,
          pollIntervalMs: 10, runTimeoutMs: 10_000, streamTimeoutMs: 1000 })
        const listener = await listenDesktopModelHttp(gateway)
        listeners.push(listener)
        const input = admission()
        assert.equal((await post(listener.origin, a.token, input)).status, 200)
        await entered.wait
        let closed = false
        const closing = listener.close().then(() => { closed = true })
        try {
          await new Promise(resolve => setTimeout(resolve, 30))
          assert.equal(closed, false)
        } finally { release.release(); await closing }
        assert.equal(aborted, true)
        assert.equal(settled, true)
        const row = await modelRepo.transactStream(a.id, records => records.getOperation(input.operationId))
        assert.equal(row?.phase, 'unknown')
      })

      await t.test('server.close 故障分支仍关闭 socket', async () => {
        const closed = deferred()
        const fake: DesktopModelGateway = {
          create: async () => { throw new Error('unused') }, read: async () => { throw new Error('unused') },
          cancel: async () => { throw new Error('unused') },
          async *events() { throw new Error('unused') },
          close: async () => { throw new Error('private_failure') },
        }
        const listener = await listenDesktopModelHttp(fake)
        const port = Number(new URL(listener.origin).port)
        const socket = createConnection({ host: '127.0.0.1', port })
        socket.once('close', () => closed.release())
        await new Promise<void>((resolve, reject) => { socket.once('connect', resolve); socket.once('error', reject) })
        await assert.rejects(listener.close(), (error: unknown) => error instanceof DesktopModelError && error.code === 'backend_unavailable')
        await Promise.race([closed.wait, new Promise((_, reject) => setTimeout(() => reject(new Error('socket_not_closed')), 2000))])
        assert.equal(await portClosed(listener.origin), true)
      })

      await t.test('server.close 中断未读完 body 且不调用 provider', async () => {
        const a = await owner()
        let calls = 0
        const listener = await server({ onCall: () => { calls++ } })
        const address = new URL(listener.origin)
        const socket = createConnection({ host: '127.0.0.1', port: Number(address.port) })
        const ended = new Promise<void>(resolve => socket.once('close', () => resolve()))
        socket.on('error', () => undefined)
        await new Promise<void>(resolve => socket.once('connect', resolve))
        socket.write(`POST ${collection} HTTP/1.1\r\nHost: ${address.host}\r\nAuthorization: Bearer ${a.token}\r\nContent-Type: application/json\r\nContent-Length: 1000\r\n\r\n{`)
        try {
          await new Promise(resolve => setTimeout(resolve, 30))
          await listener.close()
          await ended
          assert.equal(calls, 0)
        } finally { socket.destroy() }
      })
    } finally {
      const closed = await Promise.allSettled(listeners.map(listener => listener.close()))
      const portChecks = await Promise.all(listeners.map(async listener => ({
        port: Number(new URL(listener.origin).port), closed: await portClosed(listener.origin),
      })))
      const disconnected = await Promise.allSettled(clients.map(item => item.$disconnect()))
      await writeFile(path.resolve('../../.codex-tmp/commerce-agent/desktop/d2c2/http-cleanup.json'),
        JSON.stringify({ at: new Date().toISOString(), listeners: portChecks,
          closeFailures: closed.filter(result => result.status === 'rejected').length,
          disconnectFailures: disconnected.filter(result => result.status === 'rejected').length }, null, 2))
      assert.equal(closed.every(result => result.status === 'fulfilled'), true)
      assert.equal(disconnected.every(result => result.status === 'fulfilled'), true)
      assert.equal(portChecks.every(result => result.closed), true)
    }
  })
})
