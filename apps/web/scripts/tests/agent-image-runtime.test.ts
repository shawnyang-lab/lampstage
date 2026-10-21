import assert from "node:assert/strict";
import test from "node:test";
import type { ActorContext, JsonObject, ModelReply, ToolContext } from "../../lib/agent/contracts";
import { MemoryAgentRepository } from "../../lib/agent/memory-repository";
import { FakeModel } from "../../lib/agent/model-client";
import { ImageJobError, type ImageCreateCommand, type ImageObservation, type ImageProviderPort, type ImageRepositoryPort } from "../../lib/jobs/image-contracts";
import { InMemoryImageRepository } from "../../lib/jobs/image-memory-repository";
import { createImageService, imageInputDigest, imageQuoteDigest } from "../../lib/jobs/image-service";
import { createImageProcessor } from "../../lib/jobs/image-processor";
import { createImageAgentBinding } from "../../lib/jobs/image-agent-tool";
import { wakeImageAgent } from "../../lib/jobs/image-agent-runtime";

const actor: ActorContext = { userId: "image-owner", source: "session", permissions: ["image.generate"] };
const delay = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
function deferred<T = void>() { let resolve!: (value: T) => void; const promise = new Promise<T>(yes => { resolve = yes; }); return { promise, resolve }; }
const success = (id = "artifact"): ImageObservation => ({ kind: "succeeded", output: { artifactId: id, sha256: "a".repeat(64) } });
const code = (value: string) => (error: unknown) => error instanceof ImageJobError && error.code === value;
async function fixture(count = 1, now = Date.now, unlimited = false) {
  const command: ImageCreateCommand = { runId: "image-run", stepKey: "image-step", idempotencyKey: "image-key", approvalId: "approval", approvalRevision: 1,
    input: { imageModel: "image_25", aspectRatio: "1_1", platformStyle: "brand_site", prompts: Array.from({ length: count }, (_, i) => `private-${i}`),
      references: [{ asset_id: "asset", role: "product", label: "product", sha256: "b".repeat(64) }] } };
  const quote = { pricingVersion: "image-w3b-test", outputCredits: Array.from({ length: count }, () => 2) };
  const repository = new InMemoryImageRepository({ accounts: [{ userId: actor.userId, balance: 100, unlimited }],
    runs: [{ id: command.runId, userId: actor.userId, active: true }], assets: [{ id: "asset", userId: actor.userId, sha256: "b".repeat(64) }],
    approvals: [{ id: "approval", userId: actor.userId, runId: command.runId, revision: 1, inputDigest: imageInputDigest(command.input),
      quoteDigest: imageQuoteDigest(quote), pricingVersion: quote.pricingVersion, creditLimit: 100, outputLimit: 4, expiresAt: now() + 60000 }] }, now);
  const { job } = await createImageService(repository, { quote: async () => quote }).create(actor, command);
  return { command, quote, repository, job };
}
function intercept(repository: ImageRepositoryPort, handlers: Partial<Record<keyof ImageRepositoryPort, (...args: never[]) => unknown>>) {
  return new Proxy(repository, { get(target, key) {
    if (key in handlers) return handlers[key as keyof ImageRepositoryPort];
    const value = Reflect.get(target, key, target); return typeof value === "function" ? value.bind(target) : value;
  } });
}

test("Memory claim 已停止时不领取新租约，也不改变过期提交状态", async () => {
  for (const submitting of [false, true]) {
    let now = 1000; const f = await fixture(1, () => now);
    if (submitting) { const old = (await f.repository.claim(actor, f.job.id, "old", 100))!;
      await f.repository.beginSubmission(old.lease, 0); now = 1200; }
    const before = await f.repository.get(actor, f.job.id), stopped = new AbortController(); stopped.abort();
    await assert.rejects(f.repository.claim(actor, f.job.id, "stopped", 3600000, stopped.signal), code("image_execution_stopped"));
    assert.deepEqual(await f.repository.get(actor, f.job.id), before);
    assert.ok(await f.repository.claim(actor, f.job.id, "next", 100));
  }
});

test("图片心跳只延长当前未过期同fence租约，拒绝旧同名worker及非法TTL", async () => {
  let now = 1000; const f = await fixture(1, () => now);
  const first = (await f.repository.claim(actor, f.job.id, "same", 100))!;
  now = 1050; await f.repository.heartbeat(first.lease, 100);
  const saved = await f.repository.get(actor, f.job.id);
  assert.equal(saved.lease!.expiresAt, 1150); assert.equal(saved.fencingToken, first.lease.fencingToken);
  for (const ttl of [0, -1, 1.1, Number.MAX_SAFE_INTEGER]) await assert.rejects(f.repository.heartbeat(first.lease, ttl), code("bad_image_lease"));
  now = 1150; await assert.rejects(f.repository.heartbeat(first.lease, 100), code("image_lease_lost"));
  const second = (await f.repository.claim(actor, f.job.id, "same", 100))!;
  await assert.rejects(f.repository.heartbeat(first.lease, 100), code("image_lease_lost"));
  assert.equal(second.lease.fencingToken, first.lease.fencingToken + 1);
});

test("串行心跳支撑超出原租约的慢provider，结束后不再续租", async () => {
  const f = await fixture(); let active = 0, peak = 0, beats = 0;
  const repository = intercept(f.repository, { heartbeat: async (...args: Parameters<ImageRepositoryPort["heartbeat"]>) => {
    active++; peak = Math.max(peak, active); beats++;
    try { await delay(5); await f.repository.heartbeat(...args); } finally { active--; }
  } });
  const provider: ImageProviderPort = { submit: async (_request, gate) => { await gate(); await delay(260); return success(); } };
  const result = await createImageProcessor(repository, provider).run(actor, f.job.id, "slow", 100, {
    timeoutMs: 1000, heartbeat: { intervalMs: 15, timeoutMs: 40 } });
  assert.equal(result.job?.status, "completed"); assert.ok(beats >= 3); assert.equal(peak, 1); assert.equal(active, 0);
  const ended = beats; await delay(50); assert.equal(beats, ended);
});

test("心跳超时先禁止发送，退出仍等待已启动真实续租清理", async () => {
  const f = await fixture(), entered = deferred(), unblock = deferred(); let active = 0, returned = false;
  const repository = intercept(f.repository, { heartbeat: async (...args: Parameters<ImageRepositoryPort["heartbeat"]>) => {
    active++; entered.resolve();
    try { await unblock.promise; await f.repository.heartbeat(...args); } finally { active--; }
  } });
  const pending = createImageProcessor(repository, { submit: async () => new Promise(() => {}) }).run(actor, f.job.id, "barrier", 1000,
    { timeoutMs: 100, heartbeat: { intervalMs: 5, timeoutMs: 15 } }).then(result => { returned = true; return result; });
  await entered.promise; await delay(30); assert.equal(returned, false); assert.equal(active, 1);
  unblock.resolve(); assert.equal((await pending).reason, "image_heartbeat_lost"); assert.equal(active, 0);
  const other = await fixture();
  await assert.rejects(createImageProcessor(other.repository, { submit: async () => success() }).run(actor, other.job.id, "invalid", 3600000,
    { heartbeat: { intervalMs: 1, timeoutMs: 700000 } }), error => error instanceof ImageJobError);
});

test("Memory取消标记即使active尚为true也在gate关闭发送", async () => {
  const f = await fixture(), ready = deferred(), resume = deferred(); let posts = 0;
  const pending = createImageProcessor(f.repository, { submit: async (_request, gate) => {
    ready.resolve(); await resume.promise; await gate(); posts++; return success();
  } }).run(actor, f.job.id, "cancel-gate", 1000);
  await ready.promise; f.repository.setRun({ id: f.job.runId, userId: actor.userId, active: true, cancelStatus: "cancel_requested" });
  resume.resolve(); const result = await pending;
  assert.equal(posts, 0); assert.equal(result.job?.refundedCredits, 2); assert.equal(result.job?.status, "failed");
});

test("清理期间心跳失败仍返回停止原因，人工attention在延迟gate关闭发送", async () => {
  const f = await fixture(), heartbeatEntered = deferred(), rejectHeartbeat = deferred(), providerReturn = deferred();
  const repository = intercept(f.repository, { heartbeat: async () => { heartbeatEntered.resolve(); await rejectHeartbeat.promise; throw Error("lost"); } });
  const pending = createImageProcessor(repository, { submit: async (_request, gate) => { await gate(); await providerReturn.promise; return success(); } })
    .run(actor, f.job.id, "cleanup", 1000, { timeoutMs: 1000, heartbeat: { intervalMs: 5, timeoutMs: 500 } });
  await heartbeatEntered.promise; providerReturn.resolve(); await delay(15); rejectHeartbeat.resolve();
  assert.equal((await pending).reason, "image_heartbeat_lost");
  const g = await fixture(), ready = deferred(), resume = deferred(); let posts = 0;
  const running = createImageProcessor(g.repository, { submit: async (_request, gate) => { ready.resolve(); await resume.promise;
    await gate(); posts++; return success(); } }).run(actor, g.job.id, "manual", 1000);
  await ready.promise; const job = await g.repository.get(actor, g.job.id);
  await g.repository.attention({ actor, jobId: job.id, workerId: "manual", fencingToken: job.fencingToken }, "manual_review");
  resume.resolve(); assert.equal((await running).job?.status, "attention"); assert.equal(posts, 0);
});

test("心跳失败即使DB租约尚有效也单调关闭延迟gate与后续slot", async () => {
  const f = await fixture(2), before = deferred(), resume = deferred(); let denied = false, posts = 0, beats = 0;
  const repository = intercept(f.repository, { heartbeat: async () => { beats++; throw new Error("private heartbeat failure"); } });
  const provider: ImageProviderPort = { submit: async (_request, gate) => {
    before.resolve(); await resume.promise;
    try { await gate(); posts++; return success(); } catch { denied = true; throw new Error("stopped"); }
  } };
  const running = createImageProcessor(repository, provider).run(actor, f.job.id, "lost", 1000, { timeoutMs: 500, heartbeat: { intervalMs: 10, timeoutMs: 30 } });
  await before.promise; const result = await running; assert.equal(result.reason, "image_heartbeat_lost");
  resume.resolve(); await delay(20);
  const job = await f.repository.get(actor, f.job.id);
  assert.equal(denied, true); assert.equal(posts, 0); assert.equal(beats, 1);
  assert.ok(job.lease!.expiresAt > Date.now()); assert.ok(job.slots.every(s => s.status === "queued")); assert.equal(job.refundedCredits, 0);
});

test("POST后失去心跳的晚到成功不写业务终态；原attempt随后恢复", async () => {
  let now = Date.now(); const f = await fixture(2, () => now), accepted = deferred(), resultReady = deferred(); let posts = 0;
  const repository = intercept(f.repository, { heartbeat: async () => { throw Error("unavailable"); } });
  const provider: ImageProviderPort = { submit: async (_request, gate) => { await gate(); posts++; accepted.resolve(); await resultReady.promise; return success(); },
    recoverArtifact: async () => success() as Extract<ImageObservation, { kind: "succeeded" }> };
  const pending = createImageProcessor(repository, provider).run(actor, f.job.id, "old", 200, { timeoutMs: 1000, heartbeat: { intervalMs: 10, timeoutMs: 30 } });
  await accepted.promise; assert.equal((await pending).reason, "image_heartbeat_lost");
  resultReady.resolve(); await delay(10);
  let job = await f.repository.get(actor, f.job.id);
  assert.equal(job.slots[0].status, "submitting"); assert.equal(job.slots[1].status, "queued"); assert.equal(job.refundedCredits, 0);
  now += 201;
  const recovered = await createImageProcessor(f.repository, { ...provider, submit: async (_request, gate) => { await gate(); posts++; return success("second"); } }).run(actor, f.job.id, "new", 200);
  job = recovered.job!; assert.equal(job.status, "completed"); assert.equal(posts, 2); assert.equal(job.slots[0].attemptId, f.job.slots[0].attemptId);
});

test("不响应abort的provider超时返回后不能调用gate，不退款也不留心跳定时器", async () => {
  const f = await fixture(), resume = deferred(); let denied = false, beats = 0;
  const repository = intercept(f.repository, { heartbeat: async (...args: Parameters<ImageRepositoryPort["heartbeat"]>) => { beats++; await f.repository.heartbeat(...args); } });
  const pending = createImageProcessor(repository, { submit: async (_request, gate) => { await resume.promise;
    try { await gate(); } catch { denied = true; } return success(); } }).run(actor, f.job.id, "timeout", 200, {
      timeoutMs: 55, heartbeat: { intervalMs: 10, timeoutMs: 30 } });
  assert.equal((await pending).reason, "image_execution_timeout"); const ended = beats;
  resume.resolve(); await delay(30); assert.equal(denied, true); assert.equal(beats, ended);
  const job = await f.repository.get(actor, f.job.id); assert.equal(job.slots[0].submissionIntent, undefined); assert.equal(job.refundedCredits, 0);
});

test("取消只处理没有意图的queued；停用或人工attention不冒充取消", async () => {
  for (const unlimited of [false, true]) {
    const f = await fixture(3, Date.now, unlimited), claim = (await f.repository.claim(actor, f.job.id, "cancel", 1000))!;
    await f.repository.beginSubmission(claim.lease, 0);
    f.repository.setRun({ id: f.job.runId, userId: actor.userId, active: false });
    assert.equal((await f.repository.cancelQueued(claim.lease)).refundedCredits, 0);
    f.repository.setRun({ id: f.job.runId, userId: actor.userId, active: false, cancelStatus: "cancel_requested" });
    await Promise.all(Array.from({ length: 5 }, () => f.repository.cancelQueued(claim.lease)));
    const job = await f.repository.get(actor, f.job.id);
    assert.deepEqual(job.slots.map(s => s.status), ["submitting", "failed", "failed"]);
    assert.equal(job.refundedCredits, unlimited ? 0 : 4); assert.equal(job.reservation.reserved, 2);
    assert.equal(f.repository.inspect().accounts[0].balance, unlimited ? 100 : 98);
  }
});

test("unknown先恢复才能发送原queued；显式人工attention不因恢复被清空", async () => {
  for (const manual of [false, true]) {
    const f = await fixture(2), claim = (await f.repository.claim(actor, f.job.id, "start", 1000))!;
    await f.repository.beginSubmission(claim.lease, 0);
    await f.repository.observe(claim.lease, 0, { kind: "unknown", code: "unknown" });
    if (manual) await f.repository.attention(claim.lease, "manual_review");
    await f.repository.release(claim.lease); let posts = 0;
    const result = await createImageProcessor(f.repository, { recoverArtifact: async () => success() as Extract<ImageObservation, { kind: "succeeded" }>,
      submit: async (_request, gate) => { await gate(); posts++; return success("second"); } }).run(actor, f.job.id, "recover", 1000);
    assert.equal(posts, manual ? 0 : 1); assert.equal(result.job!.status, manual ? "attention" : "completed");
  }
});

test("有界执行保留预检attention，明确取消后才退款queued", async () => {
  const f = await fixture(); const processor = createImageProcessor(f.repository, { submit: async () => ({ kind: "not_submitted", code: "image_adapter_preflight_failed" }) });
  let result = await processor.run(actor, f.job.id, "preflight", 1000);
  assert.equal(result.job?.status, "attention"); assert.equal(result.job?.refundedCredits, 0);
  f.repository.setRun({ id: f.job.runId, userId: actor.userId, active: false, cancelStatus: "cancel_requested" });
  result = await processor.run(actor, f.job.id, "cancel", 1000);
  assert.equal(result.job?.status, "failed"); assert.equal(result.job?.refundedCredits, 2);
});

test("仅读Tool核对core父attempt与冻结输入，execute/recover不报价不发送", async () => {
  const f = await fixture(), core = new MemoryAgentRepository(); let priced = 0;
  const input = f.command.input as unknown as JsonObject;
  const binding = createImageAgentBinding({ pricing: { quote: () => { priced++; return f.quote; } } });
  const run = await core.createRun(actor, { threadId: "thread", clientRequestId: "tool", plan: { revision: 1, pricingVersion: f.quote.pricingVersion,
    actions: [{ actionKey: f.job.stepKey, toolName: "image.generate", input, quote: { image_credit: 2 }, requiresApproval: true }] },
    limits: { maxModelCalls: 2, maxToolCalls: 1, budget: { image_credit: 2 } } });
  const lease = (await core.claimLease(actor, run.id, "core", 1000))!, turn = await core.beginModelTurn(lease);
  await core.saveModelTurn(lease, turn.id, { assistantText: "", toolCalls: [{ toolCallId: "call", actionKey: f.job.stepKey, toolName: "image.generate", input }] });
  const state = await core.load(actor, run.id), step = state.steps[0];
  step.jobId = f.job.id; step.businessManaged = true;
  const job = { ...f.job, runId: run.id, coreAttemptId: step.attemptId };
  const tool = binding.createTool({ core: { load: async () => structuredClone(state) }, images: { get: async () => structuredClone(job) } });
  assert.equal(tool.requiresApproval, true); assert.deepEqual(tool.quote(input).budget, { image_credit: 2 }); assert.equal(priced, 1);
  const context: ToolContext = { actor, runId: run.id, jobId: job.id, stepKey: step.stepKey, attemptId: step.attemptId, inputDigest: step.inputDigest, fence: 999 };
  assert.equal((await tool.execute(context, input)).kind, "unknown"); assert.equal((await tool.recover!(context, step)).kind, "unknown"); assert.equal(priced, 1);
  for (const mutation of [{ jobId: null }, { attemptId: "other" }, { inputDigest: "bad" }, { runId: "other" }, { actor: { ...actor, userId: "other" } }])
    await assert.rejects(tool.execute({ ...context, ...mutation }, input), error => error instanceof ImageJobError);
  job.coreAttemptId = "wrong"; await assert.rejects(tool.execute(context, input), code("image_tool_binding_changed"));
});

test("总时限覆盖模型等待，迟到模型不能保存回合或创建提交", async () => {
  const f = await fixture(), core = new MemoryAgentRepository(), modelReply = deferred<ModelReply>();
  const binding = createImageAgentBinding({ pricing: { quote: () => f.quote } });
  const input = f.command.input as unknown as JsonObject;
  const run = await core.createRun(actor, { threadId: "thread", clientRequestId: "model-timeout", plan: { revision: 1, pricingVersion: f.quote.pricingVersion,
    actions: [{ actionKey: "image", toolName: "image.generate", input, quote: { image_credit: 2 }, requiresApproval: true }] },
    limits: { maxModelCalls: 2, maxToolCalls: 1, budget: { image_credit: 2 } } });
  const result = await wakeImageAgent({ core, images: f.repository, model: new FakeModel([() => modelReply.promise]), tool: binding.createTool({ core, images: f.repository }),
    provider: { submit: async () => { throw Error("must_not_send"); } } }, { actor, runId: run.id, workerId: "model", timeoutMs: 30 });
  assert.equal(result.status, "stopped"); assert.equal(result.reason, "image_execution_timeout");
  modelReply.resolve({ assistantText: "", toolCalls: [{ toolCallId: "late", actionKey: "image", toolName: "image.generate", input }] });
  await delay(20); const saved = await core.load(actor, run.id);
  assert.equal(saved.steps.length, 0); assert.equal(saved.turns[0].status, "sampling"); assert.equal(saved.run.toolCalls, 0);
});
