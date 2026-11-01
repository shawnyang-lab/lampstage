import { generateApiKey, parseRepeatCopyRequirement, publicApiKey, tryEncryptApiKey } from "@/lib/api-key";
import { keyJson, keyManagementUser } from "@/lib/api-key-http";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * 重置：生成新密钥并立即使旧密钥失效。保留名称、调用次数上限、有效期和停用状态；
 * 已用调用次数也保留，避免通过重置绕过调用上限。
 */
export async function POST(request: Request, { params }: { params: { id: string } }) {
  const auth = await keyManagementUser(request);
  if ("response" in auth) return auth.response;
  let body: Record<string, unknown> = {};
  try {
    // Node/Next可能为无请求体POST提供空stream，不能用body!==null判断有JSON。
    const text = await request.text();
    if (text.trim()) {
      const parsed: unknown = JSON.parse(text);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return keyJson({ error: "invalid_body" }, 400);
      body = parsed as Record<string, unknown>;
    }
  } catch { return keyJson({ error: "invalid_body" }, 400); }
  const repeatCopy = parseRepeatCopyRequirement(body.require_repeat_copy);
  if (repeatCopy.kind === "invalid") return keyJson({ error: "invalid_repeat_copy_requirement" }, 400);
  // 先确认本人对象存在；存储异常不得触发旧密钥轮换。
  const existing = await prisma.apiKey.findFirst({ where: { id: params.id, user_id: auth.user.id } });
  if (!existing) return keyJson({ error: "not_found" }, 404);
  const generated = generateApiKey();
  const secretCiphertext = tryEncryptApiKey(generated.secret);
  if (repeatCopy.kind === "value" && repeatCopy.value && !secretCiphertext) return keyJson({ error: "key_storage_unavailable" }, 503);
  const result = await prisma.apiKey.updateMany({
    where: { id: params.id, user_id: auth.user.id },
    data: {
      key_prefix: generated.prefix,
      key_hash: generated.hash,
      secret_ciphertext: secretCiphertext,
      last_used_at: null,
    },
  });
  if (result.count !== 1) return keyJson({ error: "not_found" }, 404);
  const key = await prisma.apiKey.findFirst({ where: { id: params.id, user_id: auth.user.id } });
  if (!key) return keyJson({ error: "not_found" }, 404);
  return keyJson({ key: generated.secret, credential: publicApiKey(key) });
}
