import type { Prisma, PrismaClient, VideoJob } from "@prisma/client";
import type { CandidateReceipt, CollectorIdentity } from "../../lib/video/backend-runtime/collector";
import { candidateIdentityDigest, candidateKey } from "../../lib/video/backend-runtime/collector";
import { verifiedSingleCall, readVideoLedger, videoSettlementFacts, projectVideoReceipt } from "../../lib/video-calls/settlement";
import { videoData } from "../../lib/video/types";
import { directBindingValid } from "../../lib/video/direct/contracts";
import { directAttemptIndex } from "../../lib/video/direct/attempts";
import { directDigest, frozenCallDigest } from "../../lib/video/direct/digest";
import { singleCallDeliveryKey } from "../../lib/video/direct/delivery";
import { DIRECT_SINGLE_CALL_ROUTE } from "../../lib/video/direct/route";
import { matchesDirectOutput } from "../../lib/video/direct/output-contract";

/** 非公开的一次性运维操作；调用脚本必须固定人工授权的任务、原RH ID和原片摘要白名单。 */
export interface RecoveryApproval { jobId: string; taskId: string; sourceSha256: string; sourceSizeBytes: number; operationId: string }
function fail(): never { throw new Error("quality_recovery_conflict"); }
export function recoveryIdentity(job: VideoJob, approval: RecoveryApproval): CollectorIdentity {
  const data = videoData(job.data), call = verifiedSingleCall(job), b = data.directBinding;
  const attempt = directAttemptIndex(data, job.id);
  if (job.id !== approval.jobId || call.version !== 1 || data.backendId !== DIRECT_SINGLE_CALL_ROUTE || !b || !directBindingValid(b) || attempt !== 0 ||
    b.version !== 1 || b.attemptId !== `${job.id}:0:0` || b.intentAt !== call.submission_intent_at || !b.intentAt || b.outputPolicy !== "portrait-fit-pad-v2" ||
    b.taskId !== approval.taskId || call.provider_task_id !== approval.taskId || b.inputDigest !== call.input_digest ||
    b.callDigest !== frozenCallDigest(call) || call.billing.mode !== "internal_test" || call.quote_credits !== 0 ||
    call.billing.charged_credits !== 0 || call.billing.refunded_credits !== 0 || call.billing.debit_id || call.billing.refund_id ||
    !/^[a-f0-9]{64}$/.test(approval.sourceSha256) || !Number.isSafeInteger(approval.sourceSizeBytes) || approval.sourceSizeBytes < 1 ||
    !/^[A-Za-z0-9._:-]{1,160}$/.test(approval.operationId)) fail();
  return { userId: job.user_id, jobId: job.id, segmentIndex: 0, attempt: 0, inputDigest: b!.inputDigest,
    requestedDuration: call.input.duration, width: b!.width, height: b!.height, outputPolicy: b!.outputPolicy };
}

/** 完整文件回读与解码发生在事务之前；事务只做原状态CAS、审计与交付恢复，绝不触碰费用或名额。 */
export async function restoreQualityOutput(db: PrismaClient, observed: VideoJob, approval: RecoveryApproval,
  verifyStoredReceipt: (identity: CollectorIdentity) => Promise<CandidateReceipt | null>) {
  const identity = recoveryIdentity(observed, approval);
  const receipt = await verifyStoredReceipt(identity);
  if (!receipt || receipt.key !== candidateKey(identity) || receipt.identityDigest !== candidateIdentityDigest(identity) ||
    !/^[a-f0-9]{64}$/.test(receipt.sha256) || !Number.isSafeInteger(receipt.sizeBytes) || receipt.sizeBytes <= 0 ||
    !matchesDirectOutput(identity, receipt) || receipt.width !== identity.width || receipt.height !== identity.height ||
    !receipt.source || receipt.source.sha256 !== approval.sourceSha256 || receipt.source.sizeBytes !== approval.sourceSizeBytes ||
    !matchesDirectOutput(identity, receipt.source)) fail();
  const result = await db.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${observed.user_id} FOR UPDATE`;
    const prior = videoData(observed.data).directBinding!;
    await tx.$queryRaw`SELECT id FROM "VideoPermitAccount" WHERE id = ${prior.accountId} FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM "VideoJob" WHERE id = ${observed.id} FOR UPDATE`;
    const job = await tx.videoJob.findUniqueOrThrow({ where: { id: observed.id } });
    const currentIdentity = recoveryIdentity(job, approval), data = videoData(structuredClone(job.data)), call = data.singleCall!, b = data.directBinding!;
    if (candidateIdentityDigest(currentIdentity) !== candidateIdentityDigest(identity)) fail();
    const account = await tx.videoPermitAccount.findUnique({ where: { id: b.accountId } });
    const permit = await tx.videoPermit.findUnique({ where: { attempt_id: b.attemptId } });
    const settlement = await tx.videoCallSettlement.findUnique({ where: { video_job_id: job.id } });
    const ledger = await readVideoLedger(tx, job.user_id, job.id);
    const facts = videoSettlementFacts(job, ledger);
    if (!account || account.provider !== "runninghub" || account.credential_ref !== b.credentialRef ||
      !permit || permit.status !== "released" || permit.account_id !== b.accountId || permit.job_id !== job.id ||
      permit.segment_index !== 0 || permit.backend_id !== b.backendId || facts.state !== "no_charge" || ledger.length !== 0 ||
      !settlement || projectVideoReceipt(job, settlement, ledger).billing_receipt?.state !== "no_charge") fail();
    const expectedOutput = { asset_id: job.id, key: receipt.key, sha256: receipt.sha256, size_bytes: receipt.sizeBytes,
      mime: "video/mp4", duration: receipt.duration, width: receipt.width, height: receipt.height };
    const recovery = (data as unknown as { directOutputRecovery?: { operationId?: string; outputSha256?: string } }).directOutputRecovery;
    if (job.status === "completed" && b.state === "completed" && recovery?.operationId === approval.operationId &&
      recovery.outputSha256 === receipt.sha256 && directDigest(call.output) === directDigest(expectedOutput) && singleCallDeliveryKey(job)) return { reused: true, job };
    const rejection = (data as unknown as { directOutputRejection?: { taskId?: string; reason?: string; candidates?: { sha256: string; sizeBytes: number; fullDecodeVerified: boolean }[] } }).directOutputRejection;
    if (job.revision !== observed.revision || directDigest(job.data) !== directDigest(observed.data) || job.user_id !== observed.user_id ||
      job.status !== "failed" || job.phase !== "reconcile" || job.error !== "single_call_output_quality_failed" ||
      job.lease_owner || job.lease_until || b.state !== "failed" || call.terminal_failure !== true || call.output || data.outputKey ||
      rejection?.taskId !== approval.taskId || rejection.reason !== "no_matching_output" ||
      !rejection.candidates?.some(c => c.sha256 === approval.sourceSha256 && c.sizeBytes === approval.sourceSizeBytes && c.fullDecodeVerified === true)) fail();
    const detail = { version: 1, operationId: approval.operationId, jobId: job.id, taskId: approval.taskId,
      priorRevision: job.revision, priorStatus: job.status, priorError: job.error, priorBindingState: b.state,
      sourceSha256: receipt.source!.sha256, outputSha256: receipt.sha256, rule: "portrait-duration-drift-1s@20261102",
      billing: "unchanged:no_charge", observedAt: new Date().toISOString() };
    Object.assign(data, { directOutputRecovery: detail });
    delete call.terminal_failure;
    call.output = { asset_id: job.id, key: receipt.key, sha256: receipt.sha256, size_bytes: receipt.sizeBytes,
      mime: "video/mp4", duration: receipt.duration, width: receipt.width, height: receipt.height };
    data.outputKey = receipt.key; data.outputSha256 = receipt.sha256; b.state = "completed";
    const changed = await tx.videoJob.updateMany({ where: { id: job.id, revision: job.revision, status: "failed", lease_owner: null, lease_until: null },
      data: { status: "completed", stage: "单次生成完成，等待本地审阅", error: null, not_before: null,
        data: data as unknown as Prisma.InputJsonValue, revision: { increment: 1 } } });
    if (changed.count !== 1) fail();
    await tx.videoAccountAudit.create({ data: { account_id: b.accountId, actor: "admin:authorized-recovery", action: "recovery:quality_output", detail: JSON.stringify(detail) } });
    return { reused: false, job: await tx.videoJob.findUniqueOrThrow({ where: { id: job.id } }) };
  });
  return result;
}
