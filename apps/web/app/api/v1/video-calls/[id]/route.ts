import { prisma } from "@/lib/db";
import { apiJson, requireApiUser } from "@/lib/public-api";
import { isSingleCallJob, VideoCallError } from "@/lib/video-calls/contract";
import { videoCallHttp } from "@/lib/video-calls/http";
import { callView } from "@/lib/video-calls/service";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request, { params }: { params: { id: string } }) { return videoCallHttp(async () => {
  const auth = await requireApiUser(request);
  if (auth.response) return auth.response;
  const job = await prisma.videoJob.findFirst({ where: { id: params.id, user_id: auth.auth.user.id } });
  if (!job || !isSingleCallJob(job.data)) throw new VideoCallError("not_found", 404);
  return apiJson(callView(job));
}); }
