import assert from "node:assert/strict";
import test from "node:test";
import type { ActorContext, ModelReply, Plan, ToolDefinition, ToolOutcome } from "../../lib/agent/contracts";
import { MemoryAgentRepository } from "../../lib/agent/memory-repository";
import { FakeModel } from "../../lib/agent/model-client";
import { ToolRegistry } from "../../lib/agent/tools/registry";
import { runAgent } from "../../lib/agent/runner";

const actor: ActorContext = { userId: "user-a", source: "session", permissions: ["image.generate"] };
const plan: Plan = { revision: 1, pricingVersion: "price-1", actions: [{
  actionKey: "image-1", toolName: "image.generate", input: { assetRef: "asset-1", prompt: "private-input" },
  quote: { image_credit: 1 }, requiresApproval: true,
}] };
const call = (id = "call-1"): ModelReply => ({ assistantText: "private-assistant", toolCalls: [{
  toolCallId: id, actionKey: "image-1", toolName: "image.generate", input: plan.actions[0].input,
}] });
const done: ModelReply = { assistantText: "done", toolCalls: [] };

async function setup(options: { tool?: Partial<ToolDefinition>; approved?: boolean; model?: FakeModel;
  repo?: MemoryAgentRepository; modelLimit?: number } = {}) {
  let now = 100;
  const repo = options.repo ?? new MemoryAgentRepository({ now: () => now });
  const run = await repo.createRun(actor, { threadId: "thread-a", clientRequestId: "request-a", plan,
    limits: { maxModelCalls: options.modelLimit ?? 10, maxToolCalls: 4, budget: { image_credit: 4 } } });
  if (options.approved !== false) await repo.grantApproval(actor, { runId: run.id, planDigest: run.planDigest,
    pricingVersion: "price-1", allowedTools: ["image.generate"], expiresAt: 100000,
    limits: { maxToolCalls: 4, budget: { image_credit: 4 } } });
  let executions = 0;
  const tool: ToolDefinition = {
    name: "image.generate", requiresApproval: true, validateInput: input => typeof input.assetRef === "string",
    quote: () => ({ pricingVersion: "price-1", budget: { image_credit: 1 } }),
    execute: async () => { executions++; return { kind: "succeeded", output: { artifactRef: "output-1" } }; },
    ...options.tool,
  };
  const model = options.model ?? new FakeModel([call(), done]);
  const deps = { repository: repo, model, tools: new ToolRegistry([tool]), now: () => now };
  const wake = (extra: { maxModelCallsPerWake?: number; maxToolCallsPerWake?: number; workerId?: string } = {}) => runAgent(deps,
    { actor, runId: run.id, workerId: "worker-a", leaseMs: 1000, ...extra });
  return { repo, run, model, wake, time: (value: number) => { now = value; }, executions: () => executions };
}

test("工具成功后重启回填原 modelTurn/toolCall/result，不重复生成", async () => {
  const f = await setup();
  await f.wake({ maxModelCallsPerWake: 1 });
  assert.equal(f.executions(), 1);
  const before = await f.repo.load(actor, f.run.id);
  assert.equal(before.run.status, "running");
  await f.wake();
  assert.equal(f.executions(), 1);
  assert.equal(f.model.requests.length, 2);
  const replay = f.model.requests[1].history[0];
  assert.equal(replay.modelTurnId, before.turns[0].id);
  assert.equal(replay.results[0].toolCallId, "call-1");
  assert.equal(replay.results[0].attemptId, before.steps[0].attemptId);
  assert.deepEqual(replay.results[0].outcome, before.steps[0].outcome);
  assert.equal((await f.repo.load(actor, f.run.id)).run.status, "completed");
});

test("重复 step 的模型调用复用结果，整条 run 只执行一次", async () => {
  const f = await setup({ model: new FakeModel([call(), call("call-again"), done]) });
  await f.wake();
  assert.equal(f.executions(), 1);
  const snapshot = await f.repo.load(actor, f.run.id);
  assert.equal(snapshot.steps.length, 1);
  assert.equal(snapshot.run.toolCalls, 1);
  assert.equal(f.model.requests[2].history[1].results[0].toolCallId, "call-again");
});

test("缺真实审批只能等待；模型不能用 approved=true 跳过", async () => {
  const waiting = await setup({ approved: false });
  await waiting.wake();
  assert.equal(waiting.executions(), 0);
  assert.equal((await waiting.repo.load(actor, waiting.run.id)).run.status, "waiting_approval");
  const forged = call();
  forged.toolCalls[0].input = { ...forged.toolCalls[0].input, approved: true };
  const f = await setup({ model: new FakeModel([forged]) });
  await f.wake();
  assert.equal(f.executions(), 0);
  assert.equal((await f.repo.load(actor, f.run.id)).steps.length, 0);
});

test("伪造身份、未知工具、坏 JSON 和输入变化都不能执行", async () => {
  const identity = call(); identity.toolCalls[0].input = { user_id: "other", assetRef: "asset-1" };
  const unknown = call(); unknown.toolCalls[0].toolName = "shell.exec";
  const changed = call(); changed.toolCalls[0].input = { assetRef: "different" };
  for (const reply of [identity, unknown, changed, "{invalid-json"]) {
    const f = await setup({ model: new FakeModel([reply]) });
    await f.wake();
    const snapshot = await f.repo.load(actor, f.run.id);
    assert.equal(f.executions(), 0);
    assert.equal(snapshot.run.status, "attention");
    assert.equal(snapshot.steps.length, 0);
    assert.equal(snapshot.reservations.length, 0);
  }
});

test("提交应答丢失转 unknown，重启不再执行且保留占用", async () => {
  let calls = 0;
  const f = await setup({ tool: { execute: async () => { calls++; throw new Error("fake-private-error"); } } });
  await f.wake();
  await f.wake();
  const snapshot = await f.repo.load(actor, f.run.id);
  assert.equal(calls, 1);
  assert.equal(f.model.requests.length, 1);
  assert.equal(snapshot.run.status, "attention");
  assert.equal(snapshot.reservations[0].status, "unknown");
  assert.equal(snapshot.reservations[0].reservedAmount, 1);
  assert.doesNotMatch(JSON.stringify(await f.repo.publicEvents(actor, f.run.id)), /private|error|input/);
});

test("等待 job 只按原 ID 查询，不重复生成或耗用尝试次数", async () => {
  let creates = 0;
  const queried: string[] = [];
  const f = await setup({ tool: {
    execute: async () => { creates++; return { kind: "pending", jobId: "job-1", nextCheckAt: 200 }; },
    recover: async (_context, step) => { queried.push(step.jobId!); return { kind: "succeeded", jobId: "job-1", output: { artifactRef: "done" } }; },
  } });
  await f.wake();
  assert.equal((await f.repo.load(actor, f.run.id)).run.lease, null);
  await f.wake();
  assert.deepEqual(queried, []);
  f.time(201);
  await f.wake();
  assert.deepEqual(queried, ["job-1"]);
  assert.equal(creates, 1);
  assert.equal((await f.repo.load(actor, f.run.id)).run.toolCalls, 1);
  assert.equal((await f.repo.load(actor, f.run.id)).run.status, "completed");
});

test("外部成功但结果保存失败，重启只能查询原 attempt", async () => {
  class FailingRepository extends MemoryAgentRepository {
    fail = true;
    override async recordOutcome(...args: Parameters<MemoryAgentRepository["recordOutcome"]>): Promise<void> {
      if (this.fail) { this.fail = false; throw new Error("simulated-storage-failure"); }
      return super.recordOutcome(...args);
    }
  }
  const repo = new FailingRepository({ now: () => 100 });
  let creates = 0;
  const recovered: string[] = [];
  const f = await setup({ repo, tool: {
    execute: async () => { creates++; return { kind: "succeeded", output: { artifactRef: "output-1" } }; },
    recover: async (context) => { recovered.push(context.attemptId); return { kind: "succeeded", output: { artifactRef: "output-1" } }; },
  } });
  await assert.rejects(f.wake(), /simulated-storage-failure/);
  const before = await repo.load(actor, f.run.id);
  assert.equal(before.steps[0].status, "submitting");
  await f.wake();
  assert.equal(creates, 1);
  assert.deepEqual(recovered, [before.steps[0].attemptId]);
  assert.equal(f.model.requests.length, 2);
});

test("旧 Worker 已取得提交意图但失去 lease，不能再次发起", async () => {
  let now = 100;
  class TakeoverRepository extends MemoryAgentRepository {
    takeover = true;
    override async assertDispatch(...args: Parameters<MemoryAgentRepository["assertDispatch"]>): Promise<void> {
      if (this.takeover) {
        this.takeover = false;
        now = 1200;
        const token = (await this.claimLease(actor, args[0].runId, "worker-b", 1000))!;
        await this.releaseLease(token);
      }
      return super.assertDispatch(...args);
    }
  }
  const repo = new TakeoverRepository({ now: () => now });
  let queries = 0;
  const f = await setup({ repo, tool: { recover: async () => { queries++; return { kind: "unknown" }; } } });
  await f.wake();
  await f.wake({ workerId: "worker-c" });
  assert.equal(f.executions(), 0);
  assert.equal(queries, 1);
  assert.equal((await repo.load(actor, f.run.id)).run.status, "attention");
});

test("取消 queued run 和终态 run 不调用模型或工具", async () => {
  const cancelled = await setup();
  await cancelled.repo.cancelRun(actor, cancelled.run.id);
  await cancelled.wake();
  await cancelled.wake();
  assert.equal(cancelled.model.requests.length, 0);
  assert.equal(cancelled.executions(), 0);
  assert.equal((await cancelled.repo.load(actor, cancelled.run.id)).run.status, "cancelled");
  const completed = await setup();
  await completed.wake();
  await completed.wake();
  assert.equal(completed.model.requests.length, 2);
  assert.equal(completed.executions(), 1);
});

test("执行期间取消仍保存已发请求结果，但不继续模型回合", async () => {
  let signalStarted!: () => void;
  const started = new Promise<void>(resolve => { signalStarted = resolve; });
  let finish!: (outcome: ToolOutcome) => void;
  const result = new Promise<ToolOutcome>(resolve => { finish = resolve; });
  const f = await setup({ tool: { execute: async () => { signalStarted(); return result; } } });
  const running = f.wake();
  await started;
  await f.repo.cancelRun(actor, f.run.id);
  finish({ kind: "succeeded", output: { artifactRef: "already-produced" } });
  await running;
  const snapshot = await f.repo.load(actor, f.run.id);
  assert.equal(snapshot.run.status, "cancelled");
  assert.equal(snapshot.reservations[0].status, "settled");
  assert.equal(f.model.requests.length, 1);
});

test("模型调用预算有界，已保存意图不重新采样", async () => {
  const f = await setup({ modelLimit: 1 });
  await f.wake();
  assert.equal(f.model.requests.length, 1);
  assert.equal(f.executions(), 1);
  assert.equal((await f.repo.load(actor, f.run.id)).run.status, "attention");
  await f.wake();
  assert.equal(f.model.requests.length, 1);
});

test("工具实际报价变更或审批属性不匹配时不得执行", async () => {
  for (const tool of [
    { quote: () => ({ pricingVersion: "price-2", budget: { image_credit: 1 } }) },
    { requiresApproval: false },
  ]) {
    const f = await setup({ tool });
    await f.wake();
    assert.equal(f.executions(), 0);
    assert.equal((await f.repo.load(actor, f.run.id)).reservations.length, 0);
  }
});

test("waiting_review 不自动继续；人工 CAS 恢复后才进入下一回合", async () => {
  const f = await setup({ model: new FakeModel([{ assistantText: "review", toolCalls: [], finish: "waiting_review" }, done]) });
  await f.wake();
  await f.wake();
  assert.equal(f.model.requests.length, 1);
  const snapshot = await f.repo.load(actor, f.run.id);
  await assert.rejects(f.repo.resumeRun({ ...actor, source: "worker" }, f.run.id, snapshot.run.revision), /human_approval_required/);
  await assert.rejects(f.repo.resumeRun(actor, f.run.id, snapshot.run.revision - 1), /revision_conflict/);
  await f.repo.resumeRun(actor, f.run.id, snapshot.run.revision);
  await f.wake();
  assert.equal(f.model.requests.length, 2);
  assert.equal((await f.repo.load(actor, f.run.id)).run.status, "completed");
});

test("完整回合保存失败不执行工具，恢复使用同一 turnId 并累计采样次数", async () => {
  class SaveFailure extends MemoryAgentRepository {
    fail = true;
    override async saveModelTurn(...args: Parameters<MemoryAgentRepository["saveModelTurn"]>): Promise<void> {
      if (this.fail) { this.fail = false; throw new Error("simulated-turn-write-failure"); }
      return super.saveModelTurn(...args);
    }
  }
  const f = await setup({ repo: new SaveFailure({ now: () => 100 }), model: new FakeModel([call(), call(), done]) });
  await assert.rejects(f.wake(), /simulated-turn-write-failure/);
  assert.equal(f.executions(), 0);
  await f.wake();
  assert.equal(f.executions(), 1);
  assert.equal(f.model.requests[0].turnId, f.model.requests[1].turnId);
  assert.equal((await f.repo.load(actor, f.run.id)).run.modelCalls, 3);
});

test("取消已开启的提交窗口仍按可能已发送收敛，不宣称退款", async () => {
  class CancelAfterGate extends MemoryAgentRepository {
    override async assertDispatch(...args: Parameters<MemoryAgentRepository["assertDispatch"]>): Promise<void> {
      await super.assertDispatch(...args);
      await this.cancelRun(actor, args[0].runId);
    }
  }
  const f = await setup({ repo: new CancelAfterGate({ now: () => 100 }) });
  await f.wake();
  const snapshot = await f.repo.load(actor, f.run.id);
  assert.equal(f.executions(), 1);
  assert.equal(snapshot.run.status, "cancelled");
  assert.equal(snapshot.reservations[0].status, "settled");
  assert.equal(f.model.requests.length, 1);
});

test("工具返回凭据 URL 或超出预留的 usage 时保持未知占用", async () => {
  const outcomes: ToolOutcome[] = [
    { kind: "succeeded", output: { url: "https://example.test/out?X-Amz-Signature=fake" } },
    { kind: "succeeded", output: {}, usage: { image_credit: 50 } },
  ];
  for (const outcome of outcomes) {
    const f = await setup({ tool: { execute: async () => outcome } });
    await f.wake();
    const snapshot = await f.repo.load(actor, f.run.id);
    assert.equal(snapshot.steps[0].status, "unknown");
    assert.equal(snapshot.reservations[0].status, "unknown");
    assert.doesNotMatch(JSON.stringify(snapshot), /X-Amz-Signature/);
  }
});

test("只读工具不需要费用审批，但仍受次数限制与服务端身份约束", async () => {
  const repo = new MemoryAgentRepository({ now: () => 100 });
  const reader: ActorContext = { userId: "reader", source: "worker", permissions: ["assets.list"] };
  const readPlan: Plan = { revision: 1, pricingVersion: "free-1", actions: [{ actionKey: "list", toolName: "assets.list",
    input: {}, quote: {}, requiresApproval: false }] };
  const run = await repo.createRun(reader, { threadId: "thread", clientRequestId: "read",
    plan: readPlan, limits: { maxModelCalls: 3, maxToolCalls: 1, budget: {} } });
  const model = new FakeModel([{ assistantText: "", toolCalls: [{ toolCallId: "list-call", actionKey: "list", toolName: "assets.list", input: {} }] }, done]);
  const users: string[] = [];
  const tools = new ToolRegistry([{ name: "assets.list", requiresApproval: false, validateInput: () => true,
    quote: () => ({ pricingVersion: "free-1", budget: {} }), execute: async context => {
      users.push(context.actor.userId); return { kind: "succeeded", output: { assetRefs: [] } };
    } }]);
  await runAgent({ repository: repo, model, tools }, { actor: reader, runId: run.id, workerId: "worker" });
  assert.deepEqual(users, ["reader"]);
  const snapshot = await repo.load(reader, run.id);
  assert.equal(snapshot.run.status, "completed");
  assert.equal(snapshot.run.toolCalls, 1);
  assert.equal(snapshot.approvals.length, 0);
  assert.equal(snapshot.reservations.length, 0);
});

test("等待授权后复用原意图，不重新调用模型规划", async () => {
  const f = await setup({ approved: false });
  await f.wake();
  const snapshot = await f.repo.load(actor, f.run.id);
  await f.repo.grantApproval(actor, { runId: f.run.id, planDigest: snapshot.run.planDigest, pricingVersion: "price-1",
    allowedTools: ["image.generate"], expiresAt: 10000, limits: { maxToolCalls: 1, budget: { image_credit: 1 } } });
  await f.wake();
  assert.equal(f.model.requests.length, 2);
  assert.equal(f.executions(), 1);
  assert.equal((await f.repo.load(actor, f.run.id)).turns[0].id, snapshot.turns[0].id);
});

test("提交端口返回的业务 job 映射传入工具，由 adapter 复用", async () => {
  class MappedRepository extends MemoryAgentRepository {
    override async beginSubmission(...args: Parameters<MemoryAgentRepository["beginSubmission"]>) {
      const decision = await super.beginSubmission(...args);
      return { ...decision, step: { ...decision.step, jobId: "mapped-job" } };
    }
  }
  const jobIds: (string | null)[] = [];
  const f = await setup({ repo: new MappedRepository({ now: () => 100 }), tool: { execute: async context => {
    jobIds.push(context.jobId); return { kind: "succeeded", jobId: context.jobId!, output: {} };
  } } });
  await f.wake();
  assert.deepEqual(jobIds, ["mapped-job"]);
});

test("未完成 sampling 回合在计划变化后拒绝恢复且不重耗模型预算", async () => {
  const f = await setup();
  const lease = (await f.repo.claimLease(actor, f.run.id, "sampling-worker", 1000))!;
  const turn = await f.repo.beginModelTurn(lease);
  await f.repo.releaseLease(lease);
  const before = await f.repo.load(actor, f.run.id);
  await f.repo.replacePlan(actor, f.run.id, before.run.revision, { ...plan, revision: 2 });
  const changed = await f.repo.load(actor, f.run.id);
  await assert.rejects(f.repo.resumeRun(actor, f.run.id, changed.run.revision), /plan_changed/);
  await f.wake();
  await f.wake();
  const after = await f.repo.load(actor, f.run.id);
  assert.equal(after.run.status, "attention");
  assert.equal(after.run.modelCalls, before.run.modelCalls);
  assert.equal(after.turns[0].id, turn.id);
  assert.equal(after.turns[0].planDigest, before.run.planDigest);
  assert.equal(f.model.requests.length, 0);
  assert.equal(f.executions(), 0);
});

test("即使旧调用方直接恢复 running，采样门槛仍先拒绝过期回合", async () => {
  const f = await setup();
  const lease = (await f.repo.claimLease(actor, f.run.id, "sampling-worker", 1000))!;
  await f.repo.beginModelTurn(lease);
  const before = await f.repo.load(actor, f.run.id);
  await f.repo.replacePlan(actor, f.run.id, before.run.revision, { ...plan, revision: 2 });
  await f.repo.setStatus(lease, "running");
  await f.repo.releaseLease(lease);
  await f.wake();
  await f.wake();
  const after = await f.repo.load(actor, f.run.id);
  assert.equal(after.run.status, "attention");
  assert.equal(after.run.modelCalls, before.run.modelCalls);
  assert.equal(f.model.requests.length, 0);
  assert.equal(f.executions(), 0);
});

test("waiting_review 替换计划保留待审阅状态且不会自动继续", async () => {
  const f = await setup({ model: new FakeModel([{ assistantText: "review", toolCalls: [], finish: "waiting_review" }, done]) });
  await f.wake();
  const before = await f.repo.load(actor, f.run.id);
  await f.repo.replacePlan(actor, f.run.id, before.run.revision, { ...plan, revision: 2 });
  await f.wake();
  const after = await f.repo.load(actor, f.run.id);
  assert.equal(after.run.status, "waiting_review");
  assert.equal(after.run.plan.revision, 2);
  assert.notEqual(after.run.planDigest, before.run.planDigest);
  assert.deepEqual(after.turns, before.turns);
  assert.equal(after.run.modelCalls, before.run.modelCalls);
  assert.equal(f.model.requests.length, 1);
  assert.equal(f.executions(), 0);
});
