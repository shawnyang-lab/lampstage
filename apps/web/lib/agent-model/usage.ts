import type { Usage } from "./contracts";

const empty = (state: Usage["state"]): Usage => ({
  source: "provider_reported",
  state,
  inputTokens: null,
  outputTokens: null,
  totalTokens: null,
  cacheHitTokens: null,
  cacheMissTokens: null,
});

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function own(value: Record<string, unknown>, key: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  if (descriptor && !("value" in descriptor)) throw new TypeError("invalid_usage");
  return descriptor?.value;
}

function count(value: unknown): number | null | "invalid" {
  if (value === undefined || value === null) return null;
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : "invalid";
}

/** 只读取明确列出的供应商计数字段，异常对象降级为无效用量。 */
export function projectUsage(value: unknown): Usage {
  try {
    if (value === undefined || value === null) return empty("missing");
    if (!record(value)) return empty("invalid");

    const input = count(own(value, "prompt_tokens"));
    const output = count(own(value, "completion_tokens"));
    const total = count(own(value, "total_tokens"));
    const rootHit = count(own(value, "prompt_cache_hit_tokens"));
    const miss = count(own(value, "prompt_cache_miss_tokens"));
    const details = own(value, "prompt_tokens_details");
    const detailHit = details === undefined || details === null
      ? null
      : record(details) ? count(own(details, "cached_tokens")) : "invalid";
    if (input === "invalid" || output === "invalid" || total === "invalid" ||
      rootHit === "invalid" || miss === "invalid" || detailHit === "invalid") return empty("invalid");

    const hit = rootHit === null ? detailHit : rootHit;
    if (rootHit !== null && detailHit !== null && rootHit !== detailHit) return empty("invalid");
    if (total !== null) {
      if (input !== null && input > total) return empty("invalid");
      if (output !== null && output > total) return empty("invalid");
      if (hit !== null && hit > total) return empty("invalid");
      if (miss !== null && miss > total) return empty("invalid");
    }
    if (hit !== null && miss !== null) {
      const cacheSum = hit + miss;
      if (!Number.isSafeInteger(cacheSum)) return empty("invalid");
      if (input !== null && cacheSum !== input) return empty("invalid");
      if (total !== null && cacheSum > total) return empty("invalid");
    }
    if (input !== null) {
      if (hit !== null && hit > input) return empty("invalid");
      if (miss !== null && miss > input) return empty("invalid");
    }
    if (input !== null && output !== null) {
      const sum = input + output;
      if (!Number.isSafeInteger(sum) || (total !== null && total !== sum)) return empty("invalid");
    }
    // 仅作可行性检查，不把缓存推导的 input 或 total 写入投影。
    const exactInput = input ?? (hit !== null && miss !== null ? hit + miss : null);
    const minimumInput = exactInput ?? Math.max(hit ?? 0, miss ?? 0);
    if (output !== null) {
      const minimumTotal = minimumInput + output;
      if (!Number.isSafeInteger(minimumTotal) || (total !== null && minimumTotal > total)
        || (exactInput !== null && total !== null && minimumTotal !== total)) return empty("invalid");
    }

    const state = [input, output, total, hit, miss].every((item) => item !== null)
      ? "complete" : "missing";
    return {
      source: "provider_reported", state,
      inputTokens: input, outputTokens: output, totalTokens: total,
      cacheHitTokens: hit, cacheMissTokens: miss,
    };
  } catch {
    return empty("invalid");
  }
}
