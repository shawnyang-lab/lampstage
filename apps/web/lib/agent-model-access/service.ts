import type { ActorContext } from "../agent/contracts";
import type { AuthorizeInput, AuthorizationResult, ModelAuthorization } from "../agent-model-ledger/contracts";
import { ModelAccessError, type AuthorizationConfirmation, type ModelAccessDependencies,
  type ModelAccessService, type ModelAuthorizationReceipt } from "./contracts";
import { accessFailure, boundPort, checkAccessSignal, ownConfiguration } from "./errors";
import { publicAuthorization, publicPolicy, safeKey, safeRunId, snapshotActor, snapshotAuthorization,
  snapshotConfirmation, snapshotConfirmationShape, snapshotLedger, snapshotPolicy, snapshotRun } from "./validation";

const confirmedFields = ["expectedRunRevision", "planDigest", "policyVersion", "maxRequests",
  "maxInputTokens", "maxOutputTokens", "expiresAt"] as const;
const authorizationFields = ["runId", "clientRequestId", "provider", "model", ...confirmedFields] as const;

function originalInput(authorization: ModelAuthorization): Readonly<AuthorizeInput> {
  return Object.freeze({ runId: authorization.runId, clientRequestId: authorization.clientRequestId,
    provider: authorization.provider, model: authorization.model, expectedRunRevision: authorization.expectedRunRevision,
    planDigest: authorization.planDigest, policyVersion: authorization.policyVersion, maxRequests: authorization.maxRequests,
    maxInputTokens: authorization.maxInputTokens, maxOutputTokens: authorization.maxOutputTokens, expiresAt: authorization.expiresAt });
}

function receipt(value: unknown, actor: ActorContext, input: Readonly<AuthorizeInput>, originalId?: string): ModelAuthorizationReceipt {
  try {
    if (!value || typeof value !== "object" || Array.isArray(value)
      || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) throw Error();
    const descriptors = Object.getOwnPropertyDescriptors(value);
    if (Reflect.ownKeys(value).some(key => typeof key !== "string")
      || Object.values(descriptors).some(d => !Object.hasOwn(d, "value"))) throw Error();
    const result = Object.fromEntries(Object.entries(descriptors).map(([key, d]) => [key, d.value])) as unknown as AuthorizationResult;
    if (typeof result.created !== "boolean" || (originalId && result.created)) throw Error();
    const authorization = snapshotAuthorization(result.authorization, actor, input.runId, originalId);
    if (authorizationFields.some(key => authorization[key] !== input[key])) throw Error();
    const projected = publicAuthorization(authorization, result.validity);
    return Object.freeze({ authorization: projected, created: result.created, validity: projected.validity });
  } catch { throw new ModelAccessError("service_unavailable"); }
}

/** 无默认服务、缓存或执行端口；每个操作真实等待注入端口结束。 */
export function createModelAccessService(deps: ModelAccessDependencies): ModelAccessService {
  const config = ownConfiguration(deps, ["repository", "ledger", "policy", "now"]);
  const policy = snapshotPolicy(config.policy);
  if (typeof config.now !== "function") throw new ModelAccessError("invalid_configuration");
  const now = config.now as () => number;
  const load = boundPort<ModelAccessDependencies["repository"]["load"]>(config.repository, "load");
  const readSnapshot = boundPort<ModelAccessDependencies["ledger"]["readSnapshot"]>(config.ledger, "readSnapshot");
  const authorize = boundPort<ModelAccessDependencies["ledger"]["authorize"]>(config.ledger, "authorize");
  const revoke = boundPort<ModelAccessDependencies["ledger"]["revoke"]>(config.ledger, "revoke");

  function start(actor: ActorContext, runId: string, write: boolean, signal?: AbortSignal) {
    const who = snapshotActor(actor, write), id = safeRunId(runId);
    checkAccessSignal(signal);
    return { who, id };
  }
  async function ownedRun(who: ActorContext, id: string, signal?: AbortSignal) {
    const result = await load(who, id);
    checkAccessSignal(signal);
    return snapshotRun(result, who, id);
  }

  return Object.freeze({
    async review(actor: ActorContext, runId: string, signal?: AbortSignal) {
      try {
        const { who, id } = start(actor, runId, false, signal);
        const run = await ownedRun(who, id, signal);
        checkAccessSignal(signal);
        const raw = await readSnapshot(who, id);
        checkAccessSignal(signal);
        const state = snapshotLedger(raw, who, id);
        const response = Object.freeze({ run, policy: publicPolicy(policy),
          authorization: state.authorization ? publicAuthorization(state.authorization, state.validity!) : null,
          accounting: state.accounting });
        checkAccessSignal(signal);
        return response;
      } catch (error) { throw accessFailure(error); }
    },
    async authorize(actor: ActorContext, runId: string, key: string, value: unknown, signal?: AbortSignal) {
      try {
        const { who, id } = start(actor, runId, true, signal);
        const requestKey = safeKey(key), confirmation = snapshotConfirmationShape(value);
        await ownedRun(who, id, signal);
        checkAccessSignal(signal);
        const raw = await readSnapshot(who, id);
        checkAccessSignal(signal);
        const state = snapshotLedger(raw, who, id);
        let input: Readonly<AuthorizeInput>, originalId: string | undefined;
        if (state.authorization?.clientRequestId === requestKey) {
          if (confirmedFields.some(field => confirmation[field] !== state.authorization![field])) {
            throw new ModelAccessError("idempotency_conflict");
          }
          input = originalInput(state.authorization);
          originalId = state.authorization.id;
        } else {
          const currentConfirmation = snapshotConfirmation(confirmation);
          if (currentConfirmation.policyVersion !== policy.policyVersion) throw new ModelAccessError("policy_changed");
          const clock = now();
          if (!Number.isSafeInteger(clock) || clock < 0 || !Number.isFinite(new Date(clock).getTime())) {
            throw new ModelAccessError("service_unavailable");
          }
          validateCurrentLimits(currentConfirmation, clock);
          input = Object.freeze({ runId: id, clientRequestId: requestKey, provider: policy.provider,
            model: policy.model, ...currentConfirmation });
        }
        checkAccessSignal(signal);
        const result = await authorize(who, input, signal);
        checkAccessSignal(signal);
        const response = receipt(result, who, input, originalId);
        checkAccessSignal(signal);
        return response;
      } catch (error) { throw accessFailure(error); }
    },
    async revoke(actor: ActorContext, runId: string, authorizationId: string, signal?: AbortSignal) {
      try {
        const { who, id } = start(actor, runId, true, signal);
        const target = safeRunId(authorizationId);
        await ownedRun(who, id, signal);
        checkAccessSignal(signal);
        const result = await revoke(who, id, target, signal);
        checkAccessSignal(signal);
        const authorization = snapshotAuthorization(result, who, id, target);
        if (authorization.revokedAt === null) throw new ModelAccessError("service_unavailable");
        const response = Object.freeze({ authorization: publicAuthorization(authorization, "revoked"), validity: "revoked" as const });
        checkAccessSignal(signal);
        return response;
      } catch (error) { throw accessFailure(error); }
    },
  });

  function validateCurrentLimits(input: Readonly<AuthorizationConfirmation>, clock: number) {
    if (input.maxRequests > policy.maxRequests || input.maxInputTokens > policy.maxInputTokens
      || input.maxOutputTokens > policy.maxOutputTokens || input.expiresAt <= clock
      || input.expiresAt - clock > policy.maxLifetimeMs) throw new ModelAccessError("invalid_authorization");
  }
}
