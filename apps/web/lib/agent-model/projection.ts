import type { DeepSeekModel, JsonObject, JsonValue, Projection, Usage } from "./contracts";
import { projectUsage } from "./usage";

const idPattern = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
const forbiddenKeys = new Set(["__proto__", "constructor", "prototype"]);

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function own(value: Record<string, unknown>, key: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  if (descriptor && !("value" in descriptor)) throw new TypeError("invalid_data");
  return descriptor?.value;
}

function rebuild(value: unknown, depth: number, budget: { nodes: number }): JsonValue {
  budget.nodes += 1;
  if (depth > 24 || budget.nodes > 10000) throw new TypeError("invalid_json");
  if (value === null || typeof value === "boolean") return value;
  if (typeof value === "string") {
    if (value.length > 262144) throw new TypeError("invalid_json");
    return value;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value) || (Number.isInteger(value) && !Number.isSafeInteger(value))) {
      throw new TypeError("invalid_json");
    }
    return value;
  }
  if (Array.isArray(value)) return value.map((entry) => rebuild(entry, depth + 1, budget));
  if (!record(value)) throw new TypeError("invalid_json");
  const keys = Object.keys(value);
  if (keys.length > 128) throw new TypeError("invalid_json");
  const result: JsonObject = {};
  for (const key of keys) {
    if (key.length > 128 || forbiddenKeys.has(key)) throw new TypeError("invalid_json");
    Object.defineProperty(result, key, {
      value: rebuild(own(value, key), depth + 1, budget),
      enumerable: true, writable: true, configurable: true,
    });
  }
  return result;
}

/** 非流式 completion 的严格最小投影；不返回供应商原始对象。 */
export function projectCompletion(value: unknown, expectedModel: DeepSeekModel): Projection {
  let usage: Usage | undefined;
  try {
    if (!record(value)) return { ok: false, code: "invalid_response" };
    const rawUsage = own(value, "usage");
    if (rawUsage !== undefined) usage = projectUsage(rawUsage);
    const fail = (code: Exclude<Projection, { ok: true }>["code"]): Projection =>
      usage === undefined ? { ok: false, code } : { ok: false, code, usage };

    if (own(value, "object") !== "chat.completion") return fail("invalid_response");
    const id = own(value, "id");
    if (typeof id !== "string" || !idPattern.test(id)) return fail("invalid_response");
    const model = own(value, "model");
    if (model !== "deepseek-flash" && model !== "deepseek-v4-pro") return fail("invalid_response");
    if (model !== expectedModel) return fail("model_mismatch");

    const choices = own(value, "choices");
    if (!Array.isArray(choices) || choices.length !== 1 || !record(choices[0])) return fail("invalid_choice");
    const choice = choices[0];
    if (own(choice, "index") !== 0 || own(choice, "finish_reason") !== "stop") return fail("invalid_choice");
    const message = own(choice, "message");
    if (!record(message) || own(message, "role") !== "assistant" ||
      Object.prototype.hasOwnProperty.call(message, "tool_calls")) return fail("invalid_choice");
    const content = own(message, "content");
    if (typeof content !== "string" || content.trim().length === 0) return fail("invalid_content");

    let parsed: unknown;
    try { parsed = JSON.parse(content); } catch { return fail("invalid_json"); }
    if (!record(parsed)) return fail("invalid_json");
    try {
      const json = rebuild(parsed, 0, { nodes: 0 }) as JsonObject;
      return { ok: true, json, usage: usage ?? projectUsage(undefined), providerRequestId: id, model };
    } catch { return fail("invalid_json"); }
  } catch {
    return usage === undefined
      ? { ok: false, code: "invalid_response" }
      : { ok: false, code: "invalid_response", usage };
  }
}
