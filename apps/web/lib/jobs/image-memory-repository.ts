import { randomUUID } from "node:crypto";
import { ImageJobError, type AtomicImageCreate, type ImageActor, type ImageClaim, type ImageCreateIntent, type ImageJob,
  type ImageLease, type ImageObservation, type ImageRepositoryPort, type PinnedImageReference } from "./image-contracts";
import { imageInputDigest, imageQuoteDigest, normalizeImageInput, validateImageQuote } from "./image-service";

export type ImageMemoryAccount = { userId: string; balance: number; unlimited?: boolean };
export type ImageMemoryRun = { id: string; userId: string; active: boolean; cancelStatus?: "cancel_requested" | "cancelled" };
export type ImageMemoryApproval = {
  id: string; userId: string; runId: string; revision: number; inputDigest: string; pricingVersion: string; quoteDigest: string;
  creditLimit: number; outputLimit: number; expiresAt: number; revoked?: boolean;
};
export type ImageMemoryAsset = { id: string; userId: string; sha256: string;
  characterBindings?: Array<{ versionId: string; imageIndex: number; archived?: boolean }> };
export type ImageMemorySeed = { accounts: ImageMemoryAccount[]; runs: ImageMemoryRun[];
  approvals: ImageMemoryApproval[]; assets: ImageMemoryAsset[] };
type LedgerEntry = { jobId: string; userId: string; kind: "consume" | "refund"; amount: number; index?: number };
const key = (...parts: string[]) => JSON.stringify(parts);
const terminal = (job: ImageJob) => ["completed", "partial", "failed"].includes(job.status);
const active = (signal?: AbortSignal) => { if (signal?.aborted) throw new ImageJobError("image_execution_stopped"); };

/**
 * 仅离线行为参考，绝不能注册为生产仓库。所有事务段均同步执行，无 await、IO 或用户回调。
 * JS 单实例串行执行证明端口语义，不代表跨进程原子性/持久化；进程退出即丢失全部数据。
 */
export class InMemoryImageRepository implements ImageRepositoryPort {
  private readonly accounts = new Map<string, ImageMemoryAccount>();
  private readonly runs = new Map<string, ImageMemoryRun>();
  private readonly approvals = new Map<string, ImageMemoryApproval>();
  private readonly assets = new Map<string, ImageMemoryAsset>();
  private readonly jobs = new Map<string, ImageJob>();
  private readonly idempotency = new Map<string, string>();
  private readonly steps = new Map<string, string>();
  private readonly ledger: LedgerEntry[] = [];
  constructor(seed: ImageMemorySeed, private readonly now: () => number = Date.now) {
    for (const row of seed.accounts) {
      if (!Number.isSafeInteger(row.balance) || row.balance < 0) throw new ImageJobError("bad_balance", 400);
      this.accounts.set(row.userId, structuredClone(row));
    }
    seed.runs.forEach(row => this.setRun(row));
    seed.approvals.forEach(row => this.setApproval(row));
    seed.assets.forEach(row => this.setAsset(row));
  }
  /** 仅模拟服务端管理状态；这些方法不属于生产 port 或工具输入。 */
  setRun(row: ImageMemoryRun) { this.runs.set(row.id, structuredClone(row)); }
  setApproval(row: ImageMemoryApproval) { this.approvals.set(row.id, structuredClone(row)); }
  setAsset(row: ImageMemoryAsset) { this.assets.set(row.id, structuredClone(row)); }
  inspect() { return structuredClone({ jobs: [...this.jobs.values()], accounts: [...this.accounts.values()],
    ledger: this.ledger, stepMappings: [...this.steps.entries()] }); }

  private owned(actor: ImageActor, jobId: string): ImageJob {
    const job = this.jobs.get(jobId);
    if (!job || job.userId !== actor.userId) throw new ImageJobError("image_job_not_found", 404);
    return job;
  }
  private fenced(lease: ImageLease): ImageJob {
    const job = this.owned(lease.actor, lease.jobId);
    if (job.fencingToken !== lease.fencingToken || job.lease?.workerId !== lease.workerId || job.lease.expiresAt <= this.now())
      throw new ImageJobError("image_lease_lost");
    return job;
  }
  private validateReferences(userId: string, references: PinnedImageReference[]) {
    for (const ref of references) {
      const asset = this.assets.get(ref.asset_id);
      if (!asset || asset.userId !== userId) throw new ImageJobError("asset_not_found", 404);
      if (asset.sha256 !== ref.sha256) throw new ImageJobError("image_content_changed");
      if (ref.character_version_id) {
        const binding = asset.characterBindings?.find(b => b.versionId === ref.character_version_id && b.imageIndex === ref.image_index);
        if (!binding) throw new ImageJobError("character_image_mismatch", 400);
        if (binding.archived) throw new ImageJobError("character_archived");
      }
    }
  }
  private authorized(command: Pick<AtomicImageCreate, "actor" | "runId" | "approvalId" | "approvalRevision" | "inputDigest" | "quote">) {
    const run = this.runs.get(command.runId), approval = this.approvals.get(command.approvalId);
    if (!run || run.userId !== command.actor.userId || !run.active || run.cancelStatus) throw new ImageJobError("image_run_not_authorized", 403);
    if (!approval || approval.userId !== command.actor.userId || approval.runId !== run.id || approval.revoked ||
        approval.expiresAt <= this.now() || approval.revision !== command.approvalRevision ||
        approval.inputDigest !== command.inputDigest || approval.pricingVersion !== command.quote.pricingVersion ||
        approval.quoteDigest !== imageQuoteDigest(command.quote) ||
        !Number.isSafeInteger(approval.creditLimit) || approval.creditLimit < 0 ||
        !Number.isSafeInteger(approval.outputLimit) || approval.outputLimit < 0)
      throw new ImageJobError("image_approval_changed", 403);
    return approval;
  }
  private existing(command: ImageCreateIntent): ImageJob | null {
    const existingId = this.idempotency.get(key(command.actor.userId, command.idempotencyKey)) ??
      this.steps.get(key(command.actor.userId, command.runId, command.stepKey));
    if (!existingId) return null;
    const job = this.owned(command.actor, existingId);
    if (job.inputDigest !== command.inputDigest || job.runId !== command.runId || job.stepKey !== command.stepKey ||
        job.approvalId !== command.approvalId || job.approvalRevision !== command.approvalRevision)
      throw new ImageJobError("image_idempotency_conflict");
    return job;
  }
  async findCreated(command: ImageCreateIntent) { return structuredClone(this.existing(command)); }
  async createAtomic(command: AtomicImageCreate) {
    const normalized = normalizeImageInput(command.input);
    if (command.inputDigest !== imageInputDigest(normalized) || command.input.providerModel !== normalized.providerModel)
      throw new ImageJobError("image_input_changed");
    const userId = command.actor.userId;
    const idempotencyKey = key(userId, command.idempotencyKey), stepKey = key(userId, command.runId, command.stepKey);
    const existing = this.existing(command);
    if (existing) {
      // 已提交的创建重放不再扣费，也不受之后的报价、余额或审批失效影响。
      this.idempotency.set(idempotencyKey, existing.id);
      return { job: structuredClone(existing), replayed: true };
    }
    validateImageQuote(command.quote, normalized.prompts.length);
    const approval = this.authorized(command);
    this.validateReferences(userId, normalized.references);
    const account = this.accounts.get(userId);
    if (!account) throw new ImageJobError("image_account_not_found", 404);
    const total = command.quote.outputCredits.reduce((a, b) => a + b, 0);
    const reservedJobs = [...this.jobs.values()].filter(j => j.approvalId === approval.id);
    const used = reservedJobs.reduce((sum, j) => sum + j.reservation.reserved + j.reservation.settled, 0);
    const outputs = reservedJobs.reduce((sum, j) => sum + j.reservation.outputCount, 0);
    if (!Number.isSafeInteger(approval.creditLimit) || !Number.isSafeInteger(approval.outputLimit) ||
        total > approval.creditLimit - used || normalized.prompts.length > approval.outputLimit - outputs)
      throw new ImageJobError("image_budget_exceeded");
    if (!account.unlimited && account.balance < total) throw new ImageJobError("insufficient_credits");
    const jobId = randomUUID(), charged = account.unlimited ? 0 : total;
    const job: ImageJob = { id: jobId, userId, runId: command.runId, stepKey: command.stepKey,
      idempotencyKey: command.idempotencyKey, approvalId: approval.id, approvalRevision: approval.revision,
      input: normalized, inputDigest: command.inputDigest, quote: structuredClone(command.quote), status: "queued",
      slots: command.quote.outputCredits.map((cost, index) => ({ index, attemptId: randomUUID(), status: "queued",
        quotedCredits: cost, chargedCredits: account.unlimited ? 0 : cost, refundedCredits: 0 })),
      chargedCredits: charged, refundedCredits: 0, billingMode: account.unlimited ? "internal_test" : "standard",
      reservation: { unit: "platform_credits", reserved: total, settled: 0, released: 0, outputCount: normalized.prompts.length },
      fencingToken: 0 };
    // 所有验证先完成；此处同步提交 job、余额、单次账本和双重唯一映射。
    this.jobs.set(jobId, job);
    account.balance -= charged;
    if (charged > 0) this.ledger.push({ jobId, userId, kind: "consume", amount: charged });
    this.idempotency.set(idempotencyKey, jobId);
    this.steps.set(stepKey, jobId);
    return { job: structuredClone(job), replayed: false };
  }
  async get(actor: ImageActor, jobId: string) { return structuredClone(this.owned(actor, jobId)); }
  async claim(actor: ImageActor, jobId: string, workerId: string, leaseMs: number, signal?: AbortSignal): Promise<ImageClaim | null> {
    active(signal);
    if (!workerId || !Number.isSafeInteger(leaseMs) || leaseMs <= 0 || leaseMs > 3_600_000 || !Number.isSafeInteger(this.now() + leaseMs))
      throw new ImageJobError("bad_image_lease", 400);
    const job = this.owned(actor, jobId);
    if (terminal(job) || (job.lease && job.lease.expiresAt > this.now())) return null;
    for (const slot of job.slots) if (slot.status === "submitting") {
      slot.status = "unknown"; slot.code = "submission_interrupted";
    }
    job.fencingToken += 1;
    job.lease = { workerId, expiresAt: this.now() + leaseMs };
    this.refresh(job);
    return { job: structuredClone(job), lease: { actor: { userId: actor.userId }, jobId, workerId, fencingToken: job.fencingToken } };
  }
  async beginSubmission(lease: ImageLease, index: number, signal?: AbortSignal) {
    active(signal);
    const job = this.fenced(lease), slot = job.slots[index];
    if (!slot || slot.status !== "queued" || slot.submissionIntent) throw new ImageJobError("image_submission_already_recorded");
    if (job.status === "attention" || job.slots.some(s => ["submitting", "pending", "unknown"].includes(s.status)))
      throw new ImageJobError("image_submission_pending");
    this.authorized({ actor: lease.actor, runId: job.runId, approvalId: job.approvalId,
      approvalRevision: job.approvalRevision, inputDigest: job.inputDigest, quote: job.quote });
    this.validateReferences(job.userId, job.input.references);
    // 降低限额也属于批准范围改变；已经占用的任务不能继续发起新的外部请求。
    const approval = this.approvals.get(job.approvalId)!;
    const jobs = [...this.jobs.values()].filter(j => j.approvalId === approval.id);
    if (jobs.reduce((n, j) => n + j.reservation.reserved + j.reservation.settled, 0) > approval.creditLimit ||
        jobs.reduce((n, j) => n + j.reservation.outputCount, 0) > approval.outputLimit)
      throw new ImageJobError("image_approval_changed", 403);
    slot.submissionIntent = { id: slot.attemptId, fencingToken: lease.fencingToken, createdAt: this.now() };
    slot.status = "submitting";
    delete job.attentionCode;
    this.refresh(job);
  }
  async heartbeat(lease: ImageLease, leaseMs: number, signal?: AbortSignal) {
    if (!Number.isSafeInteger(leaseMs) || leaseMs <= 0 || leaseMs > 3_600_000 || !Number.isSafeInteger(this.now() + leaseMs))
      throw new ImageJobError("bad_image_lease", 400);
    active(signal);
    const job = this.fenced(lease);
    job.lease!.expiresAt = this.now() + leaseMs;
  }
  async cancelQueued(lease: ImageLease, signal?: AbortSignal) {
    active(signal);
    const job = this.fenced(lease), run = this.runs.get(job.runId);
    if (!run || run.userId !== job.userId) throw new ImageJobError("image_job_binding_changed");
    if (!run.cancelStatus) return structuredClone(job);
    for (const slot of job.slots) {
      if (slot.status !== "queued") continue;
      if (slot.submissionIntent || slot.providerTaskId || slot.output) throw new ImageJobError("image_submission_evidence_conflict");
      slot.noSubmissionEvidence = { source: "local_preflight", attemptId: slot.attemptId,
        reference: `image-cancel:${slot.attemptId}:${lease.fencingToken}` };
      this.failSlot(job, slot.index, "provider_not_submitted");
    }
    this.refresh(job);
    return structuredClone(job);
  }
  async observe(lease: ImageLease, index: number, observation: ImageObservation, signal?: AbortSignal) {
    active(signal);
    const job = this.fenced(lease), slot = job.slots[index];
    if (!slot?.submissionIntent) throw new ImageJobError("image_submission_missing");
    // 同一输出的首个确定终态不可被重复回调、乱序回调覆盖。
    if (slot.status === "succeeded" || slot.status === "failed") return structuredClone(job);
    if (!observation || !["succeeded", "failed", "not_submitted", "pending", "unknown"].includes(observation.kind))
      throw new ImageJobError("bad_provider_observation", 502);
    if (observation.kind === "succeeded") {
      if (!observation.output || typeof observation.output.artifactId !== "string" || !/^[A-Za-z0-9_.:-]{1,160}$/.test(observation.output.artifactId) ||
          !/^[a-f0-9]{64}$/.test(observation.output.sha256)) throw new ImageJobError("bad_provider_output", 502);
      slot.status = "succeeded"; slot.output = structuredClone(observation.output); delete slot.code;
    } else if (observation.kind === "failed") {
      this.failSlot(job, index, observation.kind);
    } else if (observation.kind === "not_submitted") {
      const evidence = observation.noSubmissionEvidence;
      // taskId 是已受理事实，任何缺失声明都不能将其逆转。恢复查询必须给出权威证据，
      // 同一次提交的本地预检只能由原 fencing、仍处于 submitting 的执行者确认。
      if (slot.providerTaskId || !evidence || evidence.attemptId !== slot.attemptId ||
          typeof evidence.reference !== "string" || !/^[A-Za-z0-9_.:-]{1,160}$/.test(evidence.reference) ||
          !["local_preflight", "authoritative_lookup"].includes(evidence.source) ||
          (evidence.source === "local_preflight" &&
            (slot.status !== "submitting" || slot.submissionIntent.fencingToken !== lease.fencingToken)))
        throw new ImageJobError("invalid_submission_evidence");
      slot.noSubmissionEvidence = structuredClone(evidence);
      this.failSlot(job, index, observation.kind);
    } else {
      if (observation.taskId !== undefined && (typeof observation.taskId !== "string" || !/^[A-Za-z0-9_.:-]{1,160}$/.test(observation.taskId)))
        throw new ImageJobError("bad_provider_task_id", 502);
      if (observation.kind === "pending" && !observation.taskId) throw new ImageJobError("bad_provider_task_id", 502);
      if (observation.taskId && slot.providerTaskId && observation.taskId !== slot.providerTaskId)
        throw new ImageJobError("image_provider_task_conflict");
      if (observation.taskId) slot.providerTaskId = observation.taskId;
      slot.status = observation.kind;
      // 不保存上游原始异常/响应，避免错误消息夹带凭据或私有 prompt。
      slot.code = observation.kind === "unknown" ? "provider_result_unknown" : undefined;
    }
    this.refresh(job);
    return structuredClone(job);
  }
  private failSlot(job: ImageJob, index: number, code: string) {
    const slot = job.slots[index];
    slot.status = "failed"; slot.code = code;
    const refund = Math.min(slot.chargedCredits - slot.refundedCredits, job.chargedCredits - job.refundedCredits);
    if (refund > 0) {
      slot.refundedCredits += refund; job.refundedCredits += refund;
      this.accounts.get(job.userId)!.balance += refund;
      this.ledger.push({ jobId: job.id, userId: job.userId, kind: "refund", amount: refund, index });
    }
  }
  async failBeforeSubmission(lease: ImageLease, index: number, signal?: AbortSignal) {
    active(signal);
    const job = this.fenced(lease), slot = job.slots[index];
    if (!slot || slot.submissionIntent || slot.status !== "queued") throw new ImageJobError("image_submission_already_recorded");
    // gate 尚未被使用且租约仍有效，直接保存本地未提交校验记录，不信任模型给出的说明。
    slot.noSubmissionEvidence = { source: "local_preflight", attemptId: slot.attemptId,
      reference: `image-preflight:${slot.attemptId}:${lease.fencingToken}` };
    this.failSlot(job, index, "provider_not_submitted"); this.refresh(job);
    return structuredClone(job);
  }
  async attention(lease: ImageLease, code: string, signal?: AbortSignal) {
    active(signal);
    const job = this.fenced(lease);
    if (!terminal(job)) { job.attentionCode = code; job.status = "attention"; }
    return structuredClone(job);
  }
  async release(lease: ImageLease, signal?: AbortSignal) {
    active(signal);
    const job = this.fenced(lease); delete job.lease;
  }
  private refresh(job: ImageJob) {
    const succeeded = job.slots.filter(s => s.status === "succeeded");
    const failed = job.slots.filter(s => s.status === "failed");
    job.reservation.settled = succeeded.reduce((n, s) => n + s.quotedCredits, 0);
    job.reservation.released = failed.reduce((n, s) => n + s.quotedCredits, 0);
    job.reservation.reserved = job.quote.outputCredits.reduce((a, b) => a + b, 0) - job.reservation.settled - job.reservation.released;
    if (succeeded.length + failed.length === job.slots.length) {
      job.status = failed.length === 0 ? "completed" : succeeded.length === 0 ? "failed" : "partial";
      delete job.attentionCode;
    } else if (job.attentionCode || job.slots.some(s => s.status === "unknown")) job.status = "attention";
    else job.status = job.slots.every(s => s.status === "queued") ? "queued" : "running";
  }
}
