import { inputDigest, parseStoredCallInput } from "../../video-calls/contract";
import { originalInputDigest } from "../../video-calls/original-contract";
import type { VideoTerminalFailure } from "../backends/contracts";
import type { VideoJobData } from "../types";
import { directBindingValid, originalBindingValid, type DirectBinding } from "./contracts";
import { frozenCallDigest } from "./digest";
import { validRetryableFailure } from "./failure";

export const DIRECT_MAX_ATTEMPTS = 3;
export const DIRECT_RETRY_DELAYS = [30_000, 120_000] as const;
export interface DirectAttempts {
  version: 1;
  current: number;
  failures: { binding: DirectBinding; failure: VideoTerminalFailure; providerCost: "unknown" }[];
  nextAttemptAt: string;
}
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const iso = (v: unknown): v is string => typeof v === "string" && Number.isFinite(Date.parse(v)) && new Date(v).toISOString() === v;
export const boundedRetryEnabled = (env: Partial<NodeJS.ProcessEnv>) => env.VIDEO_DIRECT_BOUNDED_RETRY_ENABLED === "true";

/** 历史只能授权连续的原任务终态失败；损坏历史不能降级为首次免费重投。 */
export function directAttemptIndex(value: unknown, jobId: string): number | null {
  if (!record(value)) return null;
  const data = value as unknown as VideoJobData, call = data.singleCall, h = data.directAttempts;
  if (call?.input.delivery_policy !== "bounded_retry@1") return h === undefined ? 0 : null;
  try {
    if ((call.version === 2 ? originalInputDigest(call.input, call.references) : inputDigest(parseStoredCallInput(call.input))) !== call.input_digest) return null;
    if (h === undefined) return data.directBinding && data.directBinding.attemptId !== `${jobId}:0:0` ? null : 0;
    if (!record(h) || Object.keys(h).sort().join(",") !== "current,failures,nextAttemptAt,version" || h.version !== 1 ||
      !Number.isSafeInteger(h.current) || h.current < 1 || h.current >= DIRECT_MAX_ATTEMPTS ||
      !Array.isArray(h.failures) || h.failures.length !== h.current || !iso(h.nextAttemptAt)) return null;
    // 最终退款改变 billing；历史绑定仍核对退款前同一笔客户授权。
    const priorCall = structuredClone(call); priorCall.billing.refunded_credits = 0; delete priorCall.billing.refund_id;
    const digest = frozenCallDigest(priorCall), seen = new Set<string>();
    for (const [i, entry] of h.failures.entries()) {
      const b = entry?.binding;
      if (!record(entry) || Object.keys(entry).sort().join(",") !== "binding,failure,providerCost" || entry.providerCost !== "unknown" ||
        !b || b.version !== 1 || b.state !== "failed" || b.completedObservedAt !== undefined || b.attemptId !== `${jobId}:0:${i}` ||
        !b.accountId || !b.credentialRef || b.inputDigest !== call.input_digest || b.callDigest !== digest ||
        !(call.version === 2 ? originalBindingValid(b) : directBindingValid(b)) || !b.taskId || seen.has(b.taskId) ||
        !iso(b.intentAt) || !validRetryableFailure(entry.failure, b.taskId) || Date.parse(entry.failure.observedAt) < Date.parse(b.intentAt) ||
        (i > 0 && Date.parse(b.intentAt) < Date.parse(h.failures[i - 1].failure.observedAt) + DIRECT_RETRY_DELAYS[i - 1])) return null;
      seen.add(b.taskId);
    }
    const last = h.failures[h.current - 1];
    if (Date.parse(h.nextAttemptAt) < Date.parse(last.failure.observedAt) + DIRECT_RETRY_DELAYS[h.current - 1]) return null;
    if (data.directBinding && (data.directBinding.attemptId !== `${jobId}:0:${h.current}` ||
      (data.directBinding.taskId && seen.has(data.directBinding.taskId)) ||
      (data.directBinding.intentAt && Date.parse(data.directBinding.intentAt) < Date.parse(h.nextAttemptAt)))) return null;
    return h.current;
  } catch { return null; }
}

/** 领取不能代替发送门禁；持久退避与功能开关在准备和发送前都复核。 */
export function retrySubmissionReady(data: unknown, jobId: string, env: Partial<NodeJS.ProcessEnv>, now = Date.now()): boolean {
  const index = directAttemptIndex(data, jobId);
  if (index === null) return false;
  if (index === 0) return true;
  return boundedRetryEnabled(env) && now >= Date.parse((data as VideoJobData).directAttempts!.nextAttemptAt);
}
