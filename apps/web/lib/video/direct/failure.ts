import type { VideoTerminalFailure } from "../backends/contracts";

const record = (value: unknown): Record<string, unknown> | undefined =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
const taskIdValid = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9]{1,64}$/.test(value);
const noOutputs = (value: unknown): boolean =>
  value === undefined || value === null || (Array.isArray(value) && value.length === 0);

/**
 * 仅识别官方列明的执行超时 1006 和模型超时 1504；其他失败不能据此重试。
 * 依据：https://www.runninghub.ai/runninghub-api-doc-en/doc-8287467
 * 查询契约：https://www.runninghub.ai/runninghub-api-doc-en/api-425767807
 */
export function runningHubRetryableFailure(
  body: unknown, expectedTaskId: string, now = new Date(),
): VideoTerminalFailure | undefined {
  const value = record(body);
  if (!value || !taskIdValid(expectedTaskId) || value.taskId !== expectedTaskId || value.status !== "FAILED" ||
    !noOutputs(value.results) || !noOutputs(value.outputs)) return undefined;
  const reason = value.errorCode === 1006 || value.errorCode === "1006" ? "execution_timeout"
    : value.errorCode === 1504 || value.errorCode === "1504" ? "model_timeout"
    : value.errorCode === "MODEL_AT_CAPACITY" || value.errorCode === "model_at_capacity" ||
      (typeof value.errorMessage === "string" && /^model at capacity[.!]?$/i.test(value.errorMessage.trim())) ? "model_capacity" : undefined;
  if (!reason) return undefined;
  try {
    return { version: 1, provider: "runninghub", taskId: expectedTaskId, reason, observedAt: now.toISOString() };
  } catch { return undefined; }
}

export function validRetryableFailure(proof: unknown, taskId: string): proof is VideoTerminalFailure {
  const value = record(proof);
  if (!value || !taskIdValid(taskId) || Object.keys(value).sort().join(",") !== "observedAt,provider,reason,taskId,version" ||
    value.version !== 1 || value.provider !== "runninghub" || value.taskId !== taskId ||
    (value.reason !== "execution_timeout" && value.reason !== "model_timeout" && value.reason !== "model_capacity") ||
    typeof value.observedAt !== "string") return false;
  try {
    return new Date(value.observedAt).toISOString() === value.observedAt;
  } catch { return false; }
}
