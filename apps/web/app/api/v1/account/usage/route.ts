import { apiJson, requireApiUser } from "@/lib/public-api";
import { getVideoJobUsage } from "@/lib/video/job-quota";
import { lifecycleHttp } from "@/lib/video/job-management-http";
import { accountCreditSnapshot } from "@/lib/billing/credit-snapshot";
import { accountConnectionContext } from "@/lib/account/connection-context";
import { readVideoReadiness } from "@/lib/video-calls/readiness";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request) { const response = await lifecycleHttp(async () => {
  const auth = await requireApiUser(request);
  if (auth.response) return auth.response;
  // 认证已读取本人账户；仅投射额度。旧调用方资料不足时保留用量，额度明确未知。
  let billing: ReturnType<typeof accountCreditSnapshot> | null = null;
  try { billing = accountCreditSnapshot(auth.auth.user); }
  catch { console.warn("Account credit snapshot unavailable"); }
  return apiJson({ usage: await getVideoJobUsage(auth.auth.user.id), billing, connection_context: accountConnectionContext(auth.auth.user.id),
    video_readiness: await readVideoReadiness(auth.auth.user.credits_unlimited === true) });
}); response.headers.set("Cache-Control", "private, no-store"); return response; }
