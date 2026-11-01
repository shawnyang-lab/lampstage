import { apiJson, requireApiUser } from "@/lib/public-api";
import { parseAnyCallInput } from "@/lib/video-calls/contract";
import { callBody, videoCallHttp } from "@/lib/video-calls/http";
import { previewVideoCall } from "@/lib/video-calls/service";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function POST(request: Request) { return videoCallHttp(async () => {
  const auth = await requireApiUser(request);
  if (auth.response) return auth.response;
  return apiJson(await previewVideoCall(auth.auth.user.id, parseAnyCallInput(await callBody(request), true)));
}); }
