import { legacyMutationResponse } from "@/lib/video/legacy-mutations";
import { generationMode } from "@/lib/video/reference-inputs";
import { NextRequest, NextResponse } from "next/server";
import { queueStoppedVideoJob } from "@/lib/video/job-quota";
import { requireVideoUser, requireVideoWorker, videoRoute, VideoHttpError } from "@/lib/video/http";
import { ownedVideoJob, viewVideoJob } from "@/lib/video/projects";
import { videoData } from "@/lib/video/types";
export async function POST(request: NextRequest, { params }: { params: { id: string } }) { return videoRoute(async () => {
  const user = await requireVideoUser(request);
  const denied = legacyMutationResponse(); if (denied) return denied;
  const job = await ownedVideoJob(params.id, user.id);
  if (job.status !== "attention") throw new VideoHttpError(409, "当前项目无需核查。");
  const data = videoData(job.data);
  if (!data.segments.some(s => s.submissionIntentAt || s.buildId)) throw new VideoHttpError(409, "没有视频提交记录，请由管理员检查参考图任务。");
  // Recovery only queries existing video receipts; it never invokes image generation.
  await requireVideoWorker(true, false, generationMode(data));
  const writeDenied = legacyMutationResponse(); if (writeDenied) return writeDenied;
  const update = await queueStoppedVideoJob(user.id, job.id, job.revision, { phase: "reconcile", stage: "等待核查原任务，不重复提交" });
  if (!update.ok) return NextResponse.json(update.body, { status: update.status, headers: { "Cache-Control": "private, no-store" } });
  return NextResponse.json({ project: await viewVideoJob(job.id, user.id) }, { status: 202 });
}); }
