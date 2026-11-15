import { createHash } from "node:crypto";
import type { Prisma, VideoCallSettlement, VideoJob } from "@prisma/client";
import { consumeVideoCallCredits, refundVideoCallCredits, videoCallLedgerId, type CreditAttribution } from "../credits";
import { videoData } from "../video/types";
import { callIdentity, inputDigest, parseStoredCallInput, type SingleCall } from "./contract";
import { originalInputDigest } from "./original-contract";
import { FORMAL_ORIGINAL_BACKEND } from "../video/execution-policy";

export const videoLedgerSelect = { id: true, user_id: true, type: true, amount: true,
  related_job_id: true, related_video_job_id: true, refund_of_transaction_id: true, api_key_id: true } as const;
export type VideoLedger = Prisma.CreditTransactionGetPayload<{ select: typeof videoLedgerSelect }>;
export type SettlementFacts = Pick<VideoCallSettlement, "billing_mode" | "state" | "charged" | "refunded" | "debit_id" | "refund_id">;
export type BillingReceipt = { id: string; revision: number; unit: "platform_credits";
  billing_mode: "standard" | "internal_test" | null; state: "pending" | "charged" | "refunded" | "no_charge" | "unknown";
  charged: number | null; refunded: number | null; net: number | null; debit_id: string | null; refund_id: string | null; observed_at: string };
export type ReceiptProjection = { billing_receipt: BillingReceipt | null; billing_receipt_status: "available" | "unavailable" };
const conflict = (): never => { throw new Error("video_settlement_conflict"); };
const integer = (n: number) => Number.isSafeInteger(n) && n >= 0;
export const videoReceiptId = (owner: string, call: string) => `pbr_${createHash("sha256").update(JSON.stringify(["video-call-settlement@1", owner, call])).digest("hex")}`;

/** Rebuild the original input order after jsonb; never change the accepted digest algorithm. */
export function verifiedSingleCall(job: Pick<VideoJob, "id" | "user_id" | "data"> & Partial<Pick<VideoJob, "source_mode" | "source_asset_id">>): SingleCall {
  const data = videoData(job.data), call = data.singleCall;
  const mode = job.data && typeof job.data === "object" && !Array.isArray(job.data) ? job.data.generationMode : null;
  if (mode !== "single_call" || !call || ![1, 2].includes(call.version) || call.kind !== "single_call") return conflict();
  if (call.version === 2) {
    if (data.backendId !== FORMAL_ORIGINAL_BACKEND || (job.source_mode !== undefined && (job.source_mode !== "original_images" || job.source_asset_id !== null)) ||
      "motion" in call || callIdentity(job.user_id, call.request_id) !== job.id || call.input.request_id !== call.request_id ||
      call.input.max_credits !== call.max_credits || originalInputDigest(call.input, call.references) !== call.input_digest ||
      !integer(call.quote_credits) || !integer(call.max_credits) || call.quote_credits > call.max_credits) return conflict();
    return call;
  }
  if (data.backendId === FORMAL_ORIGINAL_BACKEND || (job.source_mode !== undefined && (job.source_mode !== "reference_video" || !job.source_asset_id))) return conflict();
  const input = parseStoredCallInput(call.input);
  if (callIdentity(job.user_id, call.request_id) !== job.id || input.request_id !== call.request_id ||
    input.max_credits !== call.max_credits || inputDigest(input) !== call.input_digest ||
    !integer(call.quote_credits) || !integer(call.max_credits) || call.quote_credits > call.max_credits ||
    call.motion.asset_id !== input.motion_asset_id || call.references.length !== input.reference_assets.length ||
    call.references.some((r, i) => r.asset_id !== input.reference_assets[i].asset_id || r.role !== input.reference_assets[i].role || r.label !== input.reference_assets[i].label)) return conflict();
  return call;
}

export function videoSettlementFacts(job: Pick<VideoJob, "id" | "user_id" | "data">, ledger: VideoLedger[], legacy = false): SettlementFacts {
  const call = verifiedSingleCall(job), b = call.billing;
  if (!b || !["standard", "internal_test"].includes(b.mode) || !integer(b.charged_credits) || !integer(b.refunded_credits) ||
    b.refunded_credits > b.charged_credits || ledger.length > 2) return conflict();
  const debitId = videoCallLedgerId(job.user_id, job.id, "consume"), refundId = videoCallLedgerId(job.user_id, job.id, "refund");
  const debit = ledger.find(row => row.id === debitId), refund = ledger.find(row => row.id === refundId);
  for (const row of ledger) {
    if (row.user_id !== job.user_id || row.related_job_id !== null ||
      (row.related_video_job_id !== job.id && !(legacy && row.related_video_job_id === null)) ||
      !Number.isSafeInteger(row.amount) || (row.id !== debitId && row.id !== refundId)) return conflict();
  }
  if (debit && (debit.type !== "consume" || debit.amount >= 0 || debit.refund_of_transaction_id !== null)) return conflict();
  if (refund && (!debit || refund.type !== "refund" || refund.amount <= 0 || refund.amount > -debit.amount ||
    refund.api_key_id !== debit.api_key_id || (refund.refund_of_transaction_id !== debitId && !(legacy && refund.related_video_job_id === null && refund.refund_of_transaction_id === null)))) return conflict();
  if (b.mode === "internal_test") {
    if (call.quote_credits !== 0 || ledger.length || b.charged_credits || b.refunded_credits || b.debit_id || b.refund_id) return conflict();
    return { billing_mode: b.mode, state: "no_charge", charged: 0, refunded: 0, debit_id: null, refund_id: null };
  }
  // 新受理任务可在 worker 不在线时排队；状态明确为 pending，直到 worker
  // 领取并准备提交前都不产生扣账。
  if (!debit && b.charged_credits === 0 && b.refunded_credits === 0 && !b.debit_id && !b.refund_id) {
    return { billing_mode: b.mode, state: "pending", charged: 0, refunded: 0, debit_id: null, refund_id: null };
  }
  if (!debit || b.debit_id !== debitId || b.charged_credits !== -debit.amount || call.quote_credits !== -debit.amount ||
    b.refunded_credits !== (refund?.amount ?? 0) || (b.refund_id ?? null) !== (refund?.id ?? null) || ledger.length !== (refund ? 2 : 1)) return conflict();
  if (refund && refund.amount !== -debit.amount) return { billing_mode: b.mode, state: "unknown", charged: null, refunded: null, debit_id: null, refund_id: null };
  return { billing_mode: b.mode, state: refund ? "refunded" : "charged", charged: -debit.amount,
    refunded: refund?.amount ?? 0, debit_id: debitId, refund_id: refund?.id ?? null };
}
const tuple = (s: SettlementFacts) => JSON.stringify([s.billing_mode, s.state, s.charged, s.refunded, s.debit_id, s.refund_id]);

export async function readVideoLedger(tx: Prisma.TransactionClient, owner: string, call: string) {
  return tx.creditTransaction.findMany({ where: { user_id: owner, related_video_job_id: call, type: { in: ["consume", "refund"] } },
    take: 2, orderBy: { id: "asc" }, select: videoLedgerSelect });
}

/** Pure projection: missing or corrupt persisted facts never manufacture a revision. */
export function projectVideoReceipt(job: VideoJob, settlement: VideoCallSettlement | null, ledger: VideoLedger[], now = new Date()): ReceiptProjection {
  const unavailable: ReceiptProjection = { billing_receipt: null, billing_receipt_status: "unavailable" };
  if (!settlement || settlement.user_id !== job.user_id || settlement.video_job_id !== job.id || !Number.isSafeInteger(settlement.revision) || settlement.revision <= 0) return unavailable;
  try {
    verifiedSingleCall(job);
    if (settlement.state === "unknown") {
      if (settlement.charged !== null || settlement.refunded !== null || settlement.debit_id !== null || settlement.refund_id !== null ||
        ![null, "standard", "internal_test"].includes(settlement.billing_mode)) return unavailable;
    } else if (tuple(videoSettlementFacts(job, ledger)) !== tuple(settlement)) return unavailable;
    const s = settlement;
    return { billing_receipt_status: "available", billing_receipt: { id: videoReceiptId(job.user_id, job.id), revision: s.revision,
      unit: "platform_credits", billing_mode: s.billing_mode as BillingReceipt["billing_mode"], state: s.state as BillingReceipt["state"],
      charged: s.charged, refunded: s.refunded, net: s.charged === null || s.refunded === null ? null : s.charged - s.refunded,
      debit_id: s.debit_id, refund_id: s.refund_id, observed_at: now.toISOString() } };
  } catch { return unavailable; }
}

/** Caller already owns User -> Key -> optional Permit -> Job locks. No money or JSON changes here. */
async function associateHistoricalLedgerLocked(tx: Prisma.TransactionClient, job: VideoJob) {
  const ids = [videoCallLedgerId(job.user_id, job.id, "consume"), videoCallLedgerId(job.user_id, job.id, "refund")];
  const ledger = await tx.creditTransaction.findMany({ where: { user_id: job.user_id, id: { in: ids } }, take: 2, select: videoLedgerSelect });
  videoSettlementFacts(job, ledger, true);
  for (const row of ledger) {
    if (row.api_key_id) {
      const key = await tx.apiKey.findUnique({ where: { id: row.api_key_id }, select: { id: true, user_id: true } });
      if (!key || key.user_id !== job.user_id) return conflict();
    }
  }
  // Debit first so the refund composite FK is satisfied. All identity/amount/time fields stay intact.
  for (const id of ids) {
    const row = ledger.find(item => item.id === id);
    if (!row || row.related_video_job_id === job.id) continue;
    const changed = await tx.creditTransaction.updateMany({ where: { id, user_id: job.user_id, related_job_id: null,
      related_video_job_id: null, refund_of_transaction_id: null, type: row.type, amount: row.amount, api_key_id: row.api_key_id },
      data: { related_video_job_id: job.id, refund_of_transaction_id: row.type === "refund" ? ids[0] : null } });
    if (changed.count !== 1) return conflict();
  }
  return readVideoLedger(tx, job.user_id, job.id);
}

/** Job lock must precede this lock. User gates absent-row inserts as well as updates. */
export async function lockVideoSettlement(tx: Prisma.TransactionClient, job: VideoJob) {
  await tx.$queryRaw`SELECT video_job_id FROM "VideoCallSettlement" WHERE user_id = ${job.user_id} AND video_job_id = ${job.id} FOR UPDATE`;
  return tx.videoCallSettlement.findFirst({ where: { user_id: job.user_id, video_job_id: job.id } });
}
export async function writeVideoSettlement(tx: Prisma.TransactionClient, job: VideoJob, previous: VideoCallSettlement | null, ledger?: VideoLedger[]) {
  const facts = videoSettlementFacts(job, ledger ?? await readVideoLedger(tx, job.user_id, job.id));
  if (previous) {
    if (previous.user_id !== job.user_id || previous.video_job_id !== job.id) return conflict();
    if (tuple(previous) === tuple(facts)) return previous;
    if (previous.revision >= 2_147_483_647) return conflict();
    const result = await tx.videoCallSettlement.updateMany({ where: { video_job_id: job.id, user_id: job.user_id, revision: previous.revision },
      data: { ...facts, revision: { increment: 1 } } });
    if (result.count !== 1) return conflict();
    return { ...previous, ...facts, revision: previous.revision + 1 };
  }
  return tx.videoCallSettlement.create({ data: { video_job_id: job.id, user_id: job.user_id, revision: 1, ...facts } });
}

/** 调用方必须持有 VideoJob 行锁；在提交供应商前只允许原子扣费一次。 */
export async function chargeVideoCallLocked(tx: Prisma.TransactionClient, job: VideoJob, attribution: CreditAttribution = {}) {
  const call = verifiedSingleCall(job);
  const previous = await lockVideoSettlement(tx, job);
  const ledger = await readVideoLedger(tx, job.user_id, job.id);
  if (call.billing.mode === "internal_test") return { job, data: videoData(job.data) };
  if (ledger.some(row => row.id === videoCallLedgerId(job.user_id, job.id, "consume"))) {
    if (call.billing.charged_credits !== call.quote_credits || call.billing.refunded_credits !== 0 || call.billing.debit_id !== videoCallLedgerId(job.user_id, job.id, "consume")) return conflict();
    return { job, data: videoData(job.data) };
  }
  if (call.billing.charged_credits !== 0 || call.billing.refunded_credits !== 0 || call.billing.debit_id || call.billing.refund_id) return conflict();
  const apiKeyId = call.billing.api_key_id ?? attribution.apiKeyId ?? null;
  const debit = await consumeVideoCallCredits(tx, job.user_id, job.id, call.quote_credits, { apiKeyId });
  const data = videoData(structuredClone(job.data));
  data.singleCall!.billing = { ...data.singleCall!.billing, charged_credits: debit.chargedCredits, refunded_credits: 0,
    ...(debit.transactionId ? { debit_id: debit.transactionId } : {}) };
  const next = { ...job, data: data as unknown as Prisma.JsonValue };
  await writeVideoSettlement(tx, next, previous);
  return { job: next, data };
}

/** The only refund orchestration: caller holds User/Key/Permit/Job, and must CAS/save returned JSON in this transaction. */
export async function refundAndSettleVideoCallLocked(tx: Prisma.TransactionClient, job: VideoJob) {
  const call = verifiedSingleCall(job);
  const previous = await lockVideoSettlement(tx, job);
  const ledger = previous ? await readVideoLedger(tx, job.user_id, job.id) : await associateHistoricalLedgerLocked(tx, job);
  const before = videoSettlementFacts(job, ledger);
  if (previous && (tuple(previous) !== tuple(before) || projectVideoReceipt(job, previous, ledger).billing_receipt === null)) return conflict();
  // An already recorded partial historical refund is preserved, never topped up.
  const recordedRefund = ledger.find(row => row.type === "refund");
  const refund = recordedRefund ? { refundedCredits: recordedRefund.amount, transactionId: recordedRefund.id }
    : await refundVideoCallCredits(tx, job.user_id, job.id, call.quote_credits);
  const data = videoData(structuredClone(job.data));
  data.singleCall!.billing.refunded_credits = refund.refundedCredits;
  if (refund.transactionId) data.singleCall!.billing.refund_id = refund.transactionId;
  const next = { ...job, data: data as unknown as Prisma.JsonValue };
  await writeVideoSettlement(tx, next, previous);
  return data.singleCall!.billing;
}
