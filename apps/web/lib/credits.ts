/**
 * 额度原子操作：扣减、退款。
 *
 * 设计：
 * - 所有改 credit_balance 的地方走这里，绝不直接 update
 * - 必须在 Prisma 事务里调用（接 tx 参数）
 * - 同时写 CreditTransaction 留痕
 */
import type { Prisma } from "@prisma/client";
import { createHash } from "node:crypto";

const NEW_USER_GRANT = 20;

/**
 * 扣减额度。原子的：先 SELECT FOR UPDATE 锁定行，再更新。
 *
 * 余额 < amount 抛 InsufficientCreditsError，调用方需捕获并回滚事务。
 */
export class InsufficientCreditsError extends Error {
  constructor() {
    super("INSUFFICIENT_CREDITS");
    this.name = "InsufficientCreditsError";
  }
}

/**
 * 该 API Key 的 Token 额度不足。继承 InsufficientCreditsError：未专门处理的调用方仍按“额度不足”
 * 回滚事务并返回 insufficient_credits，保持与已分发客户端的错误码兼容。
 */
export class ApiKeyCreditLimitError extends InsufficientCreditsError {
  constructor() {
    super();
    this.name = "ApiKeyCreditLimitError";
  }
}

/**
 * 在已持有用户行锁的事务中占用 API Key 的 Token 额度：锁 Key 行，超出 credit_limit 抛错，否则累加 credits_used。
 * Key 已被删除时不阻塞扣费（账本仍记 api_key_id 便于核对）。
 */
async function claimApiKeyCredits(tx: Prisma.TransactionClient, userId: string, apiKeyId: string, amount: number) {
  const rows = await tx.$queryRaw<{ credit_limit: number | null; credits_used: number }[]>`
    SELECT "credit_limit", "credits_used" FROM "ApiKey" WHERE id = ${apiKeyId} AND user_id = ${userId} FOR UPDATE
  `;
  if (rows.length === 0) return;
  const { credit_limit: limit, credits_used: used } = rows[0];
  if (limit !== null && used + amount > limit) throw new ApiKeyCreditLimitError();
  await tx.apiKey.updateMany({ where: { id: apiKeyId, user_id: userId }, data: { credits_used: { increment: amount } } });
}

/** 退款时把净额还给原扣费 Key；Key 已删除则只保留账本记录。不会减到 0 以下。 */
async function releaseApiKeyCredits(tx: Prisma.TransactionClient, userId: string, apiKeyId: string, amount: number) {
  await tx.$executeRaw`
    UPDATE "ApiKey" SET "credits_used" = GREATEST(0, "credits_used" - ${amount})
    WHERE id = ${apiKeyId} AND user_id = ${userId}
  `;
}

export type CreditAttribution = { apiKeyId?: string | null };

export async function consumeCredits(
  tx: Prisma.TransactionClient,
  userId: string,
  amount: number,
  relatedJobId: string,
  note: string = "generation_consume",
  attribution: CreditAttribution = {},
): Promise<{ balanceAfter: number; chargedCredits: number; billingMode: "standard" | "internal_test" }> {
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error("consumeCredits: amount must be a positive integer");

  // Postgres-specific: SELECT ... FOR UPDATE 在事务里锁住该用户行
  const rows = await tx.$queryRaw<{ credit_balance: number; credits_unlimited: boolean }[]>`
    SELECT "credit_balance", "credits_unlimited" FROM "User" WHERE id = ${userId} FOR UPDATE
  `;
  if (rows.length === 0) throw new Error(`user ${userId} not found`);
  const before = rows[0].credit_balance;
  if (rows[0].credits_unlimited) {
    return { balanceAfter: before, chargedCredits: 0, billingMode: "internal_test" };
  }
  if (before < amount) throw new InsufficientCreditsError();
  const apiKeyId = attribution.apiKeyId ?? null;
  if (apiKeyId) await claimApiKeyCredits(tx, userId, apiKeyId, amount);

  await tx.user.update({
    where: { id: userId },
    data: { credit_balance: { decrement: amount } },
  });
  await tx.creditTransaction.create({
    data: {
      user_id: userId,
      type: "consume",
      amount: -amount,
      related_job_id: relatedJobId,
      note,
      api_key_id: apiKeyId,
    },
  });
  return { balanceAfter: before - amount, chargedCredits: amount, billingMode: "standard" };
}

/**
 * 退款额度（生成失败用）。
 */
export async function refundCredits(
  tx: Prisma.TransactionClient,
  userId: string,
  amount: number,
  relatedJobId: string,
  note: string = "generation_refund",
): Promise<{ balanceAfter: number }> {
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error("refundCredits: amount must be a positive integer");
  // Refund only actual, outstanding debits for this job. A later account-mode change
  // must never mint credits for a free test job or suppress a paid job's refund.
  const rows = await tx.$queryRaw<{ credit_balance: number }[]>`
    SELECT "credit_balance" FROM "User" WHERE id = ${userId} FOR UPDATE
  `;
  if (rows.length === 0) throw new Error(`user ${userId} not found`);
  const ledger = await tx.creditTransaction.aggregate({
    where: { user_id: userId, related_job_id: relatedJobId, type: { in: ["consume", "refund"] } },
    _sum: { amount: true },
  });
  const refundable = Math.min(amount, Math.max(0, -(ledger._sum.amount ?? 0)));
  if (refundable === 0) return { balanceAfter: rows[0].credit_balance };
  // 退款归属与原扣费一致：从该任务的扣费记录取 api_key_id，并把额度还给那把 Key。
  const debit = await tx.creditTransaction.findFirst({
    where: { user_id: userId, related_job_id: relatedJobId, type: "consume", api_key_id: { not: null } },
    select: { api_key_id: true },
  });
  const apiKeyId = debit?.api_key_id ?? null;
  if (apiKeyId) await releaseApiKeyCredits(tx, userId, apiKeyId, refundable);
  const updated = await tx.user.update({
    where: { id: userId },
    data: { credit_balance: { increment: refundable } },
  });
  await tx.creditTransaction.create({
    data: {
      user_id: userId,
      type: "refund",
      amount: refundable,
      related_job_id: relatedJobId,
      note,
      api_key_id: apiKeyId,
    },
  });
  return { balanceAfter: updated.credit_balance };
}

export const constants = { NEW_USER_GRANT };

/** 视频引用独立于 GenerationJob 外键；确定性主键与用户行锁共同防止重扣/重退。 */
export function videoCallLedgerId(userId: string, callId: string, type: "consume" | "refund") {
  return `video_call_${type}_${createHash("sha256").update(JSON.stringify([userId, callId])).digest("hex")}`;
}
/** Call only after the User lock, before Permit/Job/settlement locks. Deleted Keys remain attributable. */
export async function lockVideoCallKey(tx: Prisma.TransactionClient, userId: string, callId: string, newKey?: string | null) {
  const debit = newKey === undefined ? await tx.creditTransaction.findUnique({
    where: { id: videoCallLedgerId(userId, callId, "consume") }, select: { user_id: true, api_key_id: true },
  }) : null;
  if (debit && debit.user_id !== userId) throw new Error("video_call_debit_conflict");
  const keyId = newKey === undefined ? debit?.api_key_id : newKey;
  if (!keyId) return;
  const keys = await tx.$queryRaw<{ user_id: string }[]>`SELECT "user_id" FROM "ApiKey" WHERE id = ${keyId} FOR UPDATE`;
  if (keys.length && keys[0].user_id !== userId) throw new Error("video_call_key_conflict");
}
export async function consumeVideoCallCredits(tx: Prisma.TransactionClient, userId: string, callId: string, amount: number, attribution: CreditAttribution = {}) {
  if (!Number.isSafeInteger(amount) || amount < 0 || !/^vc_[A-Za-z0-9_-]+$/.test(callId)) throw new Error("invalid_video_call_debit");
  const rows = await tx.$queryRaw<{ credit_balance: number; credits_unlimited: boolean }[]>`SELECT "credit_balance", "credits_unlimited" FROM "User" WHERE id = ${userId} FOR UPDATE`;
  if (!rows.length) throw new Error("user_not_found");
  if (amount === 0 && !rows[0].credits_unlimited) throw new Error("invalid_video_call_debit");
  const id = videoCallLedgerId(userId, callId, "consume");
  const existing = await tx.creditTransaction.findUnique({ where: { id } });
  if (existing) {
    if (existing.user_id !== userId || existing.amount !== -amount || existing.type !== "consume" || existing.related_job_id !== null ||
      existing.related_video_job_id !== callId || existing.refund_of_transaction_id !== null || (existing.api_key_id ?? null) !== (attribution.apiKeyId ?? null)) throw new Error("video_call_debit_conflict");
    return { balanceAfter: rows[0].credit_balance, chargedCredits: amount, billingMode: "standard" as const, transactionId: id };
  }
  if (rows[0].credits_unlimited) return { balanceAfter: rows[0].credit_balance, chargedCredits: 0, billingMode: "internal_test" as const, transactionId: undefined };
  if (rows[0].credit_balance < amount) throw new InsufficientCreditsError();
  const apiKeyId = attribution.apiKeyId ?? null;
  if (apiKeyId) {
    await lockVideoCallKey(tx, userId, callId, apiKeyId);
    await claimApiKeyCredits(tx, userId, apiKeyId, amount);
  }
  await tx.user.update({ where: { id: userId }, data: { credit_balance: { decrement: amount } } });
  await tx.creditTransaction.create({ data: { id, user_id: userId, type: "consume", amount: -amount, related_job_id: null,
    related_video_job_id: callId, refund_of_transaction_id: null, note: `video_call:${callId}:consume`, api_key_id: apiKeyId } });
  return { balanceAfter: rows[0].credit_balance - amount, chargedCredits: amount, billingMode: "standard" as const, transactionId: id };
}
export async function refundVideoCallCredits(tx: Prisma.TransactionClient, userId: string, callId: string, amount: number) {
  if (!Number.isSafeInteger(amount) || amount < 0 || !/^vc_[A-Za-z0-9_-]+$/.test(callId)) throw new Error("invalid_video_call_refund");
  const rows = await tx.$queryRaw<{ credit_balance: number }[]>`SELECT "credit_balance" FROM "User" WHERE id = ${userId} FOR UPDATE`;
  if (!rows.length) throw new Error("user_not_found");
  const id = videoCallLedgerId(userId, callId, "refund");
  const debit = await tx.creditTransaction.findUnique({ where: { id: videoCallLedgerId(userId, callId, "consume") } });
  const existing = await tx.creditTransaction.findUnique({ where: { id } });
  if (debit && (debit.user_id !== userId || debit.type !== "consume" || debit.related_job_id !== null || debit.amount >= 0 ||
    debit.related_video_job_id !== callId || debit.refund_of_transaction_id !== null)) throw new Error("video_call_debit_conflict");
  if (debit && amount === 0) throw new Error("invalid_video_call_refund");
  if (existing) {
    if (!debit || existing.user_id !== userId || existing.type !== "refund" || existing.related_job_id !== null || existing.amount <= 0 ||
      existing.related_video_job_id !== callId || existing.refund_of_transaction_id !== debit.id ||
      (existing.api_key_id ?? null) !== (debit.api_key_id ?? null) || existing.amount !== Math.min(amount, -debit.amount)) throw new Error("video_call_refund_conflict");
    return { balanceAfter: rows[0].credit_balance, refundedCredits: existing.amount, transactionId: id };
  }
  if (!debit) return { balanceAfter: rows[0].credit_balance, refundedCredits: 0, transactionId: undefined };
  const refund = Math.min(amount, -debit.amount);
  if (debit.api_key_id) {
    await lockVideoCallKey(tx, userId, callId, debit.api_key_id);
    await releaseApiKeyCredits(tx, userId, debit.api_key_id, refund);
  }
  await tx.user.update({ where: { id: userId }, data: { credit_balance: { increment: refund } } });
  await tx.creditTransaction.create({ data: { id, user_id: userId, type: "refund", amount: refund, related_job_id: null,
    related_video_job_id: callId, refund_of_transaction_id: debit.id, note: `video_call:${callId}:refund`, api_key_id: debit.api_key_id ?? null } });
  return { balanceAfter: rows[0].credit_balance + refund, refundedCredits: refund, transactionId: id };
}
