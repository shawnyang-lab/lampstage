import { imageGenerationAspects, type ImageSelectionOptions } from "./image-models";

/** 只控制新增写入；读取历史原生竖幅不依赖该开关。 */
export function nativePortraitEnabled(): boolean {
  return process.env.LAMPSTAGE_NATIVE_PORTRAIT_ENABLED === "true";
}

export function imageSelectionOptions(): ImageSelectionOptions {
  return { nativePortraitEnabled: nativePortraitEnabled() };
}

export function activeImageAspects() {
  return imageGenerationAspects(imageSelectionOptions());
}
