import { createHash } from "node:crypto";
import { getImageModel, validateImageSelection } from "../image-models";
import { ImageInputError, parseImageReferences } from "../image-reference-contract";
import { ImageJobError, type ImageActor, type ImageCreateCommand, type ImageCreateIntent, type ImageInput,
  type ImageInputDraft, type ImagePricingPort, type ImageQuote, type ImageRepositoryPort } from "./image-contracts";
import { imageSelectionOptions } from "../image-portrait";

export function assertImageKey(value: unknown): asserts value is string {
  if (typeof value !== "string" || !/^[A-Za-z0-9_.:-]{1,160}$/.test(value)) throw new ImageJobError("bad_image_key", 400);
}
export function normalizeImageInput(draft: ImageInputDraft): ImageInput {
  const selection = validateImageSelection(draft.imageModel, draft.aspectRatio, undefined, imageSelectionOptions());
  if (!selection.ok) throw new ImageJobError(selection.reason, 400);
  if (!["domestic_ecommerce", "brand_site"].includes(draft.platformStyle)) throw new ImageJobError("bad_platform", 400);
  if (!Array.isArray(draft.prompts) || draft.prompts.length < 1 || draft.prompts.length > 4 ||
      draft.prompts.some(p => typeof p !== "string" || !p.trim() || p.trim().length > 12000))
    throw new ImageJobError("bad_image_prompts", 400);
  if (!Array.isArray(draft.references)) throw new ImageJobError("bad_reference_assets", 400);
  let references;
  try {
    references = parseImageReferences({ reference_assets: draft.references.map(ref => {
      const { sha256: _hash, ...manifest } = ref;
      void _hash;
      return manifest;
    }), custom_prompt: draft.prompts[0], image_count: draft.prompts.length })!;
  } catch (error) {
    if (error instanceof ImageInputError) throw new ImageJobError(error.code, error.status);
    throw new ImageJobError("bad_reference_assets", 400);
  }
  const hashes = new Set<string>();
  for (const reference of draft.references) {
    if (typeof reference.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(reference.sha256))
      throw new ImageJobError("bad_reference_digest", 400);
    if (hashes.has(reference.sha256)) throw new ImageJobError("duplicate_reference_image", 400);
    hashes.add(reference.sha256);
  }
  if (draft.brandVersion) { assertImageKey(draft.brandVersion.slug); assertImageKey(draft.brandVersion.version); }
  return { imageModel: selection.imageModel, providerModel: getImageModel(selection.imageModel).apiModel,
    // 最终 prompt 已由旧规划器生成，保留首尾空白以满足品牌关闭时逐字节兼容。
    aspectRatio: draft.aspectRatio as "1_1" | "9_16", platformStyle: draft.platformStyle, prompts: [...draft.prompts],
    references: references.map((ref, i) => ({ ...ref, sha256: draft.references[i].sha256 })),
    ...(draft.brandVersion ? { brandVersion: { slug: draft.brandVersion.slug, version: draft.brandVersion.version } } : {}) };
}
/** 规范化属性顺序；引用和逐张 prompt 的顺序属于审批内容。 */
export function imageInputDigest(input: ImageInputDraft): string {
  return createHash("sha256").update(JSON.stringify(normalizeImageInput(input))).digest("hex");
}
export function validateImageQuote(quote: ImageQuote, count: number): void {
  assertImageKey(quote.pricingVersion);
  if (!Array.isArray(quote.outputCredits) || quote.outputCredits.length !== count ||
      quote.outputCredits.some(c => !Number.isSafeInteger(c) || c <= 0) ||
      !Number.isSafeInteger(quote.outputCredits.reduce((a, b) => a + b, 0)))
    throw new ImageJobError("bad_image_quote", 400);
}
export function imageQuoteDigest(quote: ImageQuote): string {
  return createHash("sha256").update(JSON.stringify({ pricingVersion: quote.pricingVersion, outputCredits: quote.outputCredits })).digest("hex");
}
export function createImageService(repository: ImageRepositoryPort, pricing: ImagePricingPort) {
  return {
    async create(actor: ImageActor, command: ImageCreateCommand) {
      [actor.userId, command.runId, command.stepKey, command.idempotencyKey, command.approvalId].forEach(assertImageKey);
      if (!Number.isSafeInteger(command.approvalRevision) || command.approvalRevision < 1)
        throw new ImageJobError("bad_approval_revision", 400);
      const input = normalizeImageInput(command.input);
      const intent: ImageCreateIntent = { actor: { userId: actor.userId }, runId: command.runId, stepKey: command.stepKey,
        idempotencyKey: command.idempotencyKey, approvalId: command.approvalId, approvalRevision: command.approvalRevision,
        input, inputDigest: imageInputDigest(input) };
      const existing = await repository.findCreated(intent);
      if (existing) return repository.createAtomic({ ...intent, quote: existing.quote });
      // 防止注入报价端改变已规范化的输入；本模块不自行定价。
      const quote = await pricing.quote(structuredClone(input));
      validateImageQuote(quote, input.prompts.length);
      return repository.createAtomic({ ...intent, quote: structuredClone(quote) });
    },
    get: (actor: ImageActor, jobId: string) => repository.get(actor, jobId),
  };
}
