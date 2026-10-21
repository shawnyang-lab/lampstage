import { AgentError, type ActorContext, type AgentStep, type LeaseToken, type RunStatus, type ToolContext, type ToolOutcome } from "./contracts";
import { buildFrozenModelRequest, buildModelRequest, parseModelReply, type ModelClient, type PersistentModelExecutor } from "./model-client";
import type { AgentRepository } from "./repository";
import { isTerminal } from "./state-machine";
import { ToolRegistry } from "./tools/registry";

export interface RunnerDependencies { repository: AgentRepository; model?: ModelClient; persistentModel?: PersistentModelExecutor; tools: ToolRegistry; now?: () => number }
export interface RunnerOptions {
  actor: ActorContext;
  runId: string;
  workerId: string;
  leaseMs?: number;
  maxModelCallsPerWake?: number;
  maxToolCallsPerWake?: number;
  maxRecoveriesPerWake?: number;
  signal?: AbortSignal;
}
export interface RunnerResult { status: RunStatus; reason?: string }
const unresolved = (step: AgentStep) => ["submitting", "pending", "unknown"].includes(step.status);
const resolved = (step: AgentStep) => step.status === "succeeded" || step.status === "failed";

function context(token: LeaseToken, step: AgentStep): ToolContext {
  return { actor: structuredClone(token.actor), runId: token.runId, stepKey: step.stepKey,
    inputDigest: step.inputDigest, attemptId: step.attemptId, fence: token.fence, jobId: step.jobId };
}

/** 一次有界唤醒；所有恢复数据先写 repository，再执行工具或进入下一模型回合。 */
export async function runAgent(deps: RunnerDependencies, options: RunnerOptions): Promise<RunnerResult> {
  if ((deps.model !== undefined ? 1 : 0) + (deps.persistentModel !== undefined ? 1 : 0) !== 1 ||
    (deps.model !== undefined && typeof deps.model?.complete !== "function") ||
    (deps.persistentModel !== undefined && typeof deps.persistentModel?.execute !== "function")) throw new AgentError("invalid_model_mode");
  const durable = deps.persistentModel;
  if (durable && (!Array.isArray(options.actor?.permissions) || !options.actor.permissions.includes("agent.model.execute"))) throw new AgentError("model_execution_forbidden");
  const signal = durable ? options.signal : undefined;
  const checkWork = () => { if (signal?.aborted) throw new AgentError("request_aborted"); };
  checkWork();
  const repo = deps.repository;
  const now = deps.now ?? Date.now;
  const modelLimit = options.maxModelCallsPerWake ?? 4;
  const toolLimit = options.maxToolCallsPerWake ?? 8;
  const recoveryLimit = options.maxRecoveriesPerWake ?? 8;
  if ([modelLimit, toolLimit, recoveryLimit].some(n => !Number.isSafeInteger(n) || n < 1 || n > 40)) throw new AgentError("invalid_wake_limit");
  const initial = await repo.load(options.actor, options.runId);
  checkWork();
  if (isTerminal(initial.run.status) || initial.run.status === "waiting_review") return { status: initial.run.status };
  const token = await repo.claimLease(options.actor, options.runId, options.workerId, options.leaseMs ?? 30000, signal);
  if (!token) return { status: (await repo.load(options.actor, options.runId)).run.status, reason: "not_claimed" };
  let modelCalls = 0, toolCalls = 0, recoveries = 0;
  const current = async (reason?: string): Promise<RunnerResult> => ({ status: (await repo.load(options.actor, options.runId)).run.status, ...(reason ? { reason } : {}) });

  const pause = async (status: "attention" | "waiting_approval", reason: string): Promise<RunnerResult> => {
    checkWork();
    const snapshot = await repo.load(options.actor, options.runId);
    if (snapshot.run.status === "cancel_requested") {
      await repo.finishCancellation(token);
    } else if (!isTerminal(snapshot.run.status) && snapshot.run.status !== status) await repo.setStatus(token, status, signal);
    return current(reason);
  };

  const persist = async (step: AgentStep, outcome: ToolOutcome): Promise<void> => {
    try { await repo.recordOutcome(token, step.stepKey, step.attemptId, outcome); }
    catch (error) {
      // 工具返回不安全/无效数据时保守记为未知；存储失败与 lease 丢失继续向上停止。
      if (!(error instanceof AgentError) || !["unsafe_private_data", "invalid_outcome", "usage_exceeds_reservation", "invalid_budget", "job_conflict", "invalid_submission_evidence", "business_settlement_pending"].includes(error.code)) throw error;
      console.warn("[agent] invalid_tool_outcome");
      await repo.recordOutcome(token, step.stepKey, step.attemptId, { kind: "unknown", ...(step.jobId ? { jobId: step.jobId } : {}) });
    }
  };

  const recover = async (step: AgentStep): Promise<boolean> => {
    checkWork();
    if (step.outcome?.kind === "pending" && step.outcome.nextCheckAt > now()) return false;
    if (recoveries >= recoveryLimit) return false;
    recoveries++;
    const tool = deps.tools.get(step.toolName);
    let outcome: ToolOutcome;
    try {
      outcome = tool.recover ? await tool.recover(context(token, step), structuredClone(step))
        : { kind: "unknown", ...(step.jobId ? { jobId: step.jobId } : {}) };
    } catch {
      console.warn("[agent] recovery_unavailable");
      outcome = { kind: "unknown", ...(step.jobId ? { jobId: step.jobId } : {}) };
    }
    checkWork();
    await persist(step, outcome);
    return true;
  };

  try {
    checkWork();
    // 除各类次数上限外再设总迭代上限，防止非预期 adapter 行为造成忙循环。
    for (let iteration = 0; iteration < 160; iteration++) {
      checkWork();
      const snapshot = await repo.load(options.actor, options.runId);
      checkWork();
      if (isTerminal(snapshot.run.status) || snapshot.run.status === "waiting_review") return current();
      if (snapshot.run.status === "cancel_requested") {
        for (const step of snapshot.steps.filter(unresolved)) await recover(step);
        await repo.finishCancellation(token);
        return current();
      }
      const outstanding = snapshot.steps.find(unresolved);
      if (outstanding) {
        if (!await recover(outstanding)) return current("waiting_recovery");
        const saved = await repo.load(options.actor, options.runId);
        if (saved.steps.some(unresolved)) return current("waiting_recovery");
        continue;
      }
      if (snapshot.run.status === "attention") return current("attention_required");
      if (snapshot.run.status === "waiting_approval" || snapshot.run.status === "waiting_job") {
        await repo.setStatus(token, "running", signal);
        continue;
      }
      const turn = snapshot.turns.at(-1);
      const call = turn?.status === "saved" ? turn.calls.find(c => !resolved(snapshot.steps.find(s => s.stepKey === c.stepKey)!)) : undefined;
      if (call) {
        if (toolCalls >= toolLimit) return current("wake_tool_limit");
        const step = snapshot.steps.find(s => s.stepKey === call.stepKey)!;
        let decision;
        try {
          deps.tools.validate(call, snapshot.run.plan);
          const quote = deps.tools.get(step.toolName).quote(structuredClone(step.input));
          checkWork();
          decision = await repo.beginSubmission(token, step.stepKey, quote.budget, quote.pricingVersion, signal);
        } catch (error) {
          if (!(error instanceof AgentError)) throw error;
          if (error.code === "lease_lost" || error.code === "request_aborted") throw error;
          const needsApproval = ["approval_required", "approval_changed", "approval_expired", "approval_revoked", "budget_exhausted", "tool_limit"].includes(error.code);
          return await pause(needsApproval ? "waiting_approval" : "attention", error.code);
        }
        if (decision.kind === "existing") continue;
        const submission = decision.step;
        await repo.assertDispatch(token, submission.stepKey, submission.attemptId, signal);
        checkWork();
        // 此处到 execute 之间不等待其他 IO；唯一意图已保存，接管者永不再次 execute。
        let outcome: ToolOutcome;
        try { outcome = await deps.tools.get(submission.toolName).execute(context(token, submission), structuredClone(submission.input)); }
        catch { console.warn("[agent] submission_outcome_unknown"); outcome = { kind: "unknown" }; }
        checkWork();
        toolCalls++;
        await persist(submission, outcome);
        const saved = await repo.load(options.actor, options.runId);
        if (saved.run.status !== "cancel_requested" && saved.steps.some(unresolved)) return current();
        continue;
      }
      if (modelCalls >= modelLimit) return current("wake_model_limit");
      let pending;
      try { pending = durable ? await repo.getOrBeginModelTurn(token, signal) : await repo.beginModelTurn(token); }
      catch (error) {
        if (error instanceof AgentError && ["model_limit", "plan_changed"].includes(error.code)) return await pause("attention", error.code);
        throw error;
      }
      modelCalls++;
      let reply;
      if (durable) {
        checkWork();
        const result = await durable.execute(token, pending.id,
          buildFrozenModelRequest(await repo.load(options.actor, options.runId), pending.id), { signal });
        checkWork();
        if (result.kind === "blocked") {
          if (result.reason === "lease_lost") return current("lease_lost");
          if (result.reason === "request_aborted") return current("request_aborted");
          return await pause("attention", result.reason);
        }
        try {
          reply = parseModelReply(result.reply);
          for (const intent of reply.toolCalls) deps.tools.validate(intent, snapshot.run.plan);
        } catch { return await pause("attention", "invalid_model_reply"); }
      } else {
        try {
          reply = parseModelReply(await deps.model!.complete(buildModelRequest(await repo.load(options.actor, options.runId), pending.id)));
          for (const intent of reply.toolCalls) deps.tools.validate(intent, snapshot.run.plan);
        } catch {
          console.warn("[agent] invalid_or_unavailable_model_reply");
          return await pause("attention", "invalid_model_reply");
        }
      }
      // 存储故障不得当作模型失败吞掉；没有完整持久回合就没有工具执行。
      checkWork();
      await repo.saveModelTurn(token, pending.id, reply, signal);
    }
    return await pause("attention", "wake_iteration_limit");
  } catch (error) {
    if (error instanceof AgentError && error.code === "request_aborted") return current("request_aborted");
    if (error instanceof AgentError && error.code === "lease_lost") return current("lease_lost");
    if (error instanceof AgentError && error.code === "run_not_running") {
      const snapshot = await repo.load(options.actor, options.runId);
      if (snapshot.run.status === "cancel_requested") { await repo.finishCancellation(token); return current(); }
    }
    // 核心持久化/授权异常必须 fail closed；不输出原始异常或工具 payload。
    console.warn("[agent] execution_stopped");
    throw error;
  } finally {
    await repo.releaseLease(token);
  }
}
