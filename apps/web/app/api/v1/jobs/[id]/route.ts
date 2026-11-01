import { legacyExecutionAllowed } from "@/lib/video/execution-policy";
import { readySixSegments, effectiveSixReferences } from "@/lib/video/six-reference-plan";
import { candidateReviewToken } from "@/lib/video/candidate-review";
import { assessCandidateTiming } from "@/lib/video/candidate-quality";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { apiJson, requireApiUser } from "@/lib/public-api";
import { isProviderMigrationError, publicGenerationFailure } from "@/lib/provider-errors";
import { recordedPublicImageModel } from "@/lib/image-models";
import { recordedImageInputs } from "@/lib/image-reference-contract";
import { fromStoredImageAspect } from "@/lib/image-aspect";
import { recordedImageOutputMedia } from "@/lib/image-output-media";
import { recordedImageDiagnostics } from "@/lib/providers/image-diagnostics";
import { privateMediaUrl } from "@/lib/video/storage";
import { isVideoPreparation, segmentCoinQuote, videoData } from "@/lib/video/types";
import { generationMode, preparedReferencesReady } from "@/lib/video/reference-inputs";
import { reviewToken } from "@/lib/video/review-token";
import { VideoCallError } from "@/lib/video-calls/contract";
import { hasSingleCallMarker } from "@/lib/video-calls/public-status";
import { readVideoCallView } from "@/lib/video-calls/service";
import { imageUsageMetadata } from "@/lib/billing/usage";
import { publicJobText } from "@/lib/public-vocabulary";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireApiUser(request);
  if ("response" in auth) return auth.response;
  const imageJob = await prisma.generationJob.findFirst({
    where: { id: params.id, user_id: auth.auth.user.id },
    include: { outputs: { orderBy: { created_at: "asc" } } },
  });
  if (imageJob) return apiJson({
    id: imageJob.id, type: "image", status: imageJob.status,
    stage: imageJob.stage_hint,
    error: publicGenerationFailure(imageJob.failure_reason),
    error_code: isProviderMigrationError(imageJob.failure_reason) ? "provider_migration_required" : null,
    image_model: recordedPublicImageModel(imageJob.metadata),
    aspect_ratio: fromStoredImageAspect(imageJob.aspect_ratio),
    billing: imageUsageMetadata(imageJob.metadata).billing,
    ...recordedImageInputs(imageJob.metadata),
    ...recordedImageDiagnostics(imageJob.metadata),
    outputs: imageJob.outputs.map((output) => ({ id: output.id, url: output.image_url, thumbnail_url: output.thumbnail_url,
      is_downloaded: output.is_downloaded, media: recordedImageOutputMedia(imageJob.metadata, output.id) })),
    created_at: imageJob.created_at.toISOString(), updated_at: imageJob.updated_at.toISOString(),
  });

  const videoJob = await prisma.videoJob.findFirst({
    where: { id: params.id, user_id: auth.auth.user.id },
    include: { source_asset: true },
  });
  if (!videoJob) return apiJson({ error: "not_found" }, { status: 404 });
  if (hasSingleCallMarker(videoJob.data)) {
    try { return apiJson(await readVideoCallView(auth.auth.user.id, videoJob.id)); }
    catch (error) { if (error instanceof VideoCallError && error.status === 404) return apiJson({ error: "not_found" }, { status: 404 }); throw error; }
  }
  const data = videoData(videoJob.data);
  const mode = generationMode(data);
  const allowExecution = legacyExecutionAllowed();
  const quote = allowExecution ? segmentCoinQuote(mode) : null;
  const references = await Promise.all((data.referenceImages ?? []).map(async (ref, i) => ({
    picture: i + 1, asset_id: ref.assetId, role: ref.role, label: ref.label,
    url: ref.key ? await privateMediaUrl(ref.key, "image/png") : null, sha256: ref.sha256 ?? null,
  })));
  const outputUrl = data.outputKey ? await privateMediaUrl(data.outputKey, "video/mp4", `${videoJob.id}.mp4`) : null;
  const segments = await Promise.all(data.segments.map(async (segment) => ({
    index: segment.index,
    start: segment.start,
    duration: segment.duration,
    trim_start: segment.trimStart,
    source_duration: segment.sourceWindowDuration ?? segment.duration, instructions: segment.instructions, before_state: segment.beforeState, after_state: segment.afterState,
    start_from_segment: segment.startFromSegment, attempt: segment.attempt ?? 0, accepted: Boolean(segment.accepted), terminal_failure: Boolean(segment.terminalFailure),
    candidate_sha256: segment.candidateSha256 ?? (segment.terminalFailure ? "failed" : null), candidate_media: segment.candidateMedia ?? null, candidate_trim_start: segment.candidateTrimStart ?? 0,
    ...(mode === "six_references" && segment.candidateKey ? { candidate_timing: assessCandidateTiming(data.segments, segment.index) } : {}),
    references_effective: mode !== "six_references" || segment.startFromSegment === undefined || Boolean(data.segments[segment.startFromSegment]?.accepted),
    tail_sha256: segment.tailSha256 ?? null, tail_url: segment.tailKey ? await privateMediaUrl(segment.tailKey, "image/png") : null,
    reference_assets: await Promise.all((mode === "six_references" && (segment.startFromSegment === undefined || data.segments[segment.startFromSegment]?.accepted) ? effectiveSixReferences(data, segment) : segment.referenceImages ?? []).map(async (ref, i) => ({ picture: i + 1, asset_id: ref.assetId, role: ref.role, label: ref.label, url: ref.key ? await privateMediaUrl(ref.key, "image/png") : null, sha256: ref.sha256 ?? null }))),
    keep_duration: segment.sourceWindowDuration ?? Math.min(segment.duration - segment.trimStart, (data.sourceDuration ?? 0) - segment.start - segment.trimStart),
    source_url: segment.clipKey ? await privateMediaUrl(segment.clipKey, "video/mp4") : null,
    opening_url: segment.openingKey ? await privateMediaUrl(segment.openingKey, "image/png") : null,
    ending_url: segment.endingKey ? await privateMediaUrl(segment.endingKey, "image/png") : null,
    candidate_url: segment.candidateKey ? await privateMediaUrl(segment.candidateKey, "video/mp4", `${videoJob.id}-${segment.index}.mp4`) : null,
  })));
  return apiJson({
    id: videoJob.id, type: "video", status: videoJob.status, stage: publicJobText(videoJob.stage, "stage"),
    generation_mode: mode, reference_assets: references, source_duration: data.sourceDuration ?? null,
    references_ready: mode !== "legacy_frames" ? preparedReferencesReady(data) : data.segments.length > 0 && data.segments.every(s => s.openingKey && s.endingKey && s.clipKey),
    phase: isVideoPreparation(videoJob.phase) ? "prepare" : videoJob.phase, error: publicJobText(videoJob.error), output_url: outputUrl, output_sha256: data.outputSha256 ?? null, output_media: data.outputMedia ?? null, segments,
    estimate: { segments: data.segments.length, image_calls: data.imageCalls, video_coins: quote === null ? null : data.segments.length ? quote * (mode === "six_references" ? readySixSegments(data).length : data.segments.filter(s => !s.candidateKey).length) : null },
    workflow_profile: data.workflowProfile ?? null,
    ready_segment_indices: !allowExecution ? [] : mode === "six_references" ? readySixSegments(data).map(s => s.index) : data.segments.filter(s => !s.candidateKey).map(s => s.index),
    candidate_review_token: allowExecution && ["review", "attention"].includes(videoJob.status) ? candidateReviewToken(videoJob.id, data) : null,
    pricing_basis: quote === null ? "unpriced_technical_cap" : "configured_quote",
    // 渲染前必须回传该标识；它绑定参考快照、动作窗口、待生成片段与展示报价。
    review_token: allowExecution && videoJob.status === "review" ? reviewToken({ jobId: videoJob.id, data, quote }) : null,
    created_at: videoJob.created_at.toISOString(), updated_at: videoJob.updated_at.toISOString(),
  });
}
