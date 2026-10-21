import { ACTIVE_LIMIT_REACHED, publicApiKey, withActiveKeySlot } from "@/lib/api-key";
import { keyJson, keyManagementUser } from "@/lib/api-key-http";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 恢复已停用的密钥。启用后仍受有效期和调用次数上限约束；严格遵守每账号 10 个启用中密钥上限。 */
export async function POST(request: Request, { params }: { params: { id: string } }) {
  const auth = await keyManagementUser(request);
  if ("response" in auth) return auth.response;
  const userId = auth.user.id;
  const existing = await prisma.apiKey.findFirst({ where: { id: params.id, user_id: userId } });
  if (!existing) return keyJson({ error: "not_found" }, 404);
  if (existing.revoked_at) {
    // 锁用户行后计数并启用；只启用仍处于停用状态的这一把，重复启用不占名额。
    const result = await withActiveKeySlot(userId, tx => tx.apiKey.updateMany({
      where: { id: params.id, user_id: userId, revoked_at: { not: null } },
      data: { revoked_at: null },
    }));
    if (result === ACTIVE_LIMIT_REACHED) return keyJson({ error: "key_limit_reached" }, 409);
  }
  const key = await prisma.apiKey.findFirst({ where: { id: params.id, user_id: userId } });
  if (!key) return keyJson({ error: "not_found" }, 404);
  return keyJson({ credential: publicApiKey(key) });
}
