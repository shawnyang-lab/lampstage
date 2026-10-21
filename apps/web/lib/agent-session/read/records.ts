import type { Prisma } from "@prisma/client";
import { digest, validatePrivateJson } from "../../agent/policy";
import { imageInputFromAction } from "../../jobs/image-business-preparer";
import type { ImageInput, ImageQuote } from "../../jobs/image-contracts";
import { imageArtifactId } from "../../jobs/image-provider-adapter";
import { imageInputDigest, imageQuoteDigest, normalizeImageInput, validateImageQuote } from "../../jobs/image-service";
import { generatedImageKey, originalImageKey, type ImageStorageConfig } from "../../jobs/image-storage-port";
import { AgentReadError, assertReadId, type ArtifactDTO, type AssetDTO, type ImageMime, type VerifiedMedia } from "./contracts";

export const ASSET_MAX_BYTES = 5 * 1024 * 1024;
export const ARTIFACT_MAX_BYTES = 32 * 1024 * 1024;
export const IMAGE_MIMES: ImageMime[] = ["image/png", "image/jpeg", "image/webp"];
export const assetSelect = {
  id: true, user_id: true, image_url: true, image_content_id: true, created_at: true,
  image_content: { select: { id: true, user_id: true, storage_url: true, sha256: true, mime: true, size_bytes: true, width: true, height: true } },
} satisfies Prisma.UploadedAssetSelect;
export type AssetRow = Prisma.UploadedAssetGetPayload<{ select: typeof assetSelect }>;
export const artifactSelect = {
  attempt_id: true, job_id: true, user_id: true, run_id: true, core_attempt_id: true, output_index: true,
  quoted_credits: true, status: true, submission_fence: true, submission_at: true, output_id: true,
  output: { select: { id: true, job_id: true, created_at: true } },
  artifact: { select: { id: true, attempt_id: true, job_id: true, user_id: true, output_index: true,
    scope: true, sha256: true, mime: true, size_bytes: true, storage_key: true } },
  job: { select: { job_id: true, user_id: true, run_id: true, step_key: true, core_attempt_id: true, plan_digest: true,
    approval_id: true, approval_revision: true, core_input_digest: true, core_quote_digest: true, input_digest: true,
    quote_digest: true, input: true, quote: true, job: { select: { id: true, user_id: true } },
    step: { select: { attempt_id: true, user_id: true, run_id: true, job_id: true, step_key: true, step_index: true,
      tool_name: true, plan_digest: true, business_managed: true, requires_approval: true, approval_id: true,
      approval_revision: true, input_digest: true, quote_digest: true, input: true, quote: true } },
  } },
} satisfies Prisma.AgentImageSlotSelect;
export type ArtifactRow = Prisma.AgentImageSlotGetPayload<{ select: typeof artifactSelect }>;

const sha = (value: string) => /^[a-f0-9]{64}$/.test(value);
const positive = (value: number) => Number.isSafeInteger(value) && value >= 1;
function unavailable(): never { throw new AgentReadError("content_unavailable"); }
function iso(date: Date): string {
  if (!(date instanceof Date) || !Number.isFinite(date.getTime())) unavailable();
  return date.toISOString();
}
/** 列表与内容读取共用 canonical 内容检查；角色/人物归类由创建计划时决定。 */
export function checkedAsset(row: AssetRow, userId: string, storage: ImageStorageConfig): { dto: AssetDTO; media: VerifiedMedia } {
  try {
    const content = row.image_content;
    if (row.user_id !== userId || !content || content.user_id !== userId || content.id !== row.image_content_id
      || !sha(content.sha256) || !IMAGE_MIMES.includes(content.mime as ImageMime) || !positive(content.size_bytes)
      || content.size_bytes > ASSET_MAX_BYTES || !positive(content.width) || !positive(content.height)
      || content.width * content.height > 40_000_000) unavailable();
    assertReadId(row.id);
    originalImageKey(userId, row.image_url, storage);
    const key = originalImageKey(userId, content.storage_url, storage), mime = content.mime as ImageMime;
    return {
      dto: { id: row.id, mime, width: content.width, height: content.height, createdAt: iso(row.created_at),
        contentPath: `/api/agent/assets/${encodeURIComponent(row.id)}/content` },
      media: { kind: "asset", id: row.id, key, sha256: content.sha256, mime, sizeBytes: content.size_bytes, width: content.width, height: content.height },
    };
  } catch { throw new AgentReadError("content_unavailable"); }
}

/** 组合冻结 W2C 的纯摘要/scope/key 校验；不读取当前计划、审批时效、对象或其他槽位。 */
export function checkedArtifact(row: ArtifactRow, userId: string, runId: string): { dto: ArtifactDTO; media: VerifiedMedia } {
  try {
    const job = row.job, step = job.step, output = row.output, receipt = row.artifact;
    if (row.user_id !== userId || row.run_id !== runId || job.user_id !== userId || job.run_id !== runId
      || row.job_id !== job.job_id || row.core_attempt_id !== job.core_attempt_id || job.job.id !== job.job_id || job.job.user_id !== userId
      || step.user_id !== userId || step.run_id !== runId || step.job_id !== job.job_id || step.attempt_id !== job.core_attempt_id
      || step.step_key !== job.step_key || !step.business_managed || !step.requires_approval || step.tool_name !== "image.generate"
      || !sha(job.plan_digest) || step.plan_digest !== job.plan_digest || step.approval_id !== job.approval_id
      || step.approval_revision !== job.approval_revision || !positive(job.approval_revision)
      || !Number.isSafeInteger(step.step_index) || step.step_index < 0 || !Number.isSafeInteger(step.step_index + 1)
      || row.status !== "succeeded" || !row.submission_at || !positive(row.submission_fence ?? 0)
      || !output || !receipt || row.output_id !== output.id || row.output_id !== receipt.id || output.job_id !== job.job_id
      || !Number.isSafeInteger(row.output_index) || row.output_index < 0 || row.output_index >= 4) unavailable();
    assertReadId(output.id); iso(row.submission_at);
    validatePrivateJson(step.input); validatePrivateJson(step.quote); validatePrivateJson(job.input); validatePrivateJson(job.quote);
    if (step.input_digest !== job.core_input_digest || step.quote_digest !== job.core_quote_digest
      || digest(step.input) !== job.core_input_digest || digest(step.quote) !== job.core_quote_digest) unavailable();
    const input = normalizeImageInput(job.input as unknown as ImageInput), quote = job.quote as unknown as ImageQuote;
    validateImageQuote(quote, input.prompts.length);
    const coreQuote = step.quote as Record<string, unknown>;
    if (imageInputDigest(input) !== job.input_digest || imageInputDigest(imageInputFromAction(step.input)) !== job.input_digest
      || (job.input as Record<string, unknown>).providerModel !== input.providerModel
      || imageQuoteDigest(quote) !== job.quote_digest
      || row.output_index >= input.prompts.length || quote.outputCredits[row.output_index] !== row.quoted_credits
      || Object.keys(coreQuote).some(unit => unit !== "image_credit") || coreQuote.image_credit !== quote.outputCredits.reduce((sum, value) => sum + value, 0)) unavailable();
    const scope = { userId, runId, stepKey: job.step_key, jobId: job.job_id, attemptId: row.attempt_id, outputIndex: row.output_index,
      inputDigest: job.input_digest, imageModel: input.imageModel, providerModel: input.providerModel };
    if (receipt.user_id !== userId || receipt.job_id !== job.job_id || receipt.attempt_id !== row.attempt_id
      || receipt.output_index !== row.output_index || receipt.id !== imageArtifactId(scope) || digest(receipt.scope) !== digest(scope)
      || !sha(receipt.sha256) || !IMAGE_MIMES.includes(receipt.mime as ImageMime) || !positive(receipt.size_bytes) || receipt.size_bytes > ARTIFACT_MAX_BYTES) unavailable();
    const mime = receipt.mime as ImageMime, key = generatedImageKey(receipt.id, mime);
    if (receipt.storage_key !== key) unavailable();
    const contentPath = `/api/agent/artifacts/${encodeURIComponent(output.id)}/content`;
    return {
      dto: { id: output.id, kind: "image", planDigest: step.plan_digest, stepNumber: step.step_index + 1, position: row.output_index + 1,
        mime, sizeBytes: receipt.size_bytes, createdAt: iso(output.created_at), contentPath, downloadPath: `${contentPath}?download=1`, visualReview: "not_performed" },
      media: { kind: "artifact", id: output.id, key, sha256: receipt.sha256, mime, sizeBytes: receipt.size_bytes },
    };
  } catch { throw new AgentReadError("content_unavailable"); }
}
