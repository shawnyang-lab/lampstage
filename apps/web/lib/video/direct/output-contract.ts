import type { CollectorIdentity } from "../backend-runtime/collector";

/** v2先按像素尺寸/时长选唯一原片；显式SAR必须为1且无显示变换。
 * 未指定SAR仅在探测确认无冲突DAR/显示矩阵/旋转时按原始像素网格解释，收据记录
 * pixelInterpretation=unspecified-square-pixels，原始SAR不被改写；输出再明确设为方形像素。
 */
export const DIRECT_OUTPUT_POLICY = "portrait-fit-pad-v2" as const;
export type DirectOutputPolicy = typeof DIRECT_OUTPUT_POLICY;
/** 这里只比较完整探测后的几何/时长；解码、SAR、旋转异常不得充当确定质量失败。 */
export function matchesDirectOutput(identity: CollectorIdentity, candidate: { duration: number; width: number; height: number }): boolean {
  if (!Number.isFinite(candidate.duration) || candidate.duration <= 0 || Math.abs(candidate.duration - identity.requestedDuration) > 0.5 ||
    !Number.isSafeInteger(candidate.width) || !Number.isSafeInteger(candidate.height) || candidate.width <= 0 || candidate.height <= 0) return false;
  if (identity.outputPolicy === undefined) return candidate.width === identity.width && candidate.height === identity.height;
  return identity.outputPolicy === DIRECT_OUTPUT_POLICY && identity.width === 720 && identity.height === 1280 &&
    candidate.width >= 720 && candidate.height >= 1280 && candidate.width <= 8192 && candidate.height <= 8192 &&
    Math.abs(candidate.width / candidate.height - 9 / 16) < 0.025;
}
