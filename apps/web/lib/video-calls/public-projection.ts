import type { VideoJob } from "@prisma/client";
import { singleCallDeliveryKey } from "../video/direct/delivery";
import { directRecoveryTaskId } from "../video/direct/contracts";
import { singleCallRoute } from "../video/direct/route";
import { executionMode, isFormalVideoData } from "../video/execution-policy";
import { videoData } from "../video/types";
import { directRecoveryProgress, DIRECT_RECOVERY_LIMIT, recoverableDirectTask } from "../video/direct/recovery";

export type DeliveryAudience = "account" | "api_key";
export type CallExecution = {
  code: "queued" | "processing" | "awaiting_result" | "recoverable" | "manual_review" | "completed" | "failed" | "unknown";
  reason_code: null | "interrupted" | "submission_unconfirmed" | "execution_unavailable" | "identity_conflict" | "output_unavailable" | "legacy_execution_disabled" | "generation_failed" | "state_unrecognized";
  next_action: "poll" | "reconcile" | "download" | "manual_review" | "none";
  poll_after_seconds: number | null;
};
export type CallOutput = {
  kind: "generated_clip"; review_state: "pending_local_review"; url: string; download_url: string;
  sha256: string; size_bytes: number; mime: "video/mp4";
  media: { duration: number; width: number; height: number; fps: null; frame_count: null; has_audio: null };
};
/** 必须由已鉴权路由选择audience；只投射经统一身份校验的已存输出。 */
export function publicCallOutput(job: Pick<VideoJob, "id" | "user_id" | "status" | "data">, audience: DeliveryAudience = "api_key"): CallOutput | null {
  if (!singleCallDeliveryKey(job)) return null;
  const output = videoData(job.data).singleCall!.output!;
  const url = audience === "account" ? `/api/account/video-jobs/${encodeURIComponent(job.id)}/media?kind=output`
    : `/api/v1/video-calls/${encodeURIComponent(job.id)}/output`;
  return { kind: "generated_clip", review_state: "pending_local_review", url, download_url: audience === "account" ? `${url}&download=1` : url,
    sha256: output.sha256, size_bytes: output.size_bytes, mime: "video/mp4",
    // 当前持久收据没有这三项检测值；不得从输入或请求推算。
    media: { duration: output.duration, width: output.width, height: output.height, fps: null, frame_count: null, has_audio: null } };
}

/** 动作只依据持久结构；stage/error自由文本不参与恢复权限推断。 */
export function publicCallExecution(job: VideoJob, output: CallOutput | null, now = Date.now()): CallExecution {
  const data = videoData(job.data), call = data.singleCall, binding = data.directBinding;
  const state = (code: CallExecution["code"], reason_code: CallExecution["reason_code"], next_action: CallExecution["next_action"]): CallExecution =>
    ({ code, reason_code, next_action, poll_after_seconds: next_action === "poll" ? 5 : null });
  if (job.status === "completed") return output ? state("completed", null, "download") : state("manual_review", "output_unavailable", "manual_review");
  const route = singleCallRoute(data);
  if (route === "legacy") return state("manual_review", "legacy_execution_disabled", "manual_review");
  if (route !== "direct" || !call || !isFormalVideoData(data)) return state("manual_review", "identity_conflict", "manual_review");
  if (executionMode() !== "formal") return state("manual_review", "execution_unavailable", "manual_review");
  if (job.error === "single_call_backend_unavailable") return state("manual_review", "execution_unavailable", "manual_review");
  if (job.status === "failed" && binding?.state === "failed" && call.terminal_failure) {
    const b = call.billing;
    const settled = b && Number.isSafeInteger(b.charged_credits) && b.charged_credits >= 0 && b.refunded_credits === b.charged_credits &&
      (b.mode === "internal_test" ? b.charged_credits === 0 && !b.debit_id && !b.refund_id : b.mode === "standard" && b.charged_credits > 0 && !!b.debit_id && !!b.refund_id);
    if (settled) return state("failed", "generation_failed", "none");
    return state("manual_review", "state_unrecognized", "manual_review");
  }
  const original = directRecoveryTaskId(data, job.id);
  const recovery = directRecoveryProgress(data);
  if (recovery && recoverableDirectTask(job) &&
    (job.status === "generating" || (job.status === "attention" && recovery.probes < DIRECT_RECOVERY_LIMIT))) {
    return { ...state("awaiting_result", "interrupted", "poll"), poll_after_seconds: 30 };
  }
  if (binding?.state === "unknown" || binding?.state === "submitting" || (call.submission_intent_at && !original))
    return state("manual_review", "submission_unconfirmed", "manual_review");
  if (binding?.state === "accepted" && !original) return state("manual_review", "identity_conflict", "manual_review");
  if (job.status === "attention") {
    if (original && binding?.state === "accepted" && !job.lease_owner && (!job.lease_until || job.lease_until.getTime() <= now))
      return state("recoverable", "interrupted", "reconcile");
    return state("manual_review", "state_unrecognized", "manual_review");
  }
  if (["queued", "generating"].includes(job.status) && original && binding?.state === "accepted") return state("awaiting_result", null, "poll");
  if (job.phase === "render" && !call.submission_intent_at && !call.provider_task_id && (!binding || binding.state === "bound")) {
    if (job.status === "queued") return state("queued", null, "poll");
    if (job.status === "generating") return state("processing", null, "poll");
  }
  return state("unknown", "state_unrecognized", "manual_review");
}
