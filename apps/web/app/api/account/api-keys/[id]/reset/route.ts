import { generateApiKey, publicApiKey, tryEncryptApiKey } from "@/lib/api-key";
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
  const generated = generateApiKey();
  const result = await prisma.apiKey.updateMany({
    where: { id: params.id, user_id: auth.user.id },
    data: {
      key_prefix: generated.prefix,
      key_hash: generated.hash,
      secret_ciphertext: tryEncryptApiKey(generated.secret),
      last_used_at: null,
    },
  });
  if (result.count !== 1) return keyJson({ error: "not_found" }, 404);
  const key = await prisma.apiKey.findFirst({ where: { id: params.id, user_id: auth.user.id } });
  if (!key) return keyJson({ error: "not_found" }, 404);
  return keyJson({ key: generated.secret, credential: publicApiKey(key) });
}
