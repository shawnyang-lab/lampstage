import type { Prisma } from "@prisma/client";
import { videoLedgerSelect, verifiedSingleCall, videoSettlementFacts } from "../video-calls/settlement";
import { hasSingleCallMarker } from "../video-calls/public-status";
import { videoCallLedgerId } from "../credits";
import type { BillingAssociation } from "./contract";

export const billingTransactionSelect = { ...videoLedgerSelect, created_at: true,
  recharge_order: { select: { id: true, user_id: true, order_no: true } } } as const;
type Row = Prisma.CreditTransactionGetPayload<{ select: typeof billingTransactionSelect }>;
const empty = (state: "unknown" | "none"): BillingAssociation => ({ state, kind: null, job_id: null, call_id: null, request_id: null });

/** The caller's RR snapshot contains at most the existing 20-row page. No note parsing or unbounded JSON scans. */
export async function billingAssociations(tx: Prisma.TransactionClient, owner: string, rows: Row[]) {
  if (rows.length > 20 || rows.some(row => row.user_id !== owner)) throw new Error("invalid_billing_page");
  const ids = (field: "related_video_job_id" | "related_job_id" | "refund_of_transaction_id") => [...new Set(rows.flatMap(row => row[field] ? [row[field]!] : []))];
  const videoIds = ids("related_video_job_id"), imageIds = ids("related_job_id"), debitIds = ids("refund_of_transaction_id");
  const [videos, images, debits, videoLedger] = await Promise.all([
    videoIds.length ? tx.videoJob.findMany({ where: { user_id: owner, id: { in: videoIds } }, take: 20, select: { id: true, user_id: true, data: true, source_mode: true, source_asset_id: true } }) : [],
    imageIds.length ? tx.generationJob.findMany({ where: { user_id: owner, id: { in: imageIds } }, take: 20, select: { id: true } }) : [],
    debitIds.length ? tx.creditTransaction.findMany({ where: { user_id: owner, id: { in: debitIds } }, take: 20, select: videoLedgerSelect }) : [],
    videoIds.length ? tx.creditTransaction.findMany({ where: { user_id: owner, related_video_job_id: { in: videoIds }, type: { in: ["consume", "refund"] } }, take: 40, select: videoLedgerSelect }) : [],
  ]);
  const result = new Map<string, { association: BillingAssociation; refund_of_transaction_id: string | null; recharge_order_no: string | null }>();
  for (const row of rows) {
    let association = empty("unknown"), refundOf: string | null = null, orderNo: string | null = null;
    const links = Number(Boolean(row.related_job_id)) + Number(Boolean(row.related_video_job_id)) + Number(Boolean(row.recharge_order));
    if (links === 0 && !row.refund_of_transaction_id && ["grant", "manual_adjustment"].includes(row.type)) association = empty("none");
    else if (links === 1 && row.recharge_order && row.recharge_order.user_id === owner && row.type === "grant" && row.amount > 0 && !row.refund_of_transaction_id) {
      association = { ...empty("none"), state: "resolved", kind: "recharge" }; orderNo = row.recharge_order.order_no;
    } else if (links === 1 && row.related_job_id && !row.refund_of_transaction_id && images.some(job => job.id === row.related_job_id)) {
      association = { ...empty("none"), state: "resolved", kind: "image_job", job_id: row.related_job_id };
    } else if (links === 1 && row.related_video_job_id) {
      const job = videos.find(job => job.id === row.related_video_job_id);
      const debit = row.refund_of_transaction_id ? debits.find(item => item.id === row.refund_of_transaction_id) : null;
      const validDebit = debit && debit.type === "consume" && debit.amount < 0 && debit.related_job_id === null &&
        debit.related_video_job_id === row.related_video_job_id && debit.refund_of_transaction_id === null && debit.api_key_id === row.api_key_id;
      const validRole = row.type === "consume" ? row.amount < 0 && row.refund_of_transaction_id === null
        : row.type === "refund" && row.amount > 0 && validDebit && row.amount <= -debit.amount;
      if (job && validRole) {
        const data = job.data as Record<string, unknown>;
        if (hasSingleCallMarker(data) || job.id.startsWith("vc_")) {
          try {
            const call = verifiedSingleCall(job), b = call.billing;
            videoSettlementFacts(job, videoLedger.filter(item => item.related_video_job_id === job.id));
            const actualId = row.type === "consume" ? b.debit_id : b.refund_id;
            const actualAmount = row.type === "consume" ? -b.charged_credits : b.refunded_credits;
            if (row.id === actualId && row.amount === actualAmount && row.id === videoCallLedgerId(owner, job.id, row.type as "consume" | "refund") &&
              (row.type !== "refund" || (debit!.id === b.debit_id && debit!.id === videoCallLedgerId(owner, job.id, "consume") && -debit!.amount === b.charged_credits))) {
              association = { state: "resolved", kind: "video_call", job_id: job.id, call_id: job.id, request_id: call.request_id };
            }
          } catch { /* No unverified identifier escapes. */ }
        } else if (data && typeof data === "object" && data.version === 1 && Array.isArray(data.segments) &&
          [undefined, "legacy_frames", "six_references", "direct_references"].includes(data.generationMode as string | undefined)) {
          association = { ...empty("none"), state: "resolved", kind: "video_job", job_id: job.id };
        }
        if (association.state === "resolved" && row.type === "refund") refundOf = debit!.id;
      }
    }
    result.set(row.id, { association, refund_of_transaction_id: refundOf, recharge_order_no: orderNo });
  }
  return result;
}
