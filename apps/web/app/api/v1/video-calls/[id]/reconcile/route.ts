import { executionMode, isFormalVideoData, legacyMutationDenial } from "@/lib/video/execution-policy";
import { prisma } from "@/lib/db";
import { apiJson, requireApiUser } from "@/lib/public-api";
import { isSingleCallJob, VideoCallError } from "@/lib/video-calls/contract";
import { videoCallHttp } from "@/lib/video-calls/http";
import { readVideoCallView } from "@/lib/video-calls/service";
import { directRecoveryTaskId } from "@/lib/video/direct/contracts";
import { videoData } from "@/lib/video/types";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** 免费恢复只检查原回执；没有新的提交授权，也不生成新的 attempt。 */
export async function POST(request: Request, { params }: { params: { id: string } }) { return videoCallHttp(async () => {
  const auth = await requireApiUser(request);
  if (auth.response) return auth.response;
  const job = await prisma.$transaction(async tx => {
    const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "VideoJob" WHERE id = ${params.id} AND user_id = ${auth.auth.user.id} FOR UPDATE`;
    if (!rows.length) throw new VideoCallError("not_found", 404);
    const current = await tx.videoJob.findUniqueOrThrow({ where: { id: params.id } });
    if (!isSingleCallJob(current.data)) throw new VideoCallError("not_found", 404);
    const call = current.data.singleCall;
    if (!call || call.kind !== "single_call") throw new VideoCallError("not_found", 404);
    if (current.status === "completed" || current.status === "failed") return current;
    const denied = legacyMutationDenial();
    if (denied && (executionMode() !== "formal" || !isFormalVideoData(current.data))) throw new VideoCallError(denied.body.error, denied.status);
    if (current.status !== "attention" || current.lease_owner || (current.lease_until && current.lease_until.getTime() > Date.now())) throw new VideoCallError("call_busy", 409);
    // 公开恢复只排已确认受理的原回执；未知受理即使带ID也不能自行解除隔离。
    if (executionMode() === "formal" && (!directRecoveryTaskId(current.data, current.id) || videoData(current.data).directBinding?.state !== "accepted")) {
      throw new VideoCallError("manual_review_required", 409);
    }
    return tx.videoJob.update({ where: { id: current.id }, data: { status: "queued", phase: "reconcile", stage: "等待查询原视频调用", revision: { increment: 1 } } });
  });
  return apiJson(await readVideoCallView(auth.auth.user.id, job.id));
}); }
