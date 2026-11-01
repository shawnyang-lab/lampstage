import { apiJson, requireApiUser } from "@/lib/public-api";
import { videoCallHttp } from "@/lib/video-calls/http";
import { readVideoCallView } from "@/lib/video-calls/service";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request, { params }: { params: { id: string } }) { return videoCallHttp(async () => {
  const auth = await requireApiUser(request);
  if (auth.response) return auth.response;
  return apiJson(await readVideoCallView(auth.auth.user.id, params.id));
}); }
