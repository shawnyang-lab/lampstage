import { prisma } from "@/lib/db";
import { requireApiUser } from "@/lib/public-api";
import { isSingleCallJob, VideoCallError } from "@/lib/video-calls/contract";
import { videoCallHttp } from "@/lib/video-calls/http";
import { localMediaResponse, privateMediaUrl } from "@/lib/video/storage";
import { singleCallDeliveryKey } from "@/lib/video/direct/delivery";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request, { params }: { params: { id: string } }) { const response = await videoCallHttp(async () => {
  const auth = await requireApiUser(request);
  if (auth.response) return auth.response;
  const job = await prisma.videoJob.findFirst({ where: { id: params.id, user_id: auth.auth.user.id } });
  if (!job || !isSingleCallJob(job.data) || !job.data.singleCall?.output) throw new VideoCallError("not_found", 404);
  const key = singleCallDeliveryKey(job);
  if (!key) throw new VideoCallError("not_found", 404);
  const name = `lampstage-${job.id}.mp4`;
  const url = await privateMediaUrl(key, "video/mp4", name);
  if (url) return new Response(null, { status: 302, headers: { Location: url, "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" } });
  return localMediaResponse(key, "video/mp4", request.headers.get("range"), name);
}); response.headers.set("Cache-Control", "private, no-store"); response.headers.set("Referrer-Policy", "no-referrer"); return response; }
