import { legacyMutationResponse } from "@/lib/video/legacy-mutations";
import { isSingleCallJob } from "@/lib/video-calls/contract";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { apiJson, requireApiUser } from "@/lib/public-api";
import { videoData } from "@/lib/video/types";
import { workerState } from "@/lib/video/http";
import { queueStoppedVideoJob } from "@/lib/video/job-quota";
export const runtime = "nodejs";
export async function POST(request: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireApiUser(request);
  if ("response" in auth) return auth.response;
  const denied = legacyMutationResponse(); if (denied) return denied;
  const job = await prisma.videoJob.findFirst({ where: { id: params.id, user_id: auth.auth.user.id } });
  if (!job) return apiJson({ error: "not_found" }, { status: 404 });
  if (isSingleCallJob(job.data)) return apiJson({ error: "single_call_api_required" }, { status: 409 });
  if (job.phase === "reconcile" && ["queued", "generating"].includes(job.status)) return apiJson({ id: job.id, status: job.status });
  if (job.status !== "attention" || !videoData(job.data).segments.some(s => s.buildId || s.submissionIntentAt)) return apiJson({ error: "no_existing_submission_to_reconcile" }, { status: 409 });
  if (job.lease_until && job.lease_until > new Date()) return apiJson({ error: "job_still_active" }, { status: 409 });
  if (!await workerState()) return apiJson({ error: "video_worker_unavailable" }, { status: 503 });
  const writeDenied = legacyMutationResponse(); if (writeDenied) return writeDenied;
  const update = await queueStoppedVideoJob(auth.auth.user.id, job.id, job.revision, { phase: "reconcile", stage: "等待核查原任务，不发起新生成" });
  if (!update.ok) return apiJson(update.body, { status: update.status });
  return apiJson({ id: job.id, status: "queued", phase: "reconcile" }, { status: 202 });
}
