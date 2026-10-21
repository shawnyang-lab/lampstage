import type { DesktopAuthService } from '../desktop-auth/contracts'

export const DESKTOP_MODEL_ROUTE = 'fixture-stream-v1' as const
export type ModelErrorCode = 'invalid_request' | 'unauthenticated' | 'forbidden' | 'not_found'
  | 'conflict' | 'policy_changed' | 'quota_exceeded' | 'request_unsettled'
  | 'capacity_exceeded' | 'backend_unavailable' | 'aborted'
export class DesktopModelError extends Error {
  constructor(readonly code: ModelErrorCode) { super(code); this.name = 'DesktopModelError' }
}

export type ModelBlock = { type: 'text' | 'reasoning'; text: string }
  | { type: 'tool-call'; id: string; name: string; arguments: string }
export interface ModelMessage {
  id: string
  role: 'system' | 'developer' | 'user' | 'assistant' | 'tool'
  content: ModelBlock[]
  toolCallId?: string
  isError?: boolean
}
export type ModelJson = null | boolean | number | string | ModelJson[] | { [key: string]: ModelJson }
export interface ModelRequest {
  version: 1
  route: typeof DESKTOP_MODEL_ROUTE
  sessionId: string
  boundaryId: string
  messages: ModelMessage[]
  system?: string
  tools?: { name: string; description: string; parameters: { [key: string]: ModelJson } }[]
}
export interface ModelAdmission { operationId: string; requestKey: string; request: ModelRequest }
export interface ModelUsage {
  inputTokens: number
  outputTokens: number
  cacheReadTokens?: number
  cacheWriteTokens?: number
  reasoningTokens?: number
  totalTokens?: number
}
export type ModelFinishKind = 'stop' | 'tool-calls' | 'max-tokens' | 'aborted' | 'error'
export type ModelEvidence =
  | { kind: 'completed'; finishKind: ModelFinishKind; outputDigest: string; usage: ModelUsage | null }
  | { kind: 'not_sent' }
  | { kind: 'unknown' }
export type ModelPhase = 'prepared' | 'submitting' | 'completed' | 'not_sent' | 'unknown'

// 只允许服务器预置；不是 HTTP 输入，也不含真实价格或外部服务地址。
export interface ModelPolicy {
  accountId: string
  budgetId: string
  revision: number
  enabled: boolean
  expiresAt: number
  route: typeof DESKTOP_MODEL_ROUTE
  maxRequests: number
  maxInputTokens: number
  maxOutputTokens: number
  inputReservation: number
  outputReservation: number
}
export interface ModelBudgetRow {
  accountId: string
  budgetId: string
  requests: number
  inputUsed: number
  outputUsed: number
  inputReserved: number
  outputReserved: number
  blocked: boolean
}
export interface ModelOperationRow {
  accountId: string
  operationId: string
  requestKey: string
  requestDigest: string
  request: ModelRequest
  budgetId: string
  policyRevision: number
  inputReservation: number
  outputReservation: number
  phase: ModelPhase
  unsettled: boolean
  createdAt: number
  updatedAt: number
  cancelRequestedAt: number | null
  handleHash: string | null
  evidence: ModelEvidence | null
}
// 安全查询不包含请求正文、账户、令牌、completionHandle 或其摘要。
export interface ModelOperationView {
  operationId: string
  phase: ModelPhase
  unsettled: boolean
  cancelRequested: boolean
  usage: ModelUsage | null
  finishKind: ModelFinishKind | null
}

// 生产适配器必须在事务内同时保证账户串行、key/op 唯一与全局容量检查原子性。
// 禁止在该事务中发起鉴权、provider 或文件 IO。
export interface ModelRecords {
  getPolicy(): Promise<ModelPolicy | null>
  getBudget(budgetId: string): Promise<ModelBudgetRow | null>
  putBudget(row: ModelBudgetRow): Promise<void>
  getOperation(operationId: string): Promise<ModelOperationRow | null>
  getByKey(requestKey: string): Promise<ModelOperationRow | null>
  findUnsettled(): Promise<ModelOperationRow | null>
  countOperations(): Promise<number>
  putOperation(row: ModelOperationRow): Promise<void>
}
export interface ModelRepository {
  transact<T>(accountId: string, operation: (records: ModelRecords) => Promise<T>): Promise<T>
}
export interface ModelMemoryRepository extends ModelRepository {
  // 仅测试装配使用；不能改 accountId/budgetId 或降低 revision，不能重置账本。
  setPolicy(policy: ModelPolicy): Promise<void>
  inspect(accountId: string): Promise<{ policy: ModelPolicy | null; budgets: ModelBudgetRow[]; operations: ModelOperationRow[] }>
}
export interface ModelDependencies {
  repository: ModelRepository
  auth: Pick<DesktopAuthService, 'authenticate'>
  now?: () => number
  maxOperations?: number
}
export type ModelDispatch = { kind: 'existing'; operation: ModelOperationView }
  | { kind: 'send'; operation: ModelOperationView; request: ModelRequest; completionHandle: string }
export interface DesktopModelService {
  admit(accessToken: unknown, input: unknown, signal?: AbortSignal): Promise<ModelOperationView>
  read(accessToken: unknown, operationId: unknown, signal?: AbortSignal): Promise<ModelOperationView>
  cancel(accessToken: unknown, operationId: unknown, signal?: AbortSignal): Promise<ModelOperationView>
  // 以下两个入口仅供服务器执行器使用，不能注册为公共 HTTP/RPC 方法。
  beginDispatch(accessToken: unknown, operationId: unknown, signal?: AbortSignal): Promise<ModelDispatch>
  recordEvidence(accountId: string, operationId: unknown, completionHandle: unknown, evidence: unknown): Promise<ModelOperationView>
}
