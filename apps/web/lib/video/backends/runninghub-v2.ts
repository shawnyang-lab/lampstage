/**
 * RunningHub **v2** 直连后端适配器。
 *
 * 与 `runninghub.ts`（旧版协议）并列，不替换它：旧任务继续用旧后端走完，
 * 新任务的 backendId 里带 `v2` 标识，两者不会串。
 *
 * 安全边界与旧适配器一致：
 * - 不读环境变量、不内建 fetch、不重试付费 POST、不跟随重定向；
 * - 凭据只在后端与注入的 transport 之间传递，禁止进日志、异常正文、事件或公开投影；
 * - 没有门禁（gate）就不能提交；门禁与发送使用同一份冻结快照。
 */

import { createHash } from "node:crypto";
import type {
  VideoBackendCapabilities, VideoBackendErrorCode, VideoGenerationBackend,
  VideoResultsResult, VideoSubmissionGate, VideoSubmissionIntent, VideoSubmissionResult, VideoSubmitRequest, VideoTaskReference,
} from "./contracts";
import {
  buildRunningHubV2QueryRequest, buildRunningHubV2SubmitRequest,
  isVerifiedRunningHubV2Application, parseRunningHubV2Query, parseRunningHubV2Submission,
  type RunningHubV2Application, type RunningHubV2Request, type RunningHubV2Response, type RunningHubV2Transport,
} from "./runninghub-v2-protocol";

export interface RunningHubV2BackendOptions {
  readonly apiKey?: string;
  readonly application?: RunningHubV2Application;
  readonly transport?: RunningHubV2Transport;
  readonly gate?: VideoSubmissionGate;
  readonly timeoutMs?: number;
  /** 回调只能接收枚举安全码，永不接收请求、响应、URL 或原始异常。 */
  readonly warn?: (code: VideoBackendErrorCode) => void;
}

const DEFAULT_TIMEOUT_MS = 30_000;
const MAX_TIMEOUT_MS = 120_000;

function validIntent(intent: VideoSubmissionIntent): boolean {
  return !!intent && typeof intent.intentId === "string" && !!intent.intentId.trim() &&
    Number.isSafeInteger(intent.fencingToken) && intent.fencingToken > 0 &&
    !!intent.attempt && [intent.attempt.backendId, intent.attempt.userId, intent.attempt.runId,
      intent.attempt.jobId, intent.attempt.stepKey, intent.attempt.inputDigest, intent.attempt.attemptId]
      .every(value => typeof value === "string" && value.length > 0);
}

export function createRunningHubV2Backend(options: RunningHubV2BackendOptions = {}): VideoGenerationBackend {
  const { apiKey, transport, gate } = options;
  // 冻结应用映射与账户身份；在途任务不能因调用方修改配置对象而换目标。
  const application: RunningHubV2Application | undefined = isVerifiedRunningHubV2Application(options.application)
    ? Object.freeze({
        accountId: options.application.accountId,
        appId: options.application.appId,
        mappingVersion: options.application.mappingVersion,
        mappingEvidence: options.application.mappingEvidence,
        instanceType: options.application.instanceType,
        bindings: Object.freeze(options.application.bindings.map(binding => Object.freeze({ ...binding }))),
      })
    : undefined;

  const configurationDigest = createHash("sha256").update(JSON.stringify(application
    ? { accountId: application.accountId, appId: application.appId, mappingVersion: application.mappingVersion,
        instanceType: application.instanceType, bindings: application.bindings, protocol: "v2-run-ai-app-v1" }
    : null)).digest("hex");

  const backendId = application
    ? `runninghub.v2.ai-app.${application.accountId}.${application.appId}.${application.mappingVersion}.${configurationDigest}`
    : "runninghub.v2.ai-app.unconfigured";

  const credentialConfigured = typeof apiKey === "string" && apiKey.length > 0 && !/[\r\n\s]/.test(apiKey);
  const configured = credentialConfigured && !!application && !!transport && !!gate;
  const unknown = Object.freeze({ enabled: false as const, verification: "unknown" as const });
  const capabilities: VideoBackendCapabilities = Object.freeze({
    submit: configured,
    status: credentialConfigured && !!transport && !!application,
    results: credentialConfigured && !!transport && !!application,
    cancel: false,
    billing: false,
    // 真实应用映射已由官方文档核对，但还没有真实提交验收，所以仍不开放业务分派。
    enabledModes: Object.freeze([]),
    sixReferences: unknown,
    sourceWindow: unknown,
    audio: unknown,
  });

  const timeoutMs = Number.isSafeInteger(options.timeoutMs) && options.timeoutMs! > 0 && options.timeoutMs! <= MAX_TIMEOUT_MS
    ? options.timeoutMs! : DEFAULT_TIMEOUT_MS;
  const warn = options.warn ?? ((code: VideoBackendErrorCode) => console.warn("[video-backend-v2]", code));
  // 诊断接收器抛错不能改变付费结果分类。
  const report = (code: VideoBackendErrorCode) => { try { warn(code); } catch { /* 忽略 */ } };

  async function send(request: RunningHubV2Request): Promise<RunningHubV2Response> {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        Promise.resolve().then(() => transport!({ ...request, signal: controller.signal })),
        new Promise<never>((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new Error("transport_timeout")); }, timeoutMs); }),
      ]);
    } finally { if (timer) clearTimeout(timer); }
  }

  /** 凭据被恶意反射进产物链接时，不能当作私有下载描述继续传递。 */
  const reflectsCredential = (url: string) =>
    !!apiKey && (url.includes(apiKey) || url.includes(encodeURIComponent(apiKey)));

  async function results(task: VideoTaskReference): Promise<VideoResultsResult> {
    if (!task || task.backendId !== backendId) return { kind: "read_error", code: "backend_mismatch", retryable: false };
    if (!transport || !application) return { kind: "read_error", code: "backend_not_configured", retryable: false };
    const built = buildRunningHubV2QueryRequest(apiKey, task.taskId);
    if (!built.ok) return { kind: "read_error", code: built.code, retryable: false };
    let result: VideoResultsResult;
    try {
      result = parseRunningHubV2Query(await send(built.request));
      if (result.kind === "completed" && result.outputs.some(output => reflectsCredential(output.downloadUrl))) {
        result = { kind: "read_error", code: "provider_results_invalid", retryable: false };
      }
    } catch {
      result = { kind: "read_error", code: "provider_transport_unavailable", retryable: true };
    }
    if (result.kind === "read_error" || result.kind === "failed") report(result.code);
    return result;
  }

  return Object.freeze({
    backendId,
    capabilities,
    results,
    async status(task: VideoTaskReference) {
      const result = await results(task);
      // v2 一次查询就带回状态与产物，所以 completed 直接由 results 决定。
      return result.kind === "completed" ? { kind: "completed" as const } : result;
    },
    async submit(input: VideoSubmitRequest): Promise<VideoSubmissionResult> {
      if (!input || !validIntent(input.intent)) return { kind: "definite_not_submitted", code: "invalid_input" };
      if (input.intent.attempt.backendId !== backendId) return { kind: "definite_not_submitted", code: "backend_mismatch" };
      if (!configured) return { kind: "definite_not_submitted", code: "backend_not_configured" };
      const built = buildRunningHubV2SubmitRequest(apiKey, application, input.values);
      if (!built.ok) return { kind: "definite_not_submitted", code: built.code };
      // 门禁与发送使用同一份快照，异步等待期间外部不能更改授权对象或输入。
      const intent = Object.freeze({ ...input.intent, attempt: Object.freeze({ ...input.intent.attempt }) });
      const prepared = Object.freeze({
        applicationId: application!.appId,
        mappingVersion: application!.mappingVersion,
        configurationDigest,
        values: Object.freeze({ ...input.values }),
      });
      let claim: Awaited<ReturnType<VideoSubmissionGate["claim"]>>;
      try { claim = await gate!.claim(intent, prepared); }
      catch { report("intent_claim_unavailable"); return { kind: "submission_unknown", code: "intent_claim_unavailable" }; }
      if (claim === "not_authorized") return { kind: "definite_not_submitted", code: "authorization_denied" };
      if (claim !== "claimed") { report("intent_already_claimed"); return { kind: "submission_unknown", code: "intent_already_claimed" }; }
      let result: VideoSubmissionResult;
      try {
        result = parseRunningHubV2Submission(await send(built.request));
        if ("taskId" in result && result.taskId && reflectsCredential(result.taskId)) {
          result = { kind: "submission_unknown", code: "submission_response_unknown" };
        }
      } catch { result = { kind: "submission_unknown", code: "submission_transport_unknown" }; }
      if (result.kind !== "accepted") report(result.code);
      return result;
    },
  });
}
