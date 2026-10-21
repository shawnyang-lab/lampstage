import assert from "node:assert/strict";
import test from "node:test";
import type { ActorContext, AgentRun, AgentThread, Approval, Plan } from "../../lib/agent/contracts";
import { MemoryAgentRepository } from "../../lib/agent/memory-repository";
import { digest, sessionApprovalValidity, validatePlan } from "../../lib/agent/policy";

const actor: ActorContext = { userId: "user-session", source: "session", permissions: ["image.generate"] };
const request = { brief: "创建商品图", reference_assets: [{ asset_id: "asset-1", role: "product", label: "商品" }], image_count: 1 };
const metadata = { version: 1, request, requestDigest: digest({ version: 1, ...request }), compilerVersion: "compiler-1" };
const plan = (): Plan => ({ revision: 1, pricingVersion: "price-1", actions: [{ actionKey: "image-1", toolName: "image.generate", input: { prompt: "private-final-prompt" }, quote: { image_credit: 2 }, requiresApproval: true }], sessionRequest: metadata } as Plan);
interface ExpectedSessionPort {
  createThread(actor: ActorContext): Promise<AgentThread>;
  loadThread(actor: ActorContext, id: string): Promise<AgentThread>;
  findRunByClientRequestId(actor: ActorContext, threadId: string, key: string): Promise<AgentRun | null>;
  grantSessionApproval(actor: ActorContext, input: { runId: string; clientRequestId: string; expectedRevision: number; planDigest: string }): Promise<{ approval: Approval; created: boolean; validity: string }>;
  publicEventPage(actor: ActorContext, runId: string, after: number, take: number, signal?: AbortSignal): Promise<unknown[]>;
}
const port = (repo: MemoryAgentRepository) => repo as MemoryAgentRepository & ExpectedSessionPort;
async function setup() {
  let now = 1000;
  const repo = port(new MemoryAgentRepository({ now: () => now }));
  const run = await repo.createRun(actor, { threadId: "legacy-thread", clientRequestId: "request-1", plan: plan(), limits: { maxModelCalls: 4, maxToolCalls: 1, budget: { image_credit: 2 } } });
  return { repo, run, time: (value: number) => { now = value; }, input: { runId: run.id, clientRequestId: "approve-1", expectedRevision: run.revision, planDigest: run.planDigest } };
}

test("sessionRequest 的完整 metadata 在换计划时继承，伪造字段/摘要不能进入计划", async () => {
  const f = await setup();
  const updated = { revision: 2, pricingVersion: "price-2", actions: plan().actions };
  await f.repo.replacePlan(actor, f.run.id, f.run.revision, updated);
  const saved = await f.repo.load(actor, f.run.id);
  assert.deepEqual((saved.run.plan as Plan & { sessionRequest?: unknown }).sessionRequest, metadata);
  assert.equal(saved.run.planDigest, digest({ ...updated, sessionRequest: metadata }));
  await assert.rejects(f.repo.replacePlan(actor, f.run.id, saved.run.revision, { ...updated, revision: 3,
    sessionRequest: { ...metadata, compilerVersion: "changed" } } as Plan), /session_request_changed/);
  assert.throws(() => validatePlan({ ...plan(), sessionRequest: { ...metadata, requestDigest: "f".repeat(64) } } as Plan), /invalid_session_request/);
  assert.throws(() => validatePlan({ ...plan(), sessionRequest: { ...metadata, actor: "injected" } } as Plan), /invalid_session_request|unsafe_private_data/);
});
test("owned thread 和请求查询端口；旧无线程记录的 createRun 行为兼容", async () => {
  const repo = port(new MemoryAgentRepository());
  assert.equal(typeof repo.createThread, "function");
  const thread = await repo.createThread(actor);
  assert.equal((await repo.loadThread(actor, thread.id)).userId, actor.userId);
  assert.equal(await repo.findRunByClientRequestId(actor, thread.id, "key"), null);
  const run = await repo.createRun(actor, { threadId: thread.id, clientRequestId: "key", plan: plan(), limits: { maxModelCalls: 2, maxToolCalls: 1, budget: { image_credit: 2 } } });
  assert.equal((await repo.findRunByClientRequestId(actor, thread.id, "key"))?.id, run.id);
  await assert.rejects(repo.findRunByClientRequestId({ ...actor, userId: "other" }, thread.id, "key"), /not_found/);
  await assert.rejects(repo.loadThread({ ...actor, userId: "other" }, thread.id), /not_found/);
});
test("新审批在同一原子操作派生整份 scope 和预算，确定 ID 重放不续期", async () => {
  const f = await setup();
  assert.equal(typeof f.repo.grantSessionApproval, "function");
  const results = await Promise.all(Array.from({ length: 10 }, () => f.repo.grantSessionApproval(actor, f.input)));
  assert.equal(results.filter(r => r.created).length, 1);
  assert.equal(new Set(results.map(r => r.approval.id)).size, 1);
  assert.equal(new Set(results.map(r => r.approval.expiresAt)).size, 1);
  const initial = results[0];
  assert.deepEqual(initial.approval.allowedTools, ["image.generate"]);
  assert.deepEqual(initial.approval.limits, { maxToolCalls: 1, budget: { image_credit: 2 } });
  assert.equal(initial.approval.revision, 1); assert.equal(initial.validity, "active");
  const before = await f.repo.load(actor, f.run.id);
  f.time(initial.approval.expiresAt + 1);
  const expired = await f.repo.grantSessionApproval(actor, { ...f.input, expectedRevision: 0 });
  assert.equal(expired.created, false); assert.equal(expired.validity, "expired");
  assert.deepEqual(expired.approval, initial.approval); assert.deepEqual(await f.repo.load(actor, f.run.id), before);
  await f.repo.revokeApproval(actor, f.run.id, initial.approval.id);
  const revoked = await f.repo.grantSessionApproval(actor, f.input);
  assert.equal(revoked.validity, "revoked"); assert.equal(revoked.approval.revision, 2);
  await assert.rejects(f.repo.grantSessionApproval(actor, { ...f.input, planDigest: "f".repeat(64) }), /idempotency_conflict/);
});
test("审批首次创建检查 CAS、计划、session 与当前权限；历史回执先于新状态检查", async () => {
  const f = await setup();
  assert.equal(typeof f.repo.grantSessionApproval, "function");
  await assert.rejects(f.repo.grantSessionApproval(actor, { ...f.input, expectedRevision: 1 }), /revision_conflict/);
  await assert.rejects(f.repo.grantSessionApproval(actor, { ...f.input, planDigest: "f".repeat(64) }), /plan_changed/);
  await assert.rejects(f.repo.grantSessionApproval({ ...actor, source: "worker" }, f.input), /human_approval_required/);
  await assert.rejects(f.repo.grantSessionApproval({ ...actor, permissions: [] }, f.input), /tool_forbidden/);
  const first = await f.repo.grantSessionApproval(actor, f.input);
  const state = await f.repo.load(actor, f.run.id);
  await f.repo.replacePlan(actor, f.run.id, state.run.revision, { revision: 2, pricingVersion: "p2", actions: plan().actions });
  const replay = await f.repo.grantSessionApproval({ ...actor, permissions: [] }, f.input);
  assert.equal(replay.created, false); assert.equal(replay.validity, "plan_changed");
  assert.deepEqual(replay.approval, first.approval);
});
test("CAS 取消拒绝旧 revision，重复取消不写回，旧调用无参数兼容", async () => {
  const f = await setup();
  const cancel = f.repo.cancelRun.bind(f.repo);
  await assert.rejects(cancel(actor, f.run.id, 99), /revision_conflict/);
  await assert.rejects(cancel(actor, f.run.id, -1), /invalid_revision/);
  assert.deepEqual(await cancel(actor, f.run.id, 0), { changed: true });
  const before = await f.repo.load(actor, f.run.id);
  assert.deepEqual(await cancel(actor, f.run.id, 0), { changed: false });
  assert.deepEqual(await f.repo.load(actor, f.run.id), before);
  const old = await setup(); assert.equal(await old.repo.cancelRun(actor, old.run.id), undefined);
  assert.equal((await old.repo.load(actor, old.run.id)).run.status, "cancel_requested");
});
test("事件新分页端口有界、owned、abort；只读不推进 revision", async () => {
  const f = await setup();
  assert.equal(typeof f.repo.publicEventPage, "function");
  const before = await f.repo.load(actor, f.run.id);
  assert.deepEqual(await f.repo.publicEventPage(actor, f.run.id, 0, 1), (await f.repo.publicEvents(actor, f.run.id)).slice(0, 1));
  await assert.rejects(f.repo.publicEventPage(actor, f.run.id, -1, 1), /invalid_event_page/);
  await assert.rejects(f.repo.publicEventPage(actor, f.run.id, 0, 101), /invalid_event_page/);
  await assert.rejects(f.repo.publicEventPage({ ...actor, userId: "other" }, f.run.id, 0, 1), /not_found/);
  const controller = new AbortController(); controller.abort();
  await assert.rejects(f.repo.publicEventPage(actor, f.run.id, 0, 1, controller.signal), /request_aborted/);
  assert.deepEqual(await f.repo.load(actor, f.run.id), before);
});
test("整份审批覆盖所有工具、父动作和独立单位安全合计；历史失效优先", async () => {
  const f = await setup(), owner = { ...actor, permissions: ["image.generate", "video.generate"] };
  const run = await f.repo.createRun(owner, { threadId: "legacy-thread", clientRequestId: "multi", plan: {
    revision: 1, pricingVersion: "price-1", actions: [
      { actionKey: "first", toolName: "image.generate", input: {}, quote: { image_credit: 2, usd_micros: 3 }, requiresApproval: true },
      { actionKey: "second", toolName: "image.generate", input: {}, quote: { image_credit: 2 }, requiresApproval: true },
      { actionKey: "third", toolName: "video.generate", input: {}, quote: { video_second: 5 }, requiresApproval: true },
    ],
  }, limits: { maxToolCalls: 3, maxModelCalls: 4, budget: { image_credit: 4, usd_micros: 3, video_second: 5 } } });
  const full = await f.repo.grantApproval(owner, { runId: run.id, planDigest: run.planDigest, pricingVersion: run.plan.pricingVersion,
    allowedTools: owner.permissions, limits: { maxToolCalls: 3, budget: { image_credit: 4, usd_micros: 3, video_second: 5 } }, expiresAt: 2000 });
  assert.equal(sessionApprovalValidity(full, run, owner, 1000), "active");
  assert.equal(sessionApprovalValidity({ ...full, limits: { maxToolCalls: 4,
    budget: { image_credit: 6, usd_micros: 8, video_second: 9 } } }, run, owner, 1000), "active");
  for (const budget of [{ image_credit: 3, usd_micros: 100, video_second: 5 }, { image_credit: 4, video_second: 5 },
    { image_credit: 4, usd_micros: 3, video_second: 4 }, { image_credit: Number.MAX_SAFE_INTEGER + 1, usd_micros: 3, video_second: 5 }]) {
    assert.equal(sessionApprovalValidity({ ...full, limits: { ...full.limits, budget } }, run, owner, 1000), "scope_insufficient");
  }
  const partial = { ...full, limits: { ...full.limits, maxToolCalls: 2 } };
  assert.equal(sessionApprovalValidity(partial, run, owner, 1000), "scope_insufficient");
  assert.equal(sessionApprovalValidity({ ...full, allowedTools: ["image.generate"] }, run, owner, 1000), "scope_insufficient");
  const overflow = structuredClone(run);
  overflow.plan.actions[0].quote.image_credit = Number.MAX_SAFE_INTEGER;
  assert.equal(sessionApprovalValidity(full, overflow, owner, 1000), "scope_insufficient");
  assert.equal(sessionApprovalValidity({ ...partial, revokedAt: 999, expiresAt: 999 }, run, owner, 1000), "revoked");
  assert.equal(sessionApprovalValidity({ ...partial, expiresAt: 999 }, run, owner, 1000), "expired");
  assert.equal(sessionApprovalValidity(partial, { ...run, planDigest: "changed" }, owner, 1000), "plan_changed");
  assert.equal(sessionApprovalValidity(partial, { ...run, status: "cancelled" }, owner, 1000), "run_closed");
  assert.equal(sessionApprovalValidity(partial, run, { ...owner, permissions: [] }, 1000), "permission_missing");
});
