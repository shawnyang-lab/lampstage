import type { ActorContext, RunStatus } from "../agent/contracts";
import {
  MAX_AUTHORIZATION_LIFETIME_MS, MAX_REQUESTS, MAX_TOKEN_LIMIT,
  type AuthorizationValidity, type ModelAuthorization,
} from "../agent-model-ledger/contracts";
import {
  ModelAccessError, type AuthorizationConfirmation, type ModelAccessPolicy, type ModelAccessReview,
  type ModelAuthorizationReceipt, type ModelRevocationReceipt, type PublicModelAccounting,
  type PublicModelAuthorization, type PublicModelPolicy, type PublicModelRun,
} from "./contracts";

type Data = Record<string, unknown>;
const id = /^[A-Za-z0-9_.:-]{1,128}$/;
const runIdPattern = /^[A-Za-z0-9_-]{1,128}$/;
const digest = /^[a-f0-9]{64}$/;
const decimal = /^(0|[1-9][0-9]{0,31})$/;
const statuses = new Set<RunStatus>(["queued", "running", "waiting_approval", "waiting_job", "waiting_review",
  "attention", "completed", "failed", "cancel_requested", "cancelled"]);
const validities = new Set<AuthorizationValidity>(["active", "expired", "revoked", "plan_changed", "run_closed"]);
const maxRevision = 2_147_483_647;
const maxDate = 8_640_000_000_000_000;

function fail(code: ConstructorParameters<typeof ModelAccessError>[0]): never { throw new ModelAccessError(code); }
function record(value: unknown, required: readonly string[], extra = true): Data {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw Error();
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) throw Error();
  const descriptors = Object.getOwnPropertyDescriptors(value);
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== "string" || !Object.hasOwn(descriptors[key], "value") || (!extra && !required.includes(key))) throw Error();
  }
  if (required.some(key => !Object.hasOwn(descriptors, key))) throw Error();
  return Object.fromEntries(Object.entries(descriptors).map(([key, descriptor]) => [key, descriptor.value]));
}
function integer(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max;
}
function absoluteDate(value: unknown): value is number {
  return integer(value, 1, maxDate) && Number.isFinite(new Date(value).getTime());
}
function isId(value: unknown): value is string { return typeof value === "string" && id.test(value); }
function isDigest(value: unknown): value is string { return typeof value === "string" && digest.test(value); }
function isModel(value: unknown): value is ModelAccessPolicy["model"] {
  return value === "deepseek-flash" || value === "deepseek-v4-pro";
}
function isValidity(value: unknown): value is AuthorizationValidity {
  return typeof value === "string" && validities.has(value as AuthorizationValidity);
}
function limits(value: Data): boolean {
  return integer(value.maxRequests, 1, MAX_REQUESTS) && integer(value.maxInputTokens, 1, MAX_TOKEN_LIMIT) &&
    integer(value.maxOutputTokens, 1, MAX_TOKEN_LIMIT);
}
function safe<T>(code: ConstructorParameters<typeof ModelAccessError>[0], fn: () => T): T {
  try { return fn(); } catch { return fail(code); }
}

export function safeRunId(value: unknown): string {
  if (typeof value !== "string" || !runIdPattern.test(value)) fail("not_found");
  return value;
}
export function safeKey(value: unknown): string {
  if (!isId(value)) fail("invalid_idempotency_key");
  return value;
}
export function snapshotPolicy(value: unknown): Readonly<ModelAccessPolicy> {
  return safe("invalid_configuration", () => {
    const x = record(value, ["provider", "model", "policyVersion", "maxRequests", "maxInputTokens", "maxOutputTokens", "maxLifetimeMs"], false);
    if (x.provider !== "deepseek" || !isModel(x.model) || !isId(x.policyVersion) || !limits(x) ||
      !integer(x.maxLifetimeMs, 1, MAX_AUTHORIZATION_LIFETIME_MS)) throw Error();
    return Object.freeze({ provider: x.provider, model: x.model, policyVersion: x.policyVersion,
      maxRequests: x.maxRequests, maxInputTokens: x.maxInputTokens, maxOutputTokens: x.maxOutputTokens,
      maxLifetimeMs: x.maxLifetimeMs }) as ModelAccessPolicy;
  });
}
export function snapshotActor(value: unknown, write: boolean): ActorContext {
  const actor = safe("unauthorized", () => {
    const x = record(value, ["userId", "source", "permissions"], false);
    if (!isId(x.userId) || x.source !== "session" || !Array.isArray(x.permissions) ||
      Object.getPrototypeOf(x.permissions) !== Array.prototype || x.permissions.length > 256) throw Error();
    const descriptors = Object.getOwnPropertyDescriptors(x.permissions);
    if (Reflect.ownKeys(x.permissions).length !== x.permissions.length + 1) throw Error();
    const permissions: string[] = [];
    for (let i = 0; i < x.permissions.length; i++) {
      const d = descriptors[String(i)];
      if (!d || !Object.hasOwn(d, "value") || !isId(d.value)) throw Error();
      permissions.push(d.value);
    }
    return Object.freeze({ userId: x.userId, source: "session" as const, permissions: Object.freeze(permissions) });
  });
  if (write && !actor.permissions.includes("agent.model.authorize")) fail("forbidden");
  return actor;
}
/** 首次await前只做精确形状和基础类型快照，原key须先比较确认值。 */
export function snapshotConfirmationShape(value: unknown): Readonly<AuthorizationConfirmation> {
  return safe("invalid_authorization", () => {
    const x = record(value, ["expectedRunRevision", "planDigest", "policyVersion", "maxRequests", "maxInputTokens", "maxOutputTokens", "expiresAt"], false);
    if (![x.expectedRunRevision, x.maxRequests, x.maxInputTokens, x.maxOutputTokens, x.expiresAt].every(v =>
      typeof v === "number" && Number.isSafeInteger(v)) || typeof x.planDigest !== "string" || typeof x.policyVersion !== "string") throw Error();
    return Object.freeze({ expectedRunRevision: x.expectedRunRevision, planDigest: x.planDigest,
      policyVersion: x.policyVersion, maxRequests: x.maxRequests, maxInputTokens: x.maxInputTokens,
      maxOutputTokens: x.maxOutputTokens, expiresAt: x.expiresAt }) as AuthorizationConfirmation;
  });
}
export function snapshotConfirmation(value: unknown): Readonly<AuthorizationConfirmation> {
  return safe("invalid_authorization", () => {
    const x = snapshotConfirmationShape(value);
    if (!integer(x.expectedRunRevision, 0, maxRevision) || !isDigest(x.planDigest) || !isId(x.policyVersion) ||
      !limits(x as unknown as Data) || !absoluteDate(x.expiresAt)) throw Error();
    return x;
  });
}
function checkedRun(value: unknown, runId: string): Data {
  const outer = record(value, ["run"]);
  const x = record(outer.run, ["id", "userId", "status", "revision", "planDigest"]);
  if (x.id !== runId || !isId(x.userId)) throw Error();
  return x;
}
export function snapshotRun(value: unknown, actor: ActorContext, runId: string): PublicModelRun {
  let x: Data;
  try { x = checkedRun(value, runId); } catch { return fail("service_unavailable"); }
  if (x.userId !== actor.userId) fail("not_found");
  return safe("service_unavailable", () => {
    if (typeof x.status !== "string" || !statuses.has(x.status as RunStatus) ||
      !integer(x.revision, 0, maxRevision) || !isDigest(x.planDigest)) throw Error();
    return { id: runId, status: x.status as RunStatus, revision: x.revision, planDigest: x.planDigest };
  });
}
function authorization(value: unknown, actor: ActorContext, runId: string, authorizationId?: string): ModelAuthorization {
  const x = record(value, ["id", "userId", "runId", "clientRequestId", "requestDigest", "provider", "model", "policyVersion",
    "expectedRunRevision", "planDigest", "maxRequests", "maxInputTokens", "maxOutputTokens", "expiresAt", "revision", "createdAt", "revokedAt"]);
  if (x.userId !== actor.userId) fail("not_found");
  if (x.runId !== runId || (authorizationId !== undefined && x.id !== authorizationId) ||
    !isId(x.id) || !isId(x.userId) || !isId(x.runId) || !isId(x.clientRequestId) || !isDigest(x.requestDigest) ||
    x.provider !== "deepseek" || !isModel(x.model) || !isId(x.policyVersion) ||
    !integer(x.expectedRunRevision, 0, maxRevision) || !isDigest(x.planDigest) || !limits(x) ||
    !absoluteDate(x.expiresAt) || !integer(x.revision, 1, maxRevision) || !absoluteDate(x.createdAt) ||
    (x.revokedAt !== null && !absoluteDate(x.revokedAt)) || x.expiresAt <= x.createdAt ||
    (x.revokedAt !== null && x.revokedAt < x.createdAt)) throw Error();
  return { id: x.id, userId: x.userId, runId: x.runId, clientRequestId: x.clientRequestId,
    requestDigest: x.requestDigest, provider: x.provider, model: x.model, policyVersion: x.policyVersion,
    expectedRunRevision: x.expectedRunRevision, planDigest: x.planDigest, maxRequests: x.maxRequests,
    maxInputTokens: x.maxInputTokens, maxOutputTokens: x.maxOutputTokens, expiresAt: x.expiresAt,
    revision: x.revision, createdAt: x.createdAt, revokedAt: x.revokedAt } as ModelAuthorization;
}
export function snapshotAuthorization(value: unknown, actor: ActorContext, runId: string, authorizationId?: string): ModelAuthorization {
  try { return authorization(value, actor, runId, authorizationId); }
  catch (error) { if (error instanceof ModelAccessError && error.code === "not_found") throw error; return fail("service_unavailable"); }
}
function accounting(value: unknown, raw: boolean): PublicModelAccounting {
  const x = record(value, ["requestAttempts", raw ? "inputTokensDecimal" : "accountedInputTokensDecimal",
    raw ? "outputTokensDecimal" : "accountedOutputTokensDecimal", "unresolved", "overage"]);
  const input = raw ? x.inputTokensDecimal : x.accountedInputTokensDecimal;
  const output = raw ? x.outputTokensDecimal : x.accountedOutputTokensDecimal;
  if (!integer(x.requestAttempts, 0, MAX_REQUESTS) || typeof input !== "string" || !decimal.test(input) ||
    typeof output !== "string" || !decimal.test(output) || typeof x.unresolved !== "boolean" || typeof x.overage !== "boolean") throw Error();
  return { requestAttempts: x.requestAttempts, accountedInputTokensDecimal: input,
    accountedOutputTokensDecimal: output, unresolved: x.unresolved, overage: x.overage };
}
export function snapshotLedger(value: unknown, actor: ActorContext, runId: string): {
  authorization: ModelAuthorization | null; validity: AuthorizationValidity | null; accounting: PublicModelAccounting;
} {
  try {
    const x = record(value, ["authorization", "validity", "accounting", "attempts"]);
    const auth = x.authorization === null ? null : snapshotAuthorization(x.authorization, actor, runId);
    if ((auth === null && x.validity !== null) || (auth !== null && !isValidity(x.validity)) ||
      (auth !== null && x.validity === "active" && auth.revokedAt !== null) ||
      (auth !== null && x.validity === "revoked" && auth.revokedAt === null)) throw Error();
    return { authorization: auth, validity: x.validity as AuthorizationValidity | null,
      accounting: accounting(x.accounting, true) };
  } catch (error) {
    if (error instanceof ModelAccessError && error.code === "not_found") throw error;
    return fail("service_unavailable");
  }
}
export function publicAuthorization(auth: ModelAuthorization, validity: AuthorizationValidity): PublicModelAuthorization {
  return safe("service_unavailable", () => {
    const a = record(auth, ["id", "userId", "runId", "clientRequestId", "requestDigest", "provider", "model", "policyVersion",
      "expectedRunRevision", "planDigest", "maxRequests", "maxInputTokens", "maxOutputTokens", "expiresAt", "revision", "createdAt", "revokedAt"]);
    const copied = authorization(a, { userId: a.userId as string, source: "session", permissions: [] }, a.runId as string);
    if (!isValidity(validity) || (validity === "active" && copied.revokedAt !== null) ||
      (validity === "revoked" && copied.revokedAt === null)) throw Error();
    return { id: copied.id, runId: copied.runId, provider: copied.provider, model: copied.model,
      policyVersion: copied.policyVersion, planDigest: copied.planDigest, revision: copied.revision,
      limits: { maxRequests: copied.maxRequests, maxInputTokens: copied.maxInputTokens, maxOutputTokens: copied.maxOutputTokens },
      createdAt: copied.createdAt, expiresAt: copied.expiresAt, revokedAt: copied.revokedAt, validity };
  });
}
export function publicPolicy(policy: Readonly<ModelAccessPolicy>): PublicModelPolicy {
  const p = safe("service_unavailable", () => snapshotPolicy(policy));
  return { provider: p.provider, model: p.model, policyVersion: p.policyVersion,
    limits: { maxRequests: p.maxRequests, maxInputTokens: p.maxInputTokens, maxOutputTokens: p.maxOutputTokens },
    maxLifetimeMs: p.maxLifetimeMs,
    units: { requestAttempts: "requests", inputTokens: "tokens", outputTokens: "tokens" },
    monetaryBudget: "not_configured" };
}
function publicAuth(value: unknown, runId: string): PublicModelAuthorization {
  const x = record(value, ["id", "runId", "provider", "model", "policyVersion", "planDigest", "revision", "limits",
    "createdAt", "expiresAt", "revokedAt", "validity"]);
  const l = record(x.limits, ["maxRequests", "maxInputTokens", "maxOutputTokens"]);
  if (!isId(x.id) || x.runId !== runId || x.provider !== "deepseek" || !isModel(x.model) ||
    !isId(x.policyVersion) || !isDigest(x.planDigest) || !integer(x.revision, 1, maxRevision) || !limits(l) ||
    !absoluteDate(x.createdAt) || !absoluteDate(x.expiresAt) || x.expiresAt <= x.createdAt ||
    (x.revokedAt !== null && (!absoluteDate(x.revokedAt) || x.revokedAt < x.createdAt)) || !isValidity(x.validity) ||
    (x.validity === "active" && x.revokedAt !== null) || (x.validity === "revoked" && x.revokedAt === null)) throw Error();
  return { id: x.id, runId, provider: x.provider, model: x.model, policyVersion: x.policyVersion,
    planDigest: x.planDigest, revision: x.revision,
    limits: { maxRequests: l.maxRequests, maxInputTokens: l.maxInputTokens, maxOutputTokens: l.maxOutputTokens },
    createdAt: x.createdAt, expiresAt: x.expiresAt, revokedAt: x.revokedAt, validity: x.validity } as PublicModelAuthorization;
}
function publicPolicyClean(value: unknown): PublicModelPolicy {
  const x = record(value, ["provider", "model", "policyVersion", "limits", "maxLifetimeMs", "units", "monetaryBudget"]);
  const l = record(x.limits, ["maxRequests", "maxInputTokens", "maxOutputTokens"]);
  const u = record(x.units, ["requestAttempts", "inputTokens", "outputTokens"]);
  if (x.provider !== "deepseek" || !isModel(x.model) || !isId(x.policyVersion) || !limits(l) ||
    !integer(x.maxLifetimeMs, 1, MAX_AUTHORIZATION_LIFETIME_MS) || u.requestAttempts !== "requests" ||
    u.inputTokens !== "tokens" || u.outputTokens !== "tokens" || x.monetaryBudget !== "not_configured") throw Error();
  return { provider: x.provider, model: x.model, policyVersion: x.policyVersion,
    limits: { maxRequests: l.maxRequests, maxInputTokens: l.maxInputTokens, maxOutputTokens: l.maxOutputTokens },
    maxLifetimeMs: x.maxLifetimeMs, units: { requestAttempts: "requests", inputTokens: "tokens", outputTokens: "tokens" },
    monetaryBudget: "not_configured" } as PublicModelPolicy;
}
export function cleanReview(value: unknown, runId: string): ModelAccessReview {
  return safe("service_unavailable", () => {
    const x = record(value, ["run", "policy", "authorization", "accounting"]);
    const r = record(x.run, ["id", "status", "revision", "planDigest"]);
    if (r.id !== runId || typeof r.status !== "string" || !statuses.has(r.status as RunStatus) ||
      !integer(r.revision, 0, maxRevision) || !isDigest(r.planDigest)) throw Error();
    const auth = x.authorization === null ? null : publicAuth(x.authorization, runId);
    return { run: { id: runId, status: r.status as RunStatus, revision: r.revision, planDigest: r.planDigest },
      policy: publicPolicyClean(x.policy), authorization: auth, accounting: accounting(x.accounting, false) };
  });
}
export function cleanAuthorizationReceipt(value: unknown, runId: string): ModelAuthorizationReceipt {
  return safe("service_unavailable", () => {
    const x = record(value, ["authorization", "created", "validity"]);
    const auth = publicAuth(x.authorization, runId);
    if (typeof x.created !== "boolean" || x.validity !== auth.validity) throw Error();
    return { authorization: auth, created: x.created, validity: auth.validity };
  });
}
export function cleanRevocationReceipt(value: unknown, runId: string): ModelRevocationReceipt {
  return safe("service_unavailable", () => {
    const x = record(value, ["authorization", "validity"]);
    const auth = publicAuth(x.authorization, runId);
    if (x.validity !== "revoked" || auth.validity !== "revoked" || auth.revokedAt === null) throw Error();
    return { authorization: auth, validity: "revoked" };
  });
}
