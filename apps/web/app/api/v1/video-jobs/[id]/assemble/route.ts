import { legacyMutationResponse } from "@/lib/video/legacy-mutations";
import { isSingleCallJob } from "@/lib/video-calls/contract";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { apiJson, requireApiUser } from "@/lib/public-api";
import { videoData } from "@/lib/video/types";
import { checkReviewToken } from "@/lib/video/consent";
import { candidateReviewToken } from "@/lib/video/candidate-review";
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
  const data = videoData(job.data);
  if (data.generationMode !== "six_references") return apiJson({ error: "six_reference_job_required" }, { status: 409 });
  if (job.phase === "assemble" && ["queued", "assembling", "completed"].includes(job.status)) return apiJson({ id: job.id, status: job.status });
  if (job.status !== "review" || job.lease_owner || !data.segments.length || !data.segments.every(s => s.accepted && s.candidateKey && s.candidateSha256)) return apiJson({ error: "all_candidates_must_be_accepted" }, { status: 409 });
  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return apiJson({ error: "invalid_json" }, { status: 400 }); }
  const checked = checkReviewToken(body?.candidate_review_token, candidateReviewToken(job.id, data));
  if (!checked.ok) return apiJson({ error: checked.reason }, { status: checked.status });
  if (!await workerState()) return apiJson({ error: "video_worker_unavailable" }, { status: 503 });
  const writeDenied = legacyMutationResponse(); if (writeDenied) return writeDenied;
  const updated = await queueStoppedVideoJob(auth.auth.user.id, job.id, job.revision, { phase: "assemble", stage: "等待合成已审阅片段" });
  if (!updated.ok) return apiJson(updated.body, { status: updated.status });
  return apiJson({ id: job.id, status: "queued", phase: "assemble" }, { status: 202 });
}
