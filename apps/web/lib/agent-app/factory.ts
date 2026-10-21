import type { PrismaClient } from "@prisma/client";
import { AgentError, type ActorContext } from "../agent/contracts";
import { isModelPersistenceFailure, type ModelClient, type PersistentModelExecutor } from "../agent/model-client";
import { PrismaAgentRepository } from "../agent/prisma-repository";
import { createSessionCompiler, type OfflineSessionPlanner, type SessionCompilerPolicy } from "../agent-session/compiler";
import { createPrismaSessionAssetResolver } from "../agent-session/assets";
import { createAgentSessionService, type WakeHint } from "../agent-session/service";
import { createAgentSessionHandlers, type SessionHttpDependencies } from "../agent-session/http";
import { createPrismaAgentReadRepository } from "../agent-session/read/repository";
import { createAgentReadService } from "../agent-session/read/service";
import { createAgentReadHandlers } from "../agent-session/read/http";
import { createImageAgentBinding } from "../jobs/image-agent-tool";
import { wakeImageAgent, type ImageAgentWakeOptions } from "../jobs/image-agent-runtime";
import { PrismaImageRepository } from "../jobs/image-prisma-repository";
import { createPrismaImageReferenceLoader } from "../jobs/image-prisma-references";
import { createPrismaImageArtifactStore } from "../jobs/image-prisma-artifacts";
import { createImageProviderAdapter } from "../jobs/image-provider-adapter";
import type { ImageLocalPricing } from "../jobs/image-business-preparer";
import type { ImageProviderRegistration, ImageUsageRecorderPort } from "../jobs/image-provider-adapter-contracts";
import { generatedImageLocation, type ImmutableImageStore, type ImageStorageConfig } from "../jobs/image-storage-port";
import { getImageModel, isImageModelId } from "../image-models";
import { createImageWorkScope } from "../jobs/image-work-scope";
import { createInFlightTracker } from "./in-flight";

export class AgentAppError extends Error {
  constructor(readonly code: "invalid_agent_app_config" | "agent_app_unavailable") { super(code); }
}
export interface AgentAppExecutionPolicy {
  workerId: string;
  timeoutMs: number;
  coreLeaseMs: number;
  imageLeaseMs: number;
  heartbeat: { intervalMs: number; timeoutMs: number };
  maxModelCallsPerWake: number;
  maxOutputsPerWake: number;
  maxRecoveriesPerWake: number;
  providerRequestTimeoutMs: number;
  mediaTimeoutMs: number;
}
export interface AgentAppDependencies {
  client: PrismaClient;
  store: ImmutableImageStore;
  storage: ImageStorageConfig;
  pricing: ImageLocalPricing;
  planner: OfflineSessionPlanner;
  compilerPolicy: SessionCompilerPolicy;
  model?: ModelClient;
  persistentModel?: PersistentModelExecutor;
  providers: readonly ImageProviderRegistration[];
  usage?: ImageUsageRecorderPort;
  authenticate: SessionHttpDependencies["authenticate"];
  permissions: SessionHttpDependencies["permissions"];
  wakeHint: WakeHint;
  execution: AgentAppExecutionPolicy;
}
const within = (value: number, low: number, high: number) => Number.isSafeInteger(value) && value >= low && value <= high;
function validate(deps: AgentAppDependencies): void {
  const p = deps.execution, c = deps.compilerPolicy;
  if (!deps.client || typeof deps.client.$transaction !== "function" ||
      typeof deps.store?.read !== "function" || typeof deps.store?.putIfAbsent !== "function" ||
      typeof deps.pricing?.quote !== "function" || deps.planner?.mode !== "offline" || typeof deps.planner.propose !== "function" ||
      (deps.model !== undefined ? 1 : 0) + (deps.persistentModel !== undefined ? 1 : 0) !== 1 ||
      (deps.model !== undefined && typeof deps.model?.complete !== "function") ||
      (deps.persistentModel !== undefined && typeof deps.persistentModel?.execute !== "function") ||
      typeof deps.authenticate !== "function" || typeof deps.permissions !== "function" ||
      typeof deps.wakeHint?.enqueue !== "function" || (deps.usage !== undefined && typeof deps.usage.record !== "function") ||
      !deps.storage || Object.keys(deps.storage).some(key => key !== "publicBase") ||
      (deps.storage.publicBase !== undefined && typeof deps.storage.publicBase !== "string") ||
      !c || !/^[A-Za-z0-9_.:-]{1,128}$/.test(c.compilerVersion) || !isImageModelId(c.imageModel) ||
      !["brand_site", "domestic_ecommerce"].includes(c.platformStyle) || !within(c.maxModelCalls, 1, 10) ||
      !p || !/^[A-Za-z0-9_.:-]{1,114}$/.test(p.workerId) || !within(p.timeoutMs, 1, 600000) ||
      !within(p.coreLeaseMs, 3, 3600000) || !within(p.imageLeaseMs, 3, 3600000) ||
      !within(p.maxModelCallsPerWake, 1, 40) || !within(p.maxOutputsPerWake, 1, 4) || !within(p.maxRecoveriesPerWake, 1, 4) ||
      !within(p.providerRequestTimeoutMs, 1, 300000) || !within(p.mediaTimeoutMs, 1, 30000) ||
      !p.heartbeat || !within(p.heartbeat.intervalMs, 1, 3600000) || !within(p.heartbeat.timeoutMs, 1, 600000) ||
      p.heartbeat.intervalMs + p.heartbeat.timeoutMs >= p.imageLeaseMs || !Array.isArray(deps.providers) || !deps.providers.length)
    throw new AgentAppError("invalid_agent_app_config");
  generatedImageLocation(`generated/agent-images/image-${"0".repeat(64)}.png`, deps.storage);
  const seen = new Set<string>();
  for (const provider of deps.providers) {
    if (!provider || !isImageModelId(provider.imageModel) || provider.providerModel !== getImageModel(provider.imageModel).apiModel ||
        typeof provider.create !== "function" || seen.has(provider.imageModel)) throw new AgentAppError("invalid_agent_app_config");
    seen.add(provider.imageModel);
  }
  if (!seen.has(c.imageModel)) throw new AgentAppError("invalid_agent_app_config");
}

/** 纯注入装配；外部 client/store 的连接和销毁始终由宿主负责。 */
export function createAgentApp(deps: AgentAppDependencies) {
  try { validate(deps); } catch { throw new AgentAppError("invalid_agent_app_config"); }
  const work = createInFlightTracker();
  // 配置只复制一次供各层共享；本地定价对象本身保留同一实例。
  const storage = Object.freeze({ ...deps.storage }), policy = Object.freeze({ ...deps.compilerPolicy });
  const execution = Object.freeze({ ...deps.execution, heartbeat: Object.freeze({ ...deps.execution.heartbeat }) });
  const providers = deps.providers.map(provider => Object.freeze({ ...provider }));
  const tracked = <T extends object>(target: T): T => new Proxy(target, { get(value, key) {
    const method: unknown = Reflect.get(value, key, value);
    return typeof method === "function" ? (...args: unknown[]) => work.track(() => Reflect.apply(method, value, args)) : method;
  } });
  const store: ImmutableImageStore = tracked(deps.store);
  const binding = createImageAgentBinding({ pricing: deps.pricing, storage });
  const core = tracked(new PrismaAgentRepository(deps.client, { preparers: { "image.generate": binding.preparer } }));
  const images = tracked(new PrismaImageRepository(deps.client, { pricing: deps.pricing, storage }));
  const provider = tracked(createImageProviderAdapter({ jobs: images, providers,
    references: createPrismaImageReferenceLoader(deps.client, store, storage), artifacts: createPrismaImageArtifactStore(deps.client, store),
    ...(deps.usage ? { usage: deps.usage } : {}), requestTimeoutMs: execution.providerRequestTimeoutMs }));
  const model = deps.model === undefined ? undefined : tracked(deps.model);
  // executor可能冻结；对其不可配置方法返回另一函数会违反Proxy invariant。
  const executePersistent = deps.persistentModel?.execute.bind(deps.persistentModel);
  const persistentModel: PersistentModelExecutor | undefined = executePersistent ? {
    execute: (...args) => work.track(() => executePersistent(...args)),
  } : undefined;
  const tool = binding.createTool({ core, images });
  const compiler = createSessionCompiler({ assets: tracked(createPrismaSessionAssetResolver(deps.client, storage)),
    planner: tracked(deps.planner), pricing: deps.pricing, policy });
  const session = createAgentSessionService({ repository: core, compiler, wake: tracked(deps.wakeHint) });
  const reading = createAgentReadService({ repository: tracked(createPrismaAgentReadRepository(deps.client, storage)),
    store, timeoutMs: execution.mediaTimeoutMs });
  const authenticate: SessionHttpDependencies["authenticate"] = request => work.track(() => deps.authenticate(request));
  const permissions: SessionHttpDependencies["permissions"] = user => work.track(async () => deps.permissions(user));
  const sessionHandlers = tracked(createAgentSessionHandlers({ authenticate, permissions, service: session }));
  const readHandlers = tracked(createAgentReadHandlers({ authenticate, service: reading, timeoutMs: execution.mediaTimeoutMs }));
  return {
    sessionHandlers,
    readHandlers,
    wakeOwnedRun(actor: ActorContext, runId: string, options: { signal?: AbortSignal } = {}) {
      return work.track(async () => {
        if (!actor || actor.source !== "session" || typeof actor.userId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(actor.userId) ||
            !Array.isArray(actor.permissions) || !actor.permissions.includes("image.generate")) throw new AgentError("human_approval_required");
        if (typeof runId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(runId)) throw new AgentError("invalid_path");
        if (options.signal?.aborted) throw new AgentError("request_aborted");
        const scope = createImageWorkScope(execution.timeoutMs, options.signal);
        try {
          const granted = await scope.wait(() => permissions({ id: actor.userId }) as Promise<readonly string[]>);
          if (!Array.isArray(granted) || granted.some(p => typeof p !== "string") || !granted.includes("image.generate"))
            throw new AgentError("tool_forbidden");
          if (persistentModel && !granted.includes("agent.model.execute")) throw new AgentError("model_execution_forbidden");
          const verified: ActorContext = { userId: actor.userId, source: "session", permissions: [...granted] };
          await scope.wait(() => core.load(verified, runId));
          scope.check();
          const wake: ImageAgentWakeOptions = { actor: verified, runId, workerId: execution.workerId, timeoutMs: execution.timeoutMs,
            coreLeaseMs: execution.coreLeaseMs, imageLeaseMs: execution.imageLeaseMs, heartbeat: execution.heartbeat,
            maxModelCallsPerWake: execution.maxModelCallsPerWake, maxOutputsPerWake: execution.maxOutputsPerWake,
            maxRecoveriesPerWake: execution.maxRecoveriesPerWake, signal: scope.signal };
          return await work.track(() => wakeImageAgent({ core, images, ...(persistentModel ? { persistentModel } : { model: model! }), tool, provider }, wake));
        } catch (error) {
          if (persistentModel && isModelPersistenceFailure(error)) throw error;
          if (scope.stopped) return { status: "stopped" as const, reason: scope.reason, jobsProcessed: 0 };
          if (error instanceof AgentError && ["not_found", "tool_forbidden", "model_execution_forbidden", "request_aborted", "human_approval_required"].includes(error.code)) throw error;
          console.warn("agent_app_wake_unavailable"); throw new AgentAppError("agent_app_unavailable");
        } finally { scope.dispose(); }
      });
    },
    // 此方法不停止外部资源；宿主先 abort 自身请求/wake，再等待真实迟到操作后清库。
    waitForIdle: work.waitForIdle,
  };
}
export type AgentApp = ReturnType<typeof createAgentApp>;
