import { createHash } from "node:crypto";

/** 仅接受服务端认证主体；这是缓存归属标识，不是授权凭据或可验证签名。 */
export function accountConnectionContext(userId: string) {
  if (typeof userId !== "string" || !userId) throw new Error("connection_context_unavailable");
  const subject = createHash("sha256").update(JSON.stringify(["lampstage-connection@1", "account_subject", userId])).digest("hex");
  return { contract_version: "lampstage-connection@1" as const, account_subject: `las_${subject}` };
}
