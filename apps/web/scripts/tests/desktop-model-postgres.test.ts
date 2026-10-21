import assert from 'node:assert/strict'
import test from 'node:test'
import { randomUUID } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { PrismaClient } from '@prisma/client'
import type { DesktopAuthService, DesktopPrincipal } from '../../lib/desktop-auth/contracts'
import {
  DESKTOP_MODEL_ROUTE, DesktopModelError,
  type ModelAdmission, type ModelErrorCode, type ModelOperationRow, type ModelPolicy,
} from '../../lib/desktop-model/contracts'
import { createDesktopModelService } from '../../lib/desktop-model/service'
import { createPostgresModelRepository } from '../../lib/desktop-model-postgres/repository'
import { MODEL_FRAME_BYTES, type GatewayChunk, type GatewayRecords } from '../../lib/desktop-model-gateway/contracts'
import { withIsolatedAgentPostgres } from './helpers/isolated-agent-postgres'

const NOW = 1_800_000_000_000
const A = 'fixture-access-a', B = 'fixture-access-b'
const DIGEST = 'a'.repeat(64)
const usage = { inputTokens: 12, outputTokens: 8 }

function error(code: ModelErrorCode) {
  return (caught: unknown) => {
    assert.ok(caught instanceof DesktopModelError)
    assert.equal(caught.code, code)
    assert.equal(caught.message, code)
    assert.equal('cause' in caught, false)
    return true
  }
}

function admission(operationId = randomUUID(), requestKey = randomUUID()): ModelAdmission {
  return { operationId, requestKey, request: {
    version: 1, route: DESKTOP_MODEL_ROUTE, sessionId: randomUUID(), boundaryId: randomUUID(),
    messages: [{ id: randomUUID(), role: 'user', content: [{ type: 'text', text: 'postgres fixture' }] }],
  } }
}

function policy(accountId: string, changes: Partial<ModelPolicy> = {}): ModelPolicy {
  return { accountId, budgetId: randomUUID(), revision: 1, enabled: true, expiresAt: NOW + 60_000,
    route: DESKTOP_MODEL_ROUTE, maxRequests: 20, maxInputTokens: 10_000,
    maxOutputTokens: 10_000, inputReservation: 100, outputReservation: 100, ...changes }
}

test('真实隔离 PostgreSQL：桌面模型账本和事件持久边界', { timeout: 180_000 }, async t => {
  await withIsolatedAgentPostgres(async url => {
    const clients = [new PrismaClient({ datasourceUrl: url, log: [] }), new PrismaClient({ datasourceUrl: url, log: [] })]
    const [dbA, dbB] = clients
    const [repoA, repoB] = clients.map(createPostgresModelRepository)

    async function fixture(options: { maxOperations?: number; policyA?: Partial<ModelPolicy> } = {}) {
      const accountA = randomUUID(), accountB = randomUUID()
      await dbA.user.createMany({ data: [{ id: accountA }, { id: accountB }] })
      const pA = policy(accountA, options.policyA), pB = policy(accountB)
      await repoA.setPolicy(pA)
      await repoB.setPolicy(pB)
      const auth: Pick<DesktopAuthService, 'authenticate'> = {
        authenticate: async (token, scopes) => {
          assert.deepEqual(scopes, ['model.execute'])
          if (token !== A && token !== B) throw new DesktopModelError('unauthenticated')
          const principal: DesktopPrincipal = {
            accountId: token === A ? accountA : accountB, familyId: randomUUID(), generation: 1,
            scopes: ['model.execute'], expiresAt: NOW + 60_000,
          }
          return principal
        },
      }
      const service = (repository: typeof repoA) => createDesktopModelService({
        repository, auth, now: () => NOW, maxOperations: options.maxOperations,
      })
      return { accountA, accountB, pA, pB, first: service(repoA), second: service(repoB), service }
    }

    async function sent(f: Awaited<ReturnType<typeof fixture>>, input = admission()) {
      await f.first.admit(A, input)
      const dispatch = await f.second.beginDispatch(A, input.operationId)
      assert.equal(dispatch.kind, 'send')
      if (dispatch.kind !== 'send') throw new Error('expected_send')
      return { input, handle: dispatch.completionHandle }
    }

    try {
      const migrations = path.resolve('prisma/migrations')
      for (const name of (await readdir(migrations)).filter(name => /^\d/.test(name)).sort()) {
        const sql = (await readFile(path.join(migrations, name, 'migration.sql'), 'utf8')).replace(/^\s*--.*$/gm, '')
        for (const statement of sql.split(';').map(part => part.trim()).filter(Boolean)) {
          try { await dbA.$executeRawUnsafe(statement) }
          catch { throw new Error('isolated_full_migration_chain_failed') }
        }
      }
      const schema = await readFile(path.resolve('lib/desktop-model-postgres/schema.sql'), 'utf8')
      for (const statement of schema.replace(/^\s*--.*$/gm, '').split(';').map(part => part.trim()).filter(Boolean)) {
        await dbA.$executeRawUnsafe(statement)
      }

      await t.test('双连接同操作并发admit只入账一次，dispatch只发一个handle', async () => {
        const f = await fixture(), input = admission()
        const results = await Promise.all(Array.from({ length: 12 }, (_, i) =>
          (i % 2 ? f.first : f.second).admit(A, input)))
        assert.ok(results.every(row => row.operationId === input.operationId && row.phase === 'prepared'))
        const budget = await repoB.transact(f.accountA, records => records.getBudget(f.pA.budgetId))
        assert.equal(budget?.requests, 1)
        assert.equal(budget?.inputReserved, 100)
        assert.equal(await repoA.transact(f.accountA, records => records.getByKey(input.requestKey))
          .then(row => row?.operationId), input.operationId)
        const dispatches = await Promise.all(Array.from({ length: 12 }, (_, i) =>
          (i % 2 ? f.first : f.second).beginDispatch(A, input.operationId)))
        assert.equal(dispatches.filter(item => item.kind === 'send').length, 1)
        assert.equal(dispatches.filter(item => item.kind === 'existing').length, 11)
        assert.ok(dispatches.filter(item => item.kind === 'existing').every(item => !('completionHandle' in item)))
        const row = await repoB.transact(f.accountA, records => records.getOperation(input.operationId))
        assert.equal(row?.phase, 'submitting')
        assert.equal(row?.handleHash?.length, 64)
        const handle = dispatches.find(item => item.kind === 'send')
        if (handle?.kind === 'send') assert.notEqual(row?.handleHash, handle.completionHandle)
      })

      await t.test('相同UUID和key按账户隔离，跨账户读取与取消不可见', async () => {
        const f = await fixture(), input = admission()
        await Promise.all([f.first.admit(A, input), f.second.admit(B, input)])
        assert.equal((await repoA.transact(f.accountA, r => r.getOperation(input.operationId)))?.accountId, f.accountA)
        assert.equal((await repoB.transact(f.accountB, r => r.getByKey(input.requestKey)))?.accountId, f.accountB)
        assert.equal((await repoA.transact(f.accountA, r => r.getBudget(f.pA.budgetId)))?.requests, 1)
        assert.equal((await repoB.transact(f.accountB, r => r.getBudget(f.pB.budgetId)))?.requests, 1)
        await f.first.cancel(A, input.operationId)
        const onlyA = admission()
        await f.first.admit(A, onlyA)
        await assert.rejects(f.second.read(B, onlyA.operationId), error('not_found'))
        await assert.rejects(f.second.cancel(B, onlyA.operationId), error('not_found'))
      })

      await t.test('全局maxOperations按现存总数加一，跨账户竞争只留一个位置', async () => {
        const existing = await repoA.transact(randomUUID(), r => r.countOperations())
        const f = await fixture({ maxOperations: existing + 1 })
        const outcomes = await Promise.allSettled([
          f.first.admit(A, admission()), f.second.admit(B, admission()),
        ])
        assert.equal(outcomes.filter(item => item.status === 'fulfilled').length, 1)
        const rejected = outcomes.find(item => item.status === 'rejected')
        assert.ok(rejected && rejected.status === 'rejected')
        assert.ok(error('capacity_exceeded')(rejected.reason))
        assert.equal(await repoB.transact(f.accountA, r => r.countOperations()), existing + 1)
      })

      await t.test('取消与迟到回执：not_sent、unknown转completed、缺usage后补齐', async () => {
        const f = await fixture()
        const before = admission()
        await f.first.admit(A, before)
        assert.equal((await f.second.cancel(A, before.operationId)).phase, 'not_sent')
        assert.equal((await f.first.cancel(A, before.operationId)).phase, 'not_sent')
        assert.equal((await repoA.transact(f.accountA, r => r.getBudget(f.pA.budgetId)))?.inputReserved, 0)
        const { input, handle } = await sent(f)
        assert.equal((await f.first.cancel(A, input.operationId)).cancelRequested, true)
        assert.equal((await f.second.recordEvidence(f.accountA, input.operationId, handle, { kind: 'unknown' })).phase, 'unknown')
        const completed = { kind: 'completed' as const, finishKind: 'stop' as const, outputDigest: DIGEST, usage: null }
        const late = await f.first.recordEvidence(f.accountA, input.operationId, handle, completed)
        assert.equal(late.phase, 'completed')
        assert.equal(late.unsettled, true)
        await assert.rejects(f.second.admit(A, admission()), error('request_unsettled'))
        const settled = await f.second.recordEvidence(f.accountA, input.operationId, handle, { ...completed, usage })
        assert.equal(settled.phase, 'completed')
        assert.equal(settled.unsettled, false)
        assert.deepEqual(settled.usage, usage)
        await assert.rejects(f.first.recordEvidence(f.accountA, input.operationId, handle, { kind: 'unknown' }), error('conflict'))
        const budget = await repoA.transact(f.accountA, r => r.getBudget(f.pA.budgetId))
        assert.equal(budget?.requests, 2)
        assert.equal(budget?.inputUsed, 12)
        assert.equal(budget?.outputUsed, 8)
        assert.equal(budget?.inputReserved, 0)
      })

      await t.test('policy只能递增同budget revision，不能重置已有预算', async () => {
        const f = await fixture(), input = admission()
        await f.first.admit(A, input)
        await f.first.cancel(A, input.operationId)
        await repoB.setPolicy(f.pA)
        await assert.rejects(repoA.setPolicy({ ...f.pA, revision: 1, maxRequests: 200 }), error('conflict'))
        await assert.rejects(repoB.setPolicy({ ...f.pA, revision: 2, budgetId: randomUUID() }), error('conflict'))
        await repoB.setPolicy({ ...f.pA, revision: 2, maxRequests: 2 })
        assert.equal((await repoA.transact(f.accountA, r => r.getPolicy()))?.revision, 2)
        assert.equal((await repoB.transact(f.accountA, r => r.getBudget(f.pA.budgetId)))?.requests, 1)
        await assert.rejects(repoA.setPolicy(f.pA), error('conflict'))
      })

      await t.test('adapter拒绝请求换绑、phase复活、handle替换和预算倒退', async () => {
        const f = await fixture(), { input, handle } = await sent(f)
        const row = (await repoA.transact(f.accountA, r => r.getOperation(input.operationId)))!
        async function rejectRow(changes: Partial<ModelOperationRow>) {
          await assert.rejects(repoB.transact(f.accountA, r => r.putOperation({ ...row, ...changes })), error('conflict'))
        }
        await rejectRow({ requestKey: randomUUID() })
        await rejectRow({ request: admission().request })
        await rejectRow({ requestDigest: 'b'.repeat(64) })
        await rejectRow({ budgetId: randomUUID() })
        await rejectRow({ policyRevision: row.policyRevision + 1 })
        await rejectRow({ inputReservation: row.inputReservation + 1 })
        await rejectRow({ createdAt: row.createdAt + 1 })
        await rejectRow({ phase: 'prepared' })
        await rejectRow({ handleHash: 'b'.repeat(64) })
        await f.second.recordEvidence(f.accountA, input.operationId, handle, { kind: 'completed', finishKind: 'stop', outputDigest: DIGEST, usage })
        const final = (await repoA.transact(f.accountA, r => r.getOperation(input.operationId)))!
        await assert.rejects(repoB.transact(f.accountA, r => r.putOperation({ ...final, unsettled: true })), error('conflict'))
        const budget = (await repoA.transact(f.accountA, r => r.getBudget(f.pA.budgetId)))!
        await assert.rejects(repoB.transact(f.accountA, r => r.putBudget({ ...budget, requests: budget.requests - 1 })), error('conflict'))
        await assert.rejects(repoB.transact(f.accountA, r => r.putBudget({ ...budget, inputUsed: 0 })), error('conflict'))
        await repoA.transact(f.accountA, r => r.putBudget({ ...budget, blocked: true }))
        await assert.rejects(repoB.transact(f.accountA, r => r.putBudget({ ...budget, blocked: false })), error('conflict'))
      })

      await t.test('事务抛错回滚；返回值不可克隆和逃逸records均不可提交或复用', async () => {
        const f = await fixture()
        const original = (await repoA.transact(f.accountA, r => r.getPolicy()))!
        await assert.rejects(repoA.transact(f.accountA, async r => {
          await r.putBudget({ accountId: f.accountA, budgetId: original.budgetId, requests: 1,
            inputUsed: 0, outputUsed: 0, inputReserved: 0, outputReserved: 0, blocked: false })
          throw new Error('private_sql_detail')
        }), error('backend_unavailable'))
        assert.equal(await repoB.transact(f.accountA, r => r.getBudget(original.budgetId)), null)
        await assert.rejects(repoA.transact(f.accountA, async r => {
          await r.putBudget({ accountId: f.accountA, budgetId: original.budgetId, requests: 1,
            inputUsed: 0, outputUsed: 0, inputReserved: 0, outputReserved: 0, blocked: false })
          return () => 'uncloneable'
        }), error('backend_unavailable'))
        assert.equal(await repoB.transact(f.accountA, r => r.getBudget(original.budgetId)), null)
        let escaped!: GatewayRecords
        await repoA.transactStream(f.accountA, async r => { escaped = r; return null })
        await assert.rejects(async () => escaped.getPolicy(), error('backend_unavailable'))
        const poisoned = f.service({ ...repoA, transact: async () => { throw new Error('private_sql_and_parameters') } })
        await assert.rejects(poisoned.read(A, randomUUID()), error('backend_unavailable'))
      })

      await t.test('事件序号、字节、终态锁定和回执与finish同事务回滚', async () => {
        const f = await fixture(), { input, handle } = await sent(f)
        const start: GatewayChunk = { type: 'block-start', index: 0, blockType: 'text' }
        const first = await repoA.transactStream(f.accountA, r => r.appendEvent(input.operationId, start))
        assert.equal(first.seq, 0)
        const delta = await repoB.transactStream(f.accountA, r => r.appendEvent(input.operationId,
          { type: 'text-delta', index: 0, text: 'ok' }))
        assert.equal(delta.seq, 1)
        const events = await repoA.transactStream(f.accountA, r => r.readEvents(input.operationId, -1, 10))
        assert.deepEqual(events.map(e => e.seq), [0, 1])
        assert.equal((await repoB.transactStream(f.accountA, r => r.readEvents(input.operationId, 0, 10))).length, 1)
        const state = await repoA.transactStream(f.accountA, r => r.getStream(input.operationId))
        assert.equal(state?.nextSeq, 2)
        assert.equal(state?.totalBytes, [first, delta].reduce((sum, e) => sum + Buffer.byteLength(JSON.stringify(e)) + 1, 0))
        await assert.rejects(repoB.transactStream(f.accountA, r => r.appendEvent(input.operationId,
          { type: 'text-delta', index: 0, text: 'x'.repeat(MODEL_FRAME_BYTES) })), error('conflict'))
        await assert.rejects(repoB.transactStream(f.accountA, r => r.appendEvent(input.operationId,
          { type: 'text-delta', index: 0, text: 'x', completionHandle: handle } as GatewayChunk)), error('backend_unavailable'))
        assert.equal((await repoA.transactStream(f.accountA, r => r.getStream(input.operationId)))?.nextSeq, 2)
        const receipt = { kind: 'completed' as const, finishKind: 'stop' as const, outputDigest: DIGEST, usage }
        const bound = (r: GatewayRecords) => f.service({ ...repoA,
          transact: async (_accountId, callback) => callback(r),
        })
        await assert.rejects(repoA.transactStream(f.accountA, async r => {
          await bound(r).recordEvidence(f.accountA, input.operationId, handle, receipt)
          await r.appendEvent(input.operationId, { type: 'finish', reason: { kind: 'stop' } })
          throw new Error('rollback_finish')
        }), error('backend_unavailable'))
        assert.equal((await f.first.read(A, input.operationId)).phase, 'submitting')
        assert.equal((await repoA.transactStream(f.accountA, r => r.getStream(input.operationId)))?.terminal, false)
        const finished = await repoB.transactStream(f.accountA, async r => {
          const view = await bound(r).recordEvidence(f.accountA, input.operationId, handle, receipt)
          const event = await r.appendEvent(input.operationId, { type: 'finish', reason: { kind: 'stop' } })
          return { view, event }
        })
        assert.equal(finished.view.phase, 'completed')
        assert.equal(finished.event.seq, 2)
        assert.equal((await repoA.transactStream(f.accountA, r => r.getStream(input.operationId)))?.terminal, true)
        await assert.rejects(repoB.transactStream(f.accountA, r => r.appendEvent(input.operationId,
          { type: 'text-delta', index: 0, text: 'late' })), error('conflict'))
        await assert.rejects(repoB.transactStream(f.accountA, r => r.appendEvent(input.operationId,
          { type: 'finish', reason: { kind: 'stop' } })), error('conflict'))
        assert.equal((await repoA.transactStream(f.accountA, r => r.readEvents(input.operationId, -1, 10))).length, 3)
      })

      await t.test('删除User级联清理本批五张表', async () => {
        const f = await fixture(), { input, handle } = await sent(f)
        await repoA.transactStream(f.accountA, r => r.appendEvent(input.operationId,
          { type: 'block-start', index: 0, blockType: 'text' }))
        await f.second.recordEvidence(f.accountA, input.operationId, handle, { kind: 'unknown' })
        await dbA.user.delete({ where: { id: f.accountA } })
        const counts = await dbB.$queryRaw<Array<{ policy: bigint; budget: bigint; operation: bigint; stream: bigint; event: bigint }>>`
          SELECT (SELECT count(*) FROM "DesktopModelPolicy" WHERE "accountId"=${f.accountA}) AS policy,
            (SELECT count(*) FROM "DesktopModelBudget" WHERE "accountId"=${f.accountA}) AS budget,
            (SELECT count(*) FROM "DesktopModelOperation" WHERE "accountId"=${f.accountA}) AS operation,
            (SELECT count(*) FROM "DesktopModelStream" WHERE "accountId"=${f.accountA}) AS stream,
            (SELECT count(*) FROM "DesktopModelEvent" WHERE "accountId"=${f.accountA}) AS event`
        assert.ok(Object.values(counts[0]).every(value => value === 0n))
        await assert.rejects(f.first.read(A, input.operationId), error('not_found'))
      })
    } finally {
      for (const client of clients) await client.$disconnect()
    }
  })
})
