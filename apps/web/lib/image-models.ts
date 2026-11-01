/** Customer names are separate from the provider's fixed API model IDs. Safe for client imports. */
/** Product policy, not a verified upstream limit for either model. */
export const APP_MAX_IMAGE_REFERENCES = 6;
/**
 * S6 供应商隐藏：`id` 是内部标识（数据库元数据、供应商适配器沿用，客户看不到）；
 * `publicId` / `name` 是唯一对外的模型名。对外响应只回显 publicId。
 */
export const IMAGE_MODELS = [
  { id: "nano_banana_21", publicId: "lampstage_standard", name: "创境·标准画质", apiModel: "gemini-nano-banana-2.1", maxReferences: APP_MAX_IMAGE_REFERENCES },
  { id: "image_25", publicId: "lampstage_hifi", name: "创境·高保真", apiModel: "gpt-image-2-c", maxReferences: APP_MAX_IMAGE_REFERENCES },
] as const;

export type ImageModelId = (typeof IMAGE_MODELS)[number]["id"];
export type PublicImageModelId = (typeof IMAGE_MODELS)[number]["publicId"];
export type ImageGenerationAspect = "1_1" | "9_16";
export type ImageSelectionOptions = { nativePortraitEnabled?: boolean };
export const NATIVE_PORTRAIT_RATIO_TOLERANCE = 0.01;
const SQUARE_ASPECTS = ["1_1"] as const;
const STANDARD_PORTRAIT_ASPECTS = ["1_1", "9_16"] as const;

/** 实现支持与发布开关分开；缺省沿用已分发的方图合同。 */
export function imageModelAspects(model: ImageModelId, options: ImageSelectionOptions = {}): readonly ImageGenerationAspect[] {
  return model === "nano_banana_21" && options?.nativePortraitEnabled === true
    ? STANDARD_PORTRAIT_ASPECTS : SQUARE_ASPECTS;
}

export function imageGenerationAspects(options: ImageSelectionOptions = {}): readonly ImageGenerationAspect[] {
  return imageModelAspects("nano_banana_21", options);
}
/** 对外默认模型（MCP schema、capabilities 使用）。 */
export const DEFAULT_IMAGE_MODEL: PublicImageModelId = "lampstage_standard";
/** 内部默认模型（供应商适配器使用）。 */
export const DEFAULT_INTERNAL_IMAGE_MODEL: ImageModelId = "nano_banana_21";
/** 旧对外 id（nano_banana_21 / image_25）的兼容截止日：2026-10-21 起 60 天。 */
export const LEGACY_IMAGE_MODEL_IDS_ACCEPTED_UNTIL = "2026-12-20";

/** 内部 id 判定（内部配置、历史元数据使用）。对外输入请用 normalizeImageModel。 */
export function isImageModelId(value: unknown): value is ImageModelId {
  return IMAGE_MODELS.some(model => model.id === value);
}

export function isPublicImageModelId(value: unknown): value is PublicImageModelId {
  return IMAGE_MODELS.some(model => model.publicId === value);
}

/** 对外输入：同时接受新 id 和兼容期内的旧 id，统一换成内部 id；不认识的返回 null。 */
export function normalizeImageModel(value: unknown): ImageModelId | null {
  const model = IMAGE_MODELS.find(item => item.publicId === value || item.id === value);
  return model ? model.id : null;
}

export function publicImageModelId(id: ImageModelId): PublicImageModelId {
  return getImageModel(id).publicId;
}

export function getImageModel(id: ImageModelId) {
  const model = IMAGE_MODELS.find(item => item.id === id);
  if (!model) throw new Error("Unsupported image model.");
  return model;
}

/** Legacy jobs have no recorded choice; never relabel their old outputs as a new model. */
export function recordedImageModel(metadata: unknown): ImageModelId | null {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return null;
  const value = (metadata as Record<string, unknown>).image_model;
  return isImageModelId(value) ? value : null;
}

/** 对外响应用：历史元数据里的内部 id 换成对外 id。 */
export function recordedPublicImageModel(metadata: unknown): PublicImageModelId | null {
  const id = recordedImageModel(metadata);
  return id === null ? null : publicImageModelId(id);
}

/** 标准竖幅仅由显式开关放行；高保真不继承另一模型的供应商参数。 */
export function validateImageSelection(model: unknown, aspect: unknown, imageSize?: unknown, options: ImageSelectionOptions = {}):
  | { ok: true; imageModel: ImageModelId; imageSize?: "2K" }
  | { ok: false; reason: "bad_image_model" | "unsupported_model_aspect" | "unsupported_model_image_size" } {
  const normalized = model === undefined ? DEFAULT_INTERNAL_IMAGE_MODEL : normalizeImageModel(model);
  if (normalized === null) return { ok: false, reason: "bad_image_model" };
  if (!imageModelAspects(normalized, options).some(value => value === aspect)) return { ok: false, reason: "unsupported_model_aspect" };
  const imageModel = normalized;
  // 显式2K仅用于已核对原生契约的标准画质；缺省请求保持原有字节形状。
  if (imageSize !== undefined && (imageSize !== "2K" || imageModel !== "nano_banana_21"))
    return { ok: false, reason: "unsupported_model_image_size" };
  return { ok: true, imageModel, ...(imageSize === "2K" ? { imageSize } : {}) };
}
