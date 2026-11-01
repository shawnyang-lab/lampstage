/**
 * RunningHub 官方 **v2** 协议适配（纯函数，无 IO）。
 *
 * 依据：用户在 2026-10-24 提供的官方 API 文档（v2）。与 `runninghub-protocol.ts`
 * 里的旧版协议是两套不同的东西：
 *
 * | | 旧版（本目录 runninghub-protocol.ts） | v2（本文件） |
 * | --- | --- | --- |
 * | 提交 | POST `/task/openapi/ai-app/run`，body `{webappId, nodeInfoList}` | POST `/openapi/v2/run/ai-app/<appId>`，body `{nodeInfoList, instanceType, usePersonalQueue}` |
 * | 信封 | `{code:0, msg, data:{taskId}}` | 顶层 `{taskId, status, errorCode, errorMessage, results, ...}` |
 * | 查询 | POST `/task/openapi/outputs`，`{apiKey, taskId}` | POST `/openapi/v2/query`，`{taskId}` |
 * | 结果项 | `data[].fileUrl` / `fileType` | `results[].url` / `outputType` |
 * | 状态 | 数字码 804/813/805 | 字符串 `QUEUED`/`RUNNING`/`SUCCESS`/`FAILED` |
 *
 * 另外 v2 的鉴权只用 `Authorization: Bearer`，body 里不再重复 apiKey。
 */

import type { VideoBackendOutput, VideoReadError, VideoResultsResult, VideoSubmissionResult } from "./contracts";

export const RUNNINGHUB_V2_BASE = "https://www.runninghub.cn";
export const RUNNINGHUB_V2_UPLOAD = `${RUNNINGHUB_V2_BASE}/openapi/v2/media/upload/binary`;
export const RUNNINGHUB_V2_QUERY = `${RUNNINGHUB_V2_BASE}/openapi/v2/query`;

/** 单次上传/查询/提交的请求体上限，避免异常输入放大内存占用。 */
const MAX_FIELD_VALUE = 1_000_000;
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;

/** 结果链接有效期：官方文档明确"该链接有效期仅为 24 小时"。 */
export const RUNNINGHUB_RESULT_TTL_MS = 24 * 60 * 60 * 1000;

export type RunningHubV2InstanceType = "default" | "plus" | "ultra";

/** 一个 AI 应用的节点映射。nodeId/fieldName 必须来自控制台或官方文档，不能猜。 */
export interface RunningHubV2Binding {
  /** 我方内部参数名，例如 `reference1` / `prompt` / `durationSeconds`。 */
  readonly inputKey: string;
  readonly nodeId: string;
  readonly fieldName: string;
  /** 运营可读说明，例如"image1（图1）"。 */
  readonly description?: string;
  /** 该参数是否必填；缺省视为必填。 */
  readonly optional?: boolean;
}

export interface RunningHubV2Application {
  /** 账号逻辑 ID，不含密钥。 */
  readonly accountId: string;
  /** AI 应用 ID，纯数字。 */
  readonly appId: string;
  /** 映射版本；改动映射必须提升版本，否则旧 attempt 会复用错误目标。 */
  readonly mappingVersion: string;
  /** 我方核对依据的引用（文档链接或工单编号），不接受自我声明。 */
  readonly mappingEvidence: string;
  readonly instanceType: RunningHubV2InstanceType;
  readonly bindings: readonly RunningHubV2Binding[];
}

export interface RunningHubV2Request {
  readonly url: string;
  readonly method: "POST";
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
  readonly redirect: "error";
  readonly signal?: AbortSignal;
}

export interface RunningHubV2Response {
  readonly status: number;
  readonly body: string;
}

/** 注入方负责单次请求：不得在内部重试付费 POST、跟随重定向或记录请求。 */
export type RunningHubV2Transport = (request: RunningHubV2Request) => Promise<RunningHubV2Response>;

/** 二进制上传的请求；分隔符与正文由 transport 侧拼装，这里只描述。 */
export interface RunningHubV2UploadRequest {
  readonly url: string;
  readonly method: "POST";
  readonly headers: Readonly<Record<string, string>>;
  readonly fileName: string;
  readonly mimeType: string;
  readonly bytes: Uint8Array;
  readonly redirect: "error";
  readonly signal?: AbortSignal;
}

export type RunningHubV2UploadResult =
  | { ok: true; fileName: string }
  | { ok: false; code: "provider_auth_rejected" | "provider_upload_rejected" | "provider_upload_malformed" | "invalid_input" };

export type RunningHubV2BuildResult =
  | { ok: true; request: RunningHubV2Request }
  | { ok: false; code: "backend_not_configured" | "invalid_input" | "invalid_task_id" };

const identifier = (value: unknown): value is string =>
  typeof value === "string" && /^[a-zA-Z0-9_.-]{1,80}$/.test(value);
/** 任务 ID 与节点 ID 都是纯数字；按字符串保留，避免 JS 大整数精度丢失。 */
const digits = (value: unknown): value is string => typeof value === "string" && /^[0-9]{1,64}$/.test(value);
const credentialPresent = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0 && !/[\r\n\s]/.test(value);
const object = (value: unknown): Record<string, unknown> | undefined =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
const successfulHttp = (status: number) => Number.isInteger(status) && status >= 200 && status < 300;

export function isVerifiedRunningHubV2Application(value: RunningHubV2Application | undefined): value is RunningHubV2Application {
  if (!value || !identifier(value.accountId) || !digits(value.appId) || !identifier(value.mappingVersion) ||
    typeof value.mappingEvidence !== "string" || !value.mappingEvidence.trim() ||
    !["default", "plus", "ultra"].includes(value.instanceType) ||
    !Array.isArray(value.bindings) || !value.bindings.length) return false;
  const keys = new Set<string>();
  const targets = new Set<string>();
  for (const binding of value.bindings) {
    if (!binding || !identifier(binding.inputKey) || !digits(binding.nodeId) || !identifier(binding.fieldName)) return false;
    // 同一个节点+字段只能被一个参数占用；同一个参数也只能绑定一次。
    const target = `${binding.nodeId}:${binding.fieldName}`;
    if (keys.has(binding.inputKey) || targets.has(target)) return false;
    keys.add(binding.inputKey);
    targets.add(target);
  }
  return true;
}

/** 提交前的输入校验：键集合必须与映射一致（可选参数可缺）。 */
export function validateV2Values(application: RunningHubV2Application, values: Readonly<Record<string, string>>): boolean {
  if (!object(values)) return false;
  const known = new Set(application.bindings.map(b => b.inputKey));
  if (Object.keys(values).some(key => !known.has(key))) return false;
  for (const binding of application.bindings) {
    const value = values[binding.inputKey];
    if (value === undefined) {
      if (!binding.optional) return false;
      continue;
    }
    if (typeof value !== "string" || value.length > MAX_FIELD_VALUE) return false;
  }
  return true;
}

function postJson(url: string, apiKey: string, body: unknown): RunningHubV2Request {
  return Object.freeze({
    url, method: "POST" as const,
    headers: Object.freeze({ "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` }),
    body: JSON.stringify(body),
    redirect: "error" as const,
  });
}

/** 构造提交请求。v2 的 appId 在路径里，body 只带 nodeInfoList 等参数。 */
export function buildRunningHubV2SubmitRequest(
  apiKey: string | undefined,
  application: RunningHubV2Application | undefined,
  values: Readonly<Record<string, string>>,
): RunningHubV2BuildResult {
  if (!credentialPresent(apiKey) || !isVerifiedRunningHubV2Application(application)) {
    return { ok: false, code: "backend_not_configured" };
  }
  if (!validateV2Values(application, values)) return { ok: false, code: "invalid_input" };
  const nodeInfoList = application.bindings
    .filter(binding => values[binding.inputKey] !== undefined)
    .map(binding => ({
      nodeId: binding.nodeId,
      fieldName: binding.fieldName,
      fieldValue: values[binding.inputKey],
      ...(binding.description ? { description: binding.description } : {}),
    }));
  return { ok: true, request: postJson(`${RUNNINGHUB_V2_BASE}/openapi/v2/run/ai-app/${application.appId}`, apiKey, {
    nodeInfoList,
    instanceType: application.instanceType,
    usePersonalQueue: false,
  }) };
}

/** 构造查询请求。body 只有 taskId。 */
export function buildRunningHubV2QueryRequest(apiKey: string | undefined, taskId: string): RunningHubV2BuildResult {
  if (!credentialPresent(apiKey)) return { ok: false, code: "backend_not_configured" };
  if (!digits(taskId)) return { ok: false, code: "invalid_task_id" };
  return { ok: true, request: postJson(RUNNINGHUB_V2_QUERY, apiKey, { taskId }) };
}

/** 构造上传请求（multipart 由 transport 组装正文）。 */
export function buildRunningHubV2UploadRequest(
  apiKey: string | undefined,
  file: { fileName: string; mimeType: string; bytes: Uint8Array },
): { ok: true; request: RunningHubV2UploadRequest } | { ok: false; code: "backend_not_configured" | "invalid_input" } {
  if (!credentialPresent(apiKey)) return { ok: false, code: "backend_not_configured" };
  if (!file || typeof file.fileName !== "string" || !file.fileName.trim() || file.fileName.length > 200 ||
    typeof file.mimeType !== "string" || !/^[a-z]+\/[a-zA-Z0-9.+-]+$/.test(file.mimeType) ||
    !(file.bytes instanceof Uint8Array) || file.bytes.length === 0) {
    return { ok: false, code: "invalid_input" };
  }
  return { ok: true, request: Object.freeze({
    url: RUNNINGHUB_V2_UPLOAD, method: "POST" as const,
    // 不设 Content-Type：multipart 的 boundary 由 transport 生成。
    headers: Object.freeze({ Authorization: `Bearer ${apiKey}` }),
    fileName: file.fileName, mimeType: file.mimeType, bytes: file.bytes, redirect: "error" as const,
  }) };
}

function payload(response: RunningHubV2Response): Record<string, unknown> | undefined {
  try {
    if (typeof response.body !== "string" || response.body.length > MAX_RESPONSE_BYTES) return undefined;
    return object(JSON.parse(response.body));
  } catch { return undefined; }
}

/**
 * 解析上传响应。
 * 成功：`{ code: 0, data: { download_url } }` —— `download_url` 才是要填进 fieldValue 的值。
 */
export function parseRunningHubV2Upload(response: RunningHubV2Response): RunningHubV2UploadResult {
  if (response.status === 401 || response.status === 403) return { ok: false, code: "provider_auth_rejected" };
  if (!successfulHttp(response.status)) return { ok: false, code: "provider_upload_rejected" };
  const body = payload(response);
  if (!body || body.code !== 0) return { ok: false, code: "provider_upload_malformed" };
  const data = object(body.data);
  const fileName = data?.download_url;
  if (typeof fileName !== "string" || !fileName.trim() || /[\r\n]/.test(fileName) || fileName.length > 500) {
    return { ok: false, code: "provider_upload_malformed" };
  }
  return { ok: true, fileName };
}

/**
 * 解析提交响应。
 *
 * v2 顶层直接返回 `taskId` / `status` / `errorCode`。判定原则与旧协议一致：
 * 只有"明确没有创建任务"才算 `definite_not_submitted`；拿不准一律 `submission_unknown`，
 * 保留名额并转人工核对，绝不自动重投。
 *
 * 官方文档没有给出 v2 的错误码表，所以**不**把任何 `errorCode` 猜成"未提交"。
 */
export function parseRunningHubV2Submission(response: RunningHubV2Response): VideoSubmissionResult {
  const body = payload(response);
  const taskId = body?.taskId;
  const knownTask = digits(taskId) ? { taskId } : {};
  if (!successfulHttp(response.status)) return { kind: "submission_unknown", code: "submission_http_unknown", ...knownTask };
  if (!body) return { kind: "submission_unknown", code: "submission_response_unknown", ...knownTask };
  // 字段存在就是潜在回执：非法/空值也不能证明没有创建任务。
  const hasTaskId = Object.prototype.hasOwnProperty.call(body, "taskId");
  if (digits(taskId)) {
    const status = typeof body.status === "string" ? body.status.toUpperCase() : "";
    // SUCCESS 也可能是极快完成；仍是"已受理"，结果另查 query。
    if (["QUEUED", "RUNNING", "SUCCESS", "FAILED"].includes(status) || status === "") {
      return { kind: "accepted", taskId };
    }
    return { kind: "accepted", taskId };
  }
  if (hasTaskId) return { kind: "submission_unknown", code: "submission_conflict", ...knownTask };
  return { kind: "submission_unknown", code: "submission_response_unknown" };
}

const readError = (code: VideoReadError["code"], retryable = false): VideoReadError => ({ kind: "read_error", code, retryable });

function output(item: unknown): VideoBackendOutput | undefined {
  const record = object(item);
  if (typeof record?.url !== "string" || typeof record.outputType !== "string") return undefined;
  try {
    const url = new URL(record.url);
    if (url.protocol !== "https:" || url.username || url.password || /[\r\n]/.test(record.url)) return undefined;
  } catch { return undefined; }
  const type = record.outputType.toLowerCase();
  const mediaType = ["mp4", "mov", "webm", "mkv"].includes(type) ? "video"
    : ["png", "jpg", "jpeg", "webp", "gif"].includes(type) ? "image"
    : ["mp3", "wav", "aac", "ogg"].includes(type) ? "audio" : "unknown";
  return { downloadUrl: record.url, mediaType, expiresAt: new Date(Date.now() + RUNNINGHUB_RESULT_TTL_MS).toISOString() };
}

/** v2 查询：`status` 是字符串枚举，`results[].url` 是产物。 */
export function parseRunningHubV2Query(response: RunningHubV2Response): VideoResultsResult {
  if (!successfulHttp(response.status)) {
    if (response.status === 401 || response.status === 403) return readError("provider_auth_rejected");
    if (response.status === 408 || response.status === 429 || response.status >= 500) return readError("provider_http_unavailable", true);
    return readError("provider_http_rejected");
  }
  const body = payload(response);
  if (!body) return readError("provider_response_unknown");
  const status = typeof body.status === "string" ? body.status.toUpperCase() : "";
  const errorCode = typeof body.errorCode === "string" ? body.errorCode : "";
  if (status === "QUEUED") return { kind: "queued" };
  if (status === "RUNNING") return { kind: "running" };
  if (status === "FAILED" || errorCode) return { kind: "failed", code: "provider_task_failed" };
  if (status === "SUCCESS") {
    if (!Array.isArray(body.results) || body.results.length === 0) return readError("provider_results_invalid", true);
    const outputs: VideoBackendOutput[] = [];
    for (const item of body.results) {
      const parsed = output(item);
      // 只要有一项解析不了就整体保守拒绝，避免拿半个结果去合成。
      if (!parsed) return readError("provider_results_invalid");
      outputs.push(parsed);
    }
    return { kind: "completed", outputs };
  }
  return readError("provider_response_unknown");
}

/**
 * 六参考 AI 应用 `2104148114306322433` 的节点映射。
 * 依据：用户 2026-10-24 提供的 RunningHub 官方 API 文档示例（nodeId/fieldName 逐条对应）。
 * 改这里必须同时提升 `mappingVersion`。
 */
export const RUNNINGHUB_SIXREF_APP_ID = "2104148114306322433";
export const RUNNINGHUB_SIXREF_BINDINGS = Object.freeze([
  { inputKey: "image1", nodeId: "51", fieldName: "image", description: "image1（图1）" },
  { inputKey: "image2", nodeId: "366", fieldName: "image", description: "image2（图2）", optional: true },
  { inputKey: "image3", nodeId: "364", fieldName: "image", description: "image3（图3）", optional: true },
  { inputKey: "image4", nodeId: "43", fieldName: "image", description: "image4（图4）", optional: true },
  { inputKey: "image5", nodeId: "19", fieldName: "image", description: "image5（图5）", optional: true },
  { inputKey: "image6", nodeId: "23", fieldName: "image", description: "image6（图6）", optional: true },
  { inputKey: "video", nodeId: "27", fieldName: "video", description: "video（视频）" },
  { inputKey: "prompt", nodeId: "263", fieldName: "text", description: "prompt（提示词）" },
  { inputKey: "sourceSeconds", nodeId: "381", fieldName: "value", description: "value（加载视频秒数）", optional: true },
  { inputKey: "megapixels", nodeId: "252", fieldName: "megapixels", description: "megapixels（一采分辨率）", optional: true },
  { inputKey: "aspectRatio", nodeId: "252", fieldName: "aspect_ratio", description: "aspect_ratio（视频长宽比）", optional: true },
  { inputKey: "durationMode", nodeId: "376", fieldName: "index", description: "时长选择（0 跟随视频，1 手动）", optional: true },
  { inputKey: "durationSeconds", nodeId: "259", fieldName: "value", description: "value（手动时长秒数）", optional: true },
  { inputKey: "upscale", nodeId: "283", fieldName: "value", description: "upscale（二采放大倍数）", optional: true },
] as const satisfies readonly RunningHubV2Binding[]);
