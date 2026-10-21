import { publicApiKey } from "@/lib/api-key";
import { keyJson, keyManagementUser } from "@/lib/api-key-http";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 软停用（可恢复）。重复停用视为成功，不改写首次停用时间。 */
export async function POST(request: Request, { params }: { params: { id: string } }) {
  const auth = await keyManagementUser(request);
  if ("response" in auth) return auth.response;
  await prisma.apiKey.updateMany({
    where: { id: params.id, user_id: auth.user.id, revoked_at: null },
    data: { revoked_at: new Date() },
  });
  const key = await prisma.apiKey.findFirst({ where: { id: params.id, user_id: auth.user.id } });
  if (!key || !key.revoked_at) return keyJson({ error: "not_found" }, 404);
  return keyJson({ credential: publicApiKey(key) });
}
