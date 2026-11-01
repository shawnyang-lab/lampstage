import { createHash } from "node:crypto";
import { NATIVE_PORTRAIT_RATIO_TOLERANCE } from "./image-models";
import type { NativeImageMedia } from "./providers/types";

const object = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
const positive = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value > 0;

/** 只投影已知测量字段；此函数校验声明，不代替解析器的完整解码。 */
function normalizedMedia(value: unknown): NativeImageMedia | null {
  const row = object(value);
  if (!row || !positive(row.width) || !positive(row.height) || row.width * row.height > 40_000_000 ||
    !positive(row.display_width) || !positive(row.display_height) || !positive(row.byte_length) || row.byte_length > 32 * 1024 * 1024 ||
    typeof row.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(row.sha256) ||
    typeof row.mime !== "string" || !["image/jpeg", "image/png", "image/webp"].includes(row.mime) || row.full_decode !== true) return null;
  const orientation = row.orientation;
  if (orientation !== null && !(typeof orientation === "number" && Number.isSafeInteger(orientation) && orientation >= 1 && orientation <= 8)) return null;
  const swapped = orientation !== null && orientation >= 5;
  if (row.display_width !== (swapped ? row.height : row.width) || row.display_height !== (swapped ? row.width : row.height)) return null;
  return { width: row.width, height: row.height, display_width: row.display_width, display_height: row.display_height,
    orientation, byte_length: row.byte_length, sha256: row.sha256, mime: row.mime, full_decode: true };
}

/** 将解析器的测量绑定到即将保存的原字节，忽略所有额外字段。 */
export function bindImageOutputMedia(bytes: Buffer, mime: string, value: unknown): NativeImageMedia | null {
  if (!Buffer.isBuffer(bytes)) return null;
  const media = normalizedMedia(value);
  if (!media || media.mime !== mime || media.byte_length !== bytes.length ||
    media.sha256 !== createHash("sha256").update(bytes).digest("hex")) return null;
  return media;
}

export function nativePortraitMedia(media: NativeImageMedia | null | undefined): boolean {
  const checked = normalizedMedia(media);
  return !!checked && Math.abs(checked.display_width * 16 - checked.display_height * 9)
    <= checked.display_height * 9 * NATIVE_PORTRAIT_RATIO_TOLERANCE;
}

/** 输出ID来自已完成归属校验的OutputImage关系，历史/坏/未知版本无测量就返回null。 */
export function recordedImageOutputMedia(metadata: unknown, outputId: string): NativeImageMedia | null {
  const root = object(object(metadata)?.image_output_media);
  if (!root || root.schema_version !== 1 || !Array.isArray(root.outputs) || root.outputs.length > 4) return null;
  const matches = root.outputs.map(object).filter(row => row?.output_id === outputId);
  return matches.length === 1 ? normalizedMedia(matches[0]?.media) : null;
}
