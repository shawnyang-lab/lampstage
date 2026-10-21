import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { DesktopAuthError } from '../desktop-auth/contracts'
import {
  DesktopModelError, type DesktopModelService, type ModelBudgetRow, type ModelDependencies,
  type ModelOperationRow, type ModelOperationView, type ModelPolicy,
  type ModelRecords, type ModelUsage,
} from './contracts'
import { canonicalJson, parseAdmission, parseEvidence, parseOperationId, validatePolicy } from './validation'

const digest = (value: string) => createHash('sha256').update(value).digest('hex')
const checkAbort = (signal?: AbortSignal) => {
  if (signal?.aborted) throw new DesktopModelError('aborted')
}
const inputTotal = (usage: ModelUsage) => usage.inputTokens + (usage.cacheReadTokens ?? 0) + (usage.cacheWriteTokens ?? 0)
const view = (row: ModelOperationRow): ModelOperationView => ({
  operationId: row.operationId, phase: row.phase, unsettled: row.unsettled,
  cancelRequested: row.cancelRequestedAt !== null,
  usage: row.evidence?.kind === 'completed' && row.evidence.usage ? structuredClone(row.evidence.usage) : null,
  finishKind: row.evidence?.kind === 'completed' ? row.evidence.finishKind : null,
})

export function createDesktopModelService(deps: ModelDependencies): DesktopModelService {
  const maxOperations = deps.maxOperations ?? 10_000
  if (!Number.isSafeInteger(maxOperations) || maxOperations < 1 || maxOperations > 100_000) {
    throw new DesktopModelError('invalid_request')
  }
  const now = () => {
    const value = (deps.now ?? Date.now)()
    if (!Number.isSafeInteger(value) || value < 0) throw new DesktopModelError('backend_unavailable')
    return value
  }
  async function guarded<T>(operation: () => Promise<T>): Promise<T> {
    try { return await operation() } catch (error) {
      if (error instanceof DesktopModelError) throw error
      if (error instanceof DesktopAuthError) {
        if (error.code === 'aborted' || error.code === 'forbidden' || error.code === 'unauthenticated') {
          throw new DesktopModelError(error.code)
        }
      }
      // 不记录下层异常、请求正文或凭据。
      console.warn('[desktop-model] backend_unavailable')
      throw new DesktopModelError('backend_unavailable')
    }
  }
  async function account(accessToken: unknown, signal?: AbortSignal): Promise<string> {
    checkAbort(signal)
    const principal = await deps.auth.authenticate(accessToken, ['model.execute'], signal)
    checkAbort(signal)
    if (!principal.scopes.includes('model.execute')) throw new DesktopModelError('forbidden')
    if (!validAccountId(principal.accountId)) throw new DesktopModelError('backend_unavailable')
    return principal.accountId
  }
  async function currentPolicy(records: ModelRecords, accountId: string): Promise<ModelPolicy> {
    const policy = await records.getPolicy()
    if (!policy) throw new DesktopModelError('forbidden')
    try { validatePolicy(policy) } catch { throw new DesktopModelError('backend_unavailable') }
    if (policy.accountId !== accountId) throw new DesktopModelError('backend_unavailable')
    if (!policy.enabled || policy.expiresAt <= now()) throw new DesktopModelError('forbidden')
    return policy
  }
  async function existingRow(records: ModelRecords, operationId: string): Promise<ModelOperationRow> {
    const row = await records.getOperation(operationId)
    if (!row) throw new DesktopModelError('not_found')
    return row
  }
  async function existingBudget(records: ModelRecords, row: ModelOperationRow): Promise<ModelBudgetRow> {
    const budget = await records.getBudget(row.budgetId)
    if (!budget || budget.accountId !== row.accountId || budget.inputReserved < row.inputReservation
      || budget.outputReserved < row.outputReservation) throw new DesktopModelError('backend_unavailable')
    return budget
  }
  async function settle(records: ModelRecords, row: ModelOperationRow, usage: ModelUsage | null) {
    const budget = await existingBudget(records, row)
    budget.inputReserved -= row.inputReservation
    budget.outputReserved -= row.outputReservation
    if (usage) {
      budget.inputUsed += inputTotal(usage)
      budget.outputUsed += usage.outputTokens
      // 超出单次预留时保留事实并冻结预算，不能凭低估值继续提交。
      budget.blocked ||= inputTotal(usage) > row.inputReservation || usage.outputTokens > row.outputReservation
    }
    if (![budget.inputUsed, budget.outputUsed].every(Number.isSafeInteger)) throw new DesktopModelError('backend_unavailable')
    row.unsettled = false
    await records.putBudget(budget)
  }

  return {
    admit: (accessToken, input, signal) => guarded(async () => {
      // 在第一个 await 前复制并规范化，调用者后续变更不能改变绑定内容。
      const admission = parseAdmission(input)
      const requestDigest = digest(canonicalJson(admission.request))
      const accountId = await account(accessToken, signal)
      return deps.repository.transact(accountId, async records => {
        checkAbort(signal)
        const byId = await records.getOperation(admission.operationId)
        const byKey = await records.getByKey(admission.requestKey)
        if (byId || byKey) {
          const row = byId ?? byKey!
          if (!byId || !byKey || byId.operationId !== byKey.operationId
            || row.operationId !== admission.operationId || row.requestKey !== admission.requestKey
            || row.requestDigest !== requestDigest) throw new DesktopModelError('conflict')
          checkAbort(signal)
          return view(row)
        }
        const policy = await currentPolicy(records, accountId)
        if (admission.request.route !== policy.route) throw new DesktopModelError('forbidden')
        if (await records.findUnsettled()) throw new DesktopModelError('request_unsettled')
        if (await records.countOperations() >= maxOperations) throw new DesktopModelError('capacity_exceeded')
        const budget = await records.getBudget(policy.budgetId) ?? {
          accountId, budgetId: policy.budgetId, requests: 0, inputUsed: 0, outputUsed: 0,
          inputReserved: 0, outputReserved: 0, blocked: false,
        }
        if (budget.accountId !== accountId || budget.blocked || budget.requests >= policy.maxRequests
          || budget.inputUsed + budget.inputReserved + policy.inputReservation > policy.maxInputTokens
          || budget.outputUsed + budget.outputReserved + policy.outputReservation > policy.maxOutputTokens) {
          throw new DesktopModelError('quota_exceeded')
        }
        const timestamp = now()
        const row: ModelOperationRow = {
          accountId, operationId: admission.operationId, requestKey: admission.requestKey,
          requestDigest, request: admission.request, budgetId: policy.budgetId,
          policyRevision: policy.revision, inputReservation: policy.inputReservation,
          outputReservation: policy.outputReservation, phase: 'prepared', unsettled: true,
          createdAt: timestamp, updatedAt: timestamp, cancelRequestedAt: null, handleHash: null, evidence: null,
        }
        budget.requests += 1
        budget.inputReserved += policy.inputReservation
        budget.outputReserved += policy.outputReservation
        checkAbort(signal)
        await records.putBudget(budget)
        await records.putOperation(row)
        checkAbort(signal)
        return view(row)
      })
    }),
    read: (accessToken, input, signal) => guarded(async () => {
      const operationId = parseOperationId(input)
      const accountId = await account(accessToken, signal)
      return deps.repository.transact(accountId, async records => {
        const row = await existingRow(records, operationId)
        checkAbort(signal)
        return view(row)
      })
    }),
    cancel: (accessToken, input, signal) => guarded(async () => {
      const operationId = parseOperationId(input)
      const accountId = await account(accessToken, signal)
      return deps.repository.transact(accountId, async records => {
        const row = await existingRow(records, operationId)
        checkAbort(signal)
        if (row.phase === 'completed' || row.phase === 'not_sent') return view(row)
        row.cancelRequestedAt ??= now()
        row.updatedAt = now()
        if (row.phase === 'prepared') {
          await settle(records, row, null)
          row.phase = 'not_sent'
          row.evidence = { kind: 'not_sent' }
        }
        await records.putOperation(row)
        checkAbort(signal)
        return view(row)
      })
    }),
    beginDispatch: (accessToken, input, signal) => guarded(async () => {
      const operationId = parseOperationId(input)
      const accountId = await account(accessToken, signal)
      return deps.repository.transact(accountId, async records => {
        const row = await existingRow(records, operationId)
        checkAbort(signal)
        if (row.phase !== 'prepared') return { kind: 'existing', operation: view(row) }
        const policy = await currentPolicy(records, accountId)
        if (policy.revision !== row.policyRevision || policy.budgetId !== row.budgetId || policy.route !== row.request.route) {
          throw new DesktopModelError('policy_changed')
        }
        if (row.cancelRequestedAt !== null) throw new DesktopModelError('conflict')
        const completionHandle = randomBytes(32).toString('base64url')
        row.handleHash = digest(completionHandle)
        row.phase = 'submitting'
        row.updatedAt = now()
        await records.putOperation(row)
        checkAbort(signal)
        // 提交后不会重新检查 signal 并丢掉 handle；执行器负责确认未发送或排空实际发送。
        return { kind: 'send', operation: view(row), request: structuredClone(row.request), completionHandle }
      })
    }),
    recordEvidence: (accountId, input, completionHandle, inputEvidence) => guarded(async () => {
      const operationId = parseOperationId(input)
      const evidence = parseEvidence(inputEvidence)
      if (!validAccountId(accountId) || typeof completionHandle !== 'string'
        || completionHandle.length !== 43 || !/^[A-Za-z0-9_-]{43}$/.test(completionHandle)) throw new DesktopModelError('invalid_request')
      const handleHash = digest(completionHandle)
      return deps.repository.transact(accountId, async records => {
        const row = await existingRow(records, operationId)
        if (!row.handleHash || !timingSafeEqual(Buffer.from(row.handleHash, 'hex'), Buffer.from(handleHash, 'hex'))) {
          throw new DesktopModelError('forbidden')
        }
        const previous = row.evidence
        if (previous && canonicalJson(previous) === canonicalJson(evidence)) return view(row)
        // 终态只允许补齐同一输出的 usage；不能改变输出或将完成降为 unknown。
        const supplement = previous?.kind === 'completed' && previous.usage === null
          && evidence.kind === 'completed' && evidence.usage !== null
          && previous.finishKind === evidence.finishKind && previous.outputDigest === evidence.outputDigest
        if ((row.phase === 'completed' || row.phase === 'not_sent') && !supplement) throw new DesktopModelError('conflict')
        if (!row.unsettled || row.phase === 'prepared') throw new DesktopModelError('conflict')
        if (evidence.kind === 'not_sent') await settle(records, row, null)
        if (evidence.kind === 'completed' && evidence.usage) await settle(records, row, evidence.usage)
        row.phase = evidence.kind
        row.evidence = evidence
        row.updatedAt = now()
        await records.putOperation(row)
        return view(row)
      })
    }),
  }
}

function validAccountId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 160 && !/[\x00-\x1f\x7f]/.test(value)
}
