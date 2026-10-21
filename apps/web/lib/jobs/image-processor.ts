import { ImageJobError, type ImageActor, type ImageClaim, type ImageJob, type ImageObservation,
  type ImageProviderPort, type ImageProviderRequest, type ImageRepositoryPort } from "./image-contracts";
import { createImageWorkScope, type ImageWorkScope } from "./image-work-scope";
import { startImageHeartbeat, type ImageHeartbeatOptions } from "./image-heartbeat";

const unresolved = (job: ImageJob) => job.slots.some(s => ["submitting", "pending", "unknown"].includes(s.status));
const leaseLost = (error: unknown) => error instanceof ImageJobError && error.code === "image_lease_lost";
const requestFor = (job: ImageJob, index: number, signal?: AbortSignal): ImageProviderRequest => ({ userId: job.userId, runId: job.runId,
  stepKey: job.stepKey, jobId: job.id, attemptId: job.slots[index].attemptId, inputDigest: job.inputDigest,
  outputIndex: index, input: structuredClone(job.input), ...(signal ? { signal } : {}) });
export interface ImageProcessingOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  heartbeat?: ImageHeartbeatOptions;
  maxSubmissions?: number;
  maxRecoveries?: number;
}
export interface ImageProcessResult { job?: ImageJob; submissions: number; recoveries: number; reason?: string }
type Work = { claim: ImageClaim; job: ImageJob; scope: ImageWorkScope; signal?: AbortSignal;
  write<T>(operation: () => Promise<T>): Promise<T>;
  submissions: number; recoveries: number; maxSubmissions: number; maxRecoveries: number; bounded: boolean };

/** 仅执行已有 job；run 在同一图片租约内先恢复、取消收敛，再检查 queued。 */
export function createImageProcessor(repository: ImageRepositoryPort, provider: ImageProviderPort) {
  async function accept(work: Work, index: number, observation: ImageObservation) {
    try { work.job = await work.write(() => repository.observe(work.claim.lease, index, observation, work.scope.signal)); }
    catch (error) {
      if (work.scope.stopped || !(error instanceof ImageJobError) || leaseLost(error)) throw error;
      console.warn("image_provider_observation_invalid");
      work.job = await work.write(() => repository.observe(work.claim.lease, index, { kind: "unknown", code: "invalid_observation" }, work.scope.signal));
    }
  }
  async function attention(work: Work, code: string) {
    work.job = await work.write(() => repository.attention(work.claim.lease, code, work.scope.signal));
  }
  async function execute(work: Work) {
    if (work.job.status === "attention" || unresolved(work.job)) return;
    for (const slot of work.job.slots) {
      work.scope.check();
      if (slot.status !== "queued") continue;
      if (work.submissions >= work.maxSubmissions) return;
      work.submissions++;
      let gateAttempted = false, gateGranted = false, gateDenied = false;
      let observation: ImageObservation;
      try {
        observation = await work.scope.wait(() => provider.submit(requestFor(work.job, slot.index, work.signal), async () => {
          work.scope.check();
          if (gateAttempted) { gateDenied = true; throw new ImageJobError("image_submission_already_recorded"); }
          gateAttempted = true;
          try {
            await work.write(() => repository.beginSubmission(work.claim.lease, slot.index, work.scope.signal));
            work.scope.check(); gateGranted = true;
          } catch (error) { gateDenied = true; throw error; }
        }));
      } catch (error) {
        if (work.scope.stopped) throw error;
        console.warn("image_provider_submit_interrupted");
        if (gateDenied) { await attention(work, "submission_gate_denied"); return; }
        if (!gateAttempted) {
          if (work.bounded) { await attention(work, "image_preflight_attention"); return; }
          work.job = await work.write(() => repository.failBeforeSubmission(work.claim.lease, slot.index, work.scope.signal)); continue;
        }
        observation = { kind: "unknown", code: "submit_interrupted" };
      }
      if (!gateAttempted && observation?.kind === "not_submitted") {
        if (work.bounded) { await attention(work, "image_preflight_attention"); return; }
        work.job = await work.write(() => repository.failBeforeSubmission(work.claim.lease, slot.index, work.scope.signal)); continue;
      }
      if (!gateGranted || gateDenied) { await attention(work, "submission_gate_not_confirmed"); return; }
      await accept(work, slot.index, observation);
      if (unresolved(work.job)) return;
    }
  }
  async function reconcile(work: Work) {
    for (const slot of work.job.slots) {
      work.scope.check();
      if (slot.status !== "pending" && slot.status !== "unknown") continue;
      if (work.recoveries >= work.maxRecoveries) return;
      work.recoveries++;
      if (provider.recoverArtifact) {
        let local: Extract<ImageObservation, { kind: "succeeded" | "unknown" }>;
        try { local = await work.scope.wait(() => provider.recoverArtifact!(requestFor(work.job, slot.index, work.signal))); }
        catch (error) {
          if (work.scope.stopped) throw error;
          console.warn("image_artifact_recovery_interrupted");
          local = { kind: "unknown", code: "artifact_recovery_interrupted" };
        }
        if (local.kind === "succeeded" || !provider.query) { await accept(work, slot.index, local); continue; }
      }
      if (!provider.query) { await attention(work, "provider_query_unavailable"); return; }
      let observation: ImageObservation;
      try { observation = await work.scope.wait(() => provider.query!({ ...requestFor(work.job, slot.index, work.signal), taskId: slot.providerTaskId })); }
      catch (error) {
        if (work.scope.stopped) throw error;
        console.warn("image_provider_query_interrupted");
        observation = { kind: "unknown", code: "query_interrupted" };
      }
      await accept(work, slot.index, observation);
    }
  }
  async function process(mode: "execute" | "reconcile" | "run", actor: ImageActor, jobId: string, workerId: string,
    leaseMs: number, options?: ImageProcessingOptions): Promise<ImageProcessResult> {
    const maxSubmissions = options?.maxSubmissions ?? 4, maxRecoveries = options?.maxRecoveries ?? 4;
    if ([maxSubmissions, maxRecoveries].some(n => !Number.isSafeInteger(n) || n < 1 || n > 4)) throw new ImageJobError("bad_image_processing_limit");
    const scope = createImageWorkScope(options?.timeoutMs, options?.signal);
    const inFlight = new Set<Promise<unknown>>();
    const write = <T>(operation: () => Promise<T>): Promise<T> => scope.wait(() => {
      const pending = operation(); inFlight.add(pending);
      void pending.then(() => inFlight.delete(pending), () => inFlight.delete(pending));
      return pending;
    });
    let claim: ImageClaim | null = null, work: Work | undefined, heartbeat: ReturnType<typeof startImageHeartbeat> | undefined;
    try {
      claim = await write(() => repository.claim(actor, jobId, workerId, leaseMs, scope.signal));
      if (!claim) return { job: await scope.wait(() => repository.get(actor, jobId)), submissions: 0, recoveries: 0, reason: "not_claimed" };
      work = { claim, job: claim.job, scope, write, signal: options ? scope.signal : undefined,
        submissions: 0, recoveries: 0, maxSubmissions, maxRecoveries, bounded: mode === "run" };
      heartbeat = startImageHeartbeat(repository, claim.lease, leaseMs, scope, options?.heartbeat);
      if (mode === "run") work.job = await write(() => repository.cancelQueued(claim!.lease, scope.signal));
      if (mode !== "execute") await reconcile(work);
      if (mode === "run") work.job = await write(() => repository.cancelQueued(claim!.lease, scope.signal));
      if (mode !== "reconcile") await execute(work);
      if (mode === "run") work.job = await write(() => repository.cancelQueued(claim!.lease, scope.signal));
      return { job: work.job, submissions: work.submissions, recoveries: work.recoveries };
    } catch (error) {
      if (scope.stopped || leaseLost(error)) {
        scope.stop(leaseLost(error) ? "image_lease_lost" : scope.reason!);
        return { submissions: work?.submissions ?? 0, recoveries: work?.recoveries ?? 0, reason: scope.reason };
      }
      throw error;
    } finally {
      await heartbeat?.close();
      // 停止后不再写终态/释放；原意图与过期租约留给下一次接管。
      if (claim && !scope.stopped) {
        try { await write(() => repository.release(claim!.lease, scope.signal)); }
        catch (error) { if (!scope.stopped && !leaseLost(error)) throw error; }
      }
      // 已启动图片写事务有自身时限；必须等其提交/回滚后才允许调用方销毁数据库。
      await Promise.allSettled([...inFlight]);
      scope.dispose();
      // 在途续租可能在清理等待期间失败，停止原因必须覆盖此前暂存的业务结果。
      if (scope.stopped) return { submissions: work?.submissions ?? 0, recoveries: work?.recoveries ?? 0, reason: scope.reason };
    }
  }
  return {
    async execute(actor: ImageActor, jobId: string, workerId: string, leaseMs = 60_000, options?: ImageProcessingOptions) {
      const result = await process("execute", actor, jobId, workerId, leaseMs, options);
      if (!options && result.reason === "image_lease_lost") return repository.get(actor, jobId);
      if (!result.job) throw new ImageJobError(result.reason ?? "image_execution_stopped");
      return result.job;
    },
    async reconcile(actor: ImageActor, jobId: string, workerId: string, leaseMs = 60_000, options?: ImageProcessingOptions) {
      const result = await process("reconcile", actor, jobId, workerId, leaseMs, options);
      if (!options && result.reason === "image_lease_lost") return repository.get(actor, jobId);
      if (!result.job) throw new ImageJobError(result.reason ?? "image_execution_stopped");
      return result.job;
    },
    run: (actor: ImageActor, jobId: string, workerId: string, leaseMs = 60_000, options?: ImageProcessingOptions) =>
      process("run", actor, jobId, workerId, leaseMs, options),
  };
}
