import { randomUUID } from "node:crypto";
import { Prisma, type PrismaClient } from "@prisma/client";
import { AgentError, type ActorContext, type LeaseToken, type Plan } from "../agent/contracts";
import { digest } from "../agent/policy";
import { databaseNow, lockRun } from "../agent/prisma-state";
import {
  MAX_AUTHORIZATION_LIFETIME_MS, MAX_REQUESTS, ModelLedgerError,
  type ModelLedger, type AuthorizeInput, type PrepareInput, type DispatchHandle, type ModelEvidence,
  type DispatchDecision, type LedgerSnapshot, type LedgerCode,
} from "./contracts";
import { normalizeActor, assertIdentifier, assertRunningSignal, freezeActions, normalizeAuthorization,
  normalizeEvidence, normalizeHandle, normalizePrepare } from "./validation";
import { accounting, attemptFromRow, authorizationFromRow, closed, handleFromRow, validity,
  type AttemptRow, type AuthorizationRow, type RunRow } from "./rows";

type Tx = Prisma.TransactionClient;
type Locked = { tx: Tx; run: RunRow; authorization: AuthorizationRow | null; attempts: AttemptRow[]; now: number };
function fail(code: LedgerCode): never { throw new ModelLedgerError(code); }
async function safe<T>(operation: () => Promise<T>): Promise<T> {
  try { return await operation(); }
  catch (error) {
    if (error instanceof ModelLedgerError) throw error;
    if (error instanceof AgentError && error.code === "not_found") fail("not_found");
    fail("repository_failure");
  }
}
function actorCopy(actor: ActorContext, permission: "authorize" | "execute" | "read"): ActorContext {
  return normalizeActor(actor, permission);
}
function tokenCopy(value: LeaseToken): LeaseToken {
  try {
    if (!value || typeof value !== "object" || Array.isArray(value) || Object.getPrototypeOf(value) !== Object.prototype) fail("lease_lost");
    const descriptors = Object.getOwnPropertyDescriptors(value);
    if (Reflect.ownKeys(value).some(k => typeof k !== "string" || !["actor", "runId", "workerId", "fence"].includes(k)) ||
      ["actor", "runId", "workerId", "fence"].some(k => !descriptors[k] || !("value" in descriptors[k]))) fail("lease_lost");
    const actor = actorCopy(value.actor, "execute");
    assertIdentifier(value.runId); assertIdentifier(value.workerId);
    if (!Number.isSafeInteger(value.fence) || value.fence < 1 || value.fence > 2_147_483_647) fail("lease_lost");
    return { actor, runId: value.runId, workerId: value.workerId, fence: value.fence };
  } catch (error) {
    if (error instanceof ModelLedgerError && ["forbidden", "not_found"].includes(error.code)) throw error;
    fail("lease_lost");
  }
}
function lease(state: Locked, token: LeaseToken): void {
  const r = state.run;
  if (r.fence !== token.fence || r.lease_worker_id !== token.workerId || !r.lease_expires_at || r.lease_expires_at.getTime() <= state.now) fail("lease_lost");
}
function requireAuthorization(s: Locked, id: string, revision: number): AuthorizationRow {
  const a = s.authorization;
  if (!a || a.id !== id) fail("authorization_required");
  const current = validity(a, s.run, s.now);
  if (current === "revoked") fail("authorization_revoked");
  if (current === "expired") fail("authorization_expired");
  if (current === "plan_changed") fail("plan_changed");
  if (current === "run_closed") fail("run_closed");
  if (a.revision !== revision) fail("revision_conflict");
  return a;
}
async function sampling(s: Locked, turnId: string, planDigest: string): Promise<void> {
  if (s.run.plan_digest !== planDigest) fail("plan_changed");
  if (s.run.status !== "running") fail("run_closed");
  const turn = await s.tx.agentModelTurn.findFirst({ where: { run_id: s.run.id }, orderBy: { turn_index: "desc" } });
  if (!turn || turn.id !== turnId || turn.status !== "sampling" || turn.plan_digest !== planDigest) fail("invalid_turn");
}
function limits(s: Locked, a: AuthorizationRow, addInput = 0n, addOutput = 0n, addRequests = 0): void {
  const used = accounting(s.attempts);
  if (used.overage || BigInt(used.inputTokensDecimal) > a.max_input_tokens || BigInt(used.outputTokensDecimal) > a.max_output_tokens) fail("usage_overage");
  if (used.requestAttempts + addRequests > a.max_requests || BigInt(used.inputTokensDecimal) + addInput > a.max_input_tokens ||
    BigInt(used.outputTokensDecimal) + addOutput > a.max_output_tokens) fail("limit_exceeded");
}
function findAttempt(s: Locked, id: string): AttemptRow {
  const row = s.attempts.find(a => a.id === id);
  if (!row) fail("not_found");
  return row;
}

/** 服务端内部端口。构造/导入无IO；调用方负责可信actor、预留策略和未来transport的requestDigest绑定。 */
export class PrismaModelLedger implements ModelLedger {
  constructor(private readonly client: PrismaClient) {}

  private write<T>(actor: ActorContext, runId: string, signal: AbortSignal | undefined, change: (s: Locked) => Promise<T>): Promise<T> {
    assertRunningSignal(signal);
    return safe(() => this.client.$transaction(async tx => {
      assertRunningSignal(signal);
      await lockRun(tx, actor, runId);
      await tx.$queryRaw`SELECT id FROM "AgentModelAuthorization" WHERE run_id = ${runId} ORDER BY id FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM "AgentModelAttempt" WHERE run_id = ${runId} ORDER BY id FOR UPDATE`;
      assertRunningSignal(signal);
      const run = await tx.agentRun.findFirst({ where: { id: runId, user_id: actor.userId } });
      if (!run) fail("not_found");
      const authorization = await tx.agentModelAuthorization.findUnique({ where: { run_id: runId } });
      const attempts = await tx.agentModelAttempt.findMany({ where: { run_id: runId }, orderBy: { id: "asc" }, take: MAX_REQUESTS + 1 });
      if (attempts.length > MAX_REQUESTS) fail("repository_failure");
      const now = await databaseNow(tx);
      const result = await change({ tx, run, authorization, attempts, now });
      // 等待实际事务完成；此检查之后进入commit，不承诺撤销已经提交的事实。
      assertRunningSignal(signal);
      return result;
    }, { maxWait: 15000, timeout: 15000 }));
  }

  async authorize(actor: ActorContext, input: AuthorizeInput, signal?: AbortSignal) {
    const who = actorCopy(actor, "authorize"), x = normalizeAuthorization(input), requestDigest = digest(x);
    return this.write(who, x.runId, signal, async s => {
      const priorKey = await s.tx.agentModelAuthorization.findUnique({ where: { user_id_client_request_id: { user_id: who.userId, client_request_id: x.clientRequestId } } });
      if (priorKey) {
        if (priorKey.run_id !== x.runId || priorKey.request_digest !== requestDigest) fail("idempotency_conflict");
        return { authorization: authorizationFromRow(priorKey), created: false, validity: validity(priorKey, s.run, s.now) };
      }
      if (s.authorization) fail("authorization_conflict");
      if (closed(s.run)) fail("run_closed");
      if (s.run.plan_digest !== x.planDigest) fail("plan_changed");
      if (s.run.revision !== x.expectedRunRevision) fail("revision_conflict");
      if (x.expiresAt <= s.now || x.expiresAt - s.now > MAX_AUTHORIZATION_LIFETIME_MS) fail("invalid_authorization");
      const row = await s.tx.agentModelAuthorization.create({ data: {
        id: randomUUID(), run_id: x.runId, user_id: who.userId, client_request_id: x.clientRequestId,
        expected_run_revision: x.expectedRunRevision, request_digest: requestDigest, plan_digest: x.planDigest,
        provider: x.provider, model: x.model, policy_version: x.policyVersion, max_requests: x.maxRequests,
        max_input_tokens: BigInt(x.maxInputTokens), max_output_tokens: BigInt(x.maxOutputTokens),
        expires_at: new Date(x.expiresAt), created_at: new Date(s.now),
      } });
      return { authorization: authorizationFromRow(row), created: true, validity: validity(row, s.run, s.now) };
    });
  }

  async revoke(actor: ActorContext, runId: string, authorizationId: string, signal?: AbortSignal) {
    const who = actorCopy(actor, "authorize"); assertIdentifier(runId); assertIdentifier(authorizationId);
    return this.write(who, runId, signal, async s => {
      if (!s.authorization || s.authorization.id !== authorizationId) fail("not_found");
      const row = s.authorization.revoked_at ? s.authorization : await s.tx.agentModelAuthorization.update({ where: { id: authorizationId },
        data: { revoked_at: new Date(s.now), revision: { increment: 1 } } });
      return authorizationFromRow(row);
    });
  }

  async prepareAttempt(token: LeaseToken, input: PrepareInput, signal?: AbortSignal) {
    const tokenSnapshot = tokenCopy(token), x = normalizePrepare(input);
    return this.write(tokenSnapshot.actor, tokenSnapshot.runId, signal, async s => {
      lease(s, tokenSnapshot);
      const a = requireAuthorization(s, x.authorizationId, x.authorizationRevision);
      await sampling(s, x.turnId, a.plan_digest);
      if (x.provider !== a.provider || x.model !== a.model || x.policyVersion !== a.policy_version) fail("scope_changed");
      const actions = freezeActions(s.run.plan as unknown as Plan);
      const identityDigest = digest({ version: 1, userId: tokenSnapshot.actor.userId, runId: s.run.id, planDigest: a.plan_digest, ...x, actions });
      const prior = s.attempts.find(row => row.turn_id === x.turnId);
      if (prior) {
        if (prior.identity_digest !== identityDigest) fail("attempt_conflict");
        return { created: false, attempt: attemptFromRow(prior) };
      }
      limits(s, a, BigInt(x.reservedInputTokens), BigInt(x.reservedOutputTokens), 1);
      const row = await s.tx.agentModelAttempt.create({ data: {
        id: randomUUID(), run_id: s.run.id, user_id: tokenSnapshot.actor.userId, turn_id: x.turnId,
        authorization_id: a.id, authorization_revision: a.revision, attempt_index: s.attempts.length,
        plan_digest: a.plan_digest, request_digest: x.requestDigest, request_version: x.requestVersion, identity_digest: identityDigest,
        provider: x.provider, model: x.model, policy_version: x.policyVersion, action_identities: actions as unknown as Prisma.InputJsonValue,
        reserved_input_tokens: BigInt(x.reservedInputTokens), reserved_output_tokens: BigInt(x.reservedOutputTokens),
        accounted_input_tokens: BigInt(x.reservedInputTokens), accounted_output_tokens: BigInt(x.reservedOutputTokens), created_at: new Date(s.now),
      } });
      return { created: true, attempt: attemptFromRow(row) };
    });
  }

  async acquireDispatch(token: LeaseToken, attemptId: string, signal?: AbortSignal): Promise<DispatchDecision> {
    const tokenSnapshot = tokenCopy(token); assertIdentifier(attemptId);
    return this.write(tokenSnapshot.actor, tokenSnapshot.runId, signal, async s => {
      lease(s, tokenSnapshot);
      const row = findAttempt(s, attemptId);
      if (row.state !== "prepared") return { kind: "existing", attempt: attemptFromRow(row) };
      const a = requireAuthorization(s, row.authorization_id, row.authorization_revision);
      await sampling(s, row.turn_id, row.plan_digest);
      if (row.provider !== a.provider || row.model !== a.model || row.policy_version !== a.policy_version) fail("scope_changed");
      limits(s, a);
      if (accounting(s.attempts).unresolved) fail("usage_unresolved");
      const updated = await s.tx.agentModelAttempt.update({ where: { id: row.id }, data: {
        state: "submitting", revision: { increment: 1 }, submission_id: randomUUID(), submission_worker_id: tokenSnapshot.workerId,
        submission_fence: tokenSnapshot.fence, submitted_at: new Date(s.now),
      } });
      return { kind: "dispatch", attempt: attemptFromRow(updated), handle: handleFromRow(updated) };
    });
  }

  async abandonPrepared(token: LeaseToken, attemptId: string, signal?: AbortSignal) {
    const tokenSnapshot = tokenCopy(token); assertIdentifier(attemptId);
    return this.write(tokenSnapshot.actor, tokenSnapshot.runId, signal, async s => {
      lease(s, tokenSnapshot);
      const row = findAttempt(s, attemptId);
      if (row.state === "abandoned") return attemptFromRow(row);
      if (row.state !== "prepared") fail("attempt_not_prepared");
      return attemptFromRow(await s.tx.agentModelAttempt.update({ where: { id: row.id }, data: {
        state: "abandoned", revision: { increment: 1 }, finalized_at: new Date(s.now), accounted_input_tokens: 0n, accounted_output_tokens: 0n,
        released_input_tokens: row.reserved_input_tokens, released_output_tokens: row.reserved_output_tokens,
      } }));
    });
  }

  async markUnknown(token: LeaseToken, attemptId: string, signal?: AbortSignal) {
    const tokenSnapshot = tokenCopy(token); assertIdentifier(attemptId);
    return this.write(tokenSnapshot.actor, tokenSnapshot.runId, signal, async s => {
      lease(s, tokenSnapshot);
      const row = findAttempt(s, attemptId);
      if (row.state === "unknown") return attemptFromRow(row);
      if (row.state !== "submitting") fail("attempt_not_prepared");
      const evidence: ModelEvidence = { requestDigest: row.request_digest, kind: "unknown", code: "connector_unknown" };
      return attemptFromRow(await s.tx.agentModelAttempt.update({ where: { id: row.id }, data: {
        state: "unknown", revision: { increment: 1 }, evidence_digest: digest(evidence), evidence: evidence as Prisma.InputJsonValue,
      } }));
    });
  }

  async recordEvidence(actor: ActorContext, handle: DispatchHandle, evidence: ModelEvidence, signal?: AbortSignal) {
    const who = actorCopy(actor, "execute"), h = normalizeHandle(handle);
    if (who.userId !== h.userId) fail("not_found");
    // 不等锁后才读取可变调用方对象；先保存严格有界候选，再按库中冻结action验证completion。
    const raw = normalizeEvidence(evidence, null);
    return this.write(who, h.runId, signal, async s => {
      const row = findAttempt(s, h.attemptId);
      if (digest(handleFromRow(row)) !== digest(h)) fail("invalid_handle");
      const normalized = normalizeEvidence(raw, attemptFromRow(row).actions);
      if (normalized.requestDigest !== row.request_digest) fail("invalid_evidence");
      const evidenceDigest = digest(normalized);
      if (["response_received", "not_submitted"].includes(row.state)) {
        if (row.evidence_digest !== evidenceDigest) fail("receipt_conflict");
        return { changed: false, attempt: attemptFromRow(row) };
      }
      if (row.state !== "submitting" && row.state !== "unknown") fail("invalid_handle");
      if (row.state === "unknown" && normalized.kind === "unknown") {
        if (row.evidence_digest !== evidenceDigest) fail("receipt_conflict");
        return { changed: false, attempt: attemptFromRow(row) };
      }
      const data: Prisma.AgentModelAttemptUpdateInput = {
        state: normalized.kind, revision: { increment: 1 }, evidence_digest: evidenceDigest, evidence: normalized as unknown as Prisma.InputJsonValue,
      };
      if (normalized.kind !== "unknown") data.finalized_at = new Date(s.now);
      if (normalized.kind === "not_submitted") {
        Object.assign(data, { accounted_input_tokens: 0n, accounted_output_tokens: 0n,
          released_input_tokens: row.reserved_input_tokens, released_output_tokens: row.reserved_output_tokens });
      }
      if (normalized.kind === "response_received") {
        data.usage_state = normalized.usage?.state ?? "missing";
        if (normalized.usage?.state === "complete") {
          const input = BigInt(normalized.usage.inputTokens!), output = BigInt(normalized.usage.outputTokens!);
          Object.assign(data, { accounted_input_tokens: input, accounted_output_tokens: output,
            released_input_tokens: input < row.reserved_input_tokens ? row.reserved_input_tokens - input : 0n,
            released_output_tokens: output < row.reserved_output_tokens ? row.reserved_output_tokens - output : 0n,
            overage: input > row.reserved_input_tokens || output > row.reserved_output_tokens });
        }
      }
      return { changed: true, attempt: attemptFromRow(await s.tx.agentModelAttempt.update({ where: { id: row.id }, data })) };
    });
  }

  async readSnapshot(actor: ActorContext, runId: string): Promise<LedgerSnapshot> {
    const who = actorCopy(actor, "read"); assertIdentifier(runId);
    return safe(() => this.client.$transaction(async tx => {
      const run = await tx.agentRun.findFirst({ where: { id: runId, user_id: who.userId } });
      if (!run) fail("not_found");
      const a = await tx.agentModelAuthorization.findUnique({ where: { run_id: runId } });
      const attempts = await tx.agentModelAttempt.findMany({ where: { run_id: runId, user_id: who.userId }, orderBy: { attempt_index: "asc" }, take: MAX_REQUESTS + 1,
        select: { id: true, turn_id: true, state: true, revision: true, request_digest: true, overage: true,
          usage_state: true, accounted_input_tokens: true, accounted_output_tokens: true } });
      if (attempts.length > MAX_REQUESTS) fail("repository_failure");
      return { authorization: a ? authorizationFromRow(a) : null, validity: a ? validity(a, run, await databaseNow(tx)) : null,
        accounting: accounting(attempts), attempts: attempts.map(row => ({ id: row.id, turnId: row.turn_id,
          state: row.state as LedgerSnapshot["attempts"][number]["state"], revision: row.revision, requestDigest: row.request_digest, overage: row.overage })) };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, maxWait: 15000, timeout: 15000 }));
  }

  async readAttempt(actor: ActorContext, runId: string, attemptId: string) {
    const who = actorCopy(actor, "read"); assertIdentifier(runId); assertIdentifier(attemptId);
    return safe(async () => {
      const row = await this.client.agentModelAttempt.findFirst({ where: { id: attemptId, run_id: runId, user_id: who.userId } });
      if (!row) fail("not_found");
      return attemptFromRow(row);
    });
  }
}
