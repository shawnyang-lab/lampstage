import { isDeliveryPolicy } from "../../video-calls/delivery-policy";
import type { PrismaClient, VideoJob } from "@prisma/client";
import { prisma } from "../../db";
import { heartbeatLease, patchJob, releaseInterruptedJob } from "../repository";
import type { DirectRuntime } from "./contracts";
import { directIntent, directObservationTaskId } from "./contracts";
import { DirectCallStore } from "./store";
import { DirectOutputQualityError } from "./output-errors";
import { safeCollectionFailure } from "../admin-operations";
import { validRetryableFailure } from "./failure";
import { InsufficientCreditsError } from "../../credits";

/** 单次有限轮询；等待时释放 worker 租约，保留供应商名额与原 taskId。 */
export async function processDirectSingleCall(initial: VideoJob, owner: string,
  options: { signal?: AbortSignal; runtime?: DirectRuntime; db?: PrismaClient; readinessReasons?: readonly string[] } = {}): Promise<"safe" | "needs_review"> {
  const db = options.db ?? prisma;
  // 配置不可用时，显式直连任务不可落回旧后端。
  if (!options.runtime) {
    try {
      const reasons = (options.readinessReasons ?? []).filter(reason => /^[a-z0-9_]+$/.test(reason)).slice(0, 8);
      await patchJob(initial.id, owner, { expectedRevision: initial.revision, status: "attention", stage: `生成配置待核对：${reasons.join(",") || "unavailable"}`, error: "single_call_backend_unavailable" }, undefined, db);
      await releaseInterruptedJob(initial.id, owner, db);
      return "safe";
    } catch { return "needs_review"; }
  }
  const store = new DirectCallStore(initial, owner, db, options.runtime);
  let observedTaskId: string | undefined;
  let collectingCompletedOutputs = false;
  let finalizingCompletedOutput = false;
  let leaseLost = false, busy = false;
  const timer = setInterval(() => {
    if (busy) return;
    busy = true;
    void heartbeatLease(initial.id, owner, db).catch(() => { leaseLost = true; options.runtime?.cancel?.(); }).finally(() => { busy = false; });
  }, 20_000);
  const stopped = () => leaseLost || options.signal?.aborted;
  try {
    if (stopped()) throw new Error("direct_interrupted");
    if (initial.phase === "reconcile" && !directObservationTaskId(initial.data, initial.id)) {
      await store.attention(Boolean(store.binding)); return "safe";
    }
    const reservation = await store.reserve();
    if (!reservation.acquired) { await store.defer(reservation.reason); return "safe"; }
    if (store.binding.taskId && (!directObservationTaskId(store.job.data, store.job.id) ||
      !(options.runtime.recoveryConfigured ? options.runtime.recoveryConfigured(store.binding) : options.runtime.credentialConfigured(store.binding.credentialRef)))) {
      await store.attention(false); return "safe";
    }
    const backend = options.runtime.backend(store.binding, { claim: async (intent, input) => {
      if (stopped()) return "not_authorized";
      return store.claim(intent, input);
    } });
    if (backend.backendId !== store.binding.backendId ||
      (!store.binding.taskId && !backend.capabilities.submit) || !backend.capabilities.status || !backend.capabilities.results) throw new Error("direct_backend_mismatch");
    if (!store.binding.taskId) {
      if (store.job.phase !== "render" || store.binding.intentAt || store.binding.state !== "bound") { await store.attention(true); return "safe"; }
      const prepared = await options.runtime.prepare(store.call, store.binding);
      if (stopped()) throw new Error("direct_interrupted");
      await store.prepared(prepared);
      const result = await backend.submit({ intent: directIntent(store.binding, store.job), values: prepared.values });
      if (result.kind !== "definite_not_submitted") observedTaskId = result.taskId;
      if (result.kind === "submission_unknown") {
        // 即便附带 taskId，unknown 也不能伪装成 accepted；人工核对后才恢复。
        await store.attention(true, result.taskId); return "safe";
      }
      if (result.kind === "definite_not_submitted") { await store.finish(); return "safe"; }
      await store.accepted(result.taskId);
    }
    if (stopped()) throw new Error("direct_interrupted");
    // 收取器已落盘但最后事务失败时，优先恢复原收据，不重复下载或覆盖。
    const completionRecorded = typeof store.binding.completedObservedAt === "string" && Number.isFinite(Date.parse(store.binding.completedObservedAt)) &&
      Date.parse(store.binding.completedObservedAt) >= Date.parse(store.binding.intentAt!);
    const recovered = store.binding.state === "accepted" || completionRecorded ? await options.runtime.collector.recover(store.identity()) : null;
    if (recovered) { await store.finish(recovered); return "safe"; }
    const reference = { backendId: store.binding.backendId, taskId: store.binding.taskId! };
    const status = await backend.status(reference);
    if ((store.binding.state === "unknown" || store.data.directRecovery) && ["queued", "running", "completed", "failed"].includes(status.kind)) {
      await store.confirmObservedTask(reference.taskId);
    }
    if (status.kind === "read_error" && (store.binding.state === "unknown" || store.data.directRecovery)) {
      await store.attention(true); return "safe";
    }
    if (status.kind === "failed") {
      if (store.binding.completedObservedAt !== undefined) await store.attention(true);
      else if (!await store.retryFailed(status.failure)) await store.finish(undefined,
        validRetryableFailure(status.failure, reference.taskId) ? status.failure : { taskId: reference.taskId, reason: "provider_task_failed" });
      return "safe";
    }
    if (status.kind === "queued" || status.kind === "running" || (status.kind === "read_error" && status.retryable)) {
      await store.defer("waiting_result"); return "safe";
    }
    if (status.kind !== "completed") { await store.attention(true); return "safe"; }
    if (isDeliveryPolicy(store.call.input.delivery_policy)) await store.observedCompleted(reference.taskId);
    const results = await backend.results(reference);
    if (results.kind === "read_error" && store.data.directRecovery) { await store.attention(true); return "safe"; }
    if (results.kind === "failed") {
      if (store.binding.completedObservedAt !== undefined) await store.attention(true);
      else if (!await store.retryFailed(results.failure)) await store.finish(undefined,
        validRetryableFailure(results.failure, reference.taskId) ? results.failure : { taskId: reference.taskId, reason: "provider_task_failed" });
      return "safe";
    }
    if (results.kind === "queued" || results.kind === "running" || (results.kind === "read_error" && results.retryable)) {
      await store.defer("waiting_result"); return "safe";
    }
    if (results.kind !== "completed" || (!options.runtime.collectOutputs && (results.outputs.length !== 1 || results.outputs[0].mediaType !== "video"))) {
      await store.attention(true); return "safe";
    }
    collectingCompletedOutputs = true;
    const receipt = await (options.runtime.collectOutputs ? options.runtime.collectOutputs(store.identity(), results.outputs)
      : options.runtime.collector.collect(store.identity(), results.outputs[0].downloadUrl));
    finalizingCompletedOutput = true;
    await store.finish(receipt);
    finalizingCompletedOutput = false;
    collectingCompletedOutputs = false;
    return "safe";
  } catch (error) {
    if (error instanceof InsufficientCreditsError) {
      try { await store.finish(); return "safe"; }
      catch { return "needs_review"; }
    }
    // 只处理本轮已确认供应商completed、收取器完整解码后的质量结论。
    // 下载/恢复/提交异常和租约丢失不能据此释放供应商名额。
    if (collectingCompletedOutputs && !finalizingCompletedOutput && !stopped() && error instanceof DirectOutputQualityError) {
      try { await store.rejectOutputs(error); return "safe"; }
      catch { /* 结算或CAS失败仍走保守隔离，事务内的退款/释放会一起回滚。 */ }
    }
    console.warn("Direct video call requires reconciliation", { jobId: initial.id });
    // 只有隔离事务确实成功才能让循环领取其他账号；CAS/租约失败必须停工。
    try { await store.attention(Boolean(store.binding), observedTaskId, (collectingCompletedOutputs || finalizingCompletedOutput) && !stopped()
      ? { code: finalizingCompletedOutput ? "direct_finalization_failed" : safeCollectionFailure(error), taskId: store.binding.taskId!, attemptId: store.binding.attemptId } : undefined); return leaseLost ? "needs_review" : "safe"; }
    catch { return "needs_review"; }
  } finally { clearInterval(timer); options.runtime.cancel?.(); }
}
