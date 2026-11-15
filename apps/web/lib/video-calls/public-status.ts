import { isStoredVideoDuration } from "../video/duration";
import { FORMAL_SINGLE_CALL_BACKEND, FORMAL_ORIGINAL_BACKEND } from "../video/execution-policy";
import { originalInputDigest, type OriginalSingleCall } from "./original-contract";

/** Classification only. A marker never asserts that a valid SingleCall object exists. */
export function hasSingleCallMarker(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const data = value as Record<string, unknown>;
  return "singleCall" in data || "directBinding" in data || data.generationMode === "single_call" ||
    data.backendId === FORMAL_SINGLE_CALL_BACKEND || data.backendId === FORMAL_ORIGINAL_BACKEND || data.backendId === "hypit-single-call-v1";
}

const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const text = (value: unknown): value is string => typeof value === "string" && value.length > 0;
const assetId = (value: unknown) => typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value);
/** Read compatibility only: do not infer a charge, reauthorize, or change historical input identities. */
export function hasPublicSingleCallShape(value: unknown): boolean {
  if (record(value) && value.version === 2) {
    try {
      const call = value as unknown as OriginalSingleCall;
      return !("motion" in value) && call.kind === "single_call" && call.input.request_id === call.request_id && call.input.max_credits === call.max_credits &&
        originalInputDigest(call.input, call.references) === call.input_digest && record(call.billing) &&
        text(call.billing.mode) && typeof call.billing.charged_credits === "number" && typeof call.billing.refunded_credits === "number" && typeof call.quote_credits === "number";
    } catch { return false; }
  }
  if (!record(value) || value.version !== 1 || value.kind !== "single_call" || typeof value.request_id !== "string" || !/^[A-Za-z0-9._:-]{1,128}$/.test(value.request_id) ||
    typeof value.input_digest !== "string" || !/^[a-f0-9]{64}$/.test(value.input_digest) || !record(value.input) ||
    !record(value.billing) || !record(value.motion) || !Array.isArray(value.references)) return false;
  const input = value.input, billing = value.billing, motion = value.motion;
  return assetId(input.motion_asset_id) && text(input.prompt) && isStoredVideoDuration(input.duration) &&
    Array.isArray(input.reference_assets) && input.reference_assets.length >= 1 && input.reference_assets.length <= 6 &&
    input.reference_assets.every(ref => record(ref) && assetId(ref.asset_id)) &&
    assetId(motion.asset_id) && text(motion.key) && typeof motion.sha256 === "string" && /^[a-f0-9]{64}$/.test(motion.sha256) &&
    Number.isSafeInteger(motion.size_bytes) && (motion.size_bytes as number) > 0 && text(motion.mime) &&
    value.references.every(ref => record(ref) && assetId(ref.asset_id)) &&
    text(billing.mode) && typeof billing.charged_credits === "number" && typeof billing.refunded_credits === "number" &&
    typeof value.quote_credits === "number" && typeof value.max_credits === "number";
}

const stages = new Set([
  "等待单次视频生成", "等待工作进程", "单次生成完成，等待本地审阅", "生成未完成，实际扣款已退款",
  "提交或收取状态待核对，不会自动重投", "单次调用待核对", "生成配置待核对",
  "等待生成结果", "等待可用生成名额", "生成状态待核对，不会自动重投", "处理已中断，请核对已提交的任务",
  "等待查询原视频调用", "处理中", "模型处于使用高峰期，请耐心等候",
  "生成结果不符合约定，实际扣款已退款，不会自动重投",
  "上次生成超时，等待自动重试",
]);
const errors = new Set([
  "single_call_needs_reconciliation", "single_call_failed", "single_call_backend_unavailable",
  "pool_busy", "pool_unavailable", "waiting_result",
  "single_call_output_quality_failed", "model_at_capacity",
]);
/** Exact safe values only; internal free text is never reflected or used to infer execution authority. */
export function publicSingleCallText(value: unknown, kind: "stage" | "error"): string | null {
  if (value === null || value === undefined) return null;
  const allowed = kind === "stage" ? stages : errors;
  if (typeof value === "string" && allowed.has(value)) return value;
  return kind === "stage" ? "处理中" : "处理未完成，请稍后核对任务或联系支持。";
}
