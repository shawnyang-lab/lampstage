import { apiJson, requireApiUser } from "@/lib/public-api";
import { callIdentity, parseAnyCallInput, VideoCallError } from "@/lib/video-calls/contract";
import { callBody, videoCallHttp } from "@/lib/video-calls/http";
import { readVideoCallView, createVideoCall } from "@/lib/video-calls/service";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request) { return videoCallHttp(async () => {
  const auth = await requireApiUser(request);
  if (auth.response) return auth.response;
  const id = new URL(request.url).searchParams.get("request_id");
  if (!id || !/^[A-Za-z0-9._:-]{1,128}$/.test(id)) throw new VideoCallError("invalid_request_id");
  return apiJson(await readVideoCallView(auth.auth.user.id, callIdentity(auth.auth.user.id, id)));
}); }
export async function POST(request: Request) { return videoCallHttp(async () => {
  const auth = await requireApiUser(request);
  if (auth.response) return auth.response;
  const input = parseAnyCallInput(await callBody(request));
  const result = await createVideoCall(auth.auth.user.id, input, { apiKeyId: auth.auth.key.id });
  return apiJson({ ...await readVideoCallView(auth.auth.user.id, result.job.id), reused: result.reused }, { status: result.reused ? 200 : 201 });
}); }
