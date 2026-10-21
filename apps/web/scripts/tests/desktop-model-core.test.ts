import assert from 'node:assert/strict'
import test from 'node:test'
import { randomUUID } from 'node:crypto'
import type { DesktopAuthService, DesktopPrincipal } from '../../lib/desktop-auth/contracts'
import {
  DESKTOP_MODEL_ROUTE, DesktopModelError,
  type ModelAdmission, type ModelErrorCode, type ModelEvidence,
  type ModelPolicy, type ModelOperationView, type ModelRecords, type ModelRepository,
} from '../../lib/desktop-model/contracts'
import { createDesktopModelService } from '../../lib/desktop-model/service'
import { createMemoryModelRepository } from '../../lib/desktop-model/memory'
import { parseAdmission, parseEvidence, parseOperationId, canonicalJson } from '../../lib/desktop-model/validation'

const ACCESS_A = 'synthetic-access-a'
const ACCESS_B = 'synthetic-access-b'
const ACCOUNT_A = randomUUID()
const ACCOUNT_B = randomUUID()
const DIGEST_A = 'a'.repeat(64)
const DIGEST_B = 'b'.repeat(64)
const clockStart = 1_800_000_000_000

function error(code: ModelErrorCode) {
  return (caught: unknown) => {
    assert.ok(caught instanceof DesktopModelError)
    assert.equal(caught.code, code)
    assert.equal(caught.message, code)
    assert.equal('cause' in caught, false)
    return true
  }
}

function admission(text = 'hello'): ModelAdmission {
  return {
    operationId: randomUUID(), requestKey: randomUUID(),
    request: {
      version: 1, route: DESKTOP_MODEL_ROUTE,
      sessionId: randomUUID(), boundaryId: randomUUID(),
      messages: [{ id: randomUUID(), role: 'user', content: [{ type: 'text', text }] }],
    },
  }
}

function policy(accountId: string, budgetId = randomUUID(), revision = 1): ModelPolicy {
  return {
    accountId, budgetId, revision, enabled: true, expiresAt: clockStart + 60_000,
    route: DESKTOP_MODEL_ROUTE, maxRequests: 10,
    maxInputTokens: 1000, maxOutputTokens: 1000,
    inputReservation: 100, outputReservation: 100,
  }
}

function fixture(maxOperations?: number) {
  let now = clockStart
  const repository = createMemoryModelRepository()
  const calls: { token: unknown; scopes: readonly string[] | undefined }[] = []
  const revoked = new Set<string>()
  const authenticate: DesktopAuthService['authenticate'] = async (token, scopes) => {
    calls.push({ token, scopes })
    if (token !== ACCESS_A && token !== ACCESS_B || revoked.has(token)) throw new DesktopModelError('unauthenticated')
    assert.deepEqual(scopes, ['model.execute'])
    const accountId = token === ACCESS_A ? ACCOUNT_A : ACCOUNT_B
    const principal: DesktopPrincipal = {
      accountId, familyId: randomUUID(), generation: 1,
      scopes: ['model.execute'], expiresAt: now + 60_000,
    }
    return principal
  }
  const service = createDesktopModelService({ repository, auth: { authenticate }, now: () => now, maxOperations })
  return {
    repository, service, calls, revoked,
    get now() { return now },
    advance(ms: number) { now += ms },
    async setA(changes: Partial<ModelPolicy> = {}, previous?: ModelPolicy) {
      const value = { ...(previous ?? policy(ACCOUNT_A)), ...changes }
      await repository.setPolicy(value)
      return value
    },
    async setB(changes: Partial<ModelPolicy> = {}) {
      const value = { ...policy(ACCOUNT_B), ...changes }
      await repository.setPolicy(value)
      return value
    },
  }
}

function assertSafe(view: ModelOperationView, input?: ModelAdmission) {
  assert.deepEqual(Object.keys(view).sort(), [
    'operationId', 'phase', 'unsettled', 'cancelRequested', 'usage', 'finishKind',
  ].sort())
  const serialized = JSON.stringify(view)
  for (const forbidden of ['accountId', 'budgetId', 'requestKey', 'requestDigest', 'handleHash', 'completionHandle', 'messages']) {
    assert.equal(serialized.includes(forbidden), false, forbidden)
  }
  if (input) assert.equal(serialized.includes(input.request.messages[0].content[0].type === 'text'
    ? input.request.messages[0].content[0].text : ''), false)
}

async function send(f: ReturnType<typeof fixture>, input = admission()) {
  await f.service.admit(ACCESS_A, input)
  const dispatch = await f.service.beginDispatch(ACCESS_A, input.operationId)
  assert.equal(dispatch.kind, 'send')
  if (dispatch.kind !== 'send') throw new Error('expected first send right')
  assertSafe(dispatch.operation, input)
  assert.equal(dispatch.request.messages[0].id, input.request.messages[0].id)
  assert.ok(dispatch.completionHandle.length > 0)
  return { input, handle: dispatch.completionHandle }
}

test('身份每次校验 model.execute，缺 policy 与跨账户读取被拒绝', async () => {
  const f = fixture()
  const input = admission('identity-bound-prompt')
  await assert.rejects(f.service.admit(ACCESS_A, input), error('forbidden'))
  await f.setA()
  await assert.rejects(f.service.admit('synthetic-unknown', input), error('unauthenticated'))
  const prepared = await f.service.admit(ACCESS_A, input)
  assertSafe(prepared, input)
  await assert.rejects(f.service.read(ACCESS_B, input.operationId), error('not_found'))
  await assert.rejects(f.service.cancel(ACCESS_B, input.operationId), error('not_found'))
  await assert.rejects(f.service.beginDispatch(ACCESS_B, input.operationId), error('not_found'))
  await f.service.read(ACCESS_A, input.operationId)
  await f.service.cancel(ACCESS_A, input.operationId)
  f.revoked.add(ACCESS_A)
  await assert.rejects(f.service.read(ACCESS_A, input.operationId), error('unauthenticated'))
  assert.ok(f.calls.length >= 8)
  assert.ok(f.calls.every(call => JSON.stringify(call.scopes) === '["model.execute"]'))
})

test('并发 admit 相同绑定仅占一次请求；两个 UUID 和请求 digest 均绑定不可替换', async () => {
  const f = fixture()
  await f.setA()
  const input = admission('first-prompt')
  const results = await Promise.all(Array.from({ length: 12 }, () => f.service.admit(ACCESS_A, input)))
  assert.ok(results.every(result => result.operationId === input.operationId && result.phase === 'prepared'))
  const snapshot = await f.repository.inspect(ACCOUNT_A)
  assert.equal(snapshot.operations.length, 1)
  assert.equal(snapshot.budgets[0].requests, 1)
  assert.equal(snapshot.budgets[0].inputReserved, 100)
  assert.equal(snapshot.budgets[0].outputReserved, 100)
  await assert.rejects(f.service.admit(ACCESS_A, { ...input, requestKey: randomUUID() }), error('conflict'))
  await assert.rejects(f.service.admit(ACCESS_A, { ...input, operationId: randomUUID() }), error('conflict'))
  await assert.rejects(f.service.admit(ACCESS_A, {
    ...input, request: { ...input.request, messages: [{ ...input.request.messages[0], content: [{ type: 'text', text: 'changed-prompt' }] }] },
  }), error('conflict'))
  assert.deepEqual(await f.service.admit(ACCESS_A, input), results[0])
})

test('同一双 UUID 在不同账户独立入账；非 UUID、多余字段和超限正文拒绝', async () => {
  const f = fixture()
  await f.setA()
  await f.setB()
  const input = admission('account-isolation')
  assert.equal((await f.service.admit(ACCESS_A, input)).phase, 'prepared')
  assert.equal((await f.service.admit(ACCESS_B, input)).phase, 'prepared')
  assert.equal((await f.repository.inspect(ACCOUNT_A)).budgets[0].requests, 1)
  assert.equal((await f.repository.inspect(ACCOUNT_B)).budgets[0].requests, 1)
  for (const invalid of [
    { ...admission(), operationId: 'not-a-uuid' },
    { ...admission(), requestKey: 'not-a-uuid' },
    { ...admission(), accountId: ACCOUNT_A },
    { ...admission(), request: { ...admission().request, upstreamUrl: 'https://example.invalid' } },
    admission('x'.repeat(128 * 1024 + 1)),
  ]) await assert.rejects(f.service.admit(ACCESS_A, invalid), error('invalid_request'))
})

test('并发 dispatch 仅一次取得私有 handle，重复调用只能读 existing', async () => {
  const f = fixture()
  await f.setA()
  const input = admission('dispatch-once')
  await f.service.admit(ACCESS_A, input)
  const attempts = await Promise.all(Array.from({ length: 12 }, () => f.service.beginDispatch(ACCESS_A, input.operationId)))
  const sends = attempts.filter(result => result.kind === 'send')
  assert.equal(sends.length, 1)
  assert.equal(attempts.filter(result => result.kind === 'existing').length, 11)
  assert.ok(attempts.filter(result => result.kind === 'existing').every(result => !('completionHandle' in result)))
  const snapshot = await f.repository.inspect(ACCOUNT_A)
  assert.equal(snapshot.operations[0].phase, 'submitting')
  assert.equal(snapshot.operations[0].handleHash?.length, 64)
  if (sends[0].kind === 'send') assert.notEqual(snapshot.operations[0].handleHash, sends[0].completionHandle)
})

test('取消发送前释放预留但不退次数；发送后只标记取消并保留占用', async () => {
  const f = fixture()
  await f.setA({ maxRequests: 2 })
  const before = admission('before-cancel')
  await f.service.admit(ACCESS_A, before)
  const cancelled = await f.service.cancel(ACCESS_A, before.operationId)
  assert.equal(cancelled.phase, 'not_sent')
  assert.equal((await f.repository.inspect(ACCOUNT_A)).budgets[0].requests, 1)
  assert.equal((await f.repository.inspect(ACCOUNT_A)).budgets[0].inputReserved, 0)
  const after = await send(f, admission('after-dispatch-cancel'))
  const late = await f.service.cancel(ACCESS_A, after.input.operationId)
  assert.equal(late.phase, 'submitting')
  assert.equal(late.cancelRequested, true)
  await assert.rejects(f.service.admit(ACCESS_A, admission('blocked-after-cancel')), error('request_unsettled'))
  const state = await f.repository.inspect(ACCOUNT_A)
  assert.equal(state.budgets[0].requests, 2)
  assert.equal(state.budgets[0].inputReserved, 100)
})

test('unknown 保留占用，原 handle 的迟到事实结算；终态冲突与错误 handle 拒绝', async () => {
  const f = fixture()
  await f.setA()
  const { input, handle } = await send(f, admission('late-evidence'))
  await assert.rejects(f.service.recordEvidence(ACCOUNT_B, input.operationId, handle, { kind: 'unknown' }), error('not_found'))
  await assert.rejects(f.service.recordEvidence(ACCOUNT_A, input.operationId, 'wrong-handle', { kind: 'unknown' }), error('invalid_request'))
  await assert.rejects(f.service.recordEvidence(ACCOUNT_A, input.operationId, 'X'.repeat(43), { kind: 'unknown' }), error('forbidden'))
  const unknown = await f.service.recordEvidence(ACCOUNT_A, input.operationId, handle, { kind: 'unknown' })
  assert.equal(unknown.phase, 'unknown')
  assert.equal(unknown.unsettled, true)
  assert.equal((await f.service.beginDispatch(ACCESS_A, input.operationId)).kind, 'existing')
  await assert.rejects(f.service.admit(ACCESS_A, admission('blocked-by-unknown')), error('request_unsettled'))
  const evidence: ModelEvidence = { kind: 'completed', finishKind: 'stop', outputDigest: DIGEST_A,
    usage: { inputTokens: 4, cacheReadTokens: 3, cacheWriteTokens: 2, outputTokens: 5, totalTokens: 14 } }
  const completed = await f.service.recordEvidence(ACCOUNT_A, input.operationId, handle, evidence)
  assert.equal(completed.phase, 'completed')
  assert.equal(completed.unsettled, false)
  assert.deepEqual(await f.service.recordEvidence(ACCOUNT_A, input.operationId, handle, evidence), completed)
  await assert.rejects(f.service.recordEvidence(ACCOUNT_A, input.operationId, handle, { kind: 'not_sent' }), error('conflict'))
  await assert.rejects(f.service.recordEvidence(ACCOUNT_A, input.operationId, handle,
    { ...evidence, outputDigest: DIGEST_B }), error('conflict'))
  const budget = (await f.repository.inspect(ACCOUNT_A)).budgets[0]
  assert.equal(budget.inputUsed, 9)
  assert.equal(budget.outputUsed, 5)
  assert.equal(budget.inputReserved, 0)
  assert.equal(budget.outputReserved, 0)
})

test('缺 usage 的 completed 保留占用，同内容补 usage 后才结算', async () => {
  const f = fixture()
  await f.setA()
  const { input, handle } = await send(f, admission('missing-usage'))
  const bare: ModelEvidence = { kind: 'completed', finishKind: 'tool-calls', outputDigest: DIGEST_A, usage: null }
  const first = await f.service.recordEvidence(ACCOUNT_A, input.operationId, handle, bare)
  assert.equal(first.phase, 'completed')
  assert.equal(first.unsettled, true)
  await assert.rejects(f.service.admit(ACCESS_A, admission('blocked-by-missing-usage')), error('request_unsettled'))
  const complete: ModelEvidence = { ...bare, usage: { inputTokens: 7, outputTokens: 11, reasoningTokens: 3 } }
  const settled = await f.service.recordEvidence(ACCOUNT_A, input.operationId, handle, complete)
  assert.equal(settled.unsettled, false)
  assert.deepEqual(settled.usage, complete.usage)
  await assert.rejects(f.service.recordEvidence(ACCOUNT_A, input.operationId, handle,
    { kind: 'completed', finishKind: 'stop', outputDigest: DIGEST_A, usage: complete.usage }), error('conflict'))
  assert.equal((await f.repository.inspect(ACCOUNT_A)).budgets[0].inputUsed, 7)
})

test('unknown 后可追加确认未发送，返还预留但保留请求次数', async () => {
  const f = fixture()
  await f.setA({ maxRequests: 1 })
  const { input, handle } = await send(f, admission('late-not-sent'))
  await f.service.recordEvidence(ACCOUNT_A, input.operationId, handle, { kind: 'unknown' })
  const notSent = await f.service.recordEvidence(ACCOUNT_A, input.operationId, handle, { kind: 'not_sent' })
  assert.equal(notSent.phase, 'not_sent')
  assert.equal(notSent.unsettled, false)
  assert.deepEqual(await f.service.recordEvidence(ACCOUNT_A, input.operationId, handle, { kind: 'not_sent' }), notSent)
  const budget = (await f.repository.inspect(ACCOUNT_A)).budgets[0]
  assert.equal(budget.requests, 1)
  assert.equal(budget.inputReserved, 0)
  assert.equal(budget.outputReserved, 0)
  await assert.rejects(f.service.recordEvidence(ACCOUNT_A, input.operationId, handle,
    { kind: 'completed', finishKind: 'stop', outputDigest: DIGEST_A, usage: null }), error('conflict'))
  await assert.rejects(f.service.admit(ACCESS_A, admission('request-count-permanent')), error('quota_exceeded'))
})

test('policy 过期、禁用、revision 阻止首次发送；budgetId 不可更换，已有查询仍可用', async () => {
  for (const [change, expected] of [
    [(p: ModelPolicy) => ({ ...p, revision: p.revision + 1 }), 'policy_changed'],
    [(p: ModelPolicy) => ({ ...p, revision: p.revision + 1, enabled: false }), 'forbidden'],
    [(p: ModelPolicy) => ({ ...p, revision: p.revision + 1, expiresAt: clockStart }), 'forbidden'],
  ] as const) {
    const f = fixture()
    const original = await f.setA()
    const input = admission('policy-change')
    await f.service.admit(ACCESS_A, input)
    const changed = change(original)
    await f.repository.setPolicy(changed)
    await assert.rejects(f.service.beginDispatch(ACCESS_A, input.operationId), error(expected))
    assert.equal((await f.service.read(ACCESS_A, input.operationId)).phase, 'prepared')
    assert.equal((await f.service.cancel(ACCESS_A, input.operationId)).phase, 'not_sent')
  }
  const f = fixture()
  await f.setA({ expiresAt: clockStart })
  await assert.rejects(f.service.admit(ACCESS_A, admission('expired')), error('forbidden'))
  const original = await f.repository.inspect(ACCOUNT_A)
  assert.ok(original.policy)
  await assert.rejects(f.repository.setPolicy({ ...original.policy, revision: original.policy.revision + 1,
    budgetId: randomUUID() }), error('conflict'))
})

test('实际 overage 如实入账并挡住后续请求；用量必须满足安全整数与合计约束', async () => {
  const f = fixture()
  await f.setA({ maxInputTokens: 110, maxOutputTokens: 110, maxRequests: 3 })
  const { input, handle } = await send(f, admission('overage'))
  for (const usage of [
    { inputTokens: -1, outputTokens: 1 },
    { inputTokens: 1.5, outputTokens: 1 },
    { inputTokens: 1_000_000_001, outputTokens: 1 },
    { inputTokens: 1, outputTokens: 1, reasoningTokens: 2 },
    { inputTokens: 1, cacheReadTokens: 2, outputTokens: 1, totalTokens: 3 },
  ]) await assert.rejects(f.service.recordEvidence(ACCOUNT_A, input.operationId, handle,
    { kind: 'completed', finishKind: 'stop', outputDigest: DIGEST_A, usage }), error('invalid_request'))
  await f.service.recordEvidence(ACCOUNT_A, input.operationId, handle,
    { kind: 'completed', finishKind: 'stop', outputDigest: DIGEST_A,
      usage: { inputTokens: 120, outputTokens: 115, cacheReadTokens: 10, cacheWriteTokens: 5, totalTokens: 250 } })
  const budget = (await f.repository.inspect(ACCOUNT_A)).budgets[0]
  assert.equal(budget.inputUsed, 135)
  assert.equal(budget.outputUsed, 115)
  assert.equal(budget.requests, 1)
  await assert.rejects(f.service.admit(ACCESS_A, admission('past-budget')), error('quota_exceeded'))
})

test('容量上限失败不写新操作，事务异常回滚全部账本写入', async () => {
  const f = fixture(1)
  await f.setA()
  const first = admission('capacity-first')
  await f.service.admit(ACCESS_A, first)
  await f.service.cancel(ACCESS_A, first.operationId)
  await assert.rejects(f.service.admit(ACCESS_A, admission('capacity-second')), error('capacity_exceeded'))
  const before = await f.repository.inspect(ACCOUNT_A)
  assert.equal(before.operations.length, 1)
  assert.equal(before.budgets[0].requests, 1)
  await assert.rejects(f.repository.transact(ACCOUNT_A, async records => {
    const budget = await records.getBudget(before.budgets[0].budgetId)
    assert.ok(budget)
    await records.putBudget({ ...budget, requests: 99 })
    await records.putOperation({ ...before.operations[0], operationId: randomUUID(), requestKey: randomUUID() })
    throw new Error('deliberate-rollback')
  }), /deliberate-rollback/)
  assert.deepEqual(await f.repository.inspect(ACCOUNT_A), before)
})

test('access 撤销与 policy 禁用后，原私有 handle 仍能结算迟到事实', async () => {
  const f = fixture()
  const original = await f.setA()
  const { input, handle } = await send(f, admission('late-after-revoke'))
  f.revoked.add(ACCESS_A)
  await f.repository.setPolicy({ ...original, revision: original.revision + 1, enabled: false })
  await assert.rejects(f.service.read(ACCESS_A, input.operationId), error('unauthenticated'))
  const settled = await f.service.recordEvidence(ACCOUNT_A, input.operationId, handle,
    { kind: 'completed', finishKind: 'stop', outputDigest: DIGEST_A,
      usage: { inputTokens: 1, outputTokens: 2 } })
  assert.equal(settled.phase, 'completed')
  assert.equal(settled.unsettled, false)
  assert.equal((await f.repository.inspect(ACCOUNT_A)).budgets[0].outputUsed, 2)
})

test('提交成功却丢响应时，同 op 的 admit 与 dispatch 重试不得重领发送权', async () => {
  const f = fixture()
  await f.setA()
  const input = admission('commit-lost-response')
  const trustedAuth: DesktopAuthService['authenticate'] = async (_token, scopes) => {
    assert.deepEqual(scopes, ['model.execute'])
    return { accountId: ACCOUNT_A, familyId: randomUUID(), generation: 1,
      scopes: ['model.execute'], expiresAt: f.now + 60_000 }
  }
  function failingOnce(): ModelRepository {
    let loseResponse = true
    return { transact: async (accountId, operation) => {
      const result = await f.repository.transact(accountId, operation)
      if (loseResponse) {
        loseResponse = false
        throw new Error('synthetic-response-loss')
      }
      return result
    } }
  }
  const lostAdmit = createDesktopModelService({ repository: failingOnce(), auth: { authenticate: trustedAuth }, now: () => f.now })
  await assert.rejects(lostAdmit.admit(ACCESS_A, input), error('backend_unavailable'))
  assert.equal((await f.repository.inspect(ACCOUNT_A)).budgets[0].requests, 1)
  assert.equal((await lostAdmit.admit(ACCESS_A, input)).phase, 'prepared')
  const lostDispatch = createDesktopModelService({ repository: failingOnce(), auth: { authenticate: trustedAuth }, now: () => f.now })
  await assert.rejects(lostDispatch.beginDispatch(ACCESS_A, input.operationId), error('backend_unavailable'))
  const retry = await lostDispatch.beginDispatch(ACCESS_A, input.operationId)
  assert.equal(retry.kind, 'existing')
  assert.equal('completionHandle' in retry, false)
  assert.equal((await f.repository.inspect(ACCOUNT_A)).operations[0].phase, 'submitting')
})

test('预先取消和等待身份时取消均不写账本', async () => {
  const f = fixture()
  await f.setA()
  const pre = new AbortController()
  pre.abort()
  const beforeCalls = f.calls.length
  await assert.rejects(f.service.admit(ACCESS_A, admission('preabort'), pre.signal), error('aborted'))
  assert.equal(f.calls.length, beforeCalls)
  let entered!: () => void
  const started = new Promise<void>(resolve => { entered = resolve })
  let release!: () => void
  const hold = new Promise<void>(resolve => { release = resolve })
  const delayed = createDesktopModelService({ repository: f.repository, now: () => f.now,
    auth: { authenticate: async (_token, scopes) => {
      assert.deepEqual(scopes, ['model.execute'])
      entered()
      await hold
      return { accountId: ACCOUNT_A, familyId: randomUUID(), generation: 1,
        scopes: ['model.execute'], expiresAt: f.now + 60_000 }
    } },
  })
  const during = new AbortController()
  const pending = delayed.admit(ACCESS_A, admission('abort-while-auth'), during.signal)
  await started
  during.abort()
  release()
  await assert.rejects(pending, error('aborted'))
  assert.equal((await f.repository.inspect(ACCOUNT_A)).operations.length, 0)
})

test('请求规范 digest 忽略字段次序，等待身份时调用方突变不能改已复制正文', async () => {
  const f = fixture()
  await f.setA()
  let entered!: () => void
  const started = new Promise<void>(resolve => { entered = resolve })
  let release!: () => void
  const hold = new Promise<void>(resolve => { release = resolve })
  const delayed = createDesktopModelService({ repository: f.repository, now: () => f.now,
    auth: { authenticate: async (_token, scopes) => {
      assert.deepEqual(scopes, ['model.execute'])
      entered()
      await hold
      return { accountId: ACCOUNT_A, familyId: randomUUID(), generation: 1,
        scopes: ['model.execute'], expiresAt: f.now + 60_000 }
    } },
  })
  const input = admission('original-prompt-marker')
  const originalMessage = structuredClone(input.request.messages[0])
  const pending = delayed.admit(ACCESS_A, input)
  await started
  input.request.messages[0].content[0] = { type: 'text', text: 'mutated-prompt-marker' }
  release()
  await pending
  const stored = (await f.repository.inspect(ACCOUNT_A)).operations[0]
  assert.deepEqual(stored.request.messages[0], originalMessage)
  const reordered = {
    request: { messages: [originalMessage], boundaryId: input.request.boundaryId,
      sessionId: input.request.sessionId, route: DESKTOP_MODEL_ROUTE, version: 1 },
    requestKey: input.requestKey, operationId: input.operationId,
  }
  assert.equal((await f.service.admit(ACCESS_A, reordered)).operationId, input.operationId)
})

test('事务回调结束后保存的 records 不可再写入账本', async () => {
  const f = fixture()
  await f.setA()
  let escaped!: ModelRecords
  await f.repository.transact(ACCOUNT_A, async records => { escaped = records })
  const before = await f.repository.inspect(ACCOUNT_A)
  await assert.rejects(escaped.putBudget({ accountId: ACCOUNT_A, budgetId: before.policy!.budgetId,
    requests: 77, inputUsed: 0, outputUsed: 0, inputReserved: 0, outputReserved: 0, blocked: false }))
  assert.deepEqual(await f.repository.inspect(ACCOUNT_A), before)
})

test('仓库原始异常只映射固定错误且不泄漏正文或存储细节', async () => {
  const warnings: unknown[][] = []
  const originalWarn = console.warn
  console.warn = (...args: unknown[]) => { warnings.push(args) }
  try {
    const service = createDesktopModelService({
      repository: { transact: async () => { throw new Error('synthetic-private-storage-marker') } },
      auth: { authenticate: async (_token, scopes) => {
        assert.deepEqual(scopes, ['model.execute'])
        return { accountId: ACCOUNT_A, familyId: randomUUID(), generation: 1,
          scopes: ['model.execute'], expiresAt: clockStart + 60_000 }
      } }, now: () => clockStart,
    })
    await assert.rejects(service.admit(ACCESS_A, admission('synthetic-private-prompt-marker')),
      error('backend_unavailable'))
    const serialized = JSON.stringify(warnings)
    assert.equal(serialized.includes('synthetic-private-storage-marker'), false)
    assert.equal(serialized.includes('synthetic-private-prompt-marker'), false)
    assert.deepEqual(warnings, [['[desktop-model] backend_unavailable']])
  } finally { console.warn = originalWarn }
})

test('UUID、摘要、私有 handle 的末尾换行不能通过边界校验', async () => {
  assert.throws(() => parseOperationId(`${randomUUID()}\n`), error('invalid_request'))
  assert.throws(() => parseEvidence({ kind: 'completed', finishKind: 'stop', outputDigest: `${DIGEST_A}\n`, usage: null }), error('invalid_request'))
  const f = fixture()
  await f.setA()
  const { input, handle } = await send(f)
  await assert.rejects(f.service.recordEvidence(ACCOUNT_A, input.operationId, `${handle}\n`, { kind: 'unknown' }), error('invalid_request'))
})

test('模型工具与 reasoning 原样复制，非法角色和有副作用对象被拒绝', () => {
  const input = admission()
  const callId = 'synthetic-tool-call'
  input.request.messages.push({ id: randomUUID(), role: 'assistant', content: [
    { type: 'reasoning', text: '合成思考' },
    { type: 'tool-call', id: callId, name: 'demo_tool', arguments: '{"value":"原始字符串"}' },
  ] }, { id: randomUUID(), role: 'tool', toolCallId: callId, isError: false, content: [{ type: 'text', text: '合成结果' }] })
  input.request.tools = [{ name: 'demo_tool', description: '离线工具', parameters: { type: 'object', properties: { value: { type: 'string' } } } }]
  assert.deepEqual(structuredClone(parseAdmission(input)), input)
  let invoked = false
  const accessor = { ...input, get request() { invoked = true; return input.request } }
  assert.throws(() => parseAdmission(accessor), error('invalid_request'))
  assert.equal(invoked, false)
  const badRole = structuredClone(input)
  badRole.request.messages[1].role = 'user'
  assert.throws(() => parseAdmission(badRole), error('invalid_request'))
  assert.throws(() => canonicalJson({ value: Number.NaN }), error('invalid_request'))
  const cycle: Record<string, unknown> = {}; cycle.self = cycle
  assert.throws(() => canonicalJson(cycle), error('invalid_request'))
  assert.throws(() => canonicalJson(JSON.parse('{"__proto__":{}}')), error('invalid_request'))
})

test('根对象和嵌套 Proxy 在任何 trap 执行之前拒绝', () => {
  let traps = 0
  const handler = { getPrototypeOf() { traps++; return Object.prototype }, ownKeys() { traps++; return [] } }
  const root = new Proxy(admission(), handler)
  assert.throws(() => parseAdmission(root), error('invalid_request'))
  assert.equal(traps, 0)
  const nested = admission()
  nested.request.messages = new Proxy(nested.request.messages, { get(target, property, receiver) {
    traps++; return Reflect.get(target, property, receiver)
  } })
  assert.throws(() => parseAdmission(nested), error('invalid_request'))
  assert.equal(traps, 0)
})

test('JSON 按转义后的实际 UTF8 字节设限，同时保留正常 Unicode', () => {
  const normal = { a: '中文😀\ud800\n\t\\"' }
  assert.equal(canonicalJson(normal), JSON.stringify(normal))
  assert.throws(() => parseAdmission(admission('\u0000'.repeat(44_000))), error('invalid_request'))
  assert.throws(() => parseAdmission(admission('中'.repeat(44_000))), error('invalid_request'))
  assert.throws(() => canonicalJson({ ['x'.repeat(131_073)]: 1 }), error('invalid_request'))
  let nested: unknown = 'leaf'
  for (let i = 0; i < 14; i++) nested = { nested }
  assert.throws(() => canonicalJson(nested), error('invalid_request'))
})

test('事务返回值不可复制时回滚；排队 policy 使用调用时快照且不重置预算', async () => {
  const f = fixture()
  const initial = await f.setA()
  await f.service.admit(ACCESS_A, admission())
  const before = await f.repository.inspect(ACCOUNT_A)
  await assert.rejects(f.repository.transact(ACCOUNT_A, async records => {
    const budget = await records.getBudget(initial.budgetId)
    await records.putBudget({ ...budget!, requests: 99 })
    return () => 'cannot-clone'
  }))
  assert.deepEqual(await f.repository.inspect(ACCOUNT_A), before)
  const update = { ...initial, revision: 2 }
  const pending = f.repository.setPolicy(update)
  update.budgetId = 'mutated-after-call'
  update.maxRequests = 999
  await pending
  const after = await f.repository.inspect(ACCOUNT_A)
  assert.equal(after.policy!.budgetId, initial.budgetId)
  assert.equal(after.policy!.maxRequests, initial.maxRequests)
  assert.deepEqual(after.budgets, before.budgets)
  await assert.rejects(f.repository.setPolicy(initial), error('conflict'))
})
