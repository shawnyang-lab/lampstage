/** 只投射认证账户的额度字段；调用者负责按 owner 查询。 */
export function accountCreditSnapshot(user: { credit_balance: number; credits_unlimited: boolean }) {
  if (!Number.isSafeInteger(user.credit_balance) || typeof user.credits_unlimited !== "boolean") throw new Error("invalid_credit_snapshot");
  return { mode: user.credits_unlimited ? "internal_test" as const : "standard" as const,
    credit_balance: user.credit_balance, unit: "platform_credits" as const };
}
