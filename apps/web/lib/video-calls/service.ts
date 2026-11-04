import { isVideoDuration } from "../video/duration";
import type { Prisma, PrismaClient, VideoJob } from "@prisma/client";
import { prisma } from "../db";
import { consumeVideoCallCredits, lockVideoCallKey, type CreditAttribution } from "../credits";
import { videoMaintenanceReason } from "../video/control";
import { privateStorageReady } from "../video/storage";
import { videoData, VIDEO_JOB_LIMIT } from "../video/types";
import { readVideoCapacity } from "../video/job-capacity";
import { callIdentity, callBillingPolicy, inputDigest, isSingleCallJob, isOriginalInput, VideoCallError, type AnyCallInput, type SingleCall } from "./contract";
import { originalInputDigest, originalFrozenInputDigest } from "./original-contract";
import { inspectCallAssets, inspectOriginalCallAssets } from "./assets";
import { publicSingleCallText, hasPublicSingleCallShape } from "./public-status";
import { configuredSingleCallRoute, configuredOriginalCallRoute, DIRECT_SINGLE_CALL_ROUTE, ORIGINAL_SINGLE_CALL_ROUTE, singleCallRouteUnavailable } from "../video/direct/route";
import { directProductionConfig, DIRECT_WORKER_PREFIX, directWorkerDetail, originalProductionConfig, ORIGINAL_WORKER_PREFIX, originalWorkerDetail } from "../video/direct/production-config";
import { publicCallExecution, publicCallOutput } from "./public-projection";
import { projectVideoReceipt, readVideoLedger, writeVideoSettlement, type ReceiptProjection } from "./settlement";
import { directAttemptIndex } from "../video/direct/attempts";

import { deliveryPolicy, isDeliveryPolicy } from "./delivery-policy";

const publicLedgerId = (value: unknown) => typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value) ? value : null;
const publicLabel = (value: unknown) => typeof value === "string" && value.length <= 80 && !/[\u0000-\u001f\u007f]/.test(value) ? value : undefined;
const publicHash = (value: unknown) => typeof value === "string" && /^[a-f0-9]{64}$/.test(value) ? value : null;
const publicSubmittedAt = (value: unknown) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value) && Number.isFinite(Date.parse(value)) ? value : null;

export function callView(job: VideoJob, receipt?: ReceiptProjection) {
  const data = videoData(job.data), call = data.singleCall;
  if (!call || !hasPublicSingleCallShape(call)) throw new VideoCallError("not_found", 404);
  const output = publicCallOutput(job);
  const attempt = isDeliveryPolicy(call.input.delivery_policy) ? directAttemptIndex(data, job.id) : null;
  return { contract_version: "video-call@2", revision: Number.isSafeInteger(job.revision) && job.revision >= 0 ? job.revision : null,
    ...(receipt ?? {}),
    execution: publicCallExecution(job, output), output,
    id: job.id, kind: "single_call", request_id: call.request_id, status: job.status, stage: publicSingleCallText(job.stage, "stage"), error: publicSingleCallText(job.error, "error"),
    created_at: job.created_at.toISOString(), updated_at: job.updated_at.toISOString(),
    quote: { credits: call.quote_credits, unit: "platform_credits", billing_mode: ["standard", "internal_test"].includes(call.billing.mode) ? call.billing.mode : null },
    billing: { charged_credits: call.billing.charged_credits, refunded_credits: call.billing.refunded_credits,
      debit_id: publicLedgerId(call.billing.debit_id), refund_id: publicLedgerId(call.billing.refund_id),
      supplier_cost: null, supplier_cost_status: "unknown" },
    // S6：不对外暴露供应商名和供应商任务号；provider_task_id 仍保存在服务器内部用于对账。
    provider_receipt: { submitted_at: publicSubmittedAt(call.submission_intent_at) },
    input_contract: call.version === 2 ? "video-call-input@2" : "video-call-input@1",
    mode: call.version === 2 ? "original_images" : "reference_video",
    ...(isDeliveryPolicy(call.input.delivery_policy) ? { delivery: { policy: call.input.delivery_policy,
      retry_count: attempt, max_provider_attempts: deliveryPolicy(call.input.delivery_policy)!.max_provider_attempts } } : {}),
    ...(call.version === 2 ? { review_binding: call.input.review_binding, frozen_input_digest: originalFrozenInputDigest(call.input, call.references) } : {}),
    motion_asset: call.version === 1 ? { asset_id: call.motion.asset_id, sha256: call.motion.sha256 } : null,
    reference_assets: call.references.map((r, i) => ({ picture: i + 1, asset_id: r.asset_id, role: publicLabel(r.role), label: publicLabel(r.label), sha256: publicHash(r.sha256) })),
    output_url: output?.url ?? null,
    output_sha256: output?.sha256 ?? null,
    output_media: output ? { duration: output.media.duration, width: output.media.width, height: output.media.height } : null,
  };
}
/** One read-only RR snapshot owns both the legacy JSON projection and persisted receipt. */
export async function readVideoCallView(userId: string, id: string, db: PrismaClient = prisma) {
  return db.$transaction(async tx => {
    const job = await tx.videoJob.findFirst({ where: { id, user_id: userId } });
    if (!job) throw new VideoCallError("not_found", 404);
    const settlement = await tx.videoCallSettlement.findFirst({ where: { user_id: userId, video_job_id: id } });
    const ledger = await readVideoLedger(tx, userId, id);
    return callView(job, projectVideoReceipt(job, settlement, ledger));
  }, { isolationLevel: "RepeatableRead" });
}
export async function callAvailability(creditsUnlimited = false, original = false) {
  const { credits } = callBillingPolicy(creditsUnlimited, process.env, original);
  const reasons: string[] = [];
  if (original) { try { configuredOriginalCallRoute(); } catch { reasons.push("original_backend_unavailable"); } }
  else if (singleCallRouteUnavailable()) reasons.push("single_call_backend_unavailable");
  if (credits === null) reasons.push("single_call_price_unconfigured");
  if (videoMaintenanceReason()) reasons.push("video_generation_paused");
  if (!privateStorageReady()) reasons.push("private_storage_unavailable");
  let direct = false;
  try { direct = configuredSingleCallRoute() === DIRECT_SINGLE_CALL_ROUTE; } catch { /* 静态门禁已记录失败。 */ }
  const worker = await prisma.videoWorker.findFirst({ where: { heartbeat_at: { gt: new Date(Date.now() - 60_000) },
    ...(original ? { id: { startsWith: ORIGINAL_WORKER_PREFIX }, video_ready: true, detail: originalWorkerDetail(originalProductionConfig().configurationId) }
      : direct ? { id: { startsWith: DIRECT_WORKER_PREFIX }, video_ready: true, detail: directWorkerDetail(directProductionConfig().configurationId) }
      : { id: { startsWith: "video-single-call-v1-" }, sixref_ready: true }) } });
  if (!worker) reasons.push("single_call_worker_unavailable");
  return { available: reasons.length === 0, reasons, quote: credits === null ? null : { credits, unit: "platform_credits" as const } };
}
export async function previewVideoCall(userId: string, input: AnyCallInput) {
  if (!isVideoDuration(input.duration)) throw new VideoCallError("invalid_duration");
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { credits_unlimited: true } });
  if (!user) throw new VideoCallError("not_found", 404);
  const availability = await callAvailability(user.credits_unlimited, isOriginalInput(input));
  let policyReady = false;
  if (input.delivery_policy) {
    let direct = false;
    try { direct = isOriginalInput(input) ? configuredOriginalCallRoute() === ORIGINAL_SINGLE_CALL_ROUTE : configuredSingleCallRoute() === DIRECT_SINGLE_CALL_ROUTE; }
    catch { /* 可用性检查已记录后端错误。 */ }
    policyReady = deliveryPolicyAvailable() && direct;
    if (!policyReady) {
      availability.available = false;
      availability.reasons.push("delivery_policy_unavailable");
    }
  }
  const policyPreview = policyReady ?
    { delivery_policy: input.delivery_policy, max_provider_attempts: deliveryPolicy(input.delivery_policy)!.max_provider_attempts, backoff_seconds: deliveryPolicy(input.delivery_policy)!.backoff_seconds } : {};
  try {
    if (isOriginalInput(input)) {
      const assets = await inspectOriginalCallAssets(userId, input);
      return { ...availability, input_contract: input.input_contract, mode: input.mode, frozen_input_digest: assets.frozen_input_digest,
        billing_mode: user.credits_unlimited ? "internal_test" : "standard", charged_credits: 0,
        supplier_cost: null, supplier_cost_status: "unknown", duration: input.duration, motion_asset: null,
        reference_assets: assets.references.map((r, i) => ({ picture: i + 1, asset_id: r.asset_id, sha256: r.sha256, role: r.role, label: r.label })), ...policyPreview };
    }
    const assets = await inspectCallAssets(userId, input);
    return { ...availability, billing_mode: user.credits_unlimited ? "internal_test" : "standard", charged_credits: 0,
      supplier_cost: null, supplier_cost_status: "unknown", duration: input.duration,
      motion_asset: { asset_id: assets.motion.asset_id, sha256: assets.motion.sha256, duration: assets.media.duration },
      reference_assets: assets.references.map((r, i) => ({ picture: i + 1, asset_id: r.asset_id, sha256: r.sha256, role: r.role, label: r.label })), ...policyPreview };
  } catch (error) {
    if (error instanceof VideoCallError) return { ...availability, available: false, reasons: [...availability.reasons, error.code], billing_mode: user.credits_unlimited ? "internal_test" : "standard", charged_credits: 0, supplier_cost: null, supplier_cost_status: "unknown" };
    throw error;
  }
}
export function matchExistingCall(job: VideoJob, digest: string, version?: 1 | 2) {
  if (!isSingleCallJob(job.data) || job.data.singleCall?.input_digest !== digest || (version !== undefined && job.data.singleCall.version !== version)) throw new VideoCallError("request_id_conflict", 409);
  return job;
}
export const deliveryPolicyAvailable = (env: Partial<NodeJS.ProcessEnv> = process.env) => env.VIDEO_DIRECT_BOUNDED_RETRY_ENABLED === "true";
/** 用户行锁串行化同键竞争；扣款、账本、受理意图在同一事务中提交。 */
export async function acceptVideoCall(tx: Prisma.TransactionClient, userId: string, id: string, call: SingleCall, attribution: CreditAttribution = {}) {
  const users = await tx.$queryRaw<{ credits_unlimited: boolean }[]>`SELECT "credits_unlimited" FROM "User" WHERE id = ${userId} FOR UPDATE`;
  const existing = await tx.videoJob.findFirst({ where: { id, user_id: userId } });
  if (existing) return { job: matchExistingCall(existing, call.input_digest, call.version), reused: true };
  if (!isVideoDuration(call.input.duration)) throw new VideoCallError("invalid_duration");
  if (call.input?.delivery_policy && !deliveryPolicyAvailable()) throw new VideoCallError("delivery_policy_unavailable", 503);
  const backendId = call.version === 2 ? configuredOriginalCallRoute() : configuredSingleCallRoute();
  if (call.input?.delivery_policy && backendId !== DIRECT_SINGLE_CALL_ROUTE && backendId !== ORIGINAL_SINGLE_CALL_ROUTE) throw new VideoCallError("delivery_policy_unavailable", 503);
  if (!users.length) throw new VideoCallError("not_found", 404);
  if (call.version === 2) {
    if (originalInputDigest(call.input, call.references) !== call.input_digest || call.input.request_id !== call.request_id ||
      callIdentity(userId, call.request_id) !== id || call.input.max_credits !== call.max_credits) throw new VideoCallError("invalid_original_identity", 409);
    const policy = callBillingPolicy(users[0].credits_unlimited, process.env, true);
    if (policy.credits === null || call.billing.mode !== policy.mode || call.quote_credits !== policy.credits) throw new VideoCallError("authorization_changed", 409);
    const worker = await tx.videoWorker.findFirst({ where: { id: { startsWith: ORIGINAL_WORKER_PREFIX }, video_ready: true,
      heartbeat_at: { gt: new Date(Date.now() - 60000) }, detail: originalWorkerDetail(originalProductionConfig().configurationId) } });
    if (!worker) throw new VideoCallError("single_call_worker_unavailable", 503);
  }
  if (users[0].credits_unlimited) call.quote_credits = 0;
  else if (call.billing.mode !== "standard" || !Number.isSafeInteger(call.quote_credits) || call.quote_credits <= 0) throw new VideoCallError("authorization_changed", 409);
  if (call.quote_credits > call.max_credits) throw new VideoCallError("max_credits_exceeded", 409);
  const capacity = await readVideoCapacity(tx, userId);
  if (capacity.usage.active.count >= VIDEO_JOB_LIMIT) throw new VideoCallError("video_job_limit", 409);
  await lockVideoCallKey(tx, userId, id, attribution.apiKeyId ?? null);
  // 旧部署的 generationMode 解析器会拒绝该独立模式，不能把它解释为 legacy_frames。
  const data = { version: 1, backendId, generationMode: "single_call", imageCalls: 0, segments: [{ index: 0, start: 0, duration: call.input.duration, trimStart: 0, attempt: 0 }], singleCall: call };
  await tx.videoJob.create({ data: { id, user_id: userId, source_mode: call.version === 2 ? "original_images" : "reference_video",
    source_asset_id: call.version === 1 ? call.motion.asset_id : null, product_asset_id: call.references[0].asset_id,
    title: "单次视频模型调用", instructions: call.input.prompt, preserve_audio: false, status: "queued", phase: "render", stage: "等待单次视频生成",
    data: data as unknown as Prisma.InputJsonValue } });
  const debit = await consumeVideoCallCredits(tx, userId, id, call.quote_credits, attribution);
  call.billing = { mode: debit.billingMode, charged_credits: debit.chargedCredits, refunded_credits: 0, ...(debit.transactionId ? { debit_id: debit.transactionId } : {}) };
  const job = await tx.videoJob.update({ where: { id }, data: { data: data as unknown as Prisma.InputJsonValue } });
  await writeVideoSettlement(tx, job, null);
  return { job, reused: false };
}
export async function createVideoCall(userId: string, input: AnyCallInput, attribution: CreditAttribution = {}) {
  if (!isVideoDuration(input.duration)) throw new VideoCallError("invalid_duration");
  const id = callIdentity(userId, input.request_id!);
  const existing = await prisma.videoJob.findFirst({ where: { id, user_id: userId } });
  if (existing) {
    const old = videoData(existing.data).singleCall;
    if (!old || (isOriginalInput(input) ? old.version !== 2 : old.version !== 1)) throw new VideoCallError("request_id_conflict", 409);
    let digest: string;
    try { digest = isOriginalInput(input) ? originalInputDigest(input, old.references) : inputDigest(input); }
    catch { throw new VideoCallError("request_id_conflict", 409); }
    return { job: matchExistingCall(existing, digest), reused: true };
  }
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { credits_unlimited: true } });
  if (!user) throw new VideoCallError("not_found", 404);
  const readiness = await callAvailability(user.credits_unlimited, isOriginalInput(input));
  if (!readiness.available || !readiness.quote) throw new VideoCallError(readiness.reasons[0] ?? "unavailable", 503);
  if (readiness.quote.credits > input.max_credits!) throw new VideoCallError("max_credits_exceeded", 409);
  const common = { kind: "single_call" as const, request_id: input.request_id!, quote_credits: readiness.quote.credits, max_credits: input.max_credits!,
    billing: { mode: user.credits_unlimited ? "internal_test" as const : "standard" as const, charged_credits: 0, refunded_credits: 0 } };
  let call: SingleCall;
  if (isOriginalInput(input)) {
    const assets = await inspectOriginalCallAssets(userId, input, id);
    call = { ...common, version: 2, input, input_digest: originalInputDigest(input, assets.references), references: assets.references };
  } else {
    const assets = await inspectCallAssets(userId, input, id);
    call = { ...common, version: 1, input, input_digest: inputDigest(input), motion: assets.motion, references: assets.references };
  }
  return prisma.$transaction(tx => acceptVideoCall(tx, userId, id, call, attribution), { maxWait: 15_000, timeout: 15_000 });
}
