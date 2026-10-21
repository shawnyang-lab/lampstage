import assert from "node:assert/strict";
import test from "node:test";
import type { ActorContext, Plan } from "../../lib/agent/contracts";
import { MemoryAgentRepository } from "../../lib/agent/memory-repository";

const actor: ActorContext = { userId: "user-a", source: "session", permissions: ["image.generate"] };
const plan: Plan = {
  revision: 1, pricingVersion: "price-1", actions: ["first", "second"].map(actionKey => ({
    actionKey, toolName: "image.generate", input: { assetRef: actionKey, prompt: "private-text" },
    quote: { image_credit: 1 }, requiresApproval: true,
  })),
};

async function fixture(max = 2) {
  let now = 100;
  const repo = new MemoryAgentRepository({ now: () => now });
  const run = await repo.createRun(actor, { threadId: "thread-1", clientRequestId: "request-1", plan,
    limits: { maxModelCalls: 4, maxToolCalls: max, budget: { image_credit: max } } });
  const approval = await repo.grantApproval(actor, { runId: run.id, planDigest: run.planDigest,
    pricingVersion: "price-1", allowedTools: ["image.generate"], expiresAt: 1000,
    limits: { maxToolCalls: max, budget: { image_credit: max } } });
  const lease = (await repo.claimLease(actor, run.id, "worker-a", 100))!;
  const turn = await repo.beginModelTurn(lease);
  await repo.saveModelTurn(lease, turn.id, { assistantText: "private answer", toolCalls: plan.actions.map((a, i) => ({
    toolCallId: `call-${i}`, actionKey: a.actionKey, toolName: a.toolName, input: a.input,
  })) });
  return { repo, run, approval, lease, time: (value: number) => { now = value; } };
}

test("并发重复请求创建同一个 run；相同键不同输入冲突", async () => {
  const repo = new MemoryAgentRepository();
  const input = { threadId: "thread", clientRequestId: "same", plan,
    limits: { maxModelCalls: 4, maxToolCalls: 2, budget: { image_credit: 2 } } };
  const runs = await Promise.all(Array.from({ length: 10 }, () => repo.createRun(actor, input)));
  assert.equal(new Set(runs.map(r => r.id)).size, 1);
  await assert.rejects(repo.createRun(actor, { ...input, plan: { ...plan, pricingVersion: "changed" } }), /idempotency_conflict/);
});

test("同一 step/attempt 并发只产生一个提交门槛和一份预留", async () => {
  const { repo, run, lease } = await fixture();
  const attempts = await Promise.all(Array.from({ length: 10 }, () => repo.beginSubmission(lease, "first", { image_credit: 1 }, "price-1")));
  assert.equal(attempts.filter(r => r.kind === "dispatch").length, 1);
  assert.equal(new Set(attempts.map(r => r.step.attemptId)).size, 1);
  const saved = await repo.load(actor, run.id);
  assert.equal(saved.reservations.length, 1);
  assert.equal(saved.run.toolCalls, 1);
});

test("最后一次额度并发竞争只允许一个动作；失败不留下部分预留", async () => {
  const { repo, run, lease } = await fixture(1);
  const results = await Promise.allSettled(["first", "second"].map(key => repo.beginSubmission(lease, key, { image_credit: 1 }, "price-1")));
  assert.equal(results.filter(r => r.status === "fulfilled").length, 1);
  const snapshot = await repo.load(actor, run.id);
  assert.equal(snapshot.run.toolCalls, 1);
  assert.equal(snapshot.reservations.length, 1);
  assert.equal(snapshot.steps.filter(s => s.status === "planned").length, 1);
});

test("审批自身的最后一次额度也原子竞争，不能仅依赖 run 上限", async () => {
  const { repo, run, lease, approval } = await fixture(2);
  await repo.revokeApproval(actor, run.id, approval.id);
  await repo.grantApproval(actor, { runId: run.id, planDigest: run.planDigest, pricingVersion: "price-1",
    allowedTools: ["image.generate"], expiresAt: 1000, limits: { maxToolCalls: 1, budget: { image_credit: 1 } } });
  const results = await Promise.allSettled(["first", "second"].map(key => repo.beginSubmission(lease, key, { image_credit: 1 }, "price-1")));
  assert.equal(results.filter(r => r.status === "fulfilled").length, 1);
});

test("输入、报价和审批变化都拒绝执行", async () => {
  const { repo, run, lease, approval } = await fixture();
  await assert.rejects(repo.beginSubmission(lease, "first", { image_credit: 2 }, "price-1"), /quote_changed/);
  await assert.rejects(repo.beginSubmission(lease, "first", { image_credit: 1 }, "price-2"), /quote_changed/);
  await repo.revokeApproval(actor, run.id, approval.id);
  await assert.rejects(repo.beginSubmission(lease, "first", { image_credit: 1 }, "price-1"), /approval_revoked/);
  const snapshot = await repo.load(actor, run.id);
  await repo.replacePlan(actor, run.id, snapshot.run.revision, { ...plan, revision: 2,
    actions: plan.actions.map(a => ({ ...a, input: { assetRef: "changed" } })) });
  await assert.rejects(repo.beginSubmission(lease, "first", { image_credit: 1 }, "price-1"), /plan_changed|run_not_running/);
  assert.equal((await repo.load(actor, run.id)).reservations.length, 0);
});

test("到期授权与无 tool 权限阻止预留", async () => {
  const { repo, run, lease, time } = await fixture();
  time(1000);
  const next = (await repo.claimLease(actor, run.id, "worker-b", 100))!;
  await assert.rejects(repo.beginSubmission(next, "first", { image_credit: 1 }, "price-1"), /approval_expired/);
  await repo.releaseLease(next);
  const restricted = (await repo.claimLease({ ...actor, permissions: [] }, run.id, "restricted", 100))!;
  await assert.rejects(repo.beginSubmission(restricted, "first", { image_credit: 1 }, "price-1"), /tool_forbidden/);
  await assert.rejects(repo.beginSubmission(lease, "first", { image_credit: 1 }, "price-1"), /lease_lost/);
});

test("跨账户身份不能读写 run、审批和公开事件；Worker 不能创建审批", async () => {
  const { repo, run } = await fixture();
  const other = { ...actor, userId: "user-b" };
  await assert.rejects(repo.load(other, run.id), /not_found/);
  await assert.rejects(repo.publicEvents(other, run.id), /not_found/);
  await assert.rejects(repo.claimLease(other, run.id, "evil", 100), /not_found/);
  await assert.rejects(repo.cancelRun(other, run.id), /not_found/);
  const request = { runId: run.id, planDigest: run.planDigest, pricingVersion: "price-1", allowedTools: ["image.generate"],
    expiresAt: 1000, limits: { maxToolCalls: 1, budget: { image_credit: 1 } } };
  await assert.rejects(repo.grantApproval(other, request), /not_found/);
  await assert.rejects(repo.grantApproval({ ...actor, source: "worker" }, request), /human_approval_required/);
});

test("未完成的工具回合阻止重新采样模型", async () => {
  const { repo, run, lease } = await fixture();
  // 第一个回合仍有未执行调用，不能偷偷开始新的模型回合。
  await assert.rejects(repo.beginModelTurn(lease), /unfinished_turn/);
  const before = await repo.load(actor, run.id);
  assert.equal(before.turns.length, 1);
  assert.equal(before.steps.length, 2);
});

test("坏回合的第二个调用不合法时，第一个调用也不能部分保存", async () => {
  const repo = new MemoryAgentRepository({ now: () => 100 });
  const run = await repo.createRun(actor, { threadId: "thread", clientRequestId: "invalid-turn", plan,
    limits: { maxModelCalls: 3, maxToolCalls: 2, budget: { image_credit: 2 } } });
  const lease = (await repo.claimLease(actor, run.id, "worker", 100))!;
  const turn = await repo.beginModelTurn(lease);
  const calls = plan.actions.map((a, i) => ({ toolCallId: `call-${i}`, actionKey: a.actionKey, toolName: a.toolName, input: a.input }));
  calls[1] = { ...calls[1], input: { approved: true } };
  await assert.rejects(repo.saveModelTurn(lease, turn.id, { assistantText: "private", toolCalls: calls }), /unsafe_private_data/);
  const snapshot = await repo.load(actor, run.id);
  assert.equal(snapshot.steps.length, 0);
  assert.equal(snapshot.turns[0].status, "sampling");
  assert.equal(snapshot.turns[0].calls.length, 0);
});

test("额度不足与调用次数不足分别阻止提交", async () => {
  const { repo, run, lease, approval } = await fixture(2);
  await repo.revokeApproval(actor, run.id, approval.id);
  await repo.grantApproval(actor, { runId: run.id, planDigest: run.planDigest, pricingVersion: "price-1",
    allowedTools: ["image.generate"], expiresAt: 1000, limits: { maxToolCalls: 10, budget: { image_credit: 1 } } });
  const results = await Promise.allSettled(["first", "second"].map(key => repo.beginSubmission(lease, key, { image_credit: 1 }, "price-1")));
  assert.equal(results.filter(r => r.status === "fulfilled").length, 1);
  const rejected = results.find(r => r.status === "rejected") as PromiseRejectedResult;
  assert.match(rejected.reason.message, /budget_exhausted/);
});

test("已知 job 不接受未提交结论；unknown 缺权威证据不释放预算", async () => {
  const pending = await fixture();
  const { step } = await pending.repo.beginSubmission(pending.lease, "first", { image_credit: 1 }, "price-1");
  await pending.repo.recordOutcome(pending.lease, "first", step.attemptId, { kind: "pending", jobId: "known-job", nextCheckAt: 200 });
  await assert.rejects(pending.repo.recordOutcome(pending.lease, "first", step.attemptId,
    { kind: "failed", code: "absent", disposition: "not_submitted" }), /invalid_submission_evidence/);
  assert.equal((await pending.repo.load(actor, pending.run.id)).reservations[0].status, "reserved");
  const unknown = await fixture();
  const started = await unknown.repo.beginSubmission(unknown.lease, "first", { image_credit: 1 }, "price-1");
  await unknown.repo.recordOutcome(unknown.lease, "first", started.step.attemptId, { kind: "unknown" });
  await assert.rejects(unknown.repo.recordOutcome(unknown.lease, "first", started.step.attemptId,
    { kind: "failed", code: "absent", disposition: "not_submitted" }), /invalid_submission_evidence/);
  assert.equal((await unknown.repo.load(actor, unknown.run.id)).reservations[0].status, "unknown");
});

test("无 output 的成功响应不成为完成记录", async () => {
  const { repo, lease, run } = await fixture();
  const { step } = await repo.beginSubmission(lease, "first", { image_credit: 1 }, "price-1");
  await assert.rejects(repo.recordOutcome(lease, "first", step.attemptId,
    { kind: "succeeded" } as never), /invalid_outcome/);
  assert.equal((await repo.load(actor, run.id)).steps[0].status, "submitting");
});

test("权威查询确认无提交后仅释放占用，重复结算不增加尝试额度", async () => {
  const { repo, lease, run } = await fixture(1);
  const { step } = await repo.beginSubmission(lease, "first", { image_credit: 1 }, "price-1");
  await repo.recordOutcome(lease, "first", step.attemptId, { kind: "unknown" });
  const outcome = { kind: "failed", code: "confirmed_absent", disposition: "not_submitted",
    noSubmissionEvidence: { source: "authoritative_lookup", attemptId: step.attemptId, reference: "lookup-record-1" } } as const;
  await repo.recordOutcome(lease, "first", step.attemptId, outcome);
  await repo.recordOutcome(lease, "first", step.attemptId, outcome);
  const snapshot = await repo.load(actor, run.id);
  assert.equal(snapshot.reservations[0].status, "released");
  assert.equal(snapshot.run.toolCalls, 1);
  await assert.rejects(repo.beginSubmission(lease, "second", { image_credit: 1 }, "price-1"), /tool_limit/);
});

test("旧 Worker 失去 lease 后不能写结果或进入提交窗口", async () => {
  const { repo, run, lease, time } = await fixture();
  const submitted = await repo.beginSubmission(lease, "first", { image_credit: 1 }, "price-1");
  time(201);
  const next = (await repo.claimLease(actor, run.id, "worker-b", 100))!;
  const existing = await repo.beginSubmission(next, "first", { image_credit: 1 }, "price-1");
  assert.equal(existing.kind, "existing");
  assert.equal(existing.step.attemptId, submitted.step.attemptId);
  await assert.rejects(repo.assertDispatch(lease, "first", submitted.step.attemptId), /lease_lost/);
  await assert.rejects(repo.assertDispatch(next, "first", submitted.step.attemptId), /submission_owned/);
  await assert.rejects(repo.recordOutcome(lease, "first", submitted.step.attemptId, { kind: "succeeded", output: {} }), /lease_lost/);
});

test("unknown 保留预算占用；重复结算幂等且尝试次数不回补", async () => {
  const { repo, run, lease } = await fixture(1);
  const { step } = await repo.beginSubmission(lease, "first", { image_credit: 1 }, "price-1");
  await repo.recordOutcome(lease, step.stepKey, step.attemptId, { kind: "unknown" });
  const unknown = await repo.load(actor, run.id);
  assert.equal(unknown.reservations[0].status, "unknown");
  assert.equal(unknown.run.status, "attention");
  const outcome = { kind: "succeeded", output: { artifactRef: "output-1" }, usage: { image_credit: 1 } } as const;
  await repo.recordOutcome(lease, step.stepKey, step.attemptId, outcome);
  await repo.recordOutcome(lease, step.stepKey, step.attemptId, outcome);
  await assert.rejects(repo.beginSubmission(lease, "second", { image_credit: 1 }, "price-1"), /tool_limit|budget_exhausted/);
  const saved = await repo.load(actor, run.id);
  assert.equal(saved.reservations[0].settledAmount, 1);
  assert.equal(saved.run.toolCalls, 1);
});

test("取消不释放已发请求预算；只能在原请求收敛后进入 cancelled", async () => {
  const { repo, run, lease } = await fixture();
  const { step } = await repo.beginSubmission(lease, "first", { image_credit: 1 }, "price-1");
  await repo.cancelRun(actor, run.id);
  await assert.rejects(repo.assertDispatch(lease, "first", step.attemptId), /run_not_running/);
  await assert.rejects(repo.beginSubmission(lease, "second", { image_credit: 1 }, "price-1"), /run_not_running/);
  assert.equal(await repo.finishCancellation(lease), false);
  assert.equal((await repo.load(actor, run.id)).reservations[0].status, "reserved");
  await repo.recordOutcome(lease, "first", step.attemptId, { kind: "succeeded", output: { artifactRef: "done" } });
  assert.equal(await repo.finishCancellation(lease), true);
  const saved = await repo.load(actor, run.id);
  assert.equal(saved.run.status, "cancelled");
  assert.equal(saved.reservations[0].status, "settled");
  assert.equal(saved.reservations[0].settlementBasis, "ceiling");
});

test("多单位预算独立比较，不能以美元额度抵图片次数", async () => {
  const repo = new MemoryAgentRepository({ now: () => 1 });
  const run = await repo.createRun(actor, { threadId: "thread", clientRequestId: "units", plan,
    limits: { maxModelCalls: 3, maxToolCalls: 2, budget: { usd_micros: 1000000 } } });
  await repo.grantApproval(actor, { runId: run.id, planDigest: run.planDigest, pricingVersion: "price-1",
    allowedTools: ["image.generate"], expiresAt: 1000, limits: { maxToolCalls: 2, budget: { image_credit: 2 } } });
  const lease = (await repo.claimLease(actor, run.id, "worker", 100))!;
  const turn = await repo.beginModelTurn(lease);
  await repo.saveModelTurn(lease, turn.id, { assistantText: "", toolCalls: [{ toolCallId: "call", actionKey: "first", toolName: "image.generate", input: plan.actions[0].input }] });
  await assert.rejects(repo.beginSubmission(lease, "first", { image_credit: 1 }, "price-1"), /budget_exhausted/);
});

test("公开事件仅安全枚举且快照不能反向修改仓库", async () => {
  const { repo, run, lease } = await fixture();
  const { step } = await repo.beginSubmission(lease, "first", { image_credit: 1 }, "price-1");
  await repo.recordOutcome(lease, "first", step.attemptId, { kind: "succeeded", output: { privateContent: "private-output" } });
  const events = await repo.publicEvents(actor, run.id);
  assert.doesNotMatch(JSON.stringify(events), /private|assetRef|prompt|output|input|approval/i);
  assert.deepEqual(events.map(e => e.seq), events.map((_, i) => i + 1));
  assert.deepEqual(await repo.publicEvents(actor, run.id, events[0].seq), events.slice(1));
  const snapshot = await repo.load(actor, run.id);
  snapshot.run.limits.maxToolCalls = 1000;
  snapshot.steps[0].input.assetRef = "tampered";
  assert.equal((await repo.load(actor, run.id)).run.limits.maxToolCalls, 2);
  assert.equal((await repo.load(actor, run.id)).steps[0].input.assetRef, "first");
});
