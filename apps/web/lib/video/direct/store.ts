import { deliveryPolicy, isDeliveryPolicy } from "../../video-calls/delivery-policy";
import type { Prisma, PrismaClient, VideoJob } from "@prisma/client";
import { lockVideoCallKey } from "../../credits";
import { chargeVideoCallLocked, refundAndSettleVideoCallLocked, verifiedSingleCall } from "../../video-calls/settlement";
import { callBillingAuthorized } from "../../video-calls/contract";
import { acquirePooledPermit, toPoolAccount } from "../account-pool-store";
import { skipReason } from "../account-pool";
import { videoPaidGenerationEnabled, videoWorkerPaused } from "../control";
import { videoData, type VideoJobData } from "../types";
import type { VideoPreparedInput, VideoSubmissionIntent, VideoTerminalFailure } from "../backends/contracts";
import { candidateIdentityDigest, candidateKey, type CandidateReceipt, type CollectorIdentity } from "../backend-runtime/collector";
import { isFormalVideoData } from "../execution-policy";
import { directIntent, directRecoveryTaskId, directObservationTaskId, directBindingValid, originalBindingValid, type DirectBinding, type DirectRuntime } from "./contracts";
import { quarantineStalePoolPermits } from "./permit-liveness";
import { DirectOutputQualityError } from "./output-errors";
import { matchesDirectOutput } from "./output-contract";
import { boundedRetryEnabled, directAttemptIndex, retrySubmissionReady, retryAccountSelection, retryAccountAllowed } from "./attempts";
import { validRetryableFailure } from "./failure";
import { safeCollectionFailure } from "../admin-operations";

import { directDigest, frozenCallDigest } from "./digest";
export { directDigest, frozenCallDigest } from "./digest";
const fail = (): never => { throw new Error("direct_state_conflict"); };

/** 每次修改都重新读取并 CAS；账户 → 任务固定锁序，不在事务里请求供应商。 */
export class DirectCallStore {
  private completedObservation?: { attemptId: string; taskId: string; observedAt: string };
  constructor(public job: VideoJob, readonly owner: string, readonly db: PrismaClient, readonly runtime: DirectRuntime) {}
  get data() { return videoData(this.job.data); }
  get binding() { return this.data.directBinding!; }
  get call() { return this.data.singleCall!; }
  get attempt() { const index = directAttemptIndex(this.data, this.job.id); return index === null ? fail() : index; }
  identity(): CollectorIdentity {
    return { userId: this.job.user_id, jobId: this.job.id, segmentIndex: 0, attempt: this.attempt,
      inputDigest: this.binding.inputDigest, requestedDuration: this.call.input.duration, width: this.binding.width, height: this.binding.height,
      ...(this.binding.outputPolicy ? { outputPolicy: this.binding.outputPolicy } : {}) };
  }
  private async locked(tx: Prisma.TransactionClient): Promise<{ job: VideoJob; data: VideoJobData }> {
    await tx.$queryRaw`SELECT id FROM "VideoJob" WHERE id = ${this.job.id} FOR UPDATE`;
    const job = await tx.videoJob.findUniqueOrThrow({ where: { id: this.job.id } });
    const data = videoData(job.data);
    if (job.lease_owner !== this.owner || !job.lease_until || job.lease_until.getTime() <= Date.now() || job.revision !== this.job.revision ||
      job.user_id !== this.job.user_id || job.status !== "generating" || !["render", "reconcile"].includes(job.phase) ||
      !isFormalVideoData(data) || data.cancellation || !data.singleCall) fail();
    if (directAttemptIndex(data, job.id) === null || directDigest(data.directAttempts ?? null) !== directDigest(this.data.directAttempts ?? null)) fail();
    if (data.singleCall!.version === 2) {
      if (job.source_mode !== "original_images" || job.source_asset_id !== null || this.runtime.mode !== "original_images") fail();
      verifiedSingleCall(job);
    } else if (job.source_mode !== "reference_video" || !job.source_asset_id || this.runtime.mode === "original_images") fail();
    return { job, data };
  }
  private async write(tx: Prisma.TransactionClient, data: VideoJobData, fields: Prisma.VideoJobUpdateManyMutationInput = {}) {
    const changed = await tx.videoJob.updateMany({ where: { id: this.job.id, revision: this.job.revision, lease_owner: this.owner, lease_until: { gt: new Date() } },
      data: { ...fields, data: data as unknown as Prisma.InputJsonValue, revision: { increment: 1 } } });
    if (changed.count !== 1) fail();
    return tx.videoJob.findUniqueOrThrow({ where: { id: this.job.id } });
  }
  private async mutate(fn: (tx: Prisma.TransactionClient, data: VideoJobData, job: VideoJob) => Promise<Prisma.VideoJobUpdateManyMutationInput | void | false>, refund = false, userFirst = false) {
    const next = await this.db.$transaction(async tx => {
      if (userFirst) await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${this.job.user_id} FOR UPDATE`;
      if (refund) {
        await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${this.job.user_id} FOR UPDATE`;
        await lockVideoCallKey(tx, this.job.user_id, this.job.id);
      }
      if (this.binding) await tx.$queryRaw`SELECT id FROM "VideoPermitAccount" WHERE id = ${this.binding.accountId} FOR UPDATE`;
      const { data, job } = await this.locked(tx);
      if (directDigest(data.directBinding ?? null) !== directDigest(this.data.directBinding ?? null)) fail();
      const fields = await fn(tx, data, job);
      if (fields === false) return job;
      return this.write(tx, data, fields ?? {});
    }, { maxWait: 15_000, timeout: 15_000 });
    this.job = next;
  }
  async reserve() {
    const attempt = this.attempt;
    if (!this.binding?.taskId && (!retrySubmissionReady(this.data, this.job.id, this.runtime.env) ||
      (attempt > 0 && videoWorkerPaused(this.runtime.env)))) return { acquired: false as const, reason: "pool_unavailable" as const };
    if (this.job.phase === "reconcile" && !directObservationTaskId(this.job.data, this.job.id)) fail();
    if (this.binding) {
      const b = this.binding;
      let configurationValid: boolean;
      if (b.taskId && this.call.version === 2) configurationValid = originalBindingValid(b);
      else if (b.taskId && directBindingValid(b)) configurationValid = true;
      else {
        const current = this.runtime.configuration(b.accountId);
        configurationValid = b.outputPolicy === current.outputPolicy && Object.entries(current).every(([k, v]) => b[k as keyof DirectBinding] === v);
      }
      if (b.version !== 1 || b.attemptId !== `${this.job.id}:0:${attempt}` || b.inputDigest !== this.call.input_digest ||
        frozenCallDigest(this.call) !== b.callDigest || !configurationValid) fail();
      await this.mutate(async (tx) => {
        const permit = await tx.videoPermit.findUnique({ where: { attempt_id: b.attemptId } });
        const account = await tx.videoPermitAccount.findUnique({ where: { id: b.accountId } });
        if (!permit || !["active", "unknown"].includes(permit.status) || permit.account_id !== b.accountId || permit.job_id !== this.job.id ||
          permit.segment_index !== 0 || permit.backend_id !== b.backendId || account?.credential_ref !== b.credentialRef) fail();
      });
      return { acquired: true as const };
    }
    if (this.call.submission_intent_at || this.call.build_id || this.call.provider_task_id || this.job.phase === "reconcile") fail();
    let next: VideoJob | undefined;
    const result = await acquirePooledPermit({ jobId: this.job.id, attemptId: `${this.job.id}:0:${attempt}`, segmentIndex: 0, rotation: this.call.input.delivery_policy === "bounded_retry@2" ? 0 : attempt,
      capability: this.call.version === 2 ? "original_images" : "single_call", maxCoins: 0, reservedCoins: null, ...retryAccountSelection(this.data) }, this.db, {
      credentialConfigured: ref => this.runtime.credentialConfigured(ref),
      beforeBind: quarantineStalePoolPermits,
      backendIdForAccount: accountId => this.runtime.configuration(accountId).backendId,
      onBound: async (tx, account, existing) => {
        const { data } = await this.locked(tx);
        // 不收养无法证明来源的旧 permit，亦不覆盖已有绑定。
        if (existing || data.directBinding || !retryAccountAllowed(data, account.id, account.credential_ref!) || !retrySubmissionReady(data, this.job.id, this.runtime.env) ||
          (attempt > 0 && videoWorkerPaused(this.runtime.env)) || account.provider !== "runninghub" || frozenCallDigest(data.singleCall!) !== frozenCallDigest(this.call) ||
          (this.runtime.accountConfigured && !this.runtime.accountConfigured(account.id, account.credential_ref!, account.max_concurrency))) fail();
        data.directBinding = { ...this.runtime.configuration(account.id), version: 1, accountId: account.id, credentialRef: account.credential_ref!,
          attemptId: `${this.job.id}:0:${attempt}`, inputDigest: this.call.input_digest, callDigest: frozenCallDigest(this.call), state: "bound" };
        next = await this.write(tx, data);
      },
    });
    if (next) this.job = next;
    return result;
  }
  async prepared(input: VideoPreparedInput) {
    await this.mutate(async (_tx, data, job) => {
      const b = data.directBinding!;
      if (job.phase !== "render" || b.state !== "bound" || b.intentAt || input.applicationId !== b.applicationId || input.mappingVersion !== b.mappingVersion || input.configurationDigest !== b.configurationDigest) fail();
      b.preparedDigest = directDigest(input);
    });
  }
  async claim(intent: VideoSubmissionIntent, input: VideoPreparedInput): Promise<"claimed" | "not_authorized" | "already_claimed"> {
    let result: "claimed" | "not_authorized" | "already_claimed" = "not_authorized";
    await this.mutate(async (tx, data, job) => {
      // 锁内读取的真实阶段是最终提交门禁，不能依靠调用方内存中的phase。
      if (job.phase !== "render") return false;
      const b = data.directBinding!;
      if (b.intentAt || b.state !== "bound") { result = "already_claimed"; return; }
      if (!videoPaidGenerationEnabled(this.runtime.env) || directDigest(intent) !== directDigest(directIntent(b, this.job)) ||
        !retrySubmissionReady(data, job.id, this.runtime.env) || (this.attempt > 0 && videoWorkerPaused(this.runtime.env)) ||
        b.preparedDigest !== directDigest(input) || b.callDigest !== frozenCallDigest(data.singleCall!) ||
        !this.runtime.credentialConfigured(b.credentialRef) || b.outputPolicy !== this.runtime.configuration(b.accountId).outputPolicy ||
        Object.entries(this.runtime.configuration(b.accountId)).some(([k, v]) => b[k as keyof DirectBinding] !== v)) return;
      await quarantineStalePoolPermits(tx, b.accountId);
      const account = await tx.videoPermitAccount.findUniqueOrThrow({ where: { id: b.accountId } });
      const unknown = await tx.videoPermit.count({ where: { account_id: b.accountId, status: "unknown" } });
      const active = await tx.videoPermit.count({ where: { account_id: b.accountId, status: "active" } });
      const poolAccount = toPoolAccount({ ...account, activePermits: Math.max(0, active - 1), unknownPermits: unknown });
      if (!retryAccountAllowed(data, b.accountId, b.credentialRef) || account.provider !== "runninghub" || account.credential_ref !== b.credentialRef || skipReason(poolAccount, data.singleCall!.version === 2 ? "original_images" : "single_call", new Date()) ||
        (this.runtime.accountConfigured && !this.runtime.accountConfigured(account.id, b.credentialRef, account.max_concurrency))) return;
      const permit = await tx.videoPermit.findUnique({ where: { attempt_id: b.attemptId } });
      if (!permit || permit.status !== "active" || permit.account_id !== b.accountId || permit.job_id !== this.job.id || permit.segment_index !== 0 || permit.backend_id !== b.backendId) return;
      if (!callBillingAuthorized(data.singleCall!, this.runtime.env)) return;
      if (data.singleCall!.billing.mode === "standard" && !data.singleCall!.billing.debit_id) {
        const charged = await chargeVideoCallLocked(tx, job);
        Object.assign(data.singleCall!.billing, charged.data.singleCall!.billing);
      }
      b.intentAt = new Date().toISOString(); b.state = "submitting";
      data.singleCall!.submission_intent_at = b.intentAt;
      result = "claimed";
    }, false, true);
    return result;
  }
  async accepted(taskId: string) {
    if (!taskId.trim() || taskId.length > 256) fail();
    await this.mutate(async (_tx, data) => {
      const b = data.directBinding!;
      if (b.state !== "submitting" || !b.intentAt || b.taskId) fail();
      b.taskId = taskId; b.state = "accepted"; data.singleCall!.provider_task_id = taskId;
    });
  }
  async defer(reason: "pool_busy" | "pool_unavailable" | "waiting_result") {
    await this.mutate(async () => ({ status: "queued", phase: this.binding?.taskId ? "reconcile" : "render", stage: reason === "waiting_result" ? "等待生成结果" : "等待可用生成名额",
      error: reason, not_before: new Date(Math.max(Date.now() + 30_000, !this.binding?.taskId && this.data.directAttempts ? Date.parse(this.data.directAttempts.nextAttemptAt) : 0)), lease_owner: null, lease_until: null }));
  }
  /** 只消费本轮认证查询的明确超时失败；历史、释放与下一次授权一次提交。 */
  async retryFailed(proof?: VideoTerminalFailure): Promise<boolean> {
    if (!isDeliveryPolicy(this.call.input.delivery_policy) || !boundedRetryEnabled(this.runtime.env) ||
      !videoPaidGenerationEnabled(this.runtime.env) || videoWorkerPaused(this.runtime.env) || this.attempt + 1 >= deliveryPolicy(this.call.input.delivery_policy)!.max_provider_attempts ||
      this.binding?.completedObservedAt !== undefined) return false;
    const taskId = this.binding?.taskId;
    if (!taskId || !validRetryableFailure(proof, taskId) ||
      (this.call.input.delivery_policy === "bounded_retry@1" && proof.reason === "model_capacity")) return false;
    let advanced = false;
    await this.mutate(async (tx, data, job) => {
      const b = data.directBinding!, call = verifiedSingleCall(job), index = this.attempt, now = Date.now();
      if (!boundedRetryEnabled(this.runtime.env) || !videoPaidGenerationEnabled(this.runtime.env) || videoWorkerPaused(this.runtime.env)) return false;
      if (b.state !== "accepted" || directObservationTaskId(data, job.id) !== taskId || b.callDigest !== frozenCallDigest(call) ||
        call.terminal_failure || call.output || data.outputKey || !validRetryableFailure(proof, taskId) ||
        Date.parse(proof.observedAt) < Date.parse(b.intentAt!) || Date.parse(proof.observedAt) > now + 5_000 ||
        now - Date.parse(proof.observedAt) > 5 * 60_000 || !this.runtime.recoveryConfigured?.(b)) fail();
      const account = await tx.videoPermitAccount.findUnique({ where: { id: b.accountId } });
      const permit = await tx.videoPermit.findUnique({ where: { attempt_id: b.attemptId } });
      if (!account || account.provider !== "runninghub" || account.credential_ref !== b.credentialRef || !permit ||
        permit.status !== "active" || permit.job_id !== job.id || permit.account_id !== b.accountId ||
        permit.segment_index !== 0 || permit.backend_id !== b.backendId || index + 1 >= deliveryPolicy(call.input.delivery_policy)!.max_provider_attempts) fail();
      const nextAt = new Date(Math.max(now, Date.parse(proof.observedAt)) + deliveryPolicy(call.input.delivery_policy)!.backoff_seconds[index] * 1000);
      data.directAttempts = { version: 1, current: index + 1, failures: [...(data.directAttempts?.failures ?? []),
        { binding: { ...b, state: "failed" }, failure: { version: 1, provider: "runninghub", taskId,
          reason: proof.reason, observedAt: proof.observedAt }, providerCost: "unknown" }], nextAttemptAt: nextAt.toISOString() };
      const released = await tx.videoPermit.updateMany({ where: { attempt_id: b.attemptId, account_id: b.accountId, job_id: job.id,
        segment_index: 0, backend_id: b.backendId, status: "active" }, data: { status: "released", released_at: new Date(now) } });
      if (released.count !== 1) fail();
      await tx.videoAccountAudit.create({ data: { account_id: b.accountId, actor: "system", action: "retry:scheduled",
        detail: JSON.stringify({ jobId: job.id, attemptId: b.attemptId, taskId, reason: proof.reason, nextAttempt: index + 1, nextAt: nextAt.toISOString(), providerCost: "unknown" }) } });
      delete data.directBinding; delete data.directRecovery;
      delete data.singleCall!.submission_intent_at; delete data.singleCall!.provider_task_id; delete data.singleCall!.build_id;
      if (data.segments[0]) data.segments[0].attempt = index + 1;
      if (directAttemptIndex(data, job.id) !== index + 1) fail();
      advanced = true;
      return { status: "queued", phase: "render", stage: "上次生成超时，等待自动重试", error: null,
        not_before: nextAt, lease_owner: null, lease_until: null };
    });
    return advanced;
  }
  /** 首次明确 completed 在收取前持久保存，后续矛盾 FAILED 只能继续核查原任务。 */
  async observedCompleted(taskId: string) {
    const observedAt = new Date().toISOString();
    this.completedObservation = { attemptId: this.binding.attemptId, taskId, observedAt };
    await this.mutate(async (_tx, data, job) => {
      const b = data.directBinding!;
      if (!isDeliveryPolicy(data.singleCall!.input.delivery_policy) || b.state !== "accepted" ||
        directObservationTaskId(data, job.id) !== taskId || b.callDigest !== frozenCallDigest(verifiedSingleCall(job))) fail();
      if (b.completedObservedAt !== undefined) return false;
      b.completedObservedAt = observedAt;
    });
  }
  /** 只在处理器已查询到原 taskId 的明确状态后调用；不会发起任何供应商写操作。 */
  async confirmObservedTask(taskId: string) {
    await this.mutate(async (tx, data, job) => {
      const b = data.directBinding!;
      if (directObservationTaskId(data, job.id) !== taskId || b.callDigest !== frozenCallDigest(verifiedSingleCall(job)) ||
        !this.runtime.recoveryConfigured?.(b)) fail();
      const account = await tx.videoPermitAccount.findUnique({ where: { id: b.accountId } });
      const permit = await tx.videoPermit.findUnique({ where: { attempt_id: b.attemptId } });
      if (!account || account.provider !== "runninghub" || account.credential_ref !== b.credentialRef || !permit ||
        !["active", "unknown"].includes(permit.status) || permit.job_id !== job.id || permit.account_id !== b.accountId ||
        permit.segment_index !== 0 || permit.backend_id !== b.backendId) fail();
      await tx.videoPermit.update({ where: { attempt_id: b.attemptId }, data: { status: "active" } });
      b.state = "accepted";
      // 仅解除系统因未知名额设置的隔离；不覆盖管理员或凭据问题造成的健康状态。
      let restored = false;
      if (account!.health === "quarantined" && ["submission_unknown", "unresolved_permit"].includes(account!.last_error_code ?? "") &&
        !await tx.videoPermit.count({ where: { account_id: b.accountId, status: "unknown" } })) {
        restored = (await tx.videoPermitAccount.updateMany({ where: { id: b.accountId, health: account!.health,
          last_error_code: account!.last_error_code, last_error_at: account!.last_error_at },
          data: { health: "ok", last_error_code: null, last_error_at: null } })).count === 1;
      }
      await tx.videoAccountAudit.create({ data: { account_id: b.accountId, action: "recovery:confirmed", actor: "system",
        detail: JSON.stringify({ jobId: job.id, attemptId: b.attemptId, taskId, accountHealthRestored: restored }) } });
    });
  }
  async attention(quarantine: boolean, taskId?: string, collectionFailure?: { code: string; taskId: string; attemptId: string }) {
    await this.mutate(async (tx, data) => {
      const b = data.directBinding;
      // 只在已确认 completed 的本轮收取失败时保存安全码；不修改任务资格、计费或重试策略。
      if (b && collectionFailure && b.taskId === collectionFailure.taskId && b.attemptId === collectionFailure.attemptId) {
        Object.assign(data, { directAdminDiagnostic: { version: 1, taskId: b.taskId, attemptId: b.attemptId,
          providerCompleted: true, code: safeCollectionFailure({ code: collectionFailure.code }), observedAt: new Date().toISOString() } });
      }
      // 首次完成落账暂时失败时，保守隔离的同一次写入仍保存该观测，不能丢失后再生成。
      const observed = this.completedObservation;
      if (b && observed && isDeliveryPolicy(data.singleCall!.input.delivery_policy) && b.attemptId === observed.attemptId &&
        b.taskId === observed.taskId && directObservationTaskId(data, this.job.id) === observed.taskId && b.callDigest === frozenCallDigest(data.singleCall!)) {
        b.completedObservedAt ??= observed.observedAt;
      }
      if (b && quarantine) {
        if (taskId && /^[A-Za-z0-9._:-]{1,256}$/.test(taskId) && (!b.taskId || b.taskId === taskId)) {
          b.taskId = taskId; data.singleCall!.provider_task_id = taskId;
        }
        const changed = await tx.videoPermit.updateMany({ where: { attempt_id: b.attemptId, account_id: b.accountId, job_id: this.job.id, backend_id: b.backendId, status: { in: ["active", "unknown"] } }, data: { status: "unknown", unknown_at: new Date() } });
        if (changed.count !== 1) fail();
        const quarantined = await tx.videoPermitAccount.updateMany({ where: { id: b.accountId, health: { in: ["ok", "cooling"] } },
          data: { health: "quarantined", last_error_code: "submission_unknown", last_error_at: new Date() } });
        if (quarantined.count) await tx.videoAccountAudit.create({ data: { account_id: b.accountId, action: "health:quarantined", detail: "直连任务状态待核对", actor: "system" } });
        b.state = "unknown";
      }
      return { status: "attention", stage: "生成状态待核对，不会自动重投", error: "single_call_needs_reconciliation",
        ...(data.directRecovery ? { not_before: new Date(data.directRecovery.nextProbeAt) } : {}), lease_owner: null, lease_until: null };
    });
  }
  /** 明确的产物质量失败属于该次调用；退款、证据和释放名额必须同事务提交。 */
  async rejectOutputs(error: DirectOutputQualityError) {
    await this.mutate(async (tx, data, job) => {
      const b = data.directBinding!, call = data.singleCall!, evidence = error.evidence;
      const identity = this.identity();
      if (!(error instanceof DirectOutputQualityError) || b.state !== "accepted" || !b.taskId ||
        directRecoveryTaskId(data, job.id) !== b.taskId || b.inputDigest !== call.input_digest || b.callDigest !== frozenCallDigest(call) ||
        call.terminal_failure || call.output || data.outputKey || evidence.version !== 1 || evidence.identityDigest !== candidateIdentityDigest(identity) ||
        !Array.isArray(evidence.candidates) || evidence.candidates.length < 1 || evidence.candidates.length > 4 ||
        evidence.candidates.some(c => !c || c.fullDecodeVerified !== true || !/^[a-f0-9]{64}$/.test(c.sha256) ||
          !Number.isSafeInteger(c.sizeBytes) || c.sizeBytes <= 0 || !Number.isFinite(c.duration) || c.duration <= 0 ||
          !Number.isSafeInteger(c.width) || c.width <= 0 || !Number.isSafeInteger(c.height) || c.height <= 0)) fail();
      verifiedSingleCall(job);
      const matches = evidence.candidates.filter(c => matchesDirectOutput(identity, c)).length;
      if (evidence.reason === "no_matching_output" ? matches !== 0 : evidence.reason === "ambiguous_outputs" ? matches < 2 : true) fail();
      const permit = await tx.videoPermit.findUnique({ where: { attempt_id: b.attemptId } });
      const account = await tx.videoPermitAccount.findUnique({ where: { id: b.accountId } });
      if (!permit || !["active", "unknown"].includes(permit.status) || permit.account_id !== b.accountId || permit.job_id !== job.id ||
        permit.segment_index !== 0 || permit.backend_id !== b.backendId || account?.provider !== "runninghub" || account.credential_ref !== b.credentialRef) fail();
      call.billing = await refundAndSettleVideoCallLocked(tx, job);
      call.terminal_failure = true; b.state = "failed";
      // 显式白名单落证据，禁止异常对象夹带URL、凭据或任意供应商响应。
      Object.assign(data, { directOutputRejection: { version: 1, identityDigest: evidence.identityDigest, reason: evidence.reason,
        candidates: evidence.candidates.map(c => ({ sha256: c.sha256, sizeBytes: c.sizeBytes, duration: c.duration, width: c.width, height: c.height, fullDecodeVerified: true })),
        taskId: b.taskId, backendId: b.backendId, observedAt: new Date().toISOString(), providerCost: "unknown" } });
      const released = await tx.videoPermit.updateMany({ where: { attempt_id: b.attemptId, account_id: b.accountId, job_id: job.id,
        segment_index: 0, backend_id: b.backendId, status: { in: ["active", "unknown"] } }, data: { status: "released", released_at: new Date() } });
      if (released.count !== 1) fail();
      return { status: "failed", stage: "生成结果不符合约定，实际扣款已退款，不会自动重投", error: "single_call_output_quality_failed", lease_owner: null, lease_until: null };
    }, true);
  }
  async finish(receipt?: CandidateReceipt, providerFailure?: { taskId: string; reason: NonNullable<DirectBinding["failedObservedReason"]> } | VideoTerminalFailure) {
    await this.mutate(async (tx, data, job) => {
      const b = data.directBinding!, call = data.singleCall!;
      // 失败观测与退款、释放原子提交；未提交或查询异常不能伪装成供应商终态。
      const retryFailure = validRetryableFailure(providerFailure, b.taskId ?? "");
      const exhausted = !receipt && call.input.delivery_policy === "bounded_retry@2" && this.attempt === 7 && retryFailure;
      if (providerFailure && "observedAt" in providerFailure) {
        const observedAt = Date.parse(providerFailure.observedAt), intentAt = Date.parse(b.intentAt ?? ""), now = Date.now();
        if (!Number.isFinite(observedAt) || !Number.isFinite(intentAt) || observedAt < intentAt || observedAt > now + 5_000 || now - observedAt > 5 * 60_000) fail();
      }
      if (providerFailure && !exhausted && (receipt || b.state !== "accepted" || b.taskId !== providerFailure.taskId ||
        directObservationTaskId(data, job.id) !== providerFailure.taskId ||
        !["provider_task_failed", "execution_timeout", "model_timeout", "model_capacity"].includes(providerFailure.reason) ||
        !b.intentAt || !Number.isFinite(Date.parse(b.intentAt)) || Date.parse(b.intentAt) > Date.now())) fail();
      if (exhausted && (b.state !== "accepted" || directObservationTaskId(data, job.id) !== b.taskId ||
        !this.runtime.recoveryConfigured?.(b) || Date.parse((providerFailure as VideoTerminalFailure).observedAt) < Date.parse(b.intentAt!) ||
        Date.parse((providerFailure as VideoTerminalFailure).observedAt) > Date.now() + 5_000 || Date.now() - Date.parse((providerFailure as VideoTerminalFailure).observedAt) > 5 * 60_000)) fail();
      if (receipt) {
        const identity = this.identity();
        if (!b.taskId || receipt.identityDigest !== candidateIdentityDigest(identity) || receipt.key !== candidateKey(identity) ||
          !/^[a-f0-9]{64}$/.test(receipt.sha256) || receipt.sizeBytes <= 0 || !matchesDirectOutput(identity, receipt) || (b.outputPolicy !== undefined && (receipt.width !== b.width || receipt.height !== b.height))) fail();
        call.output = { asset_id: this.job.id, key: receipt.key, sha256: receipt.sha256, size_bytes: receipt.sizeBytes, mime: "video/mp4", duration: receipt.duration, width: receipt.width, height: receipt.height };
        data.outputKey = receipt.key; data.outputSha256 = receipt.sha256; b.state = "completed";
      } else {
        if (b.completedObservedAt !== undefined) fail();
        call.billing = await refundAndSettleVideoCallLocked(tx, job);
        call.terminal_failure = true; b.state = "failed";
        if (exhausted) {
          // 与退款/释放同一事务的持久紧急告警；固定ID确保重放不重复通知。
          await tx.videoAccountAudit.upsert({ where: { id: `retry_exhausted:${job.id}` }, update: {}, create: {
            id: `retry_exhausted:${job.id}`, account_id: b.accountId, action: "alert:retry_exhausted", actor: "system",
            detail: JSON.stringify({ version: 1, code: "model_at_capacity", severity: "urgent", policy: "bounded_retry@2",
              jobId: job.id, attemptId: b.attemptId, taskId: b.taskId, attempts: 8,
              reason: (providerFailure as VideoTerminalFailure).reason, observedAt: (providerFailure as VideoTerminalFailure).observedAt }) } });
        } else if (providerFailure) {
          b.failedObservedAt = new Date().toISOString();
          b.failedObservedReason = (providerFailure as { reason: NonNullable<DirectBinding["failedObservedReason"]> }).reason;
        }
      }
      const released = await tx.videoPermit.updateMany({ where: { attempt_id: b.attemptId, account_id: b.accountId, job_id: this.job.id, backend_id: b.backendId, status: { in: ["active", "unknown"] } }, data: { status: "released", released_at: new Date() } });
      if (released.count !== 1) fail();
      // 已验证的私有收据可以在供应商查询已过期时直接交付；释放后恢复系统隔离。
      if (receipt && data.directRecovery && !await tx.videoPermit.count({ where: { account_id: b.accountId, status: "unknown" } })) {
        const restored = await tx.videoPermitAccount.updateMany({ where: { id: b.accountId, provider: "runninghub", credential_ref: b.credentialRef,
          health: "quarantined", last_error_code: { in: ["submission_unknown", "unresolved_permit"] } },
          data: { health: "ok", last_error_code: null, last_error_at: null } });
        if (restored.count) await tx.videoAccountAudit.create({ data: { account_id: b.accountId, action: "recovery:stored_receipt", actor: "system",
          detail: JSON.stringify({ jobId: job.id, attemptId: b.attemptId, taskId: b.taskId, sha256: receipt.sha256 }) } });
      }
      return { status: receipt ? "completed" : "failed", stage: receipt ? "单次生成完成，等待本地审阅" : exhausted ? "模型处于使用高峰期，请耐心等候" : "生成未完成，实际扣款已退款", error: exhausted ? "model_at_capacity" : null, lease_owner: null, lease_until: null };
    }, !receipt);
  }
}
