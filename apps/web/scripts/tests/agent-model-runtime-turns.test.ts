import assert from "node:assert/strict";
import test from "node:test";
import type { ActorContext, ModelReply, Plan } from "../../lib/agent/contracts";
import { MemoryAgentRepository } from "../../lib/agent/memory-repository";
import type { StoredRun } from "../../lib/agent/repository-base";

const actor: ActorContext = { userId: "turn-owner", source: "session", permissions: ["catalog.read"] };
const plan: Plan = { revision: 1, pricingVersion: "v1", actions: [{
  actionKey: "read", toolName: "catalog.read", input: { query: "fixture" }, quote: {}, requiresApproval: false,
}] };
const reply = (): ModelReply => ({ assistantText: "ready", toolCalls: [{
  toolCallId: "call-1", actionKey: "read", toolName: "catalog.read", input: { query: "fixture" },
}] });

// 用明确屏障覆盖等待期间输入变化与提交前停止，不以 sleep 推测顺序。
class ControlledRepository extends MemoryAgentRepository {
  beforeAtomic?: () => Promise<void>;
  afterChange?: () => void;
  protected async atomic<T>(owner: ActorContext, runId: string, change: (draft: StoredRun) => T, signal?: AbortSignal): Promise<T> {
    await this.beforeAtomic?.();
    return super.atomic(owner, runId, draft => { const result = change(draft); this.afterChange?.(); return result; }, signal);
  }
}

async function fixture(maxModelCalls = 1) {
  let now = 100;
  const repo = new ControlledRepository({ now: () => now });
  const run = await repo.createRun(actor, { threadId: "thread", clientRequestId: "request", plan,
    limits: { maxModelCalls, maxToolCalls: 2, budget: {} } });
  const token = (await repo.claimLease(actor, run.id, "worker", 100))!;
  return { repo, run, token, time: (value: number) => { now = value; } };
}

test("持久 turn 并发恢复复用同一 id，达到模型次数上限仍可恢复且不改 revision", async () => {
  const { repo, run, token } = await fixture();
  const first = await repo.getOrBeginModelTurn(token);
  const before = await repo.load(actor, run.id);
  const resumed = await Promise.all(Array.from({ length: 8 }, () => repo.getOrBeginModelTurn(token)));
  assert.ok(resumed.every(turn => turn.id === first.id));
  assert.equal(before.run.modelCalls, 1);
  assert.deepEqual(await repo.load(actor, run.id), before);
});

test("旧 beginModelTurn 继续按每次采样计数，持久入口不回补额度", async () => {
  const { repo, run, token } = await fixture(2);
  const first = await repo.beginModelTurn(token);
  assert.equal((await repo.beginModelTurn(token)).id, first.id);
  await assert.rejects(repo.beginModelTurn(token), /model_limit/);
  assert.equal((await repo.getOrBeginModelTurn(token)).id, first.id);
  assert.equal((await repo.load(actor, run.id)).run.modelCalls, 2);
});

test("未完成工具回合拒绝新 turn；已完成工具后仍检查新回合上限", async () => {
  const { repo, run, token } = await fixture();
  const turn = await repo.getOrBeginModelTurn(token);
  await repo.saveModelTurn(token, turn.id, reply());
  await assert.rejects(repo.getOrBeginModelTurn(token), /unfinished_turn/);
  const submitted = await repo.beginSubmission(token, "read", {}, "v1");
  await repo.recordOutcome(token, "read", submitted.step.attemptId, { kind: "succeeded", output: {} });
  const before = await repo.load(actor, run.id);
  await assert.rejects(repo.getOrBeginModelTurn(token), /model_limit/);
  assert.deepEqual(await repo.load(actor, run.id), before);
});

test("工具回合完成后创建下一个 turn，只为新回合再计一次", async () => {
  const { repo, run, token } = await fixture(2);
  const first = await repo.getOrBeginModelTurn(token);
  await repo.saveModelTurn(token, first.id, reply());
  const submitted = await repo.beginSubmission(token, "read", {}, "v1");
  await repo.recordOutcome(token, "read", submitted.step.attemptId, { kind: "succeeded", output: {} });
  const second = await repo.getOrBeginModelTurn(token);
  assert.notEqual(second.id, first.id);
  assert.equal(second.index, 1);
  assert.equal((await repo.getOrBeginModelTurn(token)).id, second.id);
  assert.equal((await repo.load(actor, run.id)).run.modelCalls, 2);
});

test("替换计划后的旧 sampling turn 不可复用或计数", async () => {
  const { repo, run, token } = await fixture();
  await repo.getOrBeginModelTurn(token);
  await repo.replacePlan(actor, run.id, (await repo.load(actor, run.id)).run.revision, { ...plan, revision: 2 });
  await repo.setStatus(token, "running");
  const before = await repo.load(actor, run.id);
  await assert.rejects(repo.getOrBeginModelTurn(token), /plan_changed/);
  assert.deepEqual(await repo.load(actor, run.id), before);
});

test("恢复检查当前租约 fence、到期时间和运行状态", async () => {
  const { repo, run, token, time } = await fixture();
  const turn = await repo.getOrBeginModelTurn(token);
  time(200);
  await assert.rejects(repo.getOrBeginModelTurn(token), /lease_lost/);
  const next = (await repo.claimLease(actor, run.id, "next-worker", 100))!;
  await assert.rejects(repo.getOrBeginModelTurn(token), /lease_lost/);
  assert.equal((await repo.getOrBeginModelTurn(next)).id, turn.id);
  await repo.setStatus(next, "attention");
  await assert.rejects(repo.getOrBeginModelTurn(next), /run_not_running/);
});

for (const point of ["before", "after_change"] as const) {
  test(`停止 ${point}：claim、创建 turn、保存 reply 全部零副作用`, async () => {
    for (const operation of ["claim", "begin", "save"] as const) {
      const { repo, run, token } = await fixture();
      const turn = operation === "save" ? await repo.beginModelTurn(token) : undefined;
      if (operation === "claim") await repo.releaseLease(token);
      const before = await repo.load(actor, run.id);
      const events = await repo.publicEvents(actor, run.id);
      const controller = new AbortController();
      if (point === "before") controller.abort();
      else repo.afterChange = () => controller.abort();
      const pending = operation === "claim" ? repo.claimLease(actor, run.id, "new-worker", 100, controller.signal)
        : operation === "begin" ? repo.getOrBeginModelTurn(token, controller.signal)
          : repo.saveModelTurn(token, turn!.id, reply(), controller.signal);
      await assert.rejects(pending, /request_aborted/);
      assert.deepEqual(await repo.load(actor, run.id), before);
      assert.deepEqual(await repo.publicEvents(actor, run.id), events);
    }
  });
}

test("等待存储锁时停止要等待实际操作结束，且不能留下 turn", async () => {
  const { repo, run, token } = await fixture();
  let release!: () => void;
  const barrier = new Promise<void>(resolve => { release = resolve; });
  repo.beforeAtomic = () => barrier;
  const before = await repo.load(actor, run.id);
  const controller = new AbortController();
  let settled = false;
  const pending = repo.getOrBeginModelTurn(token, controller.signal);
  void pending.then(() => { settled = true; }, () => { settled = true; });
  controller.abort();
  await Promise.resolve();
  assert.equal(settled, false);
  release();
  await assert.rejects(pending, /request_aborted/);
  assert.deepEqual(await repo.load(actor, run.id), before);
});

test("保存前快照 reply 与 lease，调用方在锁等待时修改对象不改变持久事实", async () => {
  const { repo, run, token } = await fixture();
  const turn = await repo.getOrBeginModelTurn(token);
  let release!: () => void;
  repo.beforeAtomic = () => new Promise<void>(resolve => { release = resolve; });
  const mutableToken = structuredClone(token);
  const mutableReply = reply();
  const pending = repo.saveModelTurn(mutableToken, turn.id, mutableReply, new AbortController().signal);
  mutableToken.fence = 999;
  mutableToken.actor.userId = "other-owner";
  mutableReply.assistantText = "changed";
  mutableReply.toolCalls[0].input.query = "changed";
  release();
  await pending;
  const saved = await repo.load(actor, run.id);
  assert.equal(saved.turns[0].assistantText, "ready");
  assert.equal(saved.steps[0].input.query, "fixture");
});

test("claim 在等待前快照 owner，返回的租约与锁定身份保持一致", async () => {
  const { repo, run, token } = await fixture();
  await repo.releaseLease(token);
  let release!: () => void;
  repo.beforeAtomic = () => new Promise<void>(resolve => { release = resolve; });
  const mutableActor = structuredClone(actor);
  const pending = repo.claimLease(mutableActor, run.id, "next-worker", 100, new AbortController().signal);
  mutableActor.userId = "other-owner";
  release();
  const claimed = await pending;
  assert.equal(claimed?.actor.userId, actor.userId);
  assert.equal((await repo.load(actor, run.id)).run.lease?.workerId, "next-worker");
});

test("assertModelTurn 核验当前回合不创建 turn、计数、事件或 revision", async () => {
  const { repo, run, token } = await fixture();
  const turn = await repo.getOrBeginModelTurn(token);
  const before = await repo.load(actor, run.id);
  const events = await repo.publicEvents(actor, run.id);
  await repo.assertModelTurn(token, turn.id, turn.planDigest);
  await repo.assertModelTurn(token, turn.id, turn.planDigest);
  assert.deepEqual(await repo.load(actor, run.id), before);
  assert.deepEqual(await repo.publicEvents(actor, run.id), events);
});

for (const scenario of ["saved", "wrong_turn", "wrong_plan", "expired", "old_fence", "attention", "aborted", "after_change"] as const) {
  test(`assertModelTurn 拒绝 ${scenario} 且不留下副作用`, async () => {
    const { repo, run, token, time } = await fixture(2);
    const turn = await repo.getOrBeginModelTurn(token);
    const controller = new AbortController();
    let expected = /turn_conflict/;
    if (scenario === "saved") {
      await repo.saveModelTurn(token, turn.id, reply());
      const submitted = await repo.beginSubmission(token, "read", {}, "v1");
      await repo.recordOutcome(token, "read", submitted.step.attemptId, { kind: "succeeded", output: {} });
    }
    if (scenario === "wrong_plan") expected = /plan_changed/;
    if (scenario === "expired" || scenario === "old_fence") {
      time(200); expected = /lease_lost/;
      if (scenario === "old_fence") await repo.claimLease(actor, run.id, "new-worker", 100);
    }
    if (scenario === "attention") { await repo.setStatus(token, "attention"); expected = /run_not_running/; }
    if (scenario === "aborted" || scenario === "after_change") {
      expected = /request_aborted/;
      if (scenario === "aborted") controller.abort();
      else repo.afterChange = () => controller.abort();
    }
    const before = await repo.load(actor, run.id);
    const events = await repo.publicEvents(actor, run.id);
    await assert.rejects(repo.assertModelTurn(token, scenario === "wrong_turn" ? "other-turn" : turn.id,
      scenario === "wrong_plan" ? "other-plan" : turn.planDigest, controller.signal), expected);
    assert.deepEqual(await repo.load(actor, run.id), before);
    assert.deepEqual(await repo.publicEvents(actor, run.id), events);
  });
}

test("assertModelTurn 拒绝替换计划后的旧 sampling 回合", async () => {
  const { repo, run, token } = await fixture();
  const turn = await repo.getOrBeginModelTurn(token);
  await repo.replacePlan(actor, run.id, (await repo.load(actor, run.id)).run.revision, { ...plan, revision: 2 });
  await repo.setStatus(token, "running");
  const before = await repo.load(actor, run.id);
  await assert.rejects(repo.assertModelTurn(token, turn.id, turn.planDigest), /plan_changed/);
  assert.deepEqual(await repo.load(actor, run.id), before);
});
