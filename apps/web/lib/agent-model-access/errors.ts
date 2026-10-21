import { AgentError } from "../agent/contracts";
import { ModelLedgerError } from "../agent-model-ledger/contracts";
import { ModelAccessError, type AccessCode } from "./contracts";

export const ACCESS_STATUS: Readonly<Record<AccessCode, number>> = Object.freeze({
  invalid_configuration: 503, unauthorized: 401, forbidden: 403, invalid_origin: 403, not_found: 404,
  invalid_query: 400, invalid_idempotency_key: 400, invalid_authorization: 400, policy_changed: 409,
  idempotency_conflict: 409, authorization_conflict: 409, revision_conflict: 409, plan_changed: 409,
  run_closed: 409, json_required: 415, invalid_json: 400, body_too_large: 413,
  request_aborted: 499, request_timeout: 504, service_unavailable: 503,
});

/** 只接受已知错误类的固定自有code；读取失败也不传播原异常。 */
export function accessFailure(error: unknown): ModelAccessError {
  try {
    if (error instanceof ModelAccessError || error instanceof ModelLedgerError || error instanceof AgentError) {
      const code = Object.getOwnPropertyDescriptor(error, "code")?.value;
      if (typeof code === "string" && Object.hasOwn(ACCESS_STATUS, code)) return new ModelAccessError(code as AccessCode);
    }
  } catch { /* 不访问未知异常的动态属性。 */ }
  return new ModelAccessError("service_unavailable");
}

export function checkAccessSignal(signal?: AbortSignal): void {
  if (signal?.aborted) throw new ModelAccessError("request_aborted");
}

/** 构造参数不触发getter；端口方法允许位于既有class原型上。 */
export function ownConfiguration(value: unknown, keys: readonly string[]): Record<string, unknown> {
  try {
    if (!value || typeof value !== "object" || Array.isArray(value)
      || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) throw Error();
    const descriptors = Object.getOwnPropertyDescriptors(value);
    if (Reflect.ownKeys(value).some(key => typeof key !== "string" || !keys.includes(key))
      || Object.values(descriptors).some(d => !Object.hasOwn(d, "value"))) throw Error();
    return Object.fromEntries(Object.entries(descriptors).map(([key, d]) => [key, d.value]));
  } catch { throw new ModelAccessError("invalid_configuration"); }
}

export function boundPort<T extends (...args: never[]) => unknown>(port: unknown, name: string): T {
  try {
    if (!port || (typeof port !== "object" && typeof port !== "function")) throw Error();
    let target: object | null = port;
    for (let depth = 0; target && depth < 8; depth++, target = Object.getPrototypeOf(target)) {
      const d = Object.getOwnPropertyDescriptor(target, name);
      if (d) {
        if (!Object.hasOwn(d, "value") || typeof d.value !== "function") throw Error();
        return d.value.bind(port) as T;
      }
    }
    throw Error();
  } catch { throw new ModelAccessError("invalid_configuration"); }
}
