import type { SingleCall } from "../../video-calls/contract";
import type { VideoBackendOutput, VideoGenerationBackend, VideoPreparedInput, VideoSubmissionGate, VideoSubmissionIntent } from "../backends/contracts";
import type { CandidateCollector, CandidateReceipt, CollectorIdentity } from "../backend-runtime/collector";
import { isFormalVideoData } from "../execution-policy";
import type { VideoJobData } from "../types";
import { originalConfiguration } from "./original-profile";
import { originalInputDigest } from "../../video-calls/original-contract";
import { directConfiguration } from "./production-profile";
import { DIRECT_OUTPUT_POLICY, type DirectOutputPolicy } from "./output-contract";
import { directAttemptIndex } from "./attempts";

export interface DirectConfiguration {
  backendId: string;
  applicationId: string;
  mappingVersion: string;
  configurationDigest: string;
  width: number;
  height: number;
  outputPolicy?: DirectOutputPolicy;
}
export interface DirectBinding extends DirectConfiguration {
  version: 1;
  accountId: string;
  credentialRef: string;
  attemptId: string;
  inputDigest: string;
  callDigest: string;
  preparedDigest?: string;
  state: "bound" | "submitting" | "accepted" | "unknown" | "completed" | "failed";
  intentAt?: string;
  taskId?: string;
  /** 已明确观察到完成后禁止重新生成，跨重启保留终态冲突证据。 */
  completedObservedAt?: string;
  /** 管理员诊断专用；仅当前供应商明确失败的结算事务写入，不授权重试。 */
  failedObservedAt?: string;
  failedObservedReason?: "provider_task_failed" | "execution_timeout" | "model_timeout" | "model_capacity";
}
/** 生产和离线测试共用的装配端口。 */
export interface DirectRuntime {
  mode?: "reference_video" | "original_images";
  configuration(accountId: string): DirectConfiguration;
  credentialConfigured(ref: string): boolean;
  /** 查询资格不要求账号可接新任务；仍须核对原账号和原凭据。 */
  recoveryConfigured?(binding: DirectBinding): boolean;
  accountConfigured?(id: string, ref: string, maxConcurrency: number): boolean;
  prepare(call: SingleCall, binding: DirectBinding): Promise<VideoPreparedInput>;
  backend(binding: DirectBinding, gate: VideoSubmissionGate): VideoGenerationBackend;
  collector: CandidateCollector;
  collectOutputs?(identity: CollectorIdentity, outputs: readonly VideoBackendOutput[]): Promise<CandidateReceipt>;
  env: NodeJS.ProcessEnv;
  cancel?(): void;
}
/** 原创历史配置仅按已实现的冻结映射核验，不依赖当前新提交尺寸/报价/启用键。 */
export function originalBindingValid(binding: DirectBinding): boolean {
  try { return binding.outputPolicy === undefined && Object.entries(originalConfiguration(binding.accountId, binding.width, binding.height)).every(([k, v]) => binding[k as keyof DirectBinding] === v); }
  catch { return false; }
}
/** 历史参考绑定按冻结配置验证；查询已有 taskId 不依赖当前新提交尺寸。 */
export function directBindingValid(binding: DirectBinding): boolean {
  if (!Number.isSafeInteger(binding.width) || !Number.isSafeInteger(binding.height) || binding.width < 144 || binding.height > 8192 ||
    binding.height <= binding.width || Math.abs(binding.width / binding.height - 9 / 16) >= 0.025 ||
    (binding.outputPolicy !== undefined && (binding.outputPolicy !== DIRECT_OUTPUT_POLICY || binding.width !== 720 || binding.height !== 1280))) return false;
  const expected = directConfiguration(binding.accountId, binding.width, binding.height, binding.outputPolicy ?? null);
  return Object.entries(expected).every(([k, v]) => binding[k as keyof DirectBinding] === v);
}
/** 只识别同一调用已有的原回执；unknown仍须由入口另行限制人工恢复。 */
export function directRecoveryTaskId(data: unknown, jobId: string): string | null {
  if (!isFormalVideoData(data)) return null;
  const value = data as VideoJobData, b = value.directBinding, call = value.singleCall;
  if (call?.version === 2) {
    try { if (!b || b.state !== "accepted" || !originalBindingValid(b) || originalInputDigest(call.input, call.references) !== call.input_digest) return null; }
    catch { return null; }
  }
  if (!b || !call || b.version !== 1 ||
    directAttemptIndex(data, jobId) === null || b.attemptId !== `${jobId}:0:${directAttemptIndex(data, jobId)}` || b.inputDigest !== call.input_digest || !b.accountId || !b.credentialRef ||
    !["accepted", "unknown"].includes(b.state) || !b.intentAt || b.intentAt !== call.submission_intent_at ||
    typeof b.taskId !== "string" || !/^[A-Za-z0-9._:-]{1,256}$/.test(b.taskId) || call.provider_task_id !== b.taskId) return null;
  return b.taskId;
}
/** 服务端只读核查入口；不改变公开 reconcile 的人工确认合同，不授予提交资格。 */
export function directObservationTaskId(data: unknown, jobId: string): string | null {
  if (!isFormalVideoData(data)) return null;
  const value = data as VideoJobData, b = value.directBinding;
  if (b?.state === "accepted") return directRecoveryTaskId(data, jobId);
  if (!b || !["accepted", "unknown"].includes(b.state) ||
    !(value.singleCall?.version === 2 ? originalBindingValid(b) : directBindingValid(b))) return null;
  return directRecoveryTaskId({ ...value, directBinding: { ...b, state: "accepted" } }, jobId);
}
export function directIntent(binding: DirectBinding, job: { id: string; user_id: string; revision: number }): VideoSubmissionIntent {
  // runId 是该业务调用的命名空间，不创建或冒充 Agent Run / Approval。
  return { intentId: `${binding.attemptId}:submit`, fencingToken: job.revision,
    attempt: { backendId: binding.backendId, userId: job.user_id, runId: `single-call:${job.id}`,
      jobId: job.id, stepKey: "single_call", inputDigest: binding.inputDigest, attemptId: binding.attemptId } };
}
