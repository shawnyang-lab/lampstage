import { parseCreditLimit, parseExpiry, parseKeyName, parseUsageLimit, publicApiKey, tryDecryptApiKey } from "@/lib/api-key";
import { keyJson, keyManagementUser } from "@/lib/api-key-http";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: { id: string } };

/** 重复复制：仅限本人，返回明文且禁止缓存。历史只存哈希的密钥需先重置。 */
export async function GET(request: Request, { params }: Params) {
  const auth = await keyManagementUser(request);
  if ("response" in auth) return auth.response;
  const key = await prisma.apiKey.findFirst({ where: { id: params.id, user_id: auth.user.id } });
  if (!key) return keyJson({ error: "not_found" }, 404);
  const secret = tryDecryptApiKey(key.secret_ciphertext);
  if (!secret) return keyJson({ error: "secret_unavailable_reset_required" }, 409);
  return keyJson({ key: secret });
}

/** 修改名称、调用次数上限、Token 额度上限、有效期。未提供的字段保持不变。 */
export async function PATCH(request: Request, { params }: Params) {
  const auth = await keyManagementUser(request);
  if ("response" in auth) return auth.response;
  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== "object") throw new Error("invalid");
    body = parsed as Record<string, unknown>;
  } catch {
    return keyJson({ error: "invalid_body" }, 400);
  }
  const name = parseKeyName(body.name);
  const usageLimit = parseUsageLimit(body.usage_limit);
  const expiresAt = parseExpiry(body.expires_at);
  const creditLimit = parseCreditLimit(body.credit_limit);
  if (creditLimit.kind === "invalid") return keyJson({ error: "invalid_credit_limit" }, 400);
  if (name.kind === "invalid") return keyJson({ error: "invalid_name" }, 400);
  if (usageLimit.kind === "invalid") return keyJson({ error: "invalid_usage_limit" }, 400);
  if (expiresAt.kind === "invalid") return keyJson({ error: "invalid_expiry" }, 400);
  const data: { name?: string; usage_limit?: number | null; credit_limit?: number | null; expires_at?: Date | null } = {};
  if (creditLimit.kind === "value") data.credit_limit = creditLimit.value;
  if (name.kind === "value") data.name = name.value;
  if (usageLimit.kind === "value") data.usage_limit = usageLimit.value;
  if (expiresAt.kind === "value") data.expires_at = expiresAt.value;
  if (Object.keys(data).length === 0) return keyJson({ error: "nothing_to_update" }, 400);
  const result = await prisma.apiKey.updateMany({ where: { id: params.id, user_id: auth.user.id }, data });
  if (result.count !== 1) return keyJson({ error: "not_found" }, 404);
  const key = await prisma.apiKey.findFirst({ where: { id: params.id, user_id: auth.user.id } });
  if (!key) return keyJson({ error: "not_found" }, 404);
  return keyJson({ credential: publicApiKey(key) });
}

/** 永久删除。重复删除或不属于本人的密钥都返回 404，不泄露其他账号信息。 */
export async function DELETE(request: Request, { params }: Params) {
  const auth = await keyManagementUser(request);
  if ("response" in auth) return auth.response;
  const result = await prisma.apiKey.deleteMany({ where: { id: params.id, user_id: auth.user.id } });
  if (result.count !== 1) return keyJson({ error: "not_found" }, 404);
  return keyJson({ ok: true });
}
