import { Prisma, type PrismaClient } from "@prisma/client";
import { AgentError, type ActorContext } from "../agent/contracts";
import { databaseNow, lockRun } from "../agent/prisma-state";
import { digest } from "../agent/policy";
import { InsufficientCreditsError } from "../credits";
import { ImageJobError, type ImageActor, type ImageJob, type ImageLease, type ImageSlot } from "./image-contracts";
import { imageInputDigest, imageQuoteDigest, normalizeImageInput, validateImageQuote } from "./image-service";
import type { ImageArtifactScope } from "./image-provider-adapter-contracts";

export type ImageTransaction = Prisma.TransactionClient;
export const imageJson = (value: unknown) => value as Prisma.InputJsonValue;
export const imageActor = (actor: ImageActor, toolName = "image.generate"): ActorContext => ({
  userId: actor.userId, source: "worker", permissions: [toolName],
});
export async function imageSafe<T>(operation: () => Promise<T>): Promise<T> {
  try { return await operation(); }
  catch (error) {
    if (error instanceof ImageJobError) throw error;
    if (error instanceof InsufficientCreditsError) throw new ImageJobError("insufficient_credits");
    if (error instanceof AgentError) throw new ImageJobError("image_core_validation_failed");
    console.warn("image_repository_failure");
    throw new ImageJobError("image_repository_failure");
  }
}
const imageInclude = { slots: { orderBy: { output_index: "asc" as const }, include: { artifact: true } },
  reservation: true, step: true, job: true } satisfies Prisma.AgentImageJobInclude;
export type ImageRow = Prisma.AgentImageJobGetPayload<{ include: typeof imageInclude }>;
export async function readImageRow(db: Pick<ImageTransaction, "agentImageJob">, actor: ImageActor, jobId: string): Promise<ImageRow> {
  const row = await db.agentImageJob.findFirst({ where: { job_id: jobId, user_id: actor.userId }, include: imageInclude });
  if (!row) throw new ImageJobError("image_job_not_found", 404);
  if (row.job.user_id !== row.user_id || row.step.job_id !== row.job_id || row.step.step_key !== row.step_key ||
      row.step.attempt_id !== row.core_attempt_id || row.step.run_id !== row.run_id || row.step.user_id !== row.user_id ||
      !row.step.business_managed || row.step.approval_id !== row.approval_id || row.step.approval_revision !== row.approval_revision ||
      row.step.input_digest !== row.core_input_digest || row.step.quote_digest !== row.core_quote_digest ||
      digest(row.step.input) !== row.core_input_digest || digest(row.step.quote) !== row.core_quote_digest)
    throw new ImageJobError("image_job_binding_changed");
  return row;
}
export function imageJobFromRow(row: ImageRow): ImageJob {
  const input = normalizeImageInput(row.input as unknown as ImageJob["input"]);
  const quote = row.quote as unknown as ImageJob["quote"];
  validateImageQuote(quote, input.prompts.length);
  if (imageInputDigest(input) !== row.input_digest || imageQuoteDigest(quote) !== row.quote_digest ||
      (row.input as unknown as ImageJob["input"]).providerModel !== input.providerModel ||
      row.slots.length !== input.prompts.length || row.slots.some((s, i) => s.output_index !== i || s.quoted_credits !== quote.outputCredits[i]))
    throw new ImageJobError("image_input_changed");
  const settled = Number(row.reservation.settled_amount ?? 0), released = Number(row.reservation.released_amount);
  const reserved = Number(row.reservation.reserved_amount) - settled - released;
  if (![settled, released, reserved].every(n => Number.isSafeInteger(n) && n >= 0) ||
      Number(row.reservation.reserved_amount) !== quote.outputCredits.reduce((a, b) => a + b, 0))
    throw new ImageJobError("image_reservation_changed");
  return { id: row.job_id, userId: row.user_id, runId: row.run_id, stepKey: row.step_key, coreAttemptId: row.core_attempt_id, idempotencyKey: row.idempotency_key,
    approvalId: row.approval_id, approvalRevision: row.approval_revision, inputDigest: row.input_digest, input, quote,
    status: row.status as ImageJob["status"], ...(row.attention_code ? { attentionCode: row.attention_code } : {}),
    chargedCredits: row.charged_credits, refundedCredits: row.refunded_credits, billingMode: row.billing_mode as ImageJob["billingMode"],
    reservation: { unit: "platform_credits", reserved, settled, released, outputCount: row.slots.length }, fencingToken: row.fence,
    ...(row.lease_worker_id && row.lease_expires_at ? { lease: { workerId: row.lease_worker_id, expiresAt: row.lease_expires_at.getTime() } } : {}),
    slots: row.slots.map(s => ({ index: s.output_index, attemptId: s.attempt_id, status: s.status as ImageSlot["status"],
      quotedCredits: s.quoted_credits, chargedCredits: s.charged_credits, refundedCredits: s.refunded_credits,
      ...(s.submission_fence && s.submission_at ? { submissionIntent: { id: s.attempt_id, fencingToken: s.submission_fence, createdAt: s.submission_at.getTime() } } : {}),
      ...(s.provider_task_id ? { providerTaskId: s.provider_task_id } : {}), ...(s.code ? { code: s.code } : {}),
      ...(s.absence_evidence ? { noSubmissionEvidence: s.absence_evidence as unknown as ImageSlot["noSubmissionEvidence"] } : {}),
      ...(s.output_id && s.artifact ? { output: { artifactId: s.output_id, sha256: s.artifact.sha256 } } : {}),
    })) };
}
/** 无锁预查仅用于取 runId；锁内再核对归属。所有写路径复用相同锁序。 */
export function withImageLock<T>(client: PrismaClient, actor: ImageActor, jobId: string,
  work: (tx: ImageTransaction, row: ImageRow, now: number) => Promise<T>, signal?: AbortSignal): Promise<T> {
  const active = () => { if (signal?.aborted) throw new ImageJobError("image_execution_stopped"); };
  return imageSafe(() => client.$transaction(async tx => {
    active();
    const hint = await tx.agentImageJob.findFirst({ where: { job_id: jobId, user_id: actor.userId }, select: { run_id: true } });
    if (!hint) throw new ImageJobError("image_job_not_found", 404);
    await lockRun(tx, imageActor(actor), hint.run_id);
    active();
    await tx.$queryRaw`SELECT job_id FROM "AgentImageJob" WHERE job_id = ${jobId} AND user_id = ${actor.userId} FOR UPDATE`;
    await tx.$queryRaw`SELECT attempt_id FROM "AgentImageSlot" WHERE job_id = ${jobId} ORDER BY output_index FOR UPDATE`;
    const row = await readImageRow(tx, actor, jobId);
    imageJobFromRow(row);
    active();
    const result = await work(tx, row, await databaseNow(tx));
    // 等锁及SQL期间均可能停止；callback返回前抛错让整个事务回滚。
    active();
    return result;
  }, { maxWait: 15000, timeout: 15000 }));
}
export function assertImageLease(row: ImageRow, lease: ImageLease, now: number): void {
  if (row.fence !== lease.fencingToken || row.lease_worker_id !== lease.workerId || !row.lease_expires_at || row.lease_expires_at.getTime() <= now)
    throw new ImageJobError("image_lease_lost");
}
export function scopeForRow(row: ImageRow, index: number): ImageArtifactScope {
  const job = imageJobFromRow(row), slot = job.slots[index];
  if (!Number.isSafeInteger(index) || !slot) throw new ImageJobError("bad_image_slot");
  return { userId: job.userId, runId: job.runId, stepKey: job.stepKey, jobId: job.id, attemptId: slot.attemptId,
    outputIndex: index, inputDigest: job.inputDigest, imageModel: job.input.imageModel, providerModel: job.input.providerModel };
}
export function assertArtifactScope(row: ImageRow, scope: ImageArtifactScope): void {
  if (digest(scopeForRow(row, scope.outputIndex)) !== digest(scope)) throw new ImageJobError("image_artifact_scope_mismatch");
}
export const imageTerminal = (status: string) => ["completed", "partial", "failed"].includes(status);
