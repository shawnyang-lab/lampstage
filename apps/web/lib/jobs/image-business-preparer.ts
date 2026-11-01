import { randomUUID } from "node:crypto";
import type { BusinessPreparer, BusinessPreparation } from "../agent/business-preparer";
import type { ActorContext, AgentStep, RunSnapshot } from "../agent/contracts";
import { assertApproval, assertStepPolicy, budgetUnits, digest, reservationHeld, validateLimits } from "../agent/policy";
import { readState } from "../agent/prisma-state";
import { allocateReservationSlotsInTransaction } from "../agent/prisma-settlement";
import { consumeCredits } from "../credits";
import { ImageJobError, type ImageInput, type ImageInputDraft, type ImageQuote } from "./image-contracts";
import { imageInputDigest, imageQuoteDigest, normalizeImageInput, validateImageQuote } from "./image-service";
import { imageJson, type ImageRow } from "./image-prisma-shared";
import { checkImageReferenceRows } from "./image-prisma-references";
import type { ImageStorageConfig } from "./image-storage-port";
import { toStoredImageAspect } from "../image-aspect";

/** 仅本地同步规则；不能在事务里调用计费 HTTP、规划器或读取文件。 */
export interface ImageLocalPricing { quote(input: ImageInput): ImageQuote }
export interface ImageBusinessOptions { pricing: ImageLocalPricing; storage?: ImageStorageConfig; toolName?: string }
const keysWithin = (value: object, keys: string[]) => Object.keys(value).every(key => keys.includes(key));
export function imageInputFromAction(value: unknown): ImageInput {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      !keysWithin(value, ["imageModel", "aspectRatio", "platformStyle", "prompts", "references", "brandVersion"]))
    throw new ImageJobError("bad_image_tool_input");
  const input = value as ImageInputDraft;
  if (typeof input.imageModel !== "string" || !Array.isArray(input.references) || input.references.some(ref =>
    !ref || typeof ref !== "object" || !keysWithin(ref, ["asset_id", "role", "label", "sha256", "character_version_id", "image_index"])) ||
    (input.brandVersion && !keysWithin(input.brandVersion, ["slug", "version"]))) throw new ImageJobError("bad_image_tool_input");
  return normalizeImageInput(input);
}
/** 验证已占用的份额；不能调用按“新增一次调用”计数的 assertCapacity。 */
function existingCapacity(snapshot: RunSnapshot, approvalId: string) {
  const { run, approvals, steps, reservations } = snapshot, approval = approvals.find(a => a.id === approvalId)!;
  validateLimits(run.limits); validateLimits(approval.limits);
  if (run.toolCalls > run.limits.maxToolCalls || steps.filter(s => s.approvalId === approvalId && s.status !== "planned").length > approval.limits.maxToolCalls)
    throw new ImageJobError("image_approval_changed");
  for (const [limits, rows] of [[run.limits, reservations], [approval.limits, reservations.filter(r => r.approvalId === approvalId)]] as const) {
    for (const unit of budgetUnits) {
      const held = rows.filter(r => r.unit === unit).reduce((n, r) => n + reservationHeld(r), 0);
      if (!Number.isSafeInteger(held) || held < 0 || held > (limits.budget[unit] ?? 0)) throw new ImageJobError("image_budget_exceeded");
    }
  }
}
export function checkImageAuthorization(actor: ActorContext, snapshot: RunSnapshot, step: AgentStep, now: number,
  options: ImageBusinessOptions, saved?: ImageRow) {
  const { run, approvals, reservations } = snapshot;
  if (step.toolName !== (options.toolName ?? "image.generate") || !step.requiresApproval || !step.businessManaged ||
      !["submitting", "pending", "unknown"].includes(step.status) || ["cancel_requested", "cancelled", "failed", "completed"].includes(run.status) ||
      digest(run.plan) !== run.planDigest || step.userId !== actor.userId || step.runId !== run.id)
    throw new ImageJobError("image_run_not_authorized");
  const action = run.plan.actions.find(a => a.actionKey === step.stepKey);
  if (!action || action.toolName !== step.toolName || !action.requiresApproval || digest(action.input) !== step.inputDigest ||
      digest(action.quote) !== step.quoteDigest) throw new ImageJobError("image_plan_changed");
  const input = imageInputFromAction(step.input), quote = options.pricing.quote(structuredClone(input));
  validateImageQuote(quote, input.prompts.length);
  const total = quote.outputCredits.reduce((a, b) => a + b, 0);
  // 图片准备器只拥有 image_credit 结算责任，连零值的其他 reservation 也不创建。
  if (Object.keys(step.quote).some(unit => unit !== "image_credit") || step.quote.image_credit !== total)
    throw new ImageJobError("image_quote_changed");
  assertStepPolicy(actor, run, step, step.quote, quote.pricingVersion);
  const approval = approvals.find(a => a.id === step.approvalId);
  assertApproval(approval, run, step, now);
  if (approval.revision !== step.approvalRevision) throw new ImageJobError("image_approval_changed");
  const owned = reservations.filter(r => r.attemptId === step.attemptId);
  if (owned.length !== 1 || owned[0].unit !== "image_credit" || owned[0].userId !== actor.userId ||
      owned[0].approvalId !== approval.id || owned[0].reservedAmount !== total) throw new ImageJobError("image_reservation_changed");
  existingCapacity(snapshot, approval.id);
  if (saved && (saved.plan_digest !== run.planDigest || saved.core_input_digest !== step.inputDigest || saved.core_quote_digest !== step.quoteDigest ||
      saved.approval_id !== approval.id || saved.approval_revision !== approval.revision || saved.job_id !== step.jobId ||
      saved.core_attempt_id !== step.attemptId || saved.input_digest !== imageInputDigest(input) || saved.quote_digest !== imageQuoteDigest(quote)))
    throw new ImageJobError("image_input_changed");
  return { input, quote, approval, total, reservation: owned[0] };
}

/** 唯一新建入口，由 core 注册并在已持锁的同一事务内调用。 */
export function createImageBusinessPreparer(options: ImageBusinessOptions): BusinessPreparer {
  return async (preparation: BusinessPreparation) => {
    const { tx, actor, step } = preparation;
    const state = await readState(tx, actor, step.runId);
    const storedStep = state.snapshot.steps.find(s => s.attemptId === step.attemptId);
    if (!storedStep || digest(storedStep) !== digest(step) || preparation.approval?.id !== step.approvalId ||
        preparation.approval.revision !== step.approvalRevision) throw new ImageJobError("image_preparation_changed");
    const { input, quote, approval, total, reservation } = checkImageAuthorization(actor, state.snapshot, storedStep, state.now, options);
    if (preparation.reservationRefs.length !== 1 || digest(preparation.reservations) !== digest([reservation]))
      throw new ImageJobError("image_reservation_changed");
    const ref = { runId: step.runId, attemptId: step.attemptId, unit: "image_credit" as const };
    if (digest(preparation.reservationRefs[0]) !== digest(ref)) throw new ImageJobError("image_reservation_changed");
    const prior = await tx.agentImageJob.findUnique({ where: { core_attempt_id: step.attemptId } });
    if (prior) throw new ImageJobError("image_preparation_already_bound");
    const references = await checkImageReferenceRows(tx, actor.userId, input.references, options.storage ?? {});
    const jobId = randomUUID(), slots = quote.outputCredits.map((amount, index) => ({ slotAttemptId: randomUUID(), amount, index }));
    await allocateReservationSlotsInTransaction(tx, actor, ref, slots);
    const metadata = { image_model: input.imageModel, provider_model: input.providerModel, image_count: input.prompts.length, aspect_ratio: input.aspectRatio, reference_schema_version: 1,
      reference_count: input.references.length, reference_assets: input.references };
    await tx.generationJob.create({ data: { id: jobId, user_id: actor.userId, uploaded_asset_id: input.references[0].asset_id,
      scene_kind: "custom", prompt_text: input.prompts[0], platform_style: input.platformStyle, aspect_ratio: toStoredImageAspect(input.aspectRatio),
      credit_cost: total, status: "created", metadata: imageJson(metadata) } });
    const billing = await consumeCredits(tx, actor.userId, total, jobId, "agent_image_consume");
    const idempotencyKey = `image:${step.attemptId}`;
    await tx.agentImageJob.create({ data: { job_id: jobId, user_id: actor.userId, run_id: step.runId, step_key: step.stepKey,
      core_attempt_id: step.attemptId, approval_id: approval.id, approval_revision: approval.revision, plan_digest: step.planDigest,
      core_input_digest: step.inputDigest, core_quote_digest: step.quoteDigest, input_digest: imageInputDigest(input), quote_digest: imageQuoteDigest(quote),
      input: imageJson(input), quote: imageJson(quote), reference_locations: imageJson(references.map(r => r.location)),
      idempotency_key: idempotencyKey, charged_credits: billing.chargedCredits, billing_mode: billing.billingMode } });
    await tx.agentImageIdempotency.create({ data: { user_id: actor.userId, idempotency_key: idempotencyKey, job_id: jobId } });
    for (const slot of slots) await tx.agentImageSlot.create({ data: { attempt_id: slot.slotAttemptId, job_id: jobId, user_id: actor.userId,
      run_id: step.runId, core_attempt_id: step.attemptId, output_index: slot.index, quoted_credits: slot.amount,
      charged_credits: billing.billingMode === "internal_test" ? 0 : slot.amount } });
    await tx.generationJob.update({ where: { id: jobId }, data: { metadata: imageJson({ ...metadata,
      billing: { mode: billing.billingMode, quoted_credits: total, charged_credits: billing.chargedCredits } }) } });
    return { jobId };
  };
}
