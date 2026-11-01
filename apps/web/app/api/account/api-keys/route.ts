import {
  ACTIVE_LIMIT_REACHED, generateApiKey, parseCreditLimit, withActiveKeySlot, parseExpiry, parseKeyName, parseUsageLimit, parseRepeatCopyRequirement, publicApiKey, tryEncryptApiKey,
} from "@/lib/api-key";
import { keyJson, keyManagementUser } from "@/lib/api-key-http";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await keyManagementUser(request);
  if ("response" in auth) return auth.response;
  const keys = await prisma.apiKey.findMany({
    where: { user_id: auth.user.id },
    orderBy: { created_at: "desc" },
  });
  return keyJson({ keys: keys.map(publicApiKey) });
}

export async function POST(request: Request) {
  const auth = await keyManagementUser(request);
  if ("response" in auth) return auth.response;
  const userId = auth.user.id;
  let body: Record<string, unknown> = {};
  try {
    const parsed = await request.json();
    if (parsed && typeof parsed === "object") body = parsed as Record<string, unknown>;
  } catch { /* 无请求体时使用默认名称 */ }
  const name = parseKeyName(body.name);
  const usageLimit = parseUsageLimit(body.usage_limit);
  const expiresAt = parseExpiry(body.expires_at);
  const creditLimit = parseCreditLimit(body.credit_limit);
  const repeatCopy = parseRepeatCopyRequirement(body.require_repeat_copy);
  if (repeatCopy.kind === "invalid") return keyJson({ error: "invalid_repeat_copy_requirement" }, 400);
  if (usageLimit.kind === "invalid") return keyJson({ error: "invalid_usage_limit" }, 400);
  if (creditLimit.kind === "invalid") return keyJson({ error: "invalid_credit_limit" }, 400);
  if (expiresAt.kind === "invalid") return keyJson({ error: "invalid_expiry" }, 400);
  const generated = generateApiKey();
  const secretCiphertext = tryEncryptApiKey(generated.secret);
  if (repeatCopy.kind === "value" && repeatCopy.value && !secretCiphertext) return keyJson({ error: "key_storage_unavailable" }, 503);
  // 锁用户行后计数并创建，严格保证每账号最多 10 个启用中密钥。
  const key = await withActiveKeySlot(userId, tx => tx.apiKey.create({
    data: {
      user_id: userId,
      // 名称为空时沿用默认名（与原行为一致）；修改接口则对空名返回 400。
      name: name.kind === "value" ? name.value : "WorkBuddy",
      key_prefix: generated.prefix,
      key_hash: generated.hash,
      // 未配置加密密钥时降级为 null：密钥照常可用，只是不能重复复制。
      secret_ciphertext: secretCiphertext,
      usage_limit: usageLimit.kind === "value" ? usageLimit.value : null,
      credit_limit: creditLimit.kind === "value" ? creditLimit.value : null,
      expires_at: expiresAt.kind === "value" ? expiresAt.value : null,
    },
  }));
  if (key === ACTIVE_LIMIT_REACHED) return keyJson({ error: "key_limit_reached" }, 409);
  return keyJson({ key: generated.secret, credential: publicApiKey(key) }, 201);
}
