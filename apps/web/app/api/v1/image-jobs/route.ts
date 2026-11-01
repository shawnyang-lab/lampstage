import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { createAndRunGenerationJob } from "@/lib/generation";
import { publicImageModelId, validateImageSelection } from "@/lib/image-models";
import { imageSelectionOptions } from "@/lib/image-portrait";
import { API_KEY_CREDIT_LIMIT_MESSAGE, apiJson, requireApiUser } from "@/lib/public-api";
import type { AspectRatio, PlatformStyle } from "@/lib/providers/types";
import { ImageInputError, imageOutputCount, parseImageReferences } from "@/lib/image-reference-contract";

export const runtime = "nodejs";
export const maxDuration = 300;

const VALID_PLATFORM = new Set<PlatformStyle>(["domestic_ecommerce", "brand_site"]);
const VALID_ASPECT = new Set<AspectRatio>(["1_1", "4_5", "16_9", "9_16"]);

export async function POST(request: NextRequest) {
  const auth = await requireApiUser(request);
  if ("response" in auth) return auth.response;
  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return apiJson({ error: "invalid_json" }, { status: 400 }); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return apiJson({ error: "invalid_json" }, { status: 400 });
  let referenceAssets, imageCount;
  try {
    referenceAssets = parseImageReferences(body);
    imageCount = imageOutputCount(body.image_count, referenceAssets !== undefined);
  } catch (error) {
    if (error instanceof ImageInputError) return apiJson({ error: error.code }, { status: error.status });
    throw error;
  }
  if (body.asset_id !== undefined && body.uploaded_asset_id !== undefined && body.asset_id !== body.uploaded_asset_id)
    return apiJson({ error: "ambiguous_image_references" }, { status: 400 });
  const assetId = referenceAssets?.[0].asset_id ?? (typeof body.uploaded_asset_id === "string" ? body.uploaded_asset_id : typeof body.asset_id === "string" ? body.asset_id : "");
  const platformStyle = typeof body.platform_style === "string" ? body.platform_style as PlatformStyle : "domestic_ecommerce";
  const aspectRatio = typeof body.aspect_ratio === "string" ? body.aspect_ratio as AspectRatio : "1_1";
  const customPrompt = typeof body.custom_prompt === "string" ? body.custom_prompt.trim() : "";
  const requestedSceneKind = body.scene_kind === "custom" || body.scene_kind === "recommended" || body.scene_kind === "template"
    ? body.scene_kind
    : undefined;
  // Public API 的最小通用输入是 source asset + custom_prompt；不要求先经过产品 profile。
  // 显式 scene_kind 仍按旧流程处理，保持兼容。
  const sceneKind = requestedSceneKind ?? (customPrompt ? "custom" : undefined);
  if (!assetId) return apiJson({ error: "missing_asset_id" }, { status: 400 });
  if (!VALID_PLATFORM.has(platformStyle)) return apiJson({ error: "bad_platform_style" }, { status: 400 });
  if (!VALID_ASPECT.has(aspectRatio)) return apiJson({ error: "bad_aspect_ratio" }, { status: 400 });
  const selection = validateImageSelection(body.image_model, aspectRatio, body.image_size, imageSelectionOptions());
  if (!selection.ok) return apiJson({ error: selection.reason }, { status: 400 });
  const result = await createAndRunGenerationJob({
    userId: auth.auth.user.id,
    apiKeyId: auth.auth.key.id,
    uploadedAssetId: assetId,
    referenceAssets,
    sceneKind,
    templateId: typeof body.template_id === "string" ? body.template_id : undefined,
    recommendedPromptEn: typeof body.recommended_prompt_en === "string" ? body.recommended_prompt_en : undefined,
    customPrompt: customPrompt || undefined,
    platformStyle, aspectRatio,
    imageCount,
    imageModel: selection.imageModel,
    imageSize: selection.imageSize,
  });
  if (!result.ok) {
    // 兼容已分发客户端：error 仍为 insufficient_credits（受理前拒绝、未扣费），reason 说明是该 Key 的 Token 额度用完。
    if (result.reason === "api_key_credit_limit_reached") {
      return apiJson({ error: "insufficient_credits", reason: result.reason, message: API_KEY_CREDIT_LIMIT_MESSAGE }, { status: 409 });
    }
    const status = result.status ?? (result.reason === "insufficient_credits" ? 409 : result.reason === "asset_not_found" ? 404 : 400);
    return apiJson({ error: result.reason }, { status });
  }
  const job = await prisma.generationJob.findUniqueOrThrow({ where: { id: result.jobId }, select: { status: true } });
  return apiJson({ id: result.jobId, job_id: result.jobId, type: "image", status: job.status, image_model: publicImageModelId(selection.imageModel),
    image_count: imageCount ?? 3, aspect_ratio: aspectRatio, ...(selection.imageSize ? { image_size: selection.imageSize } : {}),
    ...(referenceAssets ? { reference_count: referenceAssets.length } : {}) }, { status: 202 });
}
