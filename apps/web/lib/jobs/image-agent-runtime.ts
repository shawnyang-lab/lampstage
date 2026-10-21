import type { ActorContext, RunStatus, ToolDefinition } from "../agent/contracts";
import { isModelPersistenceFailure, type ModelClient, type PersistentModelExecutor } from "../agent/model-client";
import type { AgentRepository } from "../agent/repository";
import { runAgent } from "../agent/runner";
import { ToolRegistry } from "../agent/tools/registry";
import { ImageJobError, type ImageProviderPort, type ImageRepositoryPort } from "./image-contracts";
import { createImageProcessor } from "./image-processor";
import { createImageWorkScope } from "./image-work-scope";
import type { ImageHeartbeatOptions } from "./image-heartbeat";

export interface ImageAgentDependencies {
  core: AgentRepository;
  images: ImageRepositoryPort;
  model?: ModelClient;
  persistentModel?: PersistentModelExecutor;
  tool: ToolDefinition;
  provider: ImageProviderPort;
}
export interface ImageAgentWakeOptions {
  actor: ActorContext;
  runId: string;
  workerId: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  coreLeaseMs?: number;
  imageLeaseMs?: number;
  heartbeat?: ImageHeartbeatOptions;
  maxModelCallsPerWake?: number;
  maxOutputsPerWake?: number;
  maxRecoveriesPerWake?: number;
}
export interface ImageAgentWakeResult { status: RunStatus | "stopped"; reason?: string; jobsProcessed: number }

/** 显式 owner/run 的一次唤醒：两次有界 core，中间至多处理一个持久图片 job。 */
export async function wakeImageAgent(deps: ImageAgentDependencies, options: ImageAgentWakeOptions): Promise<ImageAgentWakeResult> {
  if ((deps.model !== undefined ? 1 : 0) + (deps.persistentModel !== undefined ? 1 : 0) !== 1 ||
    (deps.model !== undefined && typeof deps.model?.complete !== "function") ||
    (deps.persistentModel !== undefined && typeof deps.persistentModel?.execute !== "function")) throw new ImageJobError("bad_image_model_mode");
  if (deps.persistentModel && !options.actor.permissions.includes("agent.model.execute")) throw new ImageJobError("model_execution_forbidden");
  const timeout = options.timeoutMs ?? 300_000, imageLease = options.imageLeaseMs ?? 60_000;
  const coreLease = options.coreLeaseMs ?? 30_000, modelLimit = options.maxModelCallsPerWake ?? 2;
  const outputLimit = options.maxOutputsPerWake ?? 4, recoveryLimit = options.maxRecoveriesPerWake ?? 4;
  if (deps.tool.name !== "image.generate" || deps.tool.requiresApproval !== true || typeof deps.tool.recover !== "function" ||
      !options.actor.permissions.includes("image.generate") || !/^[A-Za-z0-9_.:-]{1,120}$/.test(options.workerId) ||
      !Number.isSafeInteger(modelLimit) || modelLimit < 1 || modelLimit > 40 ||
      [outputLimit, recoveryLimit].some(n => !Number.isSafeInteger(n) || n < 1 || n > 4) ||
      [imageLease, coreLease].some(n => !Number.isSafeInteger(n) || n < 3 || n > 3_600_000)) throw new ImageJobError("bad_image_wake_options");
  const scope = createImageWorkScope(timeout, options.signal);
  let modelCalls = 0, jobsProcessed = 0;
  const durable = deps.persistentModel;
  // 持久模式等待实际操作结束；不能用scope.wait的提前race丢失claim结果或receipt清理。
  const perform = async <T>(operation: () => Promise<T>): Promise<T> => {
    if (!durable) return scope.wait(operation);
    scope.check();
    const value = await operation();
    scope.check();
    return value;
  };
  // 外层 race 不足以停止迟到模型；每个 core 操作与结果都经过单调停止检查。
  const core = durable ? deps.core : new Proxy(deps.core, { get(target, property) {
    const value: unknown = Reflect.get(target, property, target);
    if (typeof value !== "function") return value;
    if (property === "releaseLease") return value.bind(target);
    return (...args: unknown[]) => scope.wait(() => Reflect.apply(value, target, args));
  } }) as AgentRepository;
  const model: ModelClient | undefined = durable ? undefined : { complete: request => scope.wait(async () => {
    if (modelCalls >= modelLimit) { scope.stop("image_wake_model_limit"); scope.check(); }
    modelCalls++;
    return scope.wait(() => deps.model!.complete(request));
  }) };
  const persistentModel: PersistentModelExecutor | undefined = durable ? { execute: async (token, turnId, request) => {
    scope.check();
    if (modelCalls >= modelLimit) { scope.stop("image_wake_model_limit"); scope.check(); }
    modelCalls++;
    return durable.execute(token, turnId, request, { signal: scope.signal });
  } } : undefined;
  const tool: ToolDefinition = { ...deps.tool,
    execute: (context, input) => perform(() => deps.tool.execute(context, input)),
    ...(deps.tool.recover ? { recover: (context, step) => perform(() => deps.tool.recover!(context, step)) } : {}) };
  const tools = new ToolRegistry([tool]);
  const corePass = () => perform(() => runAgent({ repository: core, ...(persistentModel ? { persistentModel } : { model: model! }), tools }, {
    actor: options.actor, runId: options.runId, workerId: `${options.workerId}:core`, leaseMs: coreLease,
    maxModelCallsPerWake: modelLimit, maxToolCallsPerWake: 1, maxRecoveriesPerWake: recoveryLimit,
    signal: scope.signal,
  }));
  try {
    await corePass();
    const snapshot = await perform(() => core.load(options.actor, options.runId));
    const step = snapshot.steps.find(s => s.toolName === "image.generate" && s.businessManaged && s.jobId &&
      ["submitting", "pending", "unknown"].includes(s.status));
    if (!step) return { status: snapshot.run.status, jobsProcessed };
    // 仅读 Tool 先证明已保存映射；没有创建/付费能力。
    await perform(() => deps.tool.recover!({ actor: options.actor, runId: options.runId, stepKey: step.stepKey,
      inputDigest: step.inputDigest, attemptId: step.attemptId, fence: snapshot.run.fence, jobId: step.jobId }, step));
    jobsProcessed++;
    const result = await createImageProcessor(deps.images, deps.provider).run(options.actor, step.jobId!, `${options.workerId}:image`, imageLease, {
      signal: scope.signal, timeoutMs: timeout, maxSubmissions: outputLimit, maxRecoveries: recoveryLimit,
      heartbeat: options.heartbeat ?? { intervalMs: Math.max(1, Math.floor(imageLease / 3)) },
    });
    if (result.reason && result.reason !== "not_claimed") { scope.stop(result.reason); scope.check(); }
    scope.check();
    const final = await corePass();
    return { ...final, jobsProcessed };
  } catch (error) {
    if (durable && isModelPersistenceFailure(error)) throw error;
    if (scope.stopped) return { status: "stopped", reason: scope.reason, jobsProcessed };
    // 不传播供应商/模型/存储原文；可信持久化失败由下一次显式 wake 恢复。
    console.warn("image_agent_wake_stopped");
    if (error instanceof ImageJobError) throw error;
    throw new ImageJobError("image_agent_wake_failed");
  } finally { scope.dispose(); }
}
