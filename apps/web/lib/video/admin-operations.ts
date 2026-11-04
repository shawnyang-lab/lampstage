/** 管理员专用投影；只读持久证据，不推断供应商成功，不返回原始响应。 */
export const activeOperationStatuses = ["queued", "preparing", "generating", "assembling", "attention"];
export const record = (v: unknown): Record<string, unknown> => v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {};
const id = (v: unknown): string | null => typeof v === "string" && /^[A-Za-z0-9._:-]{1,256}$/.test(v) ? v : null;
const time = (v: unknown): string | null => typeof v === "string" && Number.isFinite(Date.parse(v)) ? new Date(v).toISOString() : null;
const providerFailureLabels: Record<string, string> = {
  provider_task_failed: "供应商任务明确失败，具体原因未记录",
  execution_timeout: "供应商执行超时",
  model_timeout: "供应商模型运行超时",
  model_capacity: "供应商容量不足",
};
function currentProviderFailure(binding: Record<string, unknown>, call: Record<string, unknown>) {
  const taskId = id(binding.taskId), attemptId = id(binding.attemptId);
  const observedAt = time(binding.failedObservedAt), intentAt = time(binding.intentAt);
  const reason = binding.failedObservedReason;
  if (!taskId || !attemptId || binding.state !== "failed" || !observedAt ||
    (binding.intentAt !== undefined && (!intentAt || Date.parse(observedAt) < Date.parse(intentAt))) ||
    id(call.provider_task_id) !== taskId ||
    time(binding.completedObservedAt) || typeof reason !== "string" || !Object.hasOwn(providerFailureLabels, reason)) return null;
  return { observedAt, reason };
}
const retryReasons = ["execution_timeout", "model_timeout", "model_capacity"] as const;
const retryReason = (v: unknown): typeof retryReasons[number] | null => retryReasons.find(reason => reason === v) ?? null;

/** 审计 detail 只用于校验和白名单投影，不能原样返回给页面。 */
export function adminRetryAlert(row: { id: string; action: string; detail: string }) {
  if (row.action !== "alert:retry_exhausted") return null;
  let value: Record<string, unknown>;
  try { value = record(JSON.parse(row.detail)); } catch { return null; }
  const jobId = id(value.jobId), attemptId = id(value.attemptId), taskId = id(value.taskId);
  const reason = retryReason(value.reason), observedAt = time(value.observedAt);
  if (!jobId || !attemptId || !taskId || !reason || !observedAt ||
    row.id !== `retry_exhausted:${jobId}` || !attemptId.startsWith(`${jobId}:0:`) ||
    value.version !== 1 || value.code !== "model_at_capacity" || value.policy !== "bounded_retry@2" ||
    value.attempts !== 8 || value.severity !== "urgent") return null;
  return { id: row.id, job_id: jobId, attempt_id: attemptId, task_id: taskId, code: "model_at_capacity" as const,
    attempts: 8 as const, reason, severity: "urgent" as const, observed_at: observedAt };
}
export function adminTaskIdentity(data: unknown) {
  const root = record(data), call = record(root.singleCall), binding = record(root.directBinding ?? call.directBinding);
  const providerTaskId = id(binding.taskId) ?? id(call.provider_task_id);
  const submittedAt = time(binding.intentAt) ?? time(call.submission_intent_at);
  return { request_id: id(call.request_id), provider_task_id: providerTaskId, account_id: id(binding.accountId),
    attempt_id: id(binding.attemptId), submitted_at: submittedAt,
    provider_task_status: providerTaskId ? "recorded" : "未获得供应商任务 ID/需要人工核查" };
}
export function adminAttempts(data: unknown) {
  const root = record(data), call = record(root.singleCall), current = record(root.directBinding ?? call.directBinding);
  const failures = record(root.directAttempts).failures;
  const entries = (Array.isArray(failures) ? failures : []).map(v => ({ binding: record(record(v).binding), failure: record(record(v).failure), current: false }));
  const segments = Array.isArray(root.segments) ? root.segments : [];
  if (Object.keys(current).length || Object.keys(call).length || !segments.length) entries.push({ binding: current, failure: {}, current: true });
  const direct = entries.map(entry => {
    const b = entry.binding, taskId = id(b.taskId) ?? (entry.current ? id(call.provider_task_id) : null);
    const completedAt = time(b.completedObservedAt);
    const failureAt = time(entry.failure.observedAt);
    const currentFailure = entry.current ? currentProviderFailure(b, call) : null;
    const historicalFailure = Boolean(taskId && entry.failure.taskId === taskId && failureAt);
    return { source: "direct", segment_index: null as number | null, attempt_number: null as number | null, build_id: null as string | null,
      current: entry.current, attempt_id: id(b.attemptId), account_id: id(b.accountId), provider_task_id: taskId,
      submitted_at: time(b.intentAt) ?? (entry.current ? time(call.submission_intent_at) : null),
      state: ["bound", "submitting", "accepted", "unknown", "completed", "failed"].includes(String(b.state)) ? String(b.state) : "unrecorded",
      provider_observation: completedAt ? "completed_observed" : currentFailure || historicalFailure ? "failed_observed" : "unverified",
      observed_at: completedAt ?? currentFailure?.observedAt ?? (historicalFailure ? failureAt : null),
      failure_reason: !entry.current && entry.failure.taskId === taskId && failureAt ? retryReason(entry.failure.reason) : null };
  });
  const integer = (v: unknown): number | null => typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : null;
  // 旧直连、六参考等流程均持久化在 segments；buildId 只标构建，不能当供应商 ID。
  const legacy = segments.flatMap(value => {
    const segment = record(value), history = Array.isArray(segment.history) ? segment.history : [];
    if (direct.length && !id(segment.providerTaskId) && !id(segment.buildId) && !history.length) return [];
    return [...history.map(h => ({ value: record(h), current: false })), { value: segment, current: true }].map(entry => ({
      source: "segment", segment_index: integer(segment.index), attempt_number: integer(entry.value.attempt), build_id: id(entry.value.buildId),
      current: entry.current, attempt_id: null, account_id: null, provider_task_id: id(entry.value.providerTaskId),
      submitted_at: entry.current ? time(segment.submissionIntentAt) : null, state: "unrecorded",
      provider_observation: "unverified", observed_at: null, failure_reason: null,
    }));
  });
  return [...direct, ...legacy];
}
export function matchesAdminTaskQuery(platformTaskId: string, data: unknown, q: string | null) {
  return !q || platformTaskId === q || adminTaskIdentity(data).request_id === q || adminAttempts(data).some(a => a.provider_task_id === q);
}
/** 只投影落库媒体元数据；没有重新下载或验证媒体，不返回私有地址及存储键。 */
export function adminOutputEvidence(data: unknown) {
  const root = record(data), call = record(root.singleCall), binding = record(root.directBinding ?? call.directBinding);
  const rejection = record(root.directOutputRejection), output = record(call.output);
  const positive = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null;
  const hash = (v: unknown) => typeof v === "string" && /^[a-f0-9]{64}$/.test(v) ? v : null;
  const valid = id(rejection.taskId) && rejection.taskId === adminTaskIdentity(data).provider_task_id && time(rejection.observedAt);
  return { expected: { duration: positive(record(call.input).duration), width: positive(binding.width), height: positive(binding.height) },
    output_recorded: Boolean(output.key || root.outputKey), output_sha256: hash(output.sha256 ?? root.outputSha256),
    candidates: (valid && Array.isArray(rejection.candidates) ? rejection.candidates : []).slice(0,4).map(v => {
      const c = record(v);
      return { duration: positive(c.duration), width: positive(c.width), height: positive(c.height), sha256: hash(c.sha256), full_decode_verified: c.fullDecodeVerified === true };
    }) };
}
export const collectionFailureLabels: Record<string, string> = {
  collector_download_failed: "产物下载失败", collector_download_timeout: "产物下载超时", collector_download_too_large: "产物超过下载大小限制",
  collector_url_rejected: "产物地址校验拒绝", collector_dns_rejected: "产物地址安全校验拒绝",
  collector_media_invalid: "产物解码或媒体校验失败（既有错误码未细分）", direct_finalization_failed: "供应商产物已确认，平台最终落库失败",
  collector_storage_failed: "产物存储失败", collector_storage_conflict: "产物存储冲突", collector_receipt_invalid: "存储收据验证失败",
  direct_outputs_invalid: "供应商产物列表无效", direct_outputs_ambiguous: "多个产物无法唯一选择",
  direct_output_selection_timeout: "产物选择超时", direct_output_geometry_unverified: "产物画幅无法确认",
  direct_output_normalizer_unavailable: "产物格式转换不可用", collection_unknown: "产物收取失败，未记录具体原因",
};
export function safeCollectionFailure(error: unknown): string {
  const code = record(error).code ?? (error instanceof Error ? error.message : null);
  return typeof code === "string" && Object.hasOwn(collectionFailureLabels, code) ? code : "collection_unknown";
}
export function adminDiagnosis(data: unknown, status: string) {
  const root = record(data), call = record(root.singleCall), b = record(root.directBinding ?? call.directBinding), rejection = record(root.directOutputRejection), failure = record(root.directAdminDiagnostic);
  const identity = adminTaskIdentity(data);
  const quality = Boolean(identity.provider_task_id) && rejection.taskId === identity.provider_task_id && time(rejection.observedAt) && ["no_matching_output", "ambiguous_outputs"].includes(String(rejection.reason));
  const diagnostic = Boolean(identity.provider_task_id && identity.attempt_id) && failure.taskId === identity.provider_task_id && failure.attemptId === identity.attempt_id && time(failure.observedAt) && failure.providerCompleted === true;
  const providerFailure = currentProviderFailure(b, call);
  const completed = Boolean(time(b.completedObservedAt) || quality || diagnostic);
  if (status === "completed") return { code: "platform_completed", label: "平台记录为已完成", provider_completed_observed: completed, provider_failed_observed: false, severity: "info" as const };
  const qualityLabel = String(rejection.reason) === "ambiguous_outputs" ? "多个候选无法唯一选择，平台已拒收" : "产物与约定不匹配，平台已拒收";
  const label = quality ? qualityLabel : diagnostic ? collectionFailureLabels[String(failure.code)] ?? collectionFailureLabels.collection_unknown : null;
  return { code: quality ? "output_contract_rejected" : diagnostic ? safeCollectionFailure({ code: failure.code }) : status === "failed" && providerFailure ? "provider_failed" : "needs_evidence",
    label: label ?? (status === "failed" && providerFailure ? providerFailureLabels[providerFailure.reason] : status === "failed"
      ? "平台已记录失败；供应商终态与细因未留存，请按原任务号核查；不会自动重投"
      : "证据不足，请按原任务号核查；不会自动重投"),
    provider_completed_observed: completed, provider_failed_observed: Boolean(status === "failed" && providerFailure && !quality && !diagnostic), severity: "warning" as const };
}
