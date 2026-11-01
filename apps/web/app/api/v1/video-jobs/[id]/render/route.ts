import { legacyMutationResponse } from "@/lib/video/legacy-mutations";
import { NextRequest } from "next/server";
import { queueStoppedVideoJob } from "@/lib/video/job-quota";
import { apiJson, requireApiUser } from "@/lib/public-api";
import { requireVideoWorker } from "@/lib/video/http";
import { ownedVideoJob } from "@/lib/video/projects";
import { isVideoPreparation, segmentCoinQuote, videoData } from "@/lib/video/types";
import { checkReviewToken, validateRenderConsent } from "@/lib/video/consent";
import { reviewToken } from "@/lib/video/review-token";
import { generationMode } from "@/lib/video/reference-inputs";
import { PUBLIC_TEXT, publicJobText } from "@/lib/public-vocabulary";

export const runtime = "nodejs";

/** Submit the reviewed reference frames to the platform render worker. */
export async function POST(request: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireApiUser(request);
  if ("response" in auth) return auth.response;
  const denied = legacyMutationResponse(); if (denied) return denied;
  const job = await ownedVideoJob(params.id, auth.auth.user.id).catch(() => null);
  if (!job) return apiJson({ error: "not_found" }, { status: 404 });
  if (["queued", "generating", "assembling", "completed"].includes(job.status) && !isVideoPreparation(job.phase)) {
    return apiJson({ id: job.id, job_id: job.id, status: job.status }, { status: 200 });
  }
  if (job.status !== "review") return apiJson({ error: "references_not_ready", status: job.status }, { status: 409 });
  let body: Record<string, unknown> = {};
  try { body = await request.json(); } catch { return apiJson({ error: "invalid_json" }, { status: 400 }); }
  if (body.confirm_references !== true || body.accept_estimate !== true) return apiJson({ error: "confirmation_required" }, { status: 400 });
  const data = videoData(job.data);
  // 审阅标识必须先通过：它把展示时的参考快照、动作窗口、待生成片段与报价一起绑上，
  // 展示之后任何一项变化都会让这里拒收（409），避免"确认的是旧的、提交的是新的"。
  const review = checkReviewToken(body.review_token, reviewToken({ jobId: job.id, data, quote: segmentCoinQuote(generationMode(data)) }));
  if (!review.ok) return apiJson({ error: review.reason }, { status: review.status });
  const maxCoins = typeof body.max_coins === "number" ? body.max_coins : undefined;
  const consent = validateRenderConsent(data, maxCoins, segmentCoinQuote(generationMode(data)));
  if (!consent.ok) return apiJson({ error: "code" in consent ? consent.code : "invalid_render_consent", message: consent.reason }, { status: 400 });
  try {
    await requireVideoWorker(true, generationMode(data) === "legacy_frames", generationMode(data));
  } catch (error) {
    // 错误码改为平台中性名；旧码 hypit_worker_unavailable 未被已发专家包按值判断（只看 503）。
    return apiJson({ error: "render_worker_unavailable", message: publicJobText(error instanceof Error ? error.message : null) ?? PUBLIC_TEXT.renderServiceUnavailable }, { status: 503 });
  }
  data.renderConsent = { at: new Date().toISOString(), maxCoins: consent.maxCoins, estimatedCoins: consent.estimate, perSegmentCoins: consent.quote,
    pricingBasis: consent.pricingBasis, segmentIndices: consent.segmentIndices,
    ...(consent.referenceDigest ? { referenceDigest: consent.referenceDigest } : {}) };
  const writeDenied = legacyMutationResponse(); if (writeDenied) return writeDenied;
  const claimed = await queueStoppedVideoJob(auth.auth.user.id, job.id, job.revision, { phase: "render", stage: PUBLIC_TEXT.renderQueued, data });
  if (!claimed.ok) return apiJson(claimed.body, { status: claimed.status });
  return apiJson({ id: job.id, job_id: job.id, status: "queued", phase: "render", estimated_coins: consent.estimate, pricing_basis: consent.pricingBasis }, { status: 202 });
}
