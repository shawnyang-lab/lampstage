import { AgentError, type LeaseToken, type ModelReply } from "../agent/contracts";
import type { AgentRepository } from "../agent/repository";
import type { ModelRequest, PersistentModelBlockReason, PersistentModelExecutor, PersistentModelResult } from "../agent/model-client";
import { digest } from "../agent/policy";
import type { PreparedJsonSampler, PreparedTextRequest, SampleResult } from "../agent-model/contracts";
import { ProtocolFailure, validateSignalOptions } from "../agent-model/validation";
import { MAX_TOKEN_LIMIT, ModelLedgerError, type DispatchHandle, type FrozenAction, type ModelAttempt, type ModelEvidence,
  type ModelLedger, type PrepareInput } from "../agent-model-ledger/contracts";
import { assertIdentifier, freezeActions, normalizeActor, normalizeEvidence } from "../agent-model-ledger/validation";
import { compileModelRequest, MODEL_COMPILER_VERSION, snapshotModelRequest } from "./compiler";

export interface ModelReservationPolicy {
  policyVersion: string;
  /** 每个已序列化body UTF-8 byte的可信保守预留倍数，不声称是准确tokenizer。 */
  inputTokensPerByte: number;
  fixedInputTokens: number;
  maxBodyBytes: number;
  cleanupTimeoutMs: number;
}
export interface PersistentModelOptions {
  repository: AgentRepository;
  ledger: ModelLedger;
  sampler: PreparedJsonSampler;
  policy: ModelReservationPolicy;
}
function integer(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max;
}
function fixed(code: string): never { throw new AgentError(code); }
function copyPolicy(value: ModelReservationPolicy): Readonly<ModelReservationPolicy> {
  try {
    const keys = ["policyVersion", "inputTokensPerByte", "fixedInputTokens", "maxBodyBytes", "cleanupTimeoutMs"];
    if (!value || typeof value !== "object" || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) fixed("invalid_model_runtime_config");
    const descriptors = Object.getOwnPropertyDescriptors(value);
    if (Reflect.ownKeys(value).length !== keys.length || keys.some(key => !descriptors[key] || !("value" in descriptors[key]))) fixed("invalid_model_runtime_config");
    const p = Object.fromEntries(keys.map(key => [key, descriptors[key].value])) as unknown as ModelReservationPolicy;
    if (typeof p.policyVersion !== "string" || !/^[A-Za-z0-9_.:-]{1,128}$/.test(p.policyVersion) ||
      !integer(p.inputTokensPerByte, 1, 16) || !integer(p.fixedInputTokens, 0, 1_000_000_000) ||
      !integer(p.maxBodyBytes, 1, 4 * 1024 * 1024) || !integer(p.cleanupTimeoutMs, 1, 30000)) fixed("invalid_model_runtime_config");
    return Object.freeze(p);
  } catch { fixed("invalid_model_runtime_config"); }
}
export function reserveModelTokens(request: Pick<PreparedTextRequest, "byteLength" | "maxTokens">, policy: ModelReservationPolicy) {
  const p = copyPolicy(policy);
  if (!integer(request.byteLength, 1, p.maxBodyBytes) || !integer(request.maxTokens, 1, 393216)) fixed("model_request_too_large");
  const input = request.byteLength * p.inputTokensPerByte + p.fixedInputTokens;
  if (!integer(input, 0, MAX_TOKEN_LIMIT)) fixed("model_request_too_large");
  return { reservedInputTokens: input, reservedOutputTokens: request.maxTokens };
}
export function sampleEvidence(result: SampleResult, requestDigest: string, actions: readonly FrozenAction[]): ModelEvidence {
  let value: unknown;
  if (result.status === "not_submitted") value = { requestDigest, kind: "not_submitted", source: "connector_preflight", code: result.code };
  else if (result.status === "unknown") value = { requestDigest, kind: "unknown", code: result.code };
  else value = { requestDigest, kind: "response_received", providerRequestId: "json" in result ? result.providerRequestId : null,
    usage: result.usage ?? null, outcome: "json" in result ? { kind: "completion", reply: result.json } : { kind: "failure", code: result.code } };
  return normalizeEvidence(value, actions);
}
function blocked(reason: PersistentModelBlockReason): PersistentModelResult { return { kind: "blocked", reason }; }
function checkSignal(signal?: AbortSignal): void { if (signal?.aborted) fixed("request_aborted"); }
function copyToken(token: LeaseToken): LeaseToken {
  try {
    const keys = ["actor", "runId", "workerId", "fence"];
    if (!token || typeof token !== "object" || ![Object.prototype, null].includes(Object.getPrototypeOf(token))) fixed("lease_lost");
    const descriptors = Object.getOwnPropertyDescriptors(token);
    if (Reflect.ownKeys(token).length !== keys.length || keys.some(key => !descriptors[key] || !("value" in descriptors[key]))) fixed("lease_lost");
    const copied = Object.fromEntries(keys.map(key => [key, descriptors[key].value])) as unknown as LeaseToken;
    copied.actor = normalizeActor(copied.actor, "execute");
    assertIdentifier(copied.runId); assertIdentifier(copied.workerId);
    if (!integer(copied.fence, 1, 2147483647)) fixed("lease_lost");
    return copied;
  } catch (error) {
    if (error instanceof ModelLedgerError && error.code === "forbidden") fixed("model_execution_forbidden");
    fixed("lease_lost");
  }
}
function checkPrepared(p: PreparedTextRequest): void {
  const keys = ["requestDigest", "requestVersion", "byteLength", "provider", "model", "maxTokens"];
  if (!p || typeof p !== "object" || !Object.isFrozen(p)) fixed("invalid_model_runtime_config");
  const descriptors = Object.getOwnPropertyDescriptors(p);
  if (Reflect.ownKeys(p).length !== keys.length || keys.some(key => !descriptors[key] || !("value" in descriptors[key])) ||
    !/^[a-f0-9]{64}$/.test(p.requestDigest) || !/^[A-Za-z0-9_.:-]{1,64}$/.test(p.requestVersion) || p.provider !== "deepseek" ||
    !["deepseek-flash", "deepseek-v4-pro"].includes(p.model) || !integer(p.byteLength, 1, 4 * 1024 * 1024) || !integer(p.maxTokens, 1, 393216)) fixed("invalid_model_runtime_config");
}
function inputFor(p: PreparedTextRequest, policy: ModelReservationPolicy, turnId: string, authorizationId: string, authorizationRevision: number): PrepareInput {
  return { turnId, authorizationId, authorizationRevision, requestDigest: p.requestDigest,
    requestVersion: `${MODEL_COMPILER_VERSION}:${p.requestVersion}`, provider: p.provider, model: p.model,
    policyVersion: policy.policyVersion, ...reserveModelTokens(p, policy) };
}
function sameIdentity(a: ModelAttempt, input: PrepareInput, token: LeaseToken, planDigest: string, actions: FrozenAction[]): boolean {
  return a.runId === token.runId && a.userId === token.actor.userId && a.planDigest === planDigest &&
    a.identityDigest === digest({ version: 1, userId: token.actor.userId, runId: token.runId, planDigest, ...input, actions });
}

/** 显式注入，构造不连接client、取得凭据或启动sampler。 */
export function createPersistentModelExecutor(options: PersistentModelOptions): PersistentModelExecutor {
  let policy: Readonly<ModelReservationPolicy>;
  try {
    policy = copyPolicy(options.policy);
    if (typeof options.repository?.load !== "function" || typeof options.repository?.assertModelTurn !== "function" ||
      typeof options.ledger?.readSnapshot !== "function" || typeof options.sampler?.prepare !== "function" || typeof options.sampler?.samplePrepared !== "function") fixed("invalid_model_runtime_config");
  } catch { fixed("invalid_model_runtime_config"); }
  const repository = options.repository, ledger = options.ledger;
  const prepare = options.sampler.prepare.bind(options.sampler), samplePrepared = options.sampler.samplePrepared.bind(options.sampler);

  async function receipt(actor: LeaseToken["actor"], handle: DispatchHandle, evidence: ModelEvidence): Promise<ModelAttempt> {
    // 独立于已abort工作signal；超时仍await真实事务回滚/提交，不丢弃结果Promise。
    const cleanup = new AbortController();
    const timer = setTimeout(() => cleanup.abort(), policy.cleanupTimeoutMs);
    try { return (await ledger.recordEvidence(actor, handle, evidence, cleanup.signal)).attempt; }
    catch { fixed("model_receipt_persistence_failed"); }
    finally { clearTimeout(timer); }
  }
  async function resultFromAttempt(token: LeaseToken, turnId: string, planDigest: string, attempt: ModelAttempt, signal?: AbortSignal): Promise<PersistentModelResult> {
    checkSignal(signal);
    if (attempt.overage) return blocked("usage_overage");
    if (attempt.state !== "response_received") return blocked(attempt.state === "submitting" || attempt.state === "unknown" ? "usage_unresolved" : "model_not_submitted");
    const evidence = normalizeEvidence(attempt.evidence, attempt.actions);
    if (evidence.kind !== "response_received") fixed("model_repository_failure");
    if (evidence.usage?.state !== "complete") return blocked("usage_unresolved");
    if (evidence.outcome.kind !== "completion") return blocked("model_failed");
    const snapshot = await ledger.readSnapshot(token.actor, token.runId);
    checkSignal(signal);
    if (snapshot.accounting.overage) return blocked("usage_overage");
    if (snapshot.accounting.unresolved) return blocked("usage_unresolved");
    await repository.assertModelTurn(token, turnId, planDigest, signal);
    checkSignal(signal);
    return { kind: "reply", reply: evidence.outcome.reply as ModelReply };
  }

  return Object.freeze({
    async execute(token: LeaseToken, turnId: string, request: ModelRequest, inputOptions?: Readonly<{ signal?: AbortSignal }>): Promise<PersistentModelResult> {
      try {
        const signal = validateSignalOptions(inputOptions);
        checkSignal(signal);
        const current = copyToken(token), frozen = snapshotModelRequest(request);
        assertIdentifier(turnId);
        if (frozen.turnId !== turnId) return blocked("invalid_turn");
        const planDigest = digest(frozen.plan), actions = freezeActions(frozen.plan);
        const p = prepare(compileModelRequest(frozen));
        checkPrepared(p);
        reserveModelTokens(p, policy);
        await repository.assertModelTurn(current, turnId, planDigest, signal);
        checkSignal(signal);
        const snapshot = await ledger.readSnapshot(current.actor, current.runId);
        checkSignal(signal);
        const prior = snapshot.attempts.find(a => a.turnId === turnId);
        let attempt: ModelAttempt | null = prior ? await ledger.readAttempt(current.actor, current.runId, prior.id) : null;
        checkSignal(signal);
        if (attempt) {
          const identity = inputFor(p, policy, turnId, attempt.authorizationId, attempt.authorizationRevision);
          if (!sameIdentity(attempt, identity, current, planDigest, actions)) return blocked("request_conflict");
          // 已发生事实的恢复不再经过授权有效性、prepare或gate。
          if (attempt.state !== "prepared") return await resultFromAttempt(current, turnId, planDigest, attempt, signal);
        }
        const authorization = snapshot.authorization;
        if (!authorization) return blocked("authorization_required");
        const input = inputFor(p, policy, turnId, authorization.id, attempt?.authorizationRevision ?? authorization.revision);
        checkSignal(signal);
        attempt = (await ledger.prepareAttempt(current, input, signal)).attempt;
        if (!sameIdentity(attempt, input, current, planDigest, actions)) return blocked("request_conflict");
        checkSignal(signal);
        const gate = await ledger.acquireDispatch(current, attempt.id, signal);
        if (gate.kind !== "dispatch") return await resultFromAttempt(current, turnId, planDigest, gate.attempt, signal);
        let evidence: ModelEvidence;
        if (signal?.aborted) evidence = { requestDigest: p.requestDigest, kind: "not_submitted", source: "connector_preflight", code: "aborted" };
        else {
          try { evidence = sampleEvidence(await samplePrepared(p, { signal }), p.requestDigest, actions); }
          catch { evidence = { requestDigest: p.requestDigest, kind: "unknown", code: "connector_unknown" }; }
        }
        const recorded = await receipt(current.actor, gate.handle, evidence);
        return await resultFromAttempt(current, turnId, planDigest, recorded, signal);
      } catch (error) {
        if (error instanceof AgentError) {
          if (["model_receipt_persistence_failed", "model_repository_failure", "repository_failure", "not_found"].includes(error.code))
            fixed(error.code === "repository_failure" ? "model_repository_failure" : error.code);
          const codes: Record<string, PersistentModelBlockReason> = { request_aborted: "request_aborted", lease_lost: "lease_lost",
            plan_changed: "plan_changed", turn_conflict: "invalid_turn", run_not_running: "run_closed", model_execution_forbidden: "model_execution_forbidden",
            invalid_model_request: "invalid_model_request", model_request_too_large: "model_request_too_large", invalid_model_runtime_config: "invalid_model_configuration" };
          if (codes[error.code]) return blocked(codes[error.code]);
        }
        if (error instanceof ProtocolFailure) return blocked(error.code === "request_too_large" ? "model_request_too_large"
          : error.code === "invalid_configuration" ? "invalid_model_configuration" : "invalid_model_request");
        if (error instanceof ModelLedgerError) {
          if (error.code === "repository_failure") fixed("model_repository_failure");
          const codes: Partial<Record<typeof error.code, PersistentModelBlockReason>> = {
            authorization_required: "authorization_required", authorization_expired: "authorization_expired", authorization_revoked: "authorization_revoked",
            limit_exceeded: "limit_exceeded", usage_unresolved: "usage_unresolved", usage_overage: "usage_overage", request_aborted: "request_aborted",
            plan_changed: "plan_changed", lease_lost: "lease_lost", run_closed: "run_closed", invalid_turn: "invalid_turn",
            attempt_conflict: "request_conflict", revision_conflict: "request_conflict", scope_changed: "request_conflict", forbidden: "model_execution_forbidden",
          };
          if (codes[error.code]) return blocked(codes[error.code]!);
        }
        fixed("model_repository_failure");
      }
    },
  });
}
