import { callAvailability } from "./service";

const PUBLIC_REASONS = new Set([
  "single_call_backend_unavailable", "original_backend_unavailable", "single_call_price_unconfigured",
  "video_generation_paused", "private_storage_unavailable", "single_call_worker_unavailable", "readiness_unavailable",
]);
type Check = (creditsUnlimited: boolean, original: boolean) => Promise<unknown>;
type ModeReadiness = { available: boolean; reasons: string[] };
const unavailable = (): ModeReadiness => ({ available: false, reasons: ["readiness_unavailable"] });

/** 只投射公开门禁结果；底层异常和额外字段均不得到达客户端。 */
async function checkMode(check: Check, creditsUnlimited: boolean, original: boolean): Promise<ModeReadiness> {
  try {
    const raw = await check(creditsUnlimited, original);
    if (!raw || typeof raw !== "object") return unavailable();
    const value = raw as { available?: unknown; reasons?: unknown };
    if (typeof value.available !== "boolean" || !Array.isArray(value.reasons)) return unavailable();
    if (!value.reasons.every(reason => typeof reason === "string")) return unavailable();
    const reasons = [...new Set(value.reasons.filter(reason => PUBLIC_REASONS.has(reason)))];
    if (reasons.length !== value.reasons.length) reasons.push("readiness_unavailable");
    if ((value.available && reasons.length) || (!value.available && !reasons.length)) return unavailable();
    return { available: value.available, reasons };
  } catch {
    console.warn("Video readiness check unavailable");
    return unavailable();
  }
}

/** 认证后的基础接单快照，不校验素材、余额或最终受理。 */
export async function readVideoReadiness(creditsUnlimited: boolean, check: Check = callAvailability, now: () => Date = () => new Date()) {
  const checked_at = now().toISOString();
  const reference_video = await checkMode(check, creditsUnlimited === true, false);
  const original_images = await checkMode(check, creditsUnlimited === true, true);
  return { contract_version: "lampstage-video-readiness@1" as const, checked_at, reference_video, original_images };
}
