import { Prisma, type PrismaClient } from "@prisma/client";
import type { ToolOutcome } from "../agent/contracts";
import { digest } from "../agent/policy";
import { readState } from "../agent/prisma-state";
import { settleAgentReservationInTransaction } from "../agent/prisma-settlement";
import { refundCredits } from "../credits";
import { ImageJobError, type AtomicImageCreate, type ImageActor, type ImageClaim, type ImageCreateIntent, type ImageJob,
  type ImageLease, type ImageObservation, type ImageRepositoryPort, type ImageSubmissionAbsenceEvidence } from "./image-contracts";
import { assertImageKey, imageInputDigest, imageQuoteDigest } from "./image-service";
import { checkImageAuthorization, type ImageBusinessOptions } from "./image-business-preparer";
import { checkImageReferenceRows } from "./image-prisma-references";
import { assertImageLease, imageActor, imageJobFromRow, imageJson, imageSafe, imageTerminal, readImageRow,
  withImageLock, type ImageRow, type ImageTransaction } from "./image-prisma-shared";
import { generatedImageKey, generatedImageLocation } from "./image-storage-port";
import { imageArtifactId } from "./image-provider-adapter";
import { scopeForRow } from "./image-prisma-shared";

function slotAt(row: ImageRow, index: number) {
  if (!Number.isSafeInteger(index) || !row.slots[index] || row.slots[index].output_index !== index) throw new ImageJobError("bad_image_slot");
  return row.slots[index];
}
function matchesCreate(row: ImageRow, command: ImageCreateIntent) {
  [command.actor.userId, command.runId, command.stepKey, command.idempotencyKey, command.approvalId].forEach(assertImageKey);
  if (row.user_id !== command.actor.userId || row.run_id !== command.runId || row.step_key !== command.stepKey ||
      row.approval_id !== command.approvalId || row.approval_revision !== command.approvalRevision ||
      row.input_digest !== command.inputDigest || row.input_digest !== imageInputDigest(command.input) ||
      imageJobFromRow(row).input.providerModel !== command.input.providerModel) throw new ImageJobError("image_idempotency_conflict");
}
async function refresh(tx: ImageTransaction, row: ImageRow, attention: string | null = row.attention_code) {
  const slots = await tx.agentImageSlot.findMany({ where: { job_id: row.job_id }, orderBy: { output_index: "asc" } });
  const succeeded = slots.filter(s => s.status === "succeeded").length, failed = slots.filter(s => s.status === "failed").length;
  let status: ImageJob["status"];
  if (succeeded + failed === slots.length) { status = failed === 0 ? "completed" : succeeded === 0 ? "failed" : "partial"; attention = null; }
  else if (attention || slots.some(s => s.status === "unknown")) status = "attention";
  else status = slots.every(s => s.status === "queued") ? "queued" : "running";
  const refunded = slots.reduce((n, s) => n + s.refunded_credits, 0);
  await tx.agentImageJob.update({ where: { job_id: row.job_id }, data: { status, attention_code: attention, refunded_credits: refunded } });
  const metadata = row.job.metadata && typeof row.job.metadata === "object" && !Array.isArray(row.job.metadata) ? row.job.metadata : {};
  await tx.generationJob.update({ where: { id: row.job_id }, data: {
    status: status === "queued" ? "created" : status === "failed" ? "failed" : imageTerminal(status) ? "completed" : "generating",
    failure_reason: status === "failed" ? "image_generation_failed" : null,
    metadata: imageJson({ ...metadata, agent_image: { status, succeeded_count: succeeded, failed_count: failed,
      unresolved_count: slots.length - succeeded - failed }, billing: { mode: row.billing_mode,
      quoted_credits: slots.reduce((n, s) => n + s.quoted_credits, 0), charged_credits: row.charged_credits, refunded_credits: refunded } }),
  } });
  return imageJobFromRow(await readImageRow(tx, { userId: row.user_id }, row.job_id));
}

/** 新建任务仅由 core 的事务准备器完成；本仓库 createAtomic 只能重放/添加匹配别名。 */
export class PrismaImageRepository implements ImageRepositoryPort {
  constructor(private readonly client: PrismaClient, private readonly options: ImageBusinessOptions) {}
  async get(actor: ImageActor, jobId: string): Promise<ImageJob> {
    return imageSafe(() => this.client.$transaction(async tx => imageJobFromRow(await readImageRow(tx, actor, jobId)),
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead }));
  }
  async findCreated(command: ImageCreateIntent): Promise<ImageJob | null> {
    return imageSafe(() => this.client.$transaction(async tx => {
      const alias = await tx.agentImageIdempotency.findUnique({ where: { user_id_idempotency_key: {
        user_id: command.actor.userId, idempotency_key: command.idempotencyKey } } });
      const found = alias ?? await tx.agentImageJob.findFirst({ where: { user_id: command.actor.userId, run_id: command.runId, step_key: command.stepKey } });
      if (!found) return null;
      const row = await readImageRow(tx, command.actor, found.job_id); matchesCreate(row, command); return imageJobFromRow(row);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead }));
  }
  async createAtomic(command: AtomicImageCreate) {
    const prior = await this.findCreated(command);
    if (!prior) throw new ImageJobError("image_preparer_required");
    return withImageLock(this.client, command.actor, prior.id, async (tx, row) => {
      matchesCreate(row, command);
      if (imageQuoteDigest(command.quote) !== row.quote_digest) throw new ImageJobError("image_idempotency_conflict");
      const alias = await tx.agentImageIdempotency.findUnique({ where: { user_id_idempotency_key: {
        user_id: command.actor.userId, idempotency_key: command.idempotencyKey } } });
      if (alias && alias.job_id !== row.job_id) throw new ImageJobError("image_idempotency_conflict");
      if (!alias) await tx.agentImageIdempotency.create({ data: { user_id: row.user_id, idempotency_key: command.idempotencyKey, job_id: row.job_id } });
      return { job: imageJobFromRow(row), replayed: true };
    });
  }
  async claim(actor: ImageActor, jobId: string, workerId: string, leaseMs: number, signal?: AbortSignal): Promise<ImageClaim | null> {
    assertImageKey(workerId);
    if (!Number.isSafeInteger(leaseMs) || leaseMs <= 0 || leaseMs > 3_600_000) throw new ImageJobError("bad_image_lease");
    return withImageLock(this.client, actor, jobId, async (tx, row, now) => {
      if (imageTerminal(row.status) || (row.lease_expires_at && row.lease_expires_at.getTime() > now)) return null;
      for (const slot of row.slots.filter(s => s.status === "submitting")) {
        await tx.agentImageSlot.update({ where: { attempt_id: slot.attempt_id }, data: { status: "unknown", code: "submission_interrupted" } });
        await this.settle(tx, row, slot.attempt_id, { kind: "unknown" });
      }
      const expiresAt = new Date(now + leaseMs), fence = row.fence + 1;
      await tx.agentImageJob.update({ where: { job_id: jobId }, data: { fence, lease_worker_id: workerId, lease_expires_at: expiresAt } });
      const job = await refresh(tx, row);
      return { job, lease: { actor: { userId: actor.userId }, jobId, workerId, fencingToken: fence } };
    }, signal);
  }
  async beginSubmission(lease: ImageLease, index: number, signal?: AbortSignal): Promise<void> {
    await withImageLock(this.client, lease.actor, lease.jobId, async (tx, row, now) => {
      assertImageLease(row, lease, now);
      const slot = slotAt(row, index);
      if (slot.status !== "queued" || slot.submission_fence !== null) throw new ImageJobError("image_submission_already_recorded");
      if (row.status === "attention" || row.slots.some(s => ["submitting", "pending", "unknown"].includes(s.status)))
        throw new ImageJobError("image_submission_pending");
      const actor = imageActor(lease.actor, this.options.toolName), state = await readState(tx, actor, row.run_id);
      const step = state.snapshot.steps.find(s => s.attemptId === row.core_attempt_id)!;
      const { input } = checkImageAuthorization(actor, state.snapshot, step, state.now, this.options, row);
      const references = await checkImageReferenceRows(tx, row.user_id, input.references, this.options.storage ?? {});
      if (digest(references.map(r => r.location)) !== digest(row.reference_locations)) throw new ImageJobError("image_reference_location_changed");
      await tx.agentImageSlot.update({ where: { attempt_id: slot.attempt_id }, data: {
        status: "submitting", submission_fence: lease.fencingToken, submission_at: new Date(now), code: null } });
      await refresh(tx, row, null);
    }, signal);
  }
  async heartbeat(lease: ImageLease, leaseMs: number, signal?: AbortSignal): Promise<void> {
    if (!Number.isSafeInteger(leaseMs) || leaseMs <= 0 || leaseMs > 3_600_000) throw new ImageJobError("bad_image_lease");
    if (signal?.aborted) throw new ImageJobError("image_execution_stopped");
    await withImageLock(this.client, lease.actor, lease.jobId, async (tx, row, now) => {
      assertImageLease(row, lease, now);
      if (signal?.aborted) throw new ImageJobError("image_execution_stopped");
      await tx.agentImageJob.update({ where: { job_id: row.job_id }, data: { lease_expires_at: new Date(now + leaseMs) } });
    }, signal);
  }
  async cancelQueued(lease: ImageLease, signal?: AbortSignal): Promise<ImageJob> {
    return withImageLock(this.client, lease.actor, lease.jobId, async (tx, row, now) => {
      assertImageLease(row, lease, now);
      const state = await readState(tx, imageActor(lease.actor), row.run_id);
      const step = state.snapshot.steps.find(s => s.attemptId === row.core_attempt_id);
      if (!step || step.jobId !== row.job_id || step.stepKey !== row.step_key || !step.businessManaged ||
          state.snapshot.run.userId !== row.user_id) throw new ImageJobError("image_job_binding_changed");
      if (!["cancel_requested", "cancelled"].includes(state.snapshot.run.status)) return imageJobFromRow(row);
      let current = row;
      for (const slot of row.slots) {
        if (slot.status !== "queued") continue;
        if (slot.submission_fence !== null || slot.submission_at !== null || slot.provider_task_id || slot.artifact)
          throw new ImageJobError("image_submission_evidence_conflict");
        await this.failSlot(tx, current, slot.output_index, { source: "local_preflight", attemptId: slot.attempt_id,
          reference: `image-cancel:${slot.attempt_id}:${lease.fencingToken}` });
        await refresh(tx, current);
        current = await readImageRow(tx, lease.actor, row.job_id);
      }
      return imageJobFromRow(current);
    }, signal);
  }
  private settle(tx: ImageTransaction, row: ImageRow, slotAttemptId: string, value: { kind: "unknown" } | { kind: "final"; settledAmount: number; releasedAmount: number }) {
    return settleAgentReservationInTransaction(tx, imageActor({ userId: row.user_id }),
      { runId: row.run_id, attemptId: row.core_attempt_id, unit: "image_credit" },
      { slotAttemptId, reference: `image-${value.kind}:${slotAttemptId}`, ...value });
  }
  private async failSlot(tx: ImageTransaction, row: ImageRow, index: number, evidence?: ImageSubmissionAbsenceEvidence) {
    const slot = slotAt(row, index), amount = slot.charged_credits - slot.refunded_credits;
    if (amount > 0) {
      // 拒绝账本已被其他路径变更的矛盾状态；refundCredits 的封顶不能掩盖少退。
      const ledger = await tx.creditTransaction.aggregate({ where: { related_job_id: row.job_id, user_id: row.user_id,
        type: { in: ["consume", "refund"] } }, _sum: { amount: true } });
      if (-(ledger._sum.amount ?? 0) !== row.charged_credits - row.refunded_credits) throw new ImageJobError("image_billing_conflict");
      await refundCredits(tx, row.user_id, amount, row.job_id, `agent_image_refund:${slot.attempt_id}`);
    }
    await tx.agentImageSlot.update({ where: { attempt_id: slot.attempt_id }, data: { status: "failed", code: evidence ? "provider_not_submitted" : "provider_failed",
      refunded_credits: slot.charged_credits, settlement_reference: `image-final:${slot.attempt_id}`,
      ...(evidence ? { absence_evidence: imageJson(evidence) } : {}) } });
    await this.settle(tx, row, slot.attempt_id, { kind: "final", settledAmount: 0, releasedAmount: slot.quoted_credits });
  }
  async observe(lease: ImageLease, index: number, observation: ImageObservation, signal?: AbortSignal): Promise<ImageJob> {
    return withImageLock(this.client, lease.actor, lease.jobId, async (tx, row, now) => {
      assertImageLease(row, lease, now); const slot = slotAt(row, index);
      if (!slot.submission_fence) throw new ImageJobError("image_submission_missing");
      if (["succeeded", "failed"].includes(slot.status)) return imageJobFromRow(row);
      if (!observation || !["succeeded", "failed", "not_submitted", "pending", "unknown"].includes(observation.kind))
        throw new ImageJobError("bad_provider_observation");
      // 已发布 receipt 证明原 attempt 已产出完整媒体；矛盾的失败不能退款并封死恢复。
      // writer 与 observe 共用图片 job/slot 锁，因此 receipt 发布与终态结算具有确定顺序。
      if (slot.artifact && (observation.kind === "failed" || observation.kind === "not_submitted"))
        throw new ImageJobError("image_submission_evidence_conflict");
      if (observation.kind === "succeeded") {
        const artifact = slot.artifact, scope = scopeForRow(row, index);
        if (!artifact || !observation.output || artifact.id !== observation.output.artifactId || artifact.sha256 !== observation.output.sha256 ||
            artifact.id !== imageArtifactId(scope) || digest(artifact.scope) !== digest(scope) ||
            artifact.storage_key !== generatedImageKey(artifact.id, artifact.mime)) throw new ImageJobError("image_artifact_unconfirmed");
        await tx.outputImage.create({ data: { id: artifact.id, job_id: row.job_id,
          image_url: generatedImageLocation(artifact.storage_key, this.options.storage ?? {}) } });
        await tx.agentImageSlot.update({ where: { attempt_id: slot.attempt_id }, data: { status: "succeeded", code: null,
          output_id: artifact.id, settlement_reference: `image-final:${slot.attempt_id}` } });
        await this.settle(tx, row, slot.attempt_id, { kind: "final", settledAmount: slot.quoted_credits, releasedAmount: 0 });
      } else if (observation.kind === "failed") await this.failSlot(tx, row, index);
      else if (observation.kind === "not_submitted") {
        const evidence = observation.noSubmissionEvidence;
        if (slot.provider_task_id || !evidence || evidence.attemptId !== slot.attempt_id ||
            !["local_preflight", "authoritative_lookup"].includes(evidence.source) ||
            typeof evidence.reference !== "string" || !/^[A-Za-z0-9_.:-]{1,160}$/.test(evidence.reference) ||
            (evidence.source === "local_preflight" && (slot.status !== "submitting" || slot.submission_fence !== lease.fencingToken)))
          throw new ImageJobError("invalid_submission_evidence");
        await this.failSlot(tx, row, index, evidence);
      } else {
        if ((observation.kind === "pending" && !observation.taskId) || (observation.taskId !== undefined &&
          (typeof observation.taskId !== "string" || !/^[A-Za-z0-9_.:-]{1,160}$/.test(observation.taskId)))) throw new ImageJobError("bad_provider_task_id");
        if (observation.taskId && slot.provider_task_id && slot.provider_task_id !== observation.taskId) throw new ImageJobError("image_provider_task_conflict");
        await tx.agentImageSlot.update({ where: { attempt_id: slot.attempt_id }, data: { status: observation.kind,
          code: observation.kind === "unknown" ? "provider_result_unknown" : null, ...(observation.taskId ? { provider_task_id: observation.taskId } : {}) } });
        if (observation.kind === "unknown") await this.settle(tx, row, slot.attempt_id, { kind: "unknown" });
      }
      return refresh(tx, row);
    }, signal);
  }
  async failBeforeSubmission(lease: ImageLease, index: number, signal?: AbortSignal): Promise<ImageJob> {
    return withImageLock(this.client, lease.actor, lease.jobId, async (tx, row, now) => {
      assertImageLease(row, lease, now); const slot = slotAt(row, index);
      if (slot.status !== "queued" || slot.submission_fence !== null) throw new ImageJobError("image_submission_already_recorded");
      await this.failSlot(tx, row, index, { source: "local_preflight", attemptId: slot.attempt_id,
        reference: `image-preflight:${slot.attempt_id}:${lease.fencingToken}` });
      return refresh(tx, row, null);
    }, signal);
  }
  async attention(lease: ImageLease, _code: string, signal?: AbortSignal): Promise<ImageJob> {
    return withImageLock(this.client, lease.actor, lease.jobId, async (tx, row, now) => {
      assertImageLease(row, lease, now);
      return imageTerminal(row.status) ? imageJobFromRow(row) : refresh(tx, row, "image_execution_attention");
    }, signal);
  }
  async release(lease: ImageLease, signal?: AbortSignal): Promise<void> {
    await withImageLock(this.client, lease.actor, lease.jobId, async (tx, row, now) => {
      assertImageLease(row, lease, now);
      await tx.agentImageJob.update({ where: { job_id: row.job_id }, data: { lease_worker_id: null, lease_expires_at: null } });
    }, signal);
  }
}

/** 只投影可信业务状态；job 已创建，不能回填 core 的 not_submitted 或重新结算。 */
export function imageBusinessOutcome(job: ImageJob): ToolOutcome {
  if (!imageTerminal(job.status)) return { kind: "unknown", jobId: job.id };
  const usage = { image_credit: job.reservation.settled };
  if (job.status === "failed") return { kind: "failed", jobId: job.id, code: "image_generation_failed", disposition: "charged", usage };
  return { kind: "succeeded", jobId: job.id, usage, output: { status: job.status,
    outputs: job.slots.filter(s => s.output).map(s => ({ index: s.index, artifactId: s.output!.artifactId, sha256: s.output!.sha256 })) } };
}
