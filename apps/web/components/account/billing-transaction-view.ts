type ReferenceLabel = "videoCallId" | "requestId" | "videoJobId" | "imageJobId" | "rechargeOrder" | "refundOf";
export type BillingTransactionView = { state: "resolved" | "none" | "unknown"; references: { label: ReferenceLabel; value: string }[] };
const record = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value));
const absent = (value: unknown) => value === null || value === undefined;
const safeId = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value);
const safeRequest = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9._:-]{1,128}$/.test(value);
const safeCall = (value: unknown): value is string => typeof value === "string" && /^vc_[a-f0-9]{64}$/.test(value);
const safeOrder = (value: unknown): value is string => typeof value === "string" && /^[a-zA-Z0-9_*-]{1,32}$/.test(value);

/** 只展示账户响应已核验的关联；格式校验不替代后端归属/账本验证，也不从旧字段推导关联。 */
export function billingTransactionView(value: unknown): BillingTransactionView {
  const unknown: BillingTransactionView = { state: "unknown", references: [] };
  if (!record(value) || !record(value.association)) return unknown;
  const association = value.association;
  if (association.state === "none") {
    return [association.kind, association.job_id, association.call_id, association.request_id, value.recharge_order_no, value.refund_of_transaction_id].every(absent)
      ? { state: "none", references: [] } : unknown;
  }
  if (association.state !== "resolved") return unknown;
  const references: BillingTransactionView["references"] = [];
  if (association.kind === "video_call") {
    // 当前callIdentity生成vc_加64位摘要；job/call必须分别存在且一致，不能相互补齐。
    if (!safeCall(association.call_id) || association.job_id !== association.call_id || !safeRequest(association.request_id) || !absent(value.recharge_order_no)) return unknown;
    references.push({ label: "videoCallId", value: association.call_id }, { label: "requestId", value: association.request_id });
  } else if (association.kind === "video_job" || association.kind === "image_job") {
    if (!safeId(association.job_id) || association.job_id.startsWith("vc_") || !absent(association.call_id) || !absent(association.request_id) || !absent(value.recharge_order_no)) return unknown;
    references.push({ label: association.kind === "video_job" ? "videoJobId" : "imageJobId", value: association.job_id });
  } else if (association.kind === "recharge") {
    if (value.type !== "grant" || ![association.job_id, association.call_id, association.request_id, value.refund_of_transaction_id].every(absent) || !safeOrder(value.recharge_order_no)) return unknown;
    references.push({ label: "rechargeOrder", value: value.recharge_order_no });
  } else return unknown;
  if (!absent(value.refund_of_transaction_id)) {
    if (value.type !== "refund" || !safeId(value.refund_of_transaction_id) || value.refund_of_transaction_id === value.id ||
      (association.kind === "video_call" && !/^video_call_consume_[a-f0-9]{64}$/.test(value.refund_of_transaction_id))) return unknown;
    references.push({ label: "refundOf", value: value.refund_of_transaction_id });
  }
  return { state: "resolved", references };
}
