import {
  DesktopModelError,
  type ModelBudgetRow, type ModelMemoryRepository, type ModelOperationRow,
  type ModelPolicy, type ModelRecords,
} from './contracts'
import { canonicalJson, validatePolicy } from './validation'

type State = {
  policies: Map<string, ModelPolicy>
  budgets: Map<string, ModelBudgetRow>
  operations: Map<string, ModelOperationRow>
}
const copy = <T>(value: T): T => structuredClone(value)
const budgetKey = (accountId: string, budgetId: string): string => `${accountId.length}:${accountId}${budgetId}`
const operationKey = (accountId: string, operationId: string): string => `${accountId.length}:${accountId}${operationId}`
const invalid = (): never => { throw new DesktopModelError('invalid_request') }
const conflict = (): never => { throw new DesktopModelError('conflict') }

// 测试专用仓库：所有账户共享一条事务队列，提交时整体替换工作副本。
export function createMemoryModelRepository(): ModelMemoryRepository {
  let state: State = { policies: new Map(), budgets: new Map(), operations: new Map() }
  let tail: Promise<void> = Promise.resolve()

  function serial<T>(work: () => Promise<T>): Promise<T> {
    const result = tail.then(work)
    tail = result.then(() => undefined, () => undefined)
    return result
  }
  const snapshot = (): State => copy(state)

  return {
    transact<T>(accountId: string, operation: (records: ModelRecords) => Promise<T>): Promise<T> {
      return serial(async () => {
        if (typeof accountId !== 'string' || !accountId.length) invalid()
        const next = snapshot()
        let active = true
        const ensureActive = () => { if (!active) invalid() }
        const records: ModelRecords = {
          async getPolicy() { ensureActive(); return copy(next.policies.get(accountId) ?? null) },
          async getBudget(budgetId) { ensureActive(); return copy(next.budgets.get(budgetKey(accountId, budgetId)) ?? null) },
          async putBudget(row) {
            ensureActive()
            if (row.accountId !== accountId) invalid()
            next.budgets.set(budgetKey(accountId, row.budgetId), copy(row))
          },
          async getOperation(operationId) {
            ensureActive()
            return copy(next.operations.get(operationKey(accountId, operationId)) ?? null)
          },
          async getByKey(requestKey) {
            ensureActive()
            const row = [...next.operations.values()].find(item => item.accountId === accountId && item.requestKey === requestKey)
            return copy(row ?? null)
          },
          async findUnsettled() {
            ensureActive()
            const row = [...next.operations.values()].find(item => item.accountId === accountId && item.unsettled)
            return copy(row ?? null)
          },
          async countOperations() { ensureActive(); return next.operations.size },
          async putOperation(row) {
            ensureActive()
            if (row.accountId !== accountId) invalid()
            const key = operationKey(accountId, row.operationId)
            const prior = next.operations.get(key)
            if (prior && prior.requestKey !== row.requestKey) conflict()
            for (const item of next.operations.values()) {
              if (item.accountId === accountId && item.requestKey === row.requestKey && item.operationId !== row.operationId) conflict()
            }
            next.operations.set(key, copy(row))
          },
        }
        try {
          const result = await operation(records)
          const detachedResult = copy(result)
          state = next
          return detachedResult
        } finally {
          active = false
        }
      })
    },
    setPolicy(policy: ModelPolicy): Promise<void> {
      let candidate: ModelPolicy
      try {
        validatePolicy(policy)
        candidate = JSON.parse(canonicalJson(policy)) as ModelPolicy
      } catch (error) {
        return Promise.reject(error)
      }
      return serial(async () => {
        const next = snapshot()
        const previous = next.policies.get(candidate.accountId)
        if (previous) {
          if (previous.budgetId !== candidate.budgetId) conflict()
          if (candidate.revision < previous.revision) conflict()
          if (candidate.revision === previous.revision) {
            if (canonicalJson(candidate) !== canonicalJson(previous)) conflict()
            return
          }
        }
        next.policies.set(candidate.accountId, candidate)
        state = next
      })
    },
    inspect(accountId: string) {
      return serial(async () => ({
        policy: copy(state.policies.get(accountId) ?? null),
        budgets: copy([...state.budgets.values()].filter(row => row.accountId === accountId)),
        operations: copy([...state.operations.values()].filter(row => row.accountId === accountId)),
      }))
    },
  }
}
