import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import type { ActorContext, LeaseToken } from "../../lib/agent/contracts";
import { MemoryAgentRepository } from "../../lib/agent/memory-repository";
import { FakeModel, type PersistentModelExecutor } from "../../lib/agent/model-client";
import { runAgent } from "../../lib/agent/runner";
import { ToolRegistry } from "../../lib/agent/tools/registry";

const tools = new ToolRegistry([]);
async function fixture(repo = new MemoryAgentRepository()) {
  const actor: ActorContext = { userId: randomUUID(), source: "session", permissions: ["agent.model.execute"] };
  const run = await repo.createRun(actor, { threadId: "thread", clientRequestId: randomUUID(), plan: { revision: 1,
    pricingVersion: "v1", actions: [] }, limits: { maxModelCalls: 1, maxToolCalls: 1, budget: {} } });
  const options = { actor, runId: run.id, workerId: "runtime-worker", leaseMs: 60000 };
  return { repo, actor, run, options };
}
test("明确模式选择：两个或没有模型执行口在仓储IO前拒绝", async () => {
  let io = 0;
  const repository = new Proxy({}, { get() { io++; throw Error("unexpected_repository_io"); } }) as MemoryAgentRepository;
  const persistentModel: PersistentModelExecutor = { execute: async () => ({ kind: "blocked", reason: "authorization_required" }) };
  const options = { actor: { userId: "u", source: "session" as const, permissions: [] }, runId: "r", workerId: "w" };
  for (const model of [undefined, new FakeModel([])]) {
    await assert.rejects(() => runAgent({ repository, tools, ...(model ? { model, persistentModel } : {}) }, options), /invalid_model_mode/);
  }
  assert.equal(io, 0);
});
test("持久阻塞保持attention；显式resume后同turn恢复不增加modelCalls", async () => {
  const f = await fixture();
  let replies = false, seen = 0;
  const persistentModel: PersistentModelExecutor = { execute: async (_token, _turnId, request) => {
    seen++;
    assert.ok(Object.isFrozen(request) && Object.isFrozen(request.plan) && Object.isFrozen(request.history));
    return replies ? { kind: "reply", reply: { assistantText: "done", toolCalls: [], finish: "completed" } }
      : { kind: "blocked", reason: "authorization_required" };
  } };
  const deps = { repository: f.repo, persistentModel, tools };
  assert.equal((await runAgent(deps, f.options)).reason, "authorization_required");
  assert.equal((await f.repo.load(f.actor, f.run.id)).run.modelCalls, 1);
  replies = true;
  assert.equal((await runAgent(deps, f.options)).reason, "attention_required");
  assert.equal(seen, 1);
  const before = await f.repo.load(f.actor, f.run.id);
  await f.repo.resumeRun(f.actor, f.run.id, before.run.revision);
  assert.equal((await runAgent(deps, f.options)).status, "completed");
  assert.equal(seen, 2);
  assert.equal((await f.repo.load(f.actor, f.run.id)).run.modelCalls, 1);
});
test("停止时不丢弃已经提交的claim结果，实际等待并释放lease", async () => {
  let release!: () => void, claimed!: () => void;
  const held = new Promise<void>(resolve => { claimed = resolve; });
  const barrier = new Promise<void>(resolve => { release = resolve; });
  class LateClaim extends MemoryAgentRepository {
    override async claimLease(actor: ActorContext, runId: string, workerId: string, ttlMs: number, signal?: AbortSignal): Promise<LeaseToken | null> {
      const token = await super.claimLease(actor, runId, workerId, ttlMs, signal);
      claimed(); await barrier; return token;
    }
  }
  const f = await fixture(new LateClaim()), controller = new AbortController();
  let finished = false, models = 0;
  const working = runAgent({ repository: f.repo, tools, persistentModel: { execute: async () => { models++; throw Error("must_not_model"); } } },
    { ...f.options, signal: controller.signal }).finally(() => { finished = true; });
  await held; controller.abort(); await Promise.resolve();
  assert.equal(finished, false);
  release();
  assert.equal((await working).reason, "request_aborted");
  const snapshot = await f.repo.load(f.actor, f.run.id);
  assert.equal(snapshot.run.lease, null);
  assert.equal(snapshot.run.modelCalls, 0);
  assert.equal(snapshot.turns.length, 0);
  assert.equal(models, 0);
});
test("持久端口返回前停止不save，也不吞成invalid_model_reply", async () => {
  const f = await fixture(), controller = new AbortController();
  const result = await runAgent({ repository: f.repo, tools, persistentModel: { execute: async () => {
    controller.abort(); return { kind: "reply", reply: { assistantText: "late", toolCalls: [] } };
  } } }, { ...f.options, signal: controller.signal });
  assert.equal(result.reason, "request_aborted");
  assert.equal((await f.repo.load(f.actor, f.run.id)).turns[0].status, "sampling");
  assert.equal((await f.repo.load(f.actor, f.run.id)).run.lease, null);
});
