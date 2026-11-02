import type { CollectorIdentity } from "../backend-runtime/collector";

/** 输出验收仅要求竖屏与目标时长±1秒；完整解码、几何与资源门禁另行保留。 */
export const DIRECT_OUTPUT_POLICY = "portrait-fit-pad-v2" as const;
export const DIRECT_OUTPUT_DURATION_TOLERANCE_SECONDS = 1;
export type DirectOutputPolicy = typeof DIRECT_OUTPUT_POLICY;
export function matchesDirectOutput(identity: CollectorIdentity, candidate: { duration: number; width: number; height: number }): boolean {
  return Number.isFinite(identity.requestedDuration) && identity.requestedDuration > 0 &&
    Number.isFinite(candidate.duration) && candidate.duration > 0 &&
    Math.abs(candidate.duration - identity.requestedDuration) <= DIRECT_OUTPUT_DURATION_TOLERANCE_SECONDS &&
    Number.isSafeInteger(candidate.width) && Number.isSafeInteger(candidate.height) && candidate.width > 0 && candidate.height > candidate.width &&
    candidate.width <= 8192 && candidate.height <= 8192 && candidate.width * candidate.height <= 16 * 1024 * 1024 &&
    (identity.outputPolicy === undefined || identity.outputPolicy === DIRECT_OUTPUT_POLICY);
}
