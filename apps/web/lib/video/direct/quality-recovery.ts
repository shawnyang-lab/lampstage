import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient, VideoJob } from "@prisma/client";
import { lockVideoCallKey } from "../../credits";
import { readVideoLedger, verifiedSingleCall, videoSettlementFacts } from "../../video-calls/settlement";
import { videoData } from "../types";
import { directRecoveryTaskId, type DirectRuntime } from "./contracts";
import { DirectCallStore, directDigest, frozenCallDigest } from "./store";
import { DirectOutputQualityError } from "./output-errors";
import { directConfiguration } from "./production-profile";

export interface DirectQualityRecoveryInput {
  jobId: string;
  expectedRevision: number;
  expectedAccountErrorAt: string;
  actor: string;
}

type ReadDb = Pick<PrismaClient, "videoJob" | "videoPermit" | "videoPermitAccount" | "videoAccountAudit" | "creditTransaction">;
const fail = (code = "direct_quality_recovery_snapshot_changed"): never => { throw new Error(code); };
// 时间字段也进入摘要；不能让普通对象规范化把Date误当空对象。
const digestSnapshot = (value: unknown) => directDigest(JSON.parse(JSON.stringify(value)));

function operationIdentity(input: DirectQualityRecoveryInput) {
  if (!/^vc_[A-Za-z0-9_-]+$/.test(input.jobId) || !Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0 ||
    !/^[A-Za-z0-9_.:@/-]{1,80}$/.test(input.actor) || !Number.isFinite(Date.parse(input.expectedAccountErrorAt)) ||
    new Date(input.expectedAccountErrorAt).toISOString() !== input.expectedAccountErrorAt) fail("direct_quality_recovery_invalid_input");
  return `dqr_${directDigest(["direct-quality-recovery@1", input.jobId, input.expectedRevision, input.expectedAccountErrorAt])}`;
}

async function completedOperation(db: ReadDb, input: DirectQualityRecoveryInput, operationId: string) {
  const audit = await db.videoAccountAudit.findUnique({ where: { id: operationId } });
  if (!audit) return null;
  let proof: { jobId?: string; taskId?: string; expectedRevision?: number; expectedAccountErrorAt?: string };
  try { proof = JSON.parse(audit.detail); } catch { return fail(); }
  const job = await db.videoJob.findUnique({ where: { id: input.jobId } });
  if (!job || audit.action !== "quality:recovered" || proof.jobId !== input.jobId || proof.expectedRevision !== input.expectedRevision ||
    proof.expectedAccountErrorAt !== input.expectedAccountErrorAt) return fail();
  const data = videoData(job.data), b = data.directBinding;
  const evidence = (job.data as unknown as { directOutputRejection?: { taskId?: string; providerCost?: string; reason?: string } }).directOutputRejection;
  const permit = b ? await db.videoPermit.findUnique({ where: { attempt_id: b.attemptId } }) : null;
  if (job.status !== "failed" || job.error !== "single_call_output_quality_failed" || job.lease_owner || job.lease_until ||
    !b || b.state !== "failed" || b.accountId !== audit.account_id || b.taskId !== proof.taskId || !data.singleCall?.terminal_failure ||
    data.singleCall.provider_task_id !== b.taskId || evidence?.taskId !== b.taskId || evidence?.reason !== "no_matching_output" ||
    evidence?.providerCost !== "unknown" || permit?.status !== "released" || permit.job_id !== job.id || permit.account_id !== b.accountId) return fail();
  videoSettlementFacts(job, await readVideoLedger(db as Prisma.TransactionClient, job.user_id, job.id));
  return { job, reused: true };
}

async function readSnapshot(db: ReadDb, input: DirectQualityRecoveryInput) {
  const job = await db.videoJob.findUnique({ where: { id: input.jobId } });
  if (!job || job.status !== "attention" || job.phase !== "reconcile" || job.revision !== input.expectedRevision ||
    job.lease_owner !== null || job.lease_until !== null) return fail();
  const data = videoData(job.data), call = verifiedSingleCall(job), b = data.directBinding;
  if (call.version !== 1 || !b || b.state !== "unknown" || b.outputPolicy !== undefined || !directRecoveryTaskId(job.data, job.id) ||
    data.cancellation || call.output || data.outputKey || call.terminal_failure || b.callDigest !== frozenCallDigest(call)) return fail();
  const frozenConfig = directConfiguration(b.accountId, b.width, b.height);
  if (Object.entries(frozenConfig).some(([key, value]) => b[key as keyof typeof b] !== value)) return fail();
  const [account, permit, unknown] = await Promise.all([
    db.videoPermitAccount.findUnique({ where: { id: b.accountId } }),
    db.videoPermit.findUnique({ where: { attempt_id: b.attemptId } }),
    db.videoPermit.findMany({ where: { account_id: b.accountId, status: "unknown" }, select: { attempt_id: true } }),
  ]);
  if (!account || account.provider !== "runninghub" || account.credential_ref !== b.credentialRef || account.health !== "quarantined" ||
    account.last_error_code !== "submission_unknown" || account.last_error_at?.toISOString() !== input.expectedAccountErrorAt ||
    !permit || permit.status !== "unknown" || permit.account_id !== b.accountId || permit.job_id !== job.id ||
    permit.segment_index !== 0 || permit.backend_id !== b.backendId || unknown.length !== 1 || unknown[0].attempt_id !== b.attemptId) return fail();
  return { job, account, permit };
}

async function verifyOriginalQuality(job: VideoJob, runtime: DirectRuntime, db: PrismaClient) {
  const b = videoData(job.data).directBinding!;
  if (runtime.mode === "original_images" || !runtime.recoveryConfigured?.(b) || !runtime.collectOutputs) return fail("direct_quality_recovery_unavailable");
  // 恢复路径没有提交授权；即便错误地调用门禁也不得创建供应商任务。
  const backend = runtime.backend(b, { claim: async () => "not_authorized" });
  if (backend.backendId !== b.backendId || !backend.capabilities.status || !backend.capabilities.results) return fail("direct_quality_recovery_unavailable");
  const task = { backendId: b.backendId, taskId: b.taskId! };
  if ((await backend.status(task)).kind !== "completed") return fail("direct_quality_recovery_not_completed");
  const result = await backend.results(task);
  if (result.kind !== "completed") return fail("direct_quality_recovery_not_completed");
  const identity = new DirectCallStore(job, "quality-probe", db, runtime).identity();
  try { await runtime.collectOutputs(identity, result.outputs); }
  catch (error) {
    // 不接收调用方提供的错误码；只认本次原回执全量收取产生的类型化证据。
    if (error instanceof DirectOutputQualityError && error.evidence.reason === "no_matching_output")
      return new DirectOutputQualityError(structuredClone(error.evidence));
    throw new Error("direct_quality_recovery_not_confirmed");
  }
  return fail("direct_quality_recovery_artifact_available");
}

/**
 * 仅供显式人工核定的服务端入口，不接入公开API，不创建任务或重新提交。
 * 外部探测必须在事务外；未知状态不得先释放名额。runtime应绑定受控候选存储。
 */
export async function recoverDirectOutputQuality(input: DirectQualityRecoveryInput,
  deps: { db: PrismaClient; runtime: DirectRuntime }): Promise<{ job: VideoJob; reused: boolean }> {
  const operationId = operationIdentity(input), { db, runtime } = deps;
  const previous = await completedOperation(db, input, operationId);
  if (previous) return previous;
  const snapshot = await readSnapshot(db, input);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const error = await Promise.race([verifyOriginalQuality(snapshot.job, runtime, db), new Promise<never>((_, reject) => {
    timer = setTimeout(() => { runtime.cancel?.(); reject(new Error("direct_quality_recovery_probe_timeout")); }, 180_000);
  })]).finally(() => { if (timer) clearTimeout(timer); });
  return db.$transaction(async tx => {
    // 与退款链路一致：User -> 本操作advisory锁 -> Key -> Account -> Job -> Permit。
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${snapshot.job.user_id} FOR UPDATE`;
    await tx.$queryRaw`SELECT true AS locked FROM pg_advisory_xact_lock(hashtextextended(${operationId}, 0))`;
    await lockVideoCallKey(tx, snapshot.job.user_id, snapshot.job.id);
    await tx.$queryRaw`SELECT id FROM "VideoPermitAccount" WHERE id = ${snapshot.account.id} FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM "VideoJob" WHERE id = ${snapshot.job.id} FOR UPDATE`;
    await tx.$queryRaw`SELECT attempt_id FROM "VideoPermit" WHERE attempt_id = ${snapshot.permit.attempt_id} FOR UPDATE`;
    const repeated = await completedOperation(tx, input, operationId);
    if (repeated) return repeated;
    const current = await readSnapshot(tx, input);
    if (digestSnapshot(current) !== digestSnapshot(snapshot) || !runtime.recoveryConfigured?.(videoData(current.job.data).directBinding!)) return fail();
    const data = videoData(structuredClone(current.job.data));
    data.directBinding!.state = "accepted";
    const owner = `manual-quality-${randomUUID()}`;
    const changed = await tx.videoJob.updateMany({ where: { id: input.jobId, revision: input.expectedRevision, status: "attention",
      phase: "reconcile", lease_owner: null, lease_until: null }, data: { data: data as unknown as Prisma.InputJsonValue,
      status: "generating", lease_owner: owner, lease_until: new Date(Date.now() + 60_000), revision: { increment: 1 } } });
    if (changed.count !== 1) return fail();
    const working = await tx.videoJob.findUniqueOrThrow({ where: { id: input.jobId } });
    // 只复用当前外层事务；绝不让store创建独立提交边界。
    const txOnly = new Proxy(tx, { get(target, prop) {
      if (prop === "$transaction") return (work: (client: Prisma.TransactionClient) => Promise<unknown>) => work(tx);
      return Reflect.get(target, prop);
    } }) as unknown as PrismaClient;
    const store = new DirectCallStore(working, owner, txOnly, runtime);
    await store.rejectOutputs(error);
    if (await tx.videoPermit.count({ where: { account_id: current.account.id, status: "unknown" } })) return fail();
    const restored = await tx.videoPermitAccount.updateMany({ where: { id: current.account.id, health: "quarantined",
      last_error_code: "submission_unknown", last_error_at: current.account.last_error_at },
      data: { health: "ok", cooldown_until: null, last_error_code: null, last_error_at: null } });
    if (restored.count !== 1) return fail();
    await tx.videoAccountAudit.create({ data: { id: operationId, account_id: current.account.id, action: "quality:recovered", actor: input.actor,
      detail: JSON.stringify({ version: 1, jobId: input.jobId, attemptId: current.permit.attempt_id,
        taskId: data.directBinding!.taskId, expectedRevision: input.expectedRevision, expectedAccountErrorAt: input.expectedAccountErrorAt,
        from: "submission_unknown", to: "confirmed_output_rejection", reason: "no_matching_output",
        providerCost: "unknown", accountHealthRestored: true, identityDigest: error.evidence.identityDigest,
        candidates: error.evidence.candidates.map(c => ({ sha256: c.sha256, sizeBytes: c.sizeBytes, duration: c.duration,
          width: c.width, height: c.height, fullDecodeVerified: true })) }) } });
    return { job: store.job, reused: false };
  }, { maxWait: 10_000, timeout: 20_000 });
}
