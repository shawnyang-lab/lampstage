import { sha256, type SingleCall } from "../../video-calls/contract";

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.entries(value).filter(([, v]) => v !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
  return JSON.stringify(value);
}
export const directDigest = (value: unknown) => sha256(canonical(value));
export const frozenCallDigest = (call: SingleCall) => directDigest({ input: call.input, ...(call.version === 1 ? { motion: call.motion } : {}), references: call.references,
  input_digest: call.input_digest, quote_credits: call.quote_credits, max_credits: call.max_credits, billing: call.billing });
