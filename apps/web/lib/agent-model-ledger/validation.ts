import type { ActorContext, ModelReply, Plan } from "../agent/contracts";
import { parseModelReply } from "../agent/model-client";
import { digest, validatePlan, validatePrivateJson } from "../agent/policy";
import { projectUsage } from "../agent-model/usage";
import type { Usage } from "../agent-model/contracts";
import {
  MAX_REQUESTS, MAX_TOKEN_LIMIT, ModelLedgerError,
  type AuthorizeInput, type DispatchHandle, type FrozenAction,
  type LedgerCode, type ModelEvidence, type PrepareInput, type ReceiptCode,
} from "./contracts";

const identifier = /^[A-Za-z0-9_.:-]{1,128}$/;
const policyVersion = /^[A-Za-z0-9_.:-]{1,128}$/;
const sha256 = /^[a-f0-9]{64}$/;
const requestId = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
const callId = /^[A-Za-z0-9_.-]{1,120}$/;
const maxRevision = 2_147_483_647;
const receiptCodes = new Set<ReceiptCode>([
  "invalid_configuration", "invalid_messages", "request_too_large", "aborted", "deadline_exceeded",
  "credential_unavailable", "credential_invalid", "transport_failed", "http_error", "invalid_response",
  "response_too_large", "model_mismatch", "invalid_choice", "invalid_content", "invalid_json",
  "unsafe_response", "connector_preflight_failed", "connector_unknown", "invalid_completion", "usage_unavailable",
]);
const preflightCodes = new Set<ReceiptCode>([
  "invalid_configuration", "invalid_messages", "request_too_large", "aborted", "deadline_exceeded",
  "credential_unavailable", "credential_invalid", "connector_preflight_failed",
]);

function fail(code: LedgerCode): never { throw new ModelLedgerError(code); }
type PlainRecord = Record<string, unknown>;
function exact(value: unknown, required: readonly string[], optional: readonly string[] = []): PlainRecord {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
    (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)) throw Error();
  const descriptors = Object.getOwnPropertyDescriptors(value);
  const keys = Reflect.ownKeys(value);
  if (keys.some(key => typeof key !== "string" || ![...required, ...optional].includes(key)) ||
    required.some(key => !Object.hasOwn(descriptors, key)) ||
    Object.values(descriptors).some(descriptor => !Object.hasOwn(descriptor, "value"))) throw Error();
  return Object.fromEntries(Object.entries(descriptors).map(([key, descriptor]) => [key, descriptor.value]));
}
/** 先复制纯JSON数据，拒绝getter、继承元素、稀疏数组和toJSON等动态行为。 */
function jsonCopy(value: unknown, maxBytes = 262144): unknown {
  let nodes = 0;
  function copy(v: unknown, depth: number): unknown {
    if (++nodes > 10000 || depth > 32) throw Error();
    if (v === null || typeof v === "boolean" || typeof v === "string") return v;
    if (typeof v === "number" && Number.isFinite(v)) return v;
    if (!v || typeof v !== "object") throw Error();
    if (Array.isArray(v)) {
      if (Object.getPrototypeOf(v) !== Array.prototype || v.length > 10000) throw Error();
      const descriptors = Object.getOwnPropertyDescriptors(v);
      if (Reflect.ownKeys(v).length !== v.length + 1) throw Error();
      const result: unknown[] = [];
      for (let i = 0; i < v.length; i++) {
        const descriptor = descriptors[String(i)];
        if (!descriptor || !("value" in descriptor)) throw Error();
        result.push(copy(descriptor.value, depth + 1));
      }
      return result;
    }
    if (Object.getPrototypeOf(v) !== Object.prototype && Object.getPrototypeOf(v) !== null) throw Error();
    const descriptors = Object.getOwnPropertyDescriptors(v);
    const result = Object.create(null) as PlainRecord;
    for (const key of Reflect.ownKeys(v)) {
      if (typeof key !== "string" || !("value" in descriptors[key])) throw Error();
      result[key] = copy(descriptors[key].value, depth + 1);
    }
    return result;
  }
  const result = copy(value, 0);
  if (Buffer.byteLength(JSON.stringify(result), "utf8") > maxBytes) throw Error();
  return result;
}
function boundedInteger(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max;
}
function scope(input: PlainRecord): boolean {
  return input.provider === "deepseek" && ["deepseek-flash", "deepseek-v4-pro"].includes(input.model as string) &&
    typeof input.policyVersion === "string" && policyVersion.test(input.policyVersion);
}
function isIdentifier(value: unknown): value is string { return typeof value === "string" && identifier.test(value); }
function isDigest(value: unknown): value is string { return typeof value === "string" && sha256.test(value); }
function isCode(value: unknown): value is ReceiptCode { return typeof value === "string" && receiptCodes.has(value as ReceiptCode); }

export function assertIdentifier(value: unknown): asserts value is string {
  if (!isIdentifier(value)) fail("not_found");
}
export function assertRunningSignal(signal?: AbortSignal): void {
  try { if (signal?.aborted) fail("request_aborted"); }
  catch { fail("request_aborted"); }
}
export function assertActor(actor: unknown, permission: "authorize" | "execute" | "read"): asserts actor is ActorContext {
  let body: PlainRecord;
  try {
    body = exact(jsonCopy(actor, 65536), ["userId", "source", "permissions"]);
    if (!isIdentifier(body.userId) || !["session", "api_key", "worker"].includes(body.source as string) ||
      !Array.isArray(body.permissions) || body.permissions.length > 256 ||
      body.permissions.some(p => typeof p !== "string" || !policyVersion.test(p))) fail("not_found");
  } catch { fail("not_found"); }
  if (permission === "authorize" && (body.source !== "session" || !body.permissions.includes("agent.model.authorize"))) fail("forbidden");
  if (permission === "execute" && !body.permissions.includes("agent.model.execute")) fail("forbidden");
}
export function normalizeActor(actor: ActorContext, permission: "authorize" | "execute" | "read"): ActorContext {
  assertActor(actor, permission);
  const copied = jsonCopy(actor, 65536) as ActorContext;
  return { userId: copied.userId, source: copied.source, permissions: [...copied.permissions] };
}

export function normalizeAuthorization(value: unknown): AuthorizeInput {
  try {
    const x = exact(value, ["runId", "clientRequestId", "expectedRunRevision", "planDigest", "provider", "model",
      "policyVersion", "maxRequests", "maxInputTokens", "maxOutputTokens", "expiresAt"]);
    if (!isIdentifier(x.runId) || !isIdentifier(x.clientRequestId) || !boundedInteger(x.expectedRunRevision, 0, maxRevision) ||
      !isDigest(x.planDigest) || !scope(x) || !boundedInteger(x.maxRequests, 1, MAX_REQUESTS) ||
      !boundedInteger(x.maxInputTokens, 1, MAX_TOKEN_LIMIT) || !boundedInteger(x.maxOutputTokens, 1, MAX_TOKEN_LIMIT) ||
      !boundedInteger(x.expiresAt, 1, Number.MAX_SAFE_INTEGER) || Number.isNaN(new Date(x.expiresAt).getTime())) throw Error();
    return x as unknown as AuthorizeInput;
  } catch { fail("invalid_authorization"); }
}

export function normalizePrepare(value: unknown): PrepareInput {
  try {
    const x = exact(value, ["turnId", "authorizationId", "authorizationRevision", "requestDigest", "requestVersion",
      "provider", "model", "policyVersion", "reservedInputTokens", "reservedOutputTokens"]);
    if (!isIdentifier(x.turnId) || !isIdentifier(x.authorizationId) || !boundedInteger(x.authorizationRevision, 1, maxRevision) ||
      !isDigest(x.requestDigest) || typeof x.requestVersion !== "string" || !policyVersion.test(x.requestVersion) || !scope(x) ||
      !boundedInteger(x.reservedInputTokens, 0, MAX_TOKEN_LIMIT) || !boundedInteger(x.reservedOutputTokens, 0, MAX_TOKEN_LIMIT)) throw Error();
    return x as unknown as PrepareInput;
  } catch { fail("invalid_attempt"); }
}

export function normalizeHandle(value: unknown): DispatchHandle {
  try {
    const x = exact(value, ["version", "userId", "runId", "attemptId", "turnId", "authorizationId", "requestDigest",
      "identityDigest", "submissionId", "submissionWorkerId", "submissionFence"]);
    if (x.version !== 1 || ![x.userId, x.runId, x.attemptId, x.turnId, x.authorizationId, x.submissionId, x.submissionWorkerId].every(isIdentifier) ||
      !isDigest(x.requestDigest) || !isDigest(x.identityDigest) || !boundedInteger(x.submissionFence, 1, maxRevision)) throw Error();
    return x as unknown as DispatchHandle;
  } catch { fail("invalid_handle"); }
}

export function freezeActions(plan: Plan): FrozenAction[] {
  try {
    plan = jsonCopy(plan) as Plan;
    if (!plan || !Array.isArray(plan.actions) || plan.actions.length > 40) throw Error();
    validatePlan(plan);
    const result = plan.actions.map(action => ({ actionKey: action.actionKey, toolName: action.toolName, inputDigest: digest(action.input) }));
    if (Buffer.byteLength(JSON.stringify(result), "utf8") > 16_384) throw Error();
    return result;
  } catch { fail("invalid_attempt"); }
}

function normalizeUsage(value: unknown): Usage | null {
  if (value === null) return null;
  const u = exact(value, ["source", "state", "inputTokens", "outputTokens", "totalTokens", "cacheHitTokens", "cacheMissTokens"]);
  if (u.source !== "provider_reported" || !["complete", "missing", "invalid"].includes(u.state as string)) throw Error();
  const fields = [u.inputTokens, u.outputTokens, u.totalTokens, u.cacheHitTokens, u.cacheMissTokens];
  if (u.state === "invalid") return projectUsage({ prompt_tokens: -1 });
  if (fields.some(v => v !== null && !boundedInteger(v, 0, Number.MAX_SAFE_INTEGER))) return projectUsage({ prompt_tokens: -1 });
  const projected = projectUsage({ prompt_tokens: u.inputTokens, completion_tokens: u.outputTokens,
    total_tokens: u.totalTokens, prompt_cache_hit_tokens: u.cacheHitTokens, prompt_cache_miss_tokens: u.cacheMissTokens });
  return projected.state === u.state ? projected : projectUsage({ prompt_tokens: -1 });
}

function normalizeCompletion(value: unknown, actions: readonly FrozenAction[] | null): ModelReply | null {
  try {
    const raw = exact(jsonCopy(value), ["assistantText", "toolCalls"], ["finish"]);
    if (typeof raw.assistantText !== "string" || raw.assistantText.length > 16_000 ||
      !Array.isArray(raw.toolCalls) || raw.toolCalls.length > 40 ||
      Buffer.byteLength(JSON.stringify(raw), "utf8") > 256 * 1024) throw Error();
    const reply = parseModelReply(raw);
    validatePrivateJson(reply);
    const seenCalls = new Set<string>();
    const seenActions = new Set<string>();
    for (const item of reply.toolCalls) {
      const call = exact(item, ["toolCallId", "actionKey", "toolName", "input"]);
      if (typeof call.toolCallId !== "string" || !callId.test(call.toolCallId) || seenCalls.has(call.toolCallId) ||
        typeof call.actionKey !== "string" || seenActions.has(call.actionKey) ||
        (actions !== null && !actions.some(action => action.actionKey === call.actionKey && action.toolName === call.toolName && action.inputDigest === digest(call.input)))) throw Error();
      seenCalls.add(call.toolCallId);
      seenActions.add(call.actionKey);
    }
    return reply;
  } catch { return null; }
}

export function normalizeEvidence(value: unknown, actions: readonly FrozenAction[] | null): ModelEvidence {
  try {
    const base = exact(value, ["requestDigest", "kind"], ["source", "code", "outcome", "usage", "providerRequestId"]);
    if (!isDigest(base.requestDigest)) throw Error();
    if (base.kind === "not_submitted") {
      const x = exact(value, ["requestDigest", "kind", "source", "code"]);
      if (x.source !== "connector_preflight" || !isCode(x.code) || !preflightCodes.has(x.code)) throw Error();
      return x as ModelEvidence;
    }
    if (base.kind === "unknown") {
      const x = exact(value, ["requestDigest", "kind", "code"]);
      if (!isCode(x.code)) throw Error();
      return x as ModelEvidence;
    }
    if (base.kind !== "response_received") throw Error();
    const x = exact(value, ["requestDigest", "kind", "outcome", "usage", "providerRequestId"]);
    if (x.providerRequestId !== null && (typeof x.providerRequestId !== "string" || !requestId.test(x.providerRequestId))) throw Error();
    const usage = normalizeUsage(x.usage);
    const outcome = exact(x.outcome, ["kind"], ["reply", "code"]);
    if (outcome.kind === "failure") {
      const failure = exact(x.outcome, ["kind", "code"]);
      if (!isCode(failure.code)) throw Error();
      return { requestDigest: x.requestDigest as string, kind: "response_received", outcome: failure as { kind: "failure"; code: ReceiptCode }, usage, providerRequestId: x.providerRequestId as string | null };
    }
    if (outcome.kind !== "completion") throw Error();
    const completion = exact(x.outcome, ["kind", "reply"]);
    const reply = normalizeCompletion(completion.reply, actions);
    return { requestDigest: x.requestDigest as string, kind: "response_received",
      outcome: reply ? { kind: "completion", reply } : { kind: "failure", code: "invalid_completion" },
      usage, providerRequestId: x.providerRequestId as string | null };
  } catch { fail("invalid_evidence"); }
}
