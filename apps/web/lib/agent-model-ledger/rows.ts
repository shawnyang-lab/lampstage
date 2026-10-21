import type { AgentModelAuthorization, AgentModelAttempt, AgentRun } from "@prisma/client";
import {
  ModelLedgerError, type AuthorizationValidity, type LedgerAccounting, type ModelAuthorization,
  type ModelAttempt, type FrozenAction, type ModelEvidence, type DispatchHandle,
} from "./contracts";

export type AuthorizationRow = AgentModelAuthorization;
export type AttemptRow = AgentModelAttempt;
export type RunRow = AgentRun;
export function amount(value: bigint): number {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 0) throw new ModelLedgerError("repository_failure");
  return n;
}
export function authorizationFromRow(a: AuthorizationRow): ModelAuthorization {
  return { id: a.id, userId: a.user_id, runId: a.run_id, clientRequestId: a.client_request_id,
    expectedRunRevision: a.expected_run_revision, requestDigest: a.request_digest, planDigest: a.plan_digest,
    provider: a.provider as "deepseek", model: a.model as ModelAuthorization["model"], policyVersion: a.policy_version,
    maxRequests: a.max_requests, maxInputTokens: amount(a.max_input_tokens), maxOutputTokens: amount(a.max_output_tokens),
    expiresAt: a.expires_at.getTime(), revision: a.revision, revokedAt: a.revoked_at?.getTime() ?? null, createdAt: a.created_at.getTime() };
}
export function validity(a: AuthorizationRow, r: RunRow, now: number): AuthorizationValidity {
  if (a.revoked_at) return "revoked";
  if (a.expires_at.getTime() <= now) return "expired";
  if (a.plan_digest !== r.plan_digest) return "plan_changed";
  if (closed(r)) return "run_closed";
  return "active";
}
export function closed(r: RunRow): boolean { return ["completed", "failed", "cancel_requested", "cancelled"].includes(r.status); }
export function attemptFromRow(a: AttemptRow): ModelAttempt {
  return { id: a.id, requestNumber: a.attempt_index + 1, runId: a.run_id, userId: a.user_id, turnId: a.turn_id,
    authorizationId: a.authorization_id, authorizationRevision: a.authorization_revision, planDigest: a.plan_digest,
    requestDigest: a.request_digest, requestVersion: a.request_version, identityDigest: a.identity_digest,
    provider: a.provider as "deepseek", model: a.model as ModelAttempt["model"], policyVersion: a.policy_version,
    actions: a.action_identities as unknown as FrozenAction[], reservedInputTokens: amount(a.reserved_input_tokens),
    reservedOutputTokens: amount(a.reserved_output_tokens), accountedInputTokens: amount(a.accounted_input_tokens),
    accountedOutputTokens: amount(a.accounted_output_tokens), releasedInputTokens: amount(a.released_input_tokens),
    releasedOutputTokens: amount(a.released_output_tokens), state: a.state as ModelAttempt["state"], revision: a.revision,
    createdAt: a.created_at.getTime(), submittedAt: a.submitted_at?.getTime() ?? null, submissionId: a.submission_id,
    submissionWorkerId: a.submission_worker_id, submissionFence: a.submission_fence, overage: a.overage,
    evidenceDigest: a.evidence_digest, evidence: a.evidence as unknown as ModelEvidence | null };
}
export type AccountingRow = Pick<AttemptRow, "accounted_input_tokens" | "accounted_output_tokens" | "state" | "usage_state" | "overage">;
export function accounting(rows: AccountingRow[]): LedgerAccounting {
  return { requestAttempts: rows.length,
    inputTokensDecimal: rows.reduce((n, a) => n + a.accounted_input_tokens, 0n).toString(),
    outputTokensDecimal: rows.reduce((n, a) => n + a.accounted_output_tokens, 0n).toString(),
    unresolved: rows.some(a => ["submitting", "unknown"].includes(a.state) || (a.state === "response_received" && a.usage_state !== "complete")),
    overage: rows.some(a => a.overage) };
}
export function handleFromRow(a: AttemptRow): DispatchHandle {
  if (!a.submission_id || !a.submission_worker_id || !a.submission_fence) throw new ModelLedgerError("invalid_handle");
  return { version: 1, userId: a.user_id, runId: a.run_id, attemptId: a.id, turnId: a.turn_id,
    authorizationId: a.authorization_id, requestDigest: a.request_digest, identityDigest: a.identity_digest,
    submissionId: a.submission_id, submissionWorkerId: a.submission_worker_id, submissionFence: a.submission_fence };
}
