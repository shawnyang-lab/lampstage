import type { ActorContext } from "../agent/contracts";
import { readModelAccessBody } from "./body";
import { ModelAccessError, type AccessCode, type ModelAccessHttpDependencies, type ModelAccessService } from "./contracts";
import { ACCESS_STATUS, accessFailure, boundPort, ownConfiguration } from "./errors";
import { cleanAuthorizationReceipt, cleanReview, cleanRevocationReceipt, safeKey,
  snapshotActor, snapshotConfirmationShape } from "./validation";

const headers = Object.freeze({ "Cache-Control": "private, no-store" });
const json = (value: unknown, status = 200, extra: Record<string, string> = {}) =>
  Response.json(value, { status, headers: { ...headers, ...extra } });

function trustedOrigin(value: unknown): string {
  try {
    if (typeof value !== "string") throw Error();
    const url = new URL(value);
    if (!["https:", "http:"].includes(url.protocol) || url.origin !== value || url.username || url.password) throw Error();
    return value;
  } catch { throw new ModelAccessError("invalid_configuration"); }
}
function userIdentity(value: unknown): Readonly<{ id: string }> {
  if (value === null) throw new ModelAccessError("unauthorized");
  try {
    if (!value || typeof value !== "object" || Array.isArray(value)
      || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) throw Error();
    const descriptors = Object.getOwnPropertyDescriptors(value);
    if (Reflect.ownKeys(value).some(key => typeof key !== "string")
      || Object.values(descriptors).some(d => !Object.hasOwn(d, "value"))) throw Error();
    const id = descriptors.id?.value;
    if (typeof id !== "string" || !/^[A-Za-z0-9_.:-]{1,128}$/.test(id)) throw Error();
    return Object.freeze({ id });
  } catch { throw new ModelAccessError("service_unavailable"); }
}
function actorFor(user: Readonly<{ id: string }>, permissions: unknown): ActorContext {
  try { return snapshotActor({ userId: user.id, source: "session", permissions }, false); }
  catch { throw new ModelAccessError("service_unavailable"); }
}

/** deadline只停止继续工作；已开始的端口和流清理仍必须真实settle。 */
function workScope(parent: AbortSignal, deadlineMs: number) {
  const controller = new AbortController();
  let stopped: "request_aborted" | "request_timeout" | undefined;
  const stop = (code: typeof stopped) => {
    if (stopped) return;
    stopped = code;
    controller.abort();
  };
  const onAbort = () => stop("request_aborted");
  parent.addEventListener("abort", onAbort, { once: true });
  if (parent.aborted) onAbort();
  const timer = setTimeout(() => stop("request_timeout"), deadlineMs);
  return {
    signal: controller.signal,
    check() { if (stopped) throw new ModelAccessError(stopped); },
    stoppedCode() { return stopped; },
    close() { clearTimeout(timer); parent.removeEventListener("abort", onAbort); },
  };
}
function route(request: Request) {
  if (request.url.includes("?") || request.url.includes("#")) throw new ModelAccessError("invalid_query");
  const pathname = new URL(request.url).pathname;
  const matched = /^\/api\/agent\/runs\/([A-Za-z0-9_-]{1,128})\/model-access(?:\/(authorize|revoke))?$/.exec(pathname);
  if (!matched) throw new ModelAccessError("not_found");
  return { runId: matched[1], action: matched[2] as "authorize" | "revoke" | undefined,
    method: matched[2] ? "POST" : "GET" };
}
function revocationId(body: Record<string, unknown>): string {
  const keys = Reflect.ownKeys(body), descriptor = Object.getOwnPropertyDescriptor(body, "authorizationId");
  if (keys.length !== 1 || keys[0] !== "authorizationId" || !descriptor || !Object.hasOwn(descriptor, "value")
    || typeof descriptor.value !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(descriptor.value)) {
    throw new ModelAccessError("invalid_authorization");
  }
  return descriptor.value;
}

/** 独立处理函数，未挂载任何route或dispatcher。 */
export function createModelAccessHandler(deps: ModelAccessHttpDependencies): (request: Request) => Promise<Response> {
  const config = ownConfiguration(deps, ["origin", "deadlineMs", "authenticate", "permissions", "service"]);
  const origin = trustedOrigin(config.origin), deadlineMs = config.deadlineMs ?? 10000;
  if (typeof deadlineMs !== "number" || !Number.isSafeInteger(deadlineMs) || deadlineMs < 1 || deadlineMs > 30000
    || typeof config.authenticate !== "function" || typeof config.permissions !== "function") throw new ModelAccessError("invalid_configuration");
  const authenticate = config.authenticate as ModelAccessHttpDependencies["authenticate"];
  const permissions = config.permissions as ModelAccessHttpDependencies["permissions"];
  const service: ModelAccessService | undefined = config.service === undefined ? undefined : Object.freeze({
    review: boundPort<ModelAccessService["review"]>(config.service, "review"),
    authorize: boundPort<ModelAccessService["authorize"]>(config.service, "authorize"),
    revoke: boundPort<ModelAccessService["revoke"]>(config.service, "revoke"),
  });

  return async (request: Request) => {
    const scope = workScope(request.signal, deadlineMs);
    try {
      scope.check();
      const target = route(request);
      if (request.method !== target.method) return json({ error: "method_not_allowed" }, 405, { Allow: target.method });
      const authenticated = await authenticate(request, scope.signal);
      scope.check();
      const user = userIdentity(authenticated);
      const resolvedPermissions = await permissions(user, scope.signal);
      scope.check();
      const actor = actorFor(user, resolvedPermissions);
      if (target.action) {
        if (request.headers.get("origin") !== origin) throw new ModelAccessError("invalid_origin");
        if (!actor.permissions.includes("agent.model.authorize")) throw new ModelAccessError("forbidden");
      }
      if (!service) throw new ModelAccessError("service_unavailable");
      scope.check();
      if (!target.action) {
        const result = await service.review(actor, target.runId, scope.signal);
        scope.check();
        const response = cleanReview(result, target.runId);
        scope.check();
        return json(response);
      }
      const key = target.action === "authorize" ? safeKey(request.headers.get("idempotency-key")) : undefined;
      const body = await readModelAccessBody(request, scope.signal);
      scope.check();
      if (target.action === "authorize") {
        const confirmation = snapshotConfirmationShape(body);
        const result = await service.authorize(actor, target.runId, key!, confirmation, scope.signal);
        scope.check();
        const response = cleanAuthorizationReceipt(result, target.runId);
        scope.check();
        return json(response);
      }
      const id = revocationId(body);
      const result = await service.revoke(actor, target.runId, id, scope.signal);
      scope.check();
      const response = cleanRevocationReceipt(result, target.runId);
      scope.check();
      return json(response);
    } catch (error) {
      const code: AccessCode = scope.stoppedCode() ?? accessFailure(error).code;
      return json({ error: code }, ACCESS_STATUS[code]);
    } finally { scope.close(); }
  };
}
