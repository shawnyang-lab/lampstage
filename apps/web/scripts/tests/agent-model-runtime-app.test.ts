import assert from "node:assert/strict";
import test from "node:test";
import type { PrismaClient } from "@prisma/client";
import { createAgentApp, type AgentAppDependencies } from "../../lib/agent-app/factory";
import type { PersistentModelExecutor } from "../../lib/agent/model-client";
import { AgentError } from "../../lib/agent/contracts";
import { MemoryAgentRepository } from "../../lib/agent/memory-repository";
import { wakeImageAgent } from "../../lib/jobs/image-agent-runtime";
import type { ImageRepositoryPort } from "../../lib/jobs/image-contracts";

function fixture() {
  let io = 0, permissionCalls = 0;
  const persistentModel: PersistentModelExecutor = { execute: async () => { io++; throw Error("unexpected_model"); } };
  const deps: AgentAppDependencies = {
    client: { $transaction: async () => { io++; throw Error("unexpected_db"); } } as unknown as PrismaClient,
    store: { read: async () => { io++; throw Error("unexpected_store"); }, putIfAbsent: async () => { io++; throw Error("unexpected_store"); } } as AgentAppDependencies["store"],
    storage: {}, pricing: { quote: () => { io++; throw Error("unexpected_pricing"); } },
    planner: { mode: "offline", propose: async () => { io++; throw Error("unexpected_planner"); } },
    compilerPolicy: { compilerVersion: "runtime-v1", imageModel: "image_25", platformStyle: "brand_site", maxModelCalls: 4 },
    persistentModel,
    providers: [{ imageModel: "image_25", providerModel: "gpt-image-2-c", create: () => { io++; throw Error("unexpected_provider"); } }],
    authenticate: async () => ({ id: "owner_1" }),
    permissions: () => { permissionCalls++; return ["image.generate"]; }, wakeHint: { enqueue: async () => {} },
    execution: { workerId: "runtime-test", timeoutMs: 5000, coreLeaseMs: 3000, imageLeaseMs: 6000,
      heartbeat: { intervalMs: 1000, timeoutMs: 1000 }, maxModelCallsPerWake: 4, maxOutputsPerWake: 4,
      maxRecoveriesPerWake: 2, providerRequestTimeoutMs: 3000, mediaTimeoutMs: 3000 },
  };
  return { deps, count: () => ({ io, permissionCalls }) };
}
test("app明确持久模式构造零IO，禁止两个或没有执行口", async () => {
  const f = fixture();
  const app = createAgentApp(f.deps);
  assert.deepEqual(f.count(), { io: 0, permissionCalls: 0 });
  assert.throws(() => createAgentApp({ ...f.deps, model: { complete: async () => ({}) } }), /invalid_agent_app_config/);
  assert.throws(() => createAgentApp({ ...f.deps, persistentModel: undefined }), /invalid_agent_app_config/);
  await app.waitForIdle();
  assert.deepEqual(f.count(), { io: 0, permissionCalls: 0 });
});
test("每次wake重新核对模型执行权限，传入permissions不能替代可信resolver", async () => {
  const f = fixture(), app = createAgentApp(f.deps);
  const actor = { userId: "owner_1", source: "session" as const, permissions: ["image.generate", "agent.model.execute"] };
  await assert.rejects(() => app.wakeOwnedRun(actor, "run_1"), /model_execution_forbidden/);
  await app.waitForIdle();
  assert.deepEqual(f.count(), { io: 0, permissionCalls: 1 });
});

test("停止不会吞掉独立receipt持久化失败，仍实际释放core lease", async () => {
  const core = new MemoryAgentRepository(), controller = new AbortController();
  const actor = { userId: "owner_1", source: "session" as const, permissions: ["image.generate", "agent.model.execute"] };
  const run = await core.createRun(actor, { threadId: "thread", clientRequestId: "receipt-failure", plan: {
    revision: 1, pricingVersion: "v1", actions: [] }, limits: { maxModelCalls: 1, maxToolCalls: 1, budget: {} } });
  await assert.rejects(() => wakeImageAgent({ core, images: {} as ImageRepositoryPort,
    persistentModel: { execute: async () => { controller.abort(); throw new AgentError("model_receipt_persistence_failed"); } },
    tool: { name: "image.generate", requiresApproval: true, validateInput: () => true,
      quote: () => ({ pricingVersion: "v1", budget: {} }), execute: async () => { throw Error("unexpected_tool"); },
      recover: async () => ({ kind: "unknown" }) }, provider: { submit: async () => { throw Error("unexpected_provider"); } },
  }, { actor, runId: run.id, workerId: "receipt-failure", signal: controller.signal }), /model_receipt_persistence_failed/);
  assert.equal((await core.load(actor, run.id)).run.lease, null);
});
