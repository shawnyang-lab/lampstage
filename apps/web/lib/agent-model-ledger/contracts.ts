import type { ActorContext, LeaseToken, ModelReply, Plan } from "../agent/contracts";
import type { DeepSeekModel, SampleCode, Usage } from "../agent-model/contracts";
export type { ActorContext, LeaseToken, ModelReply, Plan, Usage };

export const MAX_REQUESTS = 1000;
export const MAX_TOKEN_LIMIT = 1_000_000_000_000;
export const MAX_AUTHORIZATION_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;
export type LedgerCode = "not_found" | "forbidden" | "invalid_authorization" | "idempotency_conflict"
  | "authorization_conflict" | "revision_conflict" | "plan_changed" | "run_closed" | "authorization_required"
  | "authorization_expired" | "authorization_revoked" | "scope_changed" | "lease_lost" | "invalid_attempt"
  | "attempt_conflict" | "invalid_turn" | "limit_exceeded" | "usage_unresolved" | "usage_overage"
  | "invalid_handle" | "invalid_evidence" | "receipt_conflict" | "attempt_not_prepared" | "request_aborted" | "repository_failure";
export class ModelLedgerError extends Error {
  constructor(readonly code: LedgerCode) { super(code); this.name = "ModelLedgerError"; }
}
export interface ModelScope { provider: "deepseek"; model: DeepSeekModel; policyVersion: string }
export interface AuthorizeInput extends ModelScope {
  runId: string;
  clientRequestId: string;
  expectedRunRevision: number;
  planDigest: string;
  maxRequests: number;
  maxInputTokens: number;
  maxOutputTokens: number;
  expiresAt: number;
}
export interface ModelAuthorization extends AuthorizeInput {
  id: string;
  userId: string;
  requestDigest: string;
  revision: number;
  revokedAt: number | null;
  createdAt: number;
}
export type AuthorizationValidity = "active" | "expired" | "revoked" | "plan_changed" | "run_closed";
export interface AuthorizationResult { authorization: ModelAuthorization; created: boolean; validity: AuthorizationValidity }
export interface PrepareInput extends ModelScope {
  turnId: string;
  authorizationId: string;
  authorizationRevision: number;
  requestDigest: string;
  requestVersion: string;
  reservedInputTokens: number;
  reservedOutputTokens: number;
}
/** 只冻结身份摘要；不保存Plan原始input或prompt。 */
export interface FrozenAction { actionKey: string; toolName: string; inputDigest: string }
export type AttemptState = "prepared" | "submitting" | "unknown" | "not_submitted" | "response_received" | "abandoned";
export type ReceiptCode = SampleCode | "connector_preflight_failed" | "connector_unknown" | "invalid_completion" | "usage_unavailable";
export type CompletionOutcome = { kind: "completion"; reply: ModelReply } | { kind: "failure"; code: ReceiptCode };
export type ModelEvidence = { requestDigest: string } & (
  { kind: "not_submitted"; source: "connector_preflight"; code: ReceiptCode }
  | { kind: "unknown"; code: ReceiptCode }
  | { kind: "response_received"; outcome: CompletionOutcome; usage: Usage | null; providerRequestId: string | null }
);
export interface DispatchHandle {
  version: 1;
  userId: string;
  runId: string;
  attemptId: string;
  turnId: string;
  authorizationId: string;
  requestDigest: string;
  identityDigest: string;
  submissionId: string;
  submissionWorkerId: string;
  submissionFence: number;
}
export interface ModelAttempt extends PrepareInput {
  id: string;
  requestNumber: number;
  runId: string;
  userId: string;
  planDigest: string;
  identityDigest: string;
  actions: FrozenAction[];
  state: AttemptState;
  revision: number;
  createdAt: number;
  submittedAt: number | null;
  submissionId: string | null;
  submissionWorkerId: string | null;
  submissionFence: number | null;
  accountedInputTokens: number;
  accountedOutputTokens: number;
  releasedInputTokens: number;
  releasedOutputTokens: number;
  overage: boolean;
  evidenceDigest: string | null;
  evidence: ModelEvidence | null;
}
export type DispatchDecision = { kind: "dispatch"; attempt: ModelAttempt; handle: DispatchHandle }
  | { kind: "existing"; attempt: ModelAttempt };
/** 汇总可能超过单个安全number，故用明确命名的精确十进制整数表示。 */
export interface LedgerAccounting {
  requestAttempts: number;
  inputTokensDecimal: string;
  outputTokensDecimal: string;
  unresolved: boolean;
  overage: boolean;
}
export interface LedgerSnapshot {
  authorization: ModelAuthorization | null;
  validity: AuthorizationValidity | null;
  accounting: LedgerAccounting;
  attempts: Array<Pick<ModelAttempt, "id" | "turnId" | "state" | "revision" | "requestDigest" | "overage">>;
}
export interface ModelLedger {
  authorize(actor: ActorContext, input: AuthorizeInput, signal?: AbortSignal): Promise<AuthorizationResult>;
  revoke(actor: ActorContext, runId: string, authorizationId: string, signal?: AbortSignal): Promise<ModelAuthorization>;
  prepareAttempt(token: LeaseToken, input: PrepareInput, signal?: AbortSignal): Promise<{ created: boolean; attempt: ModelAttempt }>;
  acquireDispatch(token: LeaseToken, attemptId: string, signal?: AbortSignal): Promise<DispatchDecision>;
  abandonPrepared(token: LeaseToken, attemptId: string, signal?: AbortSignal): Promise<ModelAttempt>;
  markUnknown(token: LeaseToken, attemptId: string, signal?: AbortSignal): Promise<ModelAttempt>;
  recordEvidence(actor: ActorContext, handle: DispatchHandle, evidence: ModelEvidence, signal?: AbortSignal): Promise<{ changed: boolean; attempt: ModelAttempt }>;
  readSnapshot(actor: ActorContext, runId: string): Promise<LedgerSnapshot>;
  readAttempt(actor: ActorContext, runId: string, attemptId: string): Promise<ModelAttempt>;
}
