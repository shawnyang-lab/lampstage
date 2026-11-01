import type { AspectRatio as StoredAspectRatio } from "@prisma/client";
import type { AspectRatio } from "./providers/types";

const stored = {
  "1_1": "ratio_1_1", "4_5": "ratio_4_5", "16_9": "ratio_16_9", "9_16": "ratio_9_16",
} as const satisfies Record<AspectRatio, StoredAspectRatio>;

/** 完整保存请求意图；未知值不可默默落到横幅。 */
export function toStoredImageAspect(aspect: AspectRatio): StoredAspectRatio {
  if (typeof aspect !== "string" || !Object.prototype.hasOwnProperty.call(stored, aspect)) throw new Error("Unsupported image aspect.");
  return stored[aspect];
}

export function fromStoredImageAspect(value: unknown): AspectRatio | null {
  for (const [aspect, saved] of Object.entries(stored)) if (saved === value) return aspect as AspectRatio;
  return null;
}
