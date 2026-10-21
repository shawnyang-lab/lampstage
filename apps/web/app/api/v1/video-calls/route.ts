import { apiJson, requireApiUser } from "@/lib/public-api";
import { callIdentity, parseCallInput, VideoCallError } from "@/lib/video-calls/contract";
import { prisma } from "@/lib/db";
import { callBody, videoCallHttp } from "@/lib/video-calls/http";
import { callView, createVideoCall } from "@/lib/video-calls/service";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request) { return videoCallHttp(async () => {
  const auth = await requireApiUser(request);
  if (auth.response) return auth.response;
  const id = new URL(request.url).searchParams.get("request_id");
  if (!id || !/^[A-Za-z0-9._:-]{1,128}$/.test(id)) throw new VideoCallError("invalid_request_id");
  const job = await prisma.videoJob.findFirst({ where: { id: callIdentity(auth.auth.user.id, id), user_id: auth.auth.user.id } });
  if (!job) throw new VideoCallError("not_found", 404);
  return apiJson(callView(job));
}); }
export async function POST(request: Request) { return videoCallHttp(async () => {
  const auth = await requireApiUser(request);
  if (auth.response) return auth.response;
  const input = parseCallInput(await callBody(request));
  const result = await createVideoCall(auth.auth.user.id, input, { apiKeyId: auth.auth.key.id });
  return apiJson({ ...callView(result.job), reused: result.reused }, { status: result.reused ? 200 : 201 });
}); }
