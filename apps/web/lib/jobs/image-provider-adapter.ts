import { createHash } from "node:crypto";
import sharp from "sharp";
import { getImageModel } from "../image-models";
import type { GenSingleResult, ProviderReportedUsage } from "../providers/types";
import { ImageJobError, type ImageInput, type ImageObservation, type ImageProviderPort,
  type ImageProviderRequest, type ImageSlot } from "./image-contracts";
import { imageInputDigest, normalizeImageInput } from "./image-service";
import type { ImageArtifactReceipt, ImageArtifactScope, ImageProviderAdapterDependencies } from "./image-provider-adapter-contracts";

const MAX_REFERENCE_BYTES = 5 * 1024 * 1024;
const MAX_OUTPUT_BYTES = 32 * 1024 * 1024;
const hash = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");
const unknown = (code: string): ImageObservation => ({ kind: "unknown", code });
const preflightFailed = (): ImageObservation => ({ kind: "not_submitted", code: "image_adapter_preflight_failed" });
const fail = (): never => { throw new ImageJobError("image_adapter_validation_failed"); };

/** 独立的纯内容检查；不 import 会连接 DB/存储的旧 image-content 或 image-io。 */
export async function inspectImageBytes(bytes: Buffer, claimedMime: string, maxBytes: number):
  Promise<{ mime: ImageArtifactReceipt["mime"]; sha256: string; sizeBytes: number }> {
  if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > maxBytes) return fail();
  const image = sharp(bytes, { limitInputPixels: 40_000_000, animated: false });
  const meta = await image.metadata();
  const mime = meta.format === "png" ? "image/png" : meta.format === "jpeg" ? "image/jpeg" : meta.format === "webp" ? "image/webp" : null;
  if (!mime || claimedMime !== mime || !meta.width || !meta.height ||
      meta.width * meta.height > 40_000_000 || (meta.pages ?? 1) !== 1) return fail();
  // metadata 无法证明图片完整；有界完整解码同时拒绝伪 MIME 和截断文件。
  await image.stats();
  return { mime, sha256: hash(bytes), sizeBytes: bytes.length };
}
function scopeFields(scope: ImageArtifactScope) {
  return [scope.userId, scope.runId, scope.stepKey, scope.jobId, scope.attemptId, scope.outputIndex,
    scope.inputDigest, scope.imageModel, scope.providerModel];
}
export function imageArtifactId(scope: ImageArtifactScope) { return `image-${hash(JSON.stringify(scopeFields(scope)))}`; }
function validateReceipt(receipt: ImageArtifactReceipt, scope: ImageArtifactScope,
  expected?: { sha256: string; mime: string; sizeBytes: number }) {
  if (!receipt || !receipt.scope || JSON.stringify(scopeFields(receipt.scope)) !== JSON.stringify(scopeFields(scope)) ||
      receipt.artifactId !== imageArtifactId(scope) || !/^[a-f0-9]{64}$/.test(receipt.sha256) ||
      !["image/png", "image/jpeg", "image/webp"].includes(receipt.mime) ||
      !Number.isSafeInteger(receipt.sizeBytes) || receipt.sizeBytes < 1 || receipt.sizeBytes > MAX_OUTPUT_BYTES ||
      (expected && (receipt.sha256 !== expected.sha256 || receipt.mime !== expected.mime || receipt.sizeBytes !== expected.sizeBytes))) fail();
}
function reportedUsage(value: ProviderReportedUsage | undefined): ProviderReportedUsage | undefined {
  if (!value || value.source !== "provider_reported") return undefined;
  const count = (n: unknown) => typeof n === "number" && Number.isSafeInteger(n) && n >= 0 ? n : null;
  const counts = { input_tokens: count(value.input_tokens), output_tokens: count(value.output_tokens),
    total_tokens: count(value.total_tokens), cached_tokens: count(value.cached_tokens) };
  return Object.values(counts).every(n => n === null) ? undefined : { source: "provider_reported", ...counts };
}

/** 无网络/环境/数据库默认实现；只桥接已显式注入的 provider、引用和幂等产物端口。 */
export function createImageProviderAdapter(deps: ImageProviderAdapterDependencies): ImageProviderPort {
  const timeout = deps.requestTimeoutMs ?? 180_000;
  if (!Number.isSafeInteger(timeout) || timeout <= 0 || timeout > 300_000) throw new ImageJobError("bad_image_request_timeout", 400);
  async function resolve(request: ImageProviderRequest): Promise<{ scope: ImageArtifactScope; input: ImageInput; slot: ImageSlot }> {
    const job = await deps.jobs.get({ userId: request.userId }, request.jobId);
    const input = normalizeImageInput(job.input), slot = job.slots[request.outputIndex];
    if (job.userId !== request.userId || job.id !== request.jobId || job.runId !== request.runId || job.stepKey !== request.stepKey ||
        !Number.isSafeInteger(request.outputIndex) || !slot || slot.index !== request.outputIndex || slot.attemptId !== request.attemptId ||
        job.inputDigest !== request.inputDigest || imageInputDigest(input) !== job.inputDigest ||
        imageInputDigest(request.input) !== job.inputDigest || job.input.providerModel !== input.providerModel ||
        request.input.providerModel !== input.providerModel) return fail();
    const scope: ImageArtifactScope = { userId: job.userId, runId: job.runId, stepKey: job.stepKey, jobId: job.id,
      attemptId: slot.attemptId, outputIndex: slot.index, inputDigest: job.inputDigest,
      imageModel: input.imageModel, providerModel: getImageModel(input.imageModel).apiModel };
    return { scope, input, slot };
  }
  async function loadReferences(scope: ImageArtifactScope, input: ImageInput) {
    const loaded = await deps.references.load(structuredClone(scope), structuredClone(input.references));
    if (!Array.isArray(loaded) || loaded.length !== input.references.length) return fail();
    const images: Array<{ bytes: Buffer; mime: string }> = [];
    for (let index = 0; index < loaded.length; index += 1) {
      const item = loaded[index], expected = input.references[index], actual = item?.reference;
      if (!item || item.userId !== scope.userId || !actual || actual.asset_id !== expected.asset_id ||
          actual.role !== expected.role || actual.label !== expected.label || actual.sha256 !== expected.sha256 ||
          actual.character_version_id !== expected.character_version_id || actual.image_index !== expected.image_index ||
          !Buffer.isBuffer(item.bytes)) return fail();
      if (expected.character_version_id) {
        const binding = item.characterBinding;
        if (!binding || binding.userId !== scope.userId || binding.versionId !== expected.character_version_id ||
            binding.imageIndex !== expected.image_index || binding.assetId !== expected.asset_id ||
            binding.sha256 !== expected.sha256 || binding.archived !== false) return fail();
      }
      const bytes = Buffer.from(item.bytes), meta = await inspectImageBytes(bytes, item.mime, MAX_REFERENCE_BYTES);
      if (meta.sha256 !== expected.sha256) return fail();
      images.push({ bytes, mime: meta.mime });
    }
    return images;
  }
  async function recordUsage(scope: ImageArtifactScope, result: GenSingleResult) {
    const usage = reportedUsage(result?.usage);
    if (usage && deps.usage) {
      try { await deps.usage.record(structuredClone(scope), usage); }
      catch { console.warn("image_adapter_usage_record_failed"); }
    }
  }
  return {
    async submit(request, beforeSend) {
      let context: Awaited<ReturnType<typeof resolve>>;
      let references: Awaited<ReturnType<typeof loadReferences>>;
      let provider: ReturnType<ImageProviderAdapterDependencies["providers"][number]["create"]>;
      try {
        context = await resolve(request);
        // 重复调用不再触发 generate；并发竞争最终仍由持久 beginSubmission gate 保证。
        if (context.slot.submissionIntent || context.slot.status !== "queued") return unknown("image_attempt_already_started");
        const entries = deps.providers.filter(entry => entry.imageModel === context.input.imageModel);
        if (entries.length !== 1 || entries[0].providerModel !== context.scope.providerModel) return fail();
        references = await loadReferences(context.scope, context.input);
        provider = entries[0].create();
      } catch {
        console.warn("image_adapter_preflight_failed");
        return preflightFailed();
      }
      const { scope, input } = context;
      let gateAttempted = false, gatePassed = false, gateRejected = false;
      let result: GenSingleResult;
      try {
        result = await provider.generate({ prompt: input.prompts[scope.outputIndex], referenceImageUrl: "",
          referenceImages: references, outputCount: 1, aspectRatio: input.aspectRatio,
          platformStyle: input.platformStyle, jobId: scope.jobId, requestTimeoutMs: timeout, signal: request.signal,
          beforeSend: async () => {
            if (gateAttempted) { gateRejected = true; throw new ImageJobError("image_provider_gate_reused"); }
            gateAttempted = true;
            try { await beforeSend(); gatePassed = true; }
            catch { gateRejected = true; throw new ImageJobError("image_provider_gate_denied"); }
          } });
      } catch {
        console.warn("image_adapter_provider_interrupted");
        // 仅未进入 gate 的本地执行失败可确认未发送；gate 后任何异常保守保留占用。
        return gateAttempted ? unknown("image_provider_interrupted") : preflightFailed();
      }
      await recordUsage(scope, result);
      if (gateRejected) return unknown("image_provider_gate_denied");
      if (result?.ok === false && result.attempt?.status === "not_submitted" && result.attempt.http_status === null) {
        return { kind: "not_submitted", code: "image_provider_not_submitted",
          noSubmissionEvidence: { source: "local_preflight", attemptId: scope.attemptId,
            reference: `image-preflight:${scope.attemptId}` } };
      }
      // 接收到 HTTP 响应（包括 4xx/5xx）不等于没有产生费用。缺 attempt 也不能推定未发送。
      if (!gatePassed || !result?.ok || result.attempt?.status !== "response_received" ||
          !Number.isInteger(result.attempt.http_status) || result.attempt.http_status! < 200 || result.attempt.http_status! > 299 ||
          !Buffer.isBuffer(result.bytes) || typeof result.mime !== "string") return unknown("image_provider_result_unknown");
      try {
        const bytes = Buffer.from(result.bytes), meta = await inspectImageBytes(bytes, result.mime, MAX_OUTPUT_BYTES);
        const receipt = await deps.artifacts.writeOnce({ scope: structuredClone(scope), artifactId: imageArtifactId(scope), ...meta, bytes });
        validateReceipt(receipt, scope, meta);
        return { kind: "succeeded", output: { artifactId: receipt.artifactId, sha256: receipt.sha256 } };
      } catch {
        // 包括“保存已成功、回执丢失”；后续只找回本方原子保存的产物，不能重新生成。
        console.warn("image_adapter_artifact_unconfirmed");
        return unknown("image_artifact_unconfirmed");
      }
    },
    async recoverArtifact(request) {
      try {
        const { scope, slot } = await resolve(request);
        if (!slot.submissionIntent) return { kind: "unknown", code: "image_submission_missing" };
        const saved = await deps.artifacts.find(structuredClone(scope));
        if (!saved) return { kind: "unknown", code: "image_artifact_not_found" };
        validateReceipt(saved, scope);
        const bytes = Buffer.from(saved.bytes), meta = await inspectImageBytes(bytes, saved.mime, MAX_OUTPUT_BYTES);
        validateReceipt(saved, scope, meta);
        return { kind: "succeeded", output: { artifactId: saved.artifactId, sha256: saved.sha256 } };
      } catch {
        console.warn("image_adapter_artifact_recovery_failed");
        return { kind: "unknown", code: "image_artifact_recovery_failed" };
      }
    },
  };
}
