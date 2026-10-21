import type { ActorContext, AgentRun } from "../agent/contracts";
import type { DeepSeekModel } from "../agent-model/contracts";
import type { AuthorizationValidity, ModelLedger } from "../agent-model-ledger/contracts";

export type AccessCode = "invalid_configuration" | "unauthorized" | "forbidden" | "invalid_origin"
  | "not_found" | "invalid_query" | "invalid_idempotency_key" | "invalid_authorization" | "policy_changed"
  | "idempotency_conflict" | "authorization_conflict" | "revision_conflict" | "plan_changed" | "run_closed"
  | "json_required" | "invalid_json" | "body_too_large" | "request_aborted" | "request_timeout" | "service_unavailable";

/** 错误只携带固定代码；不接受原始异常、请求文本或cause。 */
export class ModelAccessError extends Error {
  constructor(readonly code: AccessCode) { super(code); this.name = "ModelAccessError"; }
}

export interface ModelAccessPolicy {
  provider: "deepseek";
  model: DeepSeekModel;
  policyVersion: string;
  maxRequests: number;
  maxInputTokens: number;
  maxOutputTokens: number;
  maxLifetimeMs: number;
}
export interface AuthorizationConfirmation {
  expectedRunRevision: number;
  planDigest: string;
  policyVersion: string;
  maxRequests: number;
  maxInputTokens: number;
  maxOutputTokens: number;
  expiresAt: number;
}
export interface PublicModelLimits { maxRequests: number; maxInputTokens: number; maxOutputTokens: number }
export interface PublicModelPolicy {
  provider: "deepseek";
  model: DeepSeekModel;
  policyVersion: string;
  limits: PublicModelLimits;
  maxLifetimeMs: number;
  units: { requestAttempts: "requests"; inputTokens: "tokens"; outputTokens: "tokens" };
  monetaryBudget: "not_configured";
}
export interface PublicModelAuthorization {
  id: string;
  runId: string;
  provider: "deepseek";
  model: DeepSeekModel;
  policyVersion: string;
  planDigest: string;
  revision: number;
  limits: PublicModelLimits;
  createdAt: number;
  expiresAt: number;
  revokedAt: number | null;
  validity: AuthorizationValidity;
}
export interface PublicModelAccounting {
  requestAttempts: number;
  accountedInputTokensDecimal: string;
  accountedOutputTokensDecimal: string;
  unresolved: boolean;
  overage: boolean;
}
export type PublicModelRun = Pick<AgentRun, "id" | "status" | "revision" | "planDigest">;
export interface ModelAccessReview {
  run: PublicModelRun;
  policy: PublicModelPolicy;
  authorization: PublicModelAuthorization | null;
  accounting: PublicModelAccounting;
}
export interface ModelAuthorizationReceipt {
  authorization: PublicModelAuthorization;
  created: boolean;
  validity: AuthorizationValidity;
}
export interface ModelRevocationReceipt {
  authorization: PublicModelAuthorization;
  validity: "revoked";
}
/** 原仓储load可直接适配；服务只检查这个最小run投影，不遍历私有历史。 */
export interface ModelAccessRunPort {
  load(actor: ActorContext, runId: string): Promise<{ run: Pick<AgentRun, "id" | "userId" | "status" | "revision" | "planDigest"> }>;
}
export type ModelAccessLedgerPort = Pick<ModelLedger, "authorize" | "revoke" | "readSnapshot">;
export interface ModelAccessDependencies {
  repository: ModelAccessRunPort;
  ledger: ModelAccessLedgerPort;
  policy: ModelAccessPolicy;
  now(): number;
}
export interface ModelAccessService {
  review(actor: ActorContext, runId: string, signal?: AbortSignal): Promise<ModelAccessReview>;
  authorize(actor: ActorContext, runId: string, key: string, input: unknown, signal?: AbortSignal): Promise<ModelAuthorizationReceipt>;
  revoke(actor: ActorContext, runId: string, authorizationId: string, signal?: AbortSignal): Promise<ModelRevocationReceipt>;
}
export interface ModelAccessHttpDependencies {
  origin: string;
  deadlineMs?: number;
  authenticate(request: Request, signal?: AbortSignal): Promise<{ id: string } | null>;
  permissions(user: { id: string }, signal?: AbortSignal): readonly string[] | Promise<readonly string[]>;
  service?: ModelAccessService;
}
