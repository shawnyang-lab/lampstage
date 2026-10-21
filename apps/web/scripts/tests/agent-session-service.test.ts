import assert from "node:assert/strict";
import test from "node:test";
import { AgentError, type ActorContext } from "../../lib/agent/contracts";
import { MemoryAgentRepository } from "../../lib/agent/memory-repository";
import { createSessionCompiler } from "../../lib/agent-session/compiler";
import { createAgentSessionService } from "../../lib/agent-session/service";
import { runAgent } from "../../lib/agent/runner";
import { FakeModel } from "../../lib/agent/model-client";
import { ToolRegistry } from "../../lib/agent/tools/registry";
import type { ImageAssetReference } from "../../lib/image-reference-contract";

const actor: ActorContext = { userId: "session-user", source: "session", permissions: ["image.generate"] };
const body = { brief: " 私有需求 ", reference_assets: [{ asset_id: "asset-1", role: "product", label: "商品" }], image_count: 1 };
async function fixture() {
  let now = 1000, planned = 0, resolved = 0;
  const repository = new MemoryAgentRepository({ now: () => now });
  const queue: Array<{ userId: string; runId: string; reason: string }> = [];
  const compiler = createSessionCompiler({ policy: { compilerVersion: "session-1", imageModel: "image_25", platformStyle: "brand_site", maxModelCalls: 4 },
    assets: { resolve: async (_actor, refs) => { resolved++; return refs.map((ref, i) => ({ ...ref, sha256: String(i + 1).repeat(64) })); } },
    planner: { mode: "offline", propose: async input => { planned++; return { prompts: Array.from({ length: input.imageCount }, () => `private-compiled-${planned}-${Math.random()}`) }; } },
    pricing: { quote: input => ({ pricingVersion: "local-price-1", outputCredits: input.prompts.map(() => 2) }) } });
  const deps = { repository, compiler, wake: { enqueue: async (hint: typeof queue[number]) => { queue.push(hint); } }, now: () => now };
  const service = createAgentSessionService(deps), thread = await service.createThread(actor);
  return { repository, compiler, service, deps, thread, queue, counts: () => ({ planned, resolved }), time: (value: number) => { now = value; } };
}
test("原始需求幂等：随机 planner 并发一个 run，重建 service replay 不规划或解析资产", async () => {
  const f = await fixture();
  const results = await Promise.all(Array.from({ length: 10 }, () => f.service.createRun(actor, f.thread.id, "same-key", body)));
  assert.equal(new Set(results.map(r => r.runId)).size, 1);
  const saved = await f.repository.load(actor, results[0].runId);
  assert.equal(saved.run.plan.actions.length, 1); assert.equal(saved.run.limits.maxToolCalls, 1);
  assert.equal(saved.run.plan.actions[0].input.imageModel, "image_25");
  assert.equal(saved.run.plan.actions[0].input.aspectRatio, "1_1");
  assert.equal(saved.run.plan.actions[0].quote.image_credit, 2);
  assert.equal(saved.run.plan.sessionRequest?.request.brief, "私有需求");
  const before = f.counts();
  const restarted = createAgentSessionService({ ...f.deps, compiler: { compile: async () => { throw new Error("must-not-plan-on-replay"); } } });
  assert.equal((await restarted.createRun(actor, f.thread.id, "same-key", { ...body, brief: "私有需求" })).runId, saved.run.id);
  assert.deepEqual(f.counts(), before);
  await f.repository.replacePlan(actor, saved.run.id, saved.run.revision, { ...saved.run.plan, revision: 2, pricingVersion: "new-price" });
  assert.equal((await restarted.createRun(actor, f.thread.id, "same-key", body)).runId, saved.run.id);
  for (const changed of [{ ...body, brief: "新需求" }, { ...body, image_count: 2 }, { ...body, reference_assets: [{ ...body.reference_assets[0], label: "changed" }] }]) {
    await assert.rejects(restarted.createRun(actor, f.thread.id, "same-key", changed), /idempotency_conflict/);
  }
});
test("可信编译器拒绝 planner 越权与报价溢出，固定输出字节/引用顺序/能力", async () => {
  const f = await fixture();
  const options = { policy: { compilerVersion: "c1", imageModel: "image_25" as const, platformStyle: "brand_site" as const, maxModelCalls: 4 },
    assets: { resolve: async (_actor: ActorContext, refs: readonly ImageAssetReference[]) => refs.map((r, i) => ({ ...r, sha256: String(i + 1).repeat(64) })) },
    planner: { mode: "offline" as const, propose: async () => ({ prompts: ["  final bytes  "] }) },
    pricing: { quote: () => ({ pricingVersion: "p1", outputCredits: [2] }) } };
  for (const candidate of [{ prompts: ["p"], toolName: "image.generate" }, { prompts: ["p"], actor: { userId: "evil" } },
    { prompts: ["p"], imageModel: "nano_banana_21" }, { prompts: [] }, { prompts: ["p", "extra"] }]) {
    const compiler = createSessionCompiler({ ...options, planner: { mode: "offline", propose: async () => candidate } });
    await assert.rejects(compiler.compile(actor, body), /invalid_planner_reply/);
  }
  const compiled = await createSessionCompiler(options).compile(actor, body);
  assert.deepEqual(compiled.plan.actions[0].input.prompts, ["  final bytes  "]);
  assert.equal(compiled.plan.sessionRequest?.compilerVersion, "c1");
  const huge = createSessionCompiler({ ...options, pricing: { quote: () => ({ pricingVersion: "p1", outputCredits: [Number.MAX_SAFE_INTEGER + 1] }) } });
  await assert.rejects(huge.compile(actor, body), /pricing_unavailable/);
  const bad = createSessionCompiler({ ...options, policy: { ...options.policy, imageModel: "not-allowed" as "image_25" } });
  await assert.rejects(bad.compile(actor, body), /capability_unavailable/);
  await assert.rejects(f.service.createRun({ ...actor, userId: "other" }, f.thread.id, "key", body), /not_found/);
});
test("公开 DTO 白名单不暴露需求/最终 prompt/SHA/品牌/provider/result；预算注明上界", async () => {
  const f = await fixture(), created = await f.service.createRun(actor, f.thread.id, "key", body);
  const dto = await f.service.getRun(actor, created.runId);
  assert.equal(dto.id, created.runId); assert.equal(dto.plan.outputCount, 1); assert.equal(dto.plan.image?.modelId, "image_25");
  assert.deepEqual(dto.plan.image?.references, [{ asset_id: "asset-1", role: "product", label: "商品" }]);
  assert.equal(dto.budget.basis, "authorization_upper_bound");
  assert.equal(dto.budget.units.find(u => u.unit === "image_credit")?.authorizedUpperBound, 2);
  assert.equal(dto.actions.approve, true);
  assert.equal(/private-|私有需求|sha256|prompts|sessionRequest|providerModel|jobId|outcome/.test(JSON.stringify(dto)), false);
});
test("审批回执历史重放不唤醒、不续期；提示失败不撤销已提交审批/创建", async () => {
  const f = await fixture(), created = await f.service.createRun(actor, f.thread.id, "key", body);
  const run = await f.service.getRun(actor, created.runId);
  const input = { expectedRevision: run.revision, planDigest: run.planDigest };
  const first = await f.service.approve(actor, created.runId, "approval-key", input);
  assert.equal(first.created, true); assert.equal(first.scope, "full_plan");
  const queued = f.queue.length;
  f.time(first.expiresAt + 1);
  const replay = await f.service.approve(actor, created.runId, "approval-key", input);
  assert.equal(replay.created, false); assert.equal(replay.validity, "expired"); assert.equal(replay.expiresAt, first.expiresAt);
  assert.equal(f.queue.length, queued);
  const failing = createAgentSessionService({ ...f.deps, wake: { enqueue: async () => { throw new Error("private queue error"); } } });
  const stillCreated = await failing.createRun(actor, f.thread.id, "new-key", body);
  assert.ok(await f.repository.load(actor, stillCreated.runId));
});
test("fake queue 手工驱动：创建→等审批→批准→完成；读取与SSE不执行模型", async () => {
  const f = await fixture(), created = await f.service.createRun(actor, f.thread.id, "flow", body);
  const state = await f.repository.load(actor, created.runId), action = state.run.plan.actions[0];
  let executions = 0;
  const tools = new ToolRegistry([{ name: "image.generate", requiresApproval: true, validateInput: () => true,
    quote: () => ({ pricingVersion: "local-price-1", budget: { image_credit: 2 } }), execute: async () => { executions++; return { kind: "succeeded", output: { artifactRef: "test-output" }, usage: { image_credit: 2 } }; } }]);
  const model = new FakeModel([{ assistantText: "tool", toolCalls: [{ toolCallId: "call-1", actionKey: action.actionKey, toolName: action.toolName, input: action.input }] }, { assistantText: "done", toolCalls: [] }]);
  await f.service.getRun(actor, created.runId); await f.service.events(actor, created.runId, 0);
  assert.equal(model.requests.length, 0); assert.equal(executions, 0);
  const firstHint = f.queue.shift()!;
  assert.equal(firstHint.runId, created.runId);
  await runAgent({ repository: f.repository, tools, model, now: () => 1000 }, { actor, runId: firstHint.runId, workerId: "queued-worker" });
  const waiting = await f.service.getRun(actor, created.runId);
  assert.equal(waiting.status, "waiting_approval"); assert.equal(executions, 0);
  await f.service.approve(actor, created.runId, "ok", { expectedRevision: waiting.revision, planDigest: waiting.planDigest });
  const next = f.queue.shift()!;
  await runAgent({ repository: f.repository, tools, model, now: () => 1000 }, { actor, runId: next.runId, workerId: "approved-worker" });
  assert.equal((await f.service.getRun(actor, created.runId)).status, "completed"); assert.equal(executions, 1);
  const another = await f.service.createRun(actor, f.thread.id, "cancel", body), cancelState = await f.service.getRun(actor, another.runId);
  await f.service.cancel(actor, another.runId, { expectedRevision: cancelState.revision });
  await runAgent({ repository: f.repository, tools, model }, { actor, runId: another.runId, workerId: "cancel-worker" });
  assert.equal((await f.service.getRun(actor, another.runId)).status, "cancelled"); assert.equal(executions, 1);
});
test("service 不把任意数据库异常当成创建成功", async () => {
  const f = await fixture();
  const original = f.repository.createRun.bind(f.repository);
  f.repository.createRun = async () => { throw new AgentError("repository_failure"); };
  await assert.rejects(f.service.createRun(actor, f.thread.id, "fail", body), /repository_failure/);
  f.repository.createRun = original;
});
test("并发和已完成取消的重放不重复唤醒", async () => {
  const f = await fixture(), created = await f.service.createRun(actor, f.thread.id, "cancel-replay", body);
  const state = await f.service.getRun(actor, created.runId), input = { expectedRevision: state.revision };
  await Promise.all(Array.from({ length: 10 }, () => f.service.cancel(actor, created.runId, input)));
  assert.equal(f.queue.filter(hint => hint.reason === "cancelled").length, 1);
  const before = await f.repository.load(actor, created.runId);
  await f.service.cancel(actor, created.runId, input);
  assert.deepEqual(await f.repository.load(actor, created.runId), before);
  const token = (await f.repository.claimLease(actor, created.runId, "cancel-worker", 1000))!;
  assert.equal(await f.repository.finishCancellation(token), true);
  await f.repository.releaseLease(token);
  await f.service.cancel(actor, created.runId, input);
  assert.equal((await f.service.getRun(actor, created.runId)).status, "cancelled");
  assert.equal(f.queue.filter(hint => hint.reason === "cancelled").length, 1);
});
test("旧部分审批不冒充整份计划有效，可补批且不改变旧提交检查", async () => {
  for (const partial of [
    { tools: ["image.generate"], maxToolCalls: 1, budget: 1, error: "budget_exhausted" },
    { tools: [], maxToolCalls: 1, budget: 2, error: "tool_forbidden" },
    { tools: ["image.generate"], maxToolCalls: 0, budget: 2, error: "tool_limit" },
  ]) {
    const f = await fixture(), created = await f.service.createRun(actor, f.thread.id, "partial", body);
    const run = (await f.repository.load(actor, created.runId)).run;
    await f.repository.grantApproval(actor, { runId: run.id, planDigest: run.planDigest, pricingVersion: run.plan.pricingVersion,
      allowedTools: partial.tools, limits: { maxToolCalls: partial.maxToolCalls, budget: { image_credit: partial.budget } }, expiresAt: 900000 });
    const beforeRead = await f.repository.load(actor, run.id), dto = await f.service.getRun(actor, run.id);
    assert.equal(dto.approval.validity, "scope_insufficient"); assert.equal(dto.actions.approve, true);
    assert.deepEqual(await f.repository.load(actor, run.id), beforeRead);
    const token = (await f.repository.claimLease(actor, run.id, "partial-worker", 1000))!;
    const turn = await f.repository.beginModelTurn(token), action = run.plan.actions[0];
    await f.repository.saveModelTurn(token, turn.id, { assistantText: "submit", toolCalls: [
      { toolCallId: "partial-call", actionKey: action.actionKey, toolName: action.toolName, input: action.input },
    ] });
    const step = (await f.repository.load(actor, run.id)).steps[0];
    await assert.rejects(f.repository.beginSubmission(token, step.stepKey, action.quote, run.plan.pricingVersion),
      (error: unknown) => error instanceof AgentError && error.code === partial.error);
    const current = await f.service.getRun(actor, run.id);
    const input = { expectedRevision: current.revision, planDigest: current.planDigest };
    assert.equal((await f.service.approve(actor, run.id, "full", input)).created, true);
    const full = await f.service.getRun(actor, run.id);
    assert.equal(full.approval.validity, "active"); assert.equal(full.actions.approve, false);
    const hints = f.queue.length;
    assert.equal((await f.service.approve(actor, run.id, "full", input)).created, false);
    assert.equal(f.queue.length, hints);
    assert.equal((await f.repository.beginSubmission(token, step.stepKey, action.quote, run.plan.pricingVersion)).kind, "dispatch");
  }
});
