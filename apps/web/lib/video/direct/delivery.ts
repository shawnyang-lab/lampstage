import { matchesDirectOutput } from "./output-contract";
import type { VideoJob } from "@prisma/client";
import { videoData } from "../types";
import { candidateKey } from "../backend-runtime/collector";
import { privateCandidateKey } from "./production-storage";
import { singleCallRoute, DIRECT_SINGLE_CALL_ROUTE } from "./route";
import { hasPublicSingleCallShape } from "../../video-calls/public-status";
import { verifiedSingleCall } from "../../video-calls/settlement";
import { originalBindingValid } from "./contracts";
import { isFormalVideoData } from "../execution-policy";
import { directAttemptIndex } from "./attempts";

/** 调用方必须先按 user_id 查询所有权；此处仅从持久身份推导交付路径。 */
export function singleCallDeliveryKey(job: Pick<VideoJob, "id" | "user_id" | "status" | "data">): string | null {
  const data = videoData(job.data), call = data.singleCall, output = call?.output;
  if (!call || !hasPublicSingleCallShape(call) || !output || job.status !== "completed" ||
    output.asset_id !== job.id || !/^[a-f0-9]{64}$/.test(output.sha256) || !Number.isSafeInteger(output.size_bytes) || output.size_bytes < 1 ||
    output.mime !== "video/mp4" || !Number.isFinite(output.duration) || output.duration <= 0 ||
    !Number.isSafeInteger(output.width) || output.width <= 0 || !Number.isSafeInteger(output.height) || output.height <= 0 ||
    (data.outputKey !== undefined && data.outputKey !== output.key) || (data.outputSha256 !== undefined && data.outputSha256 !== output.sha256)) return null;
  const route = singleCallRoute(data);
  if (route === "legacy") return call.version === 1 && output.key === `videos/${job.id}/single-call/output.mp4` ? output.key : null;
  if (route === "direct" && call.version === 1 && (data.backendId !== DIRECT_SINGLE_CALL_ROUTE || "mode" in call.input || "input_contract" in call.input)) return null;
  const b = data.directBinding;
  const attempt = directAttemptIndex(data, job.id);
  if (call.version === 2) {
    try { if (!isFormalVideoData(data) || !b || !originalBindingValid(b) || verifiedSingleCall(job).version !== 2) return null; }
    catch { return null; }
  }
  if (route !== "direct" || !b || b.version !== 1 || b.state !== "completed" || typeof b.taskId !== "string" || !/^[A-Za-z0-9._:-]{1,256}$/.test(b.taskId) ||
    typeof b.accountId !== "string" || !b.accountId || typeof b.credentialRef !== "string" || !b.credentialRef ||
    typeof b.inputDigest !== "string" || !/^[a-f0-9]{64}$/.test(b.inputDigest) ||
    (call.provider_task_id !== undefined && call.provider_task_id !== b.taskId) ||
    attempt === null || b.attemptId !== `${job.id}:0:${attempt}` || b.inputDigest !== call.input_digest || output.asset_id !== job.id ||
    !/^[a-f0-9]{64}$/.test(output.sha256) || output.size_bytes < 1 || output.mime !== "video/mp4" ||
    !call.input || !matchesDirectOutput({ userId: job.user_id, jobId: job.id, segmentIndex: 0, attempt, inputDigest: b.inputDigest,
      requestedDuration: call.input.duration, width: b.width, height: b.height, outputPolicy: b.outputPolicy }, output) ||
    (b.outputPolicy !== undefined && (output.width !== b.width || output.height !== b.height))) return null;
  const key = candidateKey({ userId: job.user_id, jobId: job.id, inputDigest: b.inputDigest, segmentIndex: 0, attempt,
    requestedDuration: call.input.duration, width: b.width, height: b.height, ...(b.outputPolicy ? { outputPolicy: b.outputPolicy } : {}) });
  return output.key === key && data.outputKey === key && data.outputSha256 === output.sha256 ? privateCandidateKey(key) : null;
}
