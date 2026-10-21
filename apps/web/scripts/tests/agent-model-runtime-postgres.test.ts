import assert from "node:assert/strict";
import test from "node:test";
import { createHash, randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { AgentError, type ActorContext, type LeaseToken, type ModelReply, type Plan } from "../../lib/agent/contracts";
import { PrismaAgentRepository } from "../../lib/agent/prisma-repository";
import { buildModelRequest } from "../../lib/agent/model-client";
import type { AgentRepository } from "../../lib/agent/repository";
import { runAgent } from "../../lib/agent/runner";
import { ToolRegistry } from "../../lib/agent/tools/registry";
import type { PreparedJsonSampler, SamplerOptions } from "../../lib/agent-model/contracts";
import { createDeepSeekJsonSampler } from "../../lib/agent-model/sampler";
import type { ModelLedger } from "../../lib/agent-model-ledger/contracts";
import { PrismaModelLedger } from "../../lib/agent-model-ledger/repository";
import { createPersistentModelExecutor } from "../../lib/agent-model-runtime/executor";
import { withIsolatedAgentPostgres } from "./helpers/isolated-agent-postgres";

const policy = { policyVersion: "runtime-policy-v1", inputTokensPerByte: 1,
  fixedInputTokens: 4096, maxBodyBytes: 65536, cleanupTimeoutMs: 30000 } as const;
const endpoint = "https://api.deepseek.com/chat/completions" as const;
const reply: ModelReply = { assistantText: "private completed reply", toolCalls: [], finish: "completed" };
const usage = { prompt_tokens: 12, completion_tokens: 5, total_tokens: 17,
  prompt_cache_hit_tokens: 0, prompt_cache_miss_tokens: 12 };
const failure = (code: string) => (error: unknown) => {
  assert.ok(error instanceof Error);
  assert.equal(error.message, code);
  return true;
};

function response(value: ModelReply = reply, reportedUsage: object | null = usage): Response {
  return new Response(JSON.stringify({ object: "chat.completion", id: "offline-request", model: "deepseek-flash",
    choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: JSON.stringify(value) } }],
    ...(reportedUsage === null ? {} : { usage: reportedUsage }) }), {
    status: 200, headers: { "Content-Type": "application/json" },
  });
}

type Transport = NonNullable<SamplerOptions["transport"]>;
type Fixture = Awaited<ReturnType<ReturnType<typeof makeFixtureFactory>>>;

test("真实隔离 PostgreSQL：持久模型门与崩溃恢复", { timeout: 240000 }, async t => {
  await withIsolatedAgentPostgres(async url => {
    const clients: PrismaClient[] = [];
    const client = () => {
      const item = new PrismaClient({ datasourceUrl: url, log: [] });
      clients.push(item);
      return item;
    };
    const a = client(), b = client();
    const coreA = new PrismaAgentRepository(a), coreB = new PrismaAgentRepository(b);
    const ledgerA = new PrismaModelLedger(a), ledgerB = new PrismaModelLedger(b);
    const makeFixture = makeFixtureFactory(a, coreA);

    function sampler(transport: Transport, credential?: (signal: AbortSignal) => Promise<string>) {
      return createDeepSeekJsonSampler({ endpoint, model: "deepseek-flash", maxTokens: 128,
        maxRequestBytes: 65536, maxResponseBytes: 65536, timeoutMs: 30000, cleanupGraceMs: 1000,
        credential: credential ?? (async () => "offline-fixture-credential"), transport });
    }
    function runtime(repository: AgentRepository, ledger: ModelLedger, prepared: PreparedJsonSampler) {
      return createPersistentModelExecutor({ repository, ledger, sampler: prepared, policy });
    }
    async function request(f: Fixture, repository: AgentRepository = coreA, token = f.token) {
      const turn = await repository.getOrBeginModelTurn(token);
      return { turn, value: buildModelRequest(await repository.load(f.session, f.run.id), turn.id) };
    }
    async function authorize(f: Fixture, authorizationClient = ledgerA) {
      const current = await coreA.load(f.session, f.run.id);
      return authorizationClient.authorize(f.session, { runId: f.run.id, clientRequestId: "model-auth",
        expectedRunRevision: current.run.revision, planDigest: current.run.planDigest,
        provider: "deepseek", model: "deepseek-flash", policyVersion: policy.policyVersion,
        maxRequests: 4, maxInputTokens: 10_000_000, maxOutputTokens: 10_000,
        expiresAt: Date.now() + 600_000 });
    }
    async function takeover(f: Fixture, repository = coreB): Promise<LeaseToken> {
      await a.agentRun.update({ where: { id: f.run.id }, data: { lease_expires_at: new Date(0) } });
      const token = await repository.claimLease(f.worker, f.run.id, `replacement-${randomUUID()}`, 60000);
      assert.ok(token);
      return token;
    }
    const count = (runId: string) => a.agentModelAttempt.count({ where: { run_id: runId } });
    async function waitForBlockedRun() {
      for (let i = 0; i < 200; i++) {
        const rows = await a.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM pg_stat_activity
          WHERE wait_event_type = 'Lock' AND query LIKE '%"AgentRun"%'`;
        if (Number(rows[0].n) > 0) return;
        await new Promise(resolve => setTimeout(resolve, 10));
      }
      throw Error("isolated_lock_wait_not_observed");
    }
    async function abortUnderRunLock<T>(runId: string, start: (signal: AbortSignal) => Promise<T>): Promise<PromiseSettledResult<T>> {
      let locked!: () => void, unlock!: () => void;
      const acquired = new Promise<void>(resolve => { locked = resolve; });
      const barrier = new Promise<void>(resolve => { unlock = resolve; });
      const holding = a.$transaction(async tx => {
        await tx.$queryRaw`SELECT id FROM "AgentRun" WHERE id = ${runId} FOR UPDATE`;
        locked();
        await barrier;
      }, { timeout: 15000 });
      const controller = new AbortController();
      let settled: Promise<PromiseSettledResult<T>> | null = null;
      try {
        await Promise.race([acquired, holding.then(() => { throw Error("isolated_lock_not_acquired"); })]);
        settled = start(controller.signal).then(value => ({ status: "fulfilled" as const, value }),
          reason => ({ status: "rejected" as const, reason }));
        await waitForBlockedRun();
        controller.abort();
      } finally {
        controller.abort();
        unlock();
        await holding;
        if (settled) await settled;
      }
      assert.ok(settled);
      return settled;
    }
    function assertAborted<T>(result: PromiseSettledResult<T>): void {
      assert.equal(result.status, "rejected");
      if (result.status === "rejected") assert.equal(result.reason instanceof Error ? result.reason.message : "", "request_aborted");
    }

    try {
      for (const name of (await readdir(path.resolve("prisma/migrations"))).filter(name => /^\d/.test(name)).sort()) {
        const sql = (await readFile(path.join(path.resolve("prisma/migrations"), name, "migration.sql"), "utf8"))
          .replace(/^\s*--.*$/gm, "");
        for (const statement of sql.split(";").map(part => part.trim()).filter(Boolean)) {
          try { await a.$executeRawUnsafe(statement); }
          catch { throw Error("isolated_full_migration_chain_failed"); }
        }
      }

      await t.test("没有独立模型授权时零凭据、零transport、零attempt", async () => {
        const f = await makeFixture();
        const { turn, value } = await request(f);
        let credentials = 0, sends = 0;
        const s = sampler(async () => { sends++; return response(); }, async () => { credentials++; return "offline"; });
        const result = await runtime(coreA, ledgerA, s).execute(f.token, turn.id, value);
        assert.deepEqual(result, { kind: "blocked", reason: "authorization_required" });
        assert.equal(credentials, 0); assert.equal(sends, 0); assert.equal(await count(f.run.id), 0);
      });

      await t.test("可信前置未发送只释放token，同turn显式resume也不自动重试", async () => {
        const f = await makeFixture(); await authorize(f); await coreA.releaseLease(f.token);
        let credentials = 0, sends = 0;
        const s = sampler(async () => { sends++; return response(); }, async () => { credentials++; throw Error("offline_preflight_failure"); });
        const deps = { repository: coreA, persistentModel: runtime(coreA, ledgerA, s), tools: new ToolRegistry([]) };
        assert.equal((await runAgent(deps, { actor: f.worker, runId: f.run.id, workerId: "preflight" })).reason, "model_not_submitted");
        const snapshot = await ledgerA.readSnapshot(f.session, f.run.id);
        assert.equal(snapshot.attempts[0].state, "not_submitted");
        assert.equal(snapshot.accounting.requestAttempts, 1);
        assert.equal(snapshot.accounting.inputTokensDecimal, "0");
        assert.equal(snapshot.accounting.outputTokensDecimal, "0");
        const current = await coreA.load(f.session, f.run.id);
        await coreA.resumeRun(f.session, f.run.id, current.run.revision);
        assert.equal((await runAgent(deps, { actor: f.worker, runId: f.run.id, workerId: "preflight-resume" })).reason, "model_not_submitted");
        assert.equal(credentials, 1); assert.equal(sends, 0); assert.equal(await count(f.run.id), 1);
        assert.equal((await coreA.load(f.session, f.run.id)).run.modelCalls, 1);
      });

      await t.test("实际transport抛错记unknown，重建及显式resume都不重发", async () => {
        const f = await makeFixture(); await authorize(f); await coreA.releaseLease(f.token);
        let sends = 0;
        const s = sampler(async () => { sends++; throw Error("offline_transport_failure"); });
        const tools = new ToolRegistry([]);
        assert.equal((await runAgent({ repository: coreA, persistentModel: runtime(coreA, ledgerA, s), tools },
          { actor: f.worker, runId: f.run.id, workerId: "transport-unknown" })).reason, "usage_unresolved");
        const fresh = new PrismaAgentRepository(client()), freshLedger = new PrismaModelLedger(client());
        const current = await fresh.load(f.session, f.run.id);
        await fresh.resumeRun(f.session, f.run.id, current.run.revision);
        assert.equal((await runAgent({ repository: fresh, persistentModel: runtime(fresh, freshLedger, s), tools },
          { actor: f.worker, runId: f.run.id, workerId: "unknown-resume" })).reason, "usage_unresolved");
        const snapshot = await freshLedger.readSnapshot(f.session, f.run.id);
        assert.equal(snapshot.attempts[0].state, "unknown");
        assert.equal(snapshot.accounting.unresolved, true);
        assert.equal(snapshot.accounting.requestAttempts, 1); assert.equal(sends, 1);
      });

      await t.test("合法HTTP里的非法action回复保存固定失败与usage，不产生工具意图", async () => {
        const f = await makeFixture(); await authorize(f); await coreA.releaseLease(f.token);
        let sends = 0;
        const s = sampler(async () => { sends++; return response({ assistantText: "", toolCalls: [{ toolCallId: "forged-call",
          actionKey: "read", toolName: "catalog.read", input: { text: "changed action input" } }] }); });
        const result = await runAgent({ repository: coreA, persistentModel: runtime(coreA, ledgerA, s), tools: new ToolRegistry([]) },
          { actor: f.worker, runId: f.run.id, workerId: "invalid-action" });
        assert.equal(result.reason, "model_failed");
        const snapshot = await ledgerA.readSnapshot(f.session, f.run.id);
        const attempt = await ledgerA.readAttempt(f.session, f.run.id, snapshot.attempts[0].id);
        assert.equal(attempt.evidence?.kind, "response_received");
        if (attempt.evidence?.kind === "response_received") {
          assert.deepEqual(attempt.evidence.outcome, { kind: "failure", code: "invalid_completion" });
          assert.equal(attempt.evidence.usage?.state, "complete");
        }
        assert.equal((await coreA.load(f.session, f.run.id)).steps.length, 0);
        assert.equal(sends, 1);
      });

      await t.test("完整回执先入账再存 core；同一 turn 不重复发送或计数", async () => {
        const f = await makeFixture(); await authorize(f);
        const { turn, value } = await request(f);
        const seen: string[] = [];
        const s = sampler(async (_url, outbound) => { seen.push(outbound.body); return response(); });
        const result = await runtime(coreA, ledgerA, s).execute(f.token, turn.id, value);
        assert.deepEqual(result, { kind: "reply", reply });
        assert.equal(seen.length, 1);
        const snap = await ledgerB.readSnapshot(f.session, f.run.id);
        assert.equal(snap.accounting.requestAttempts, 1);
        const attempt = await ledgerB.readAttempt(f.session, f.run.id, snap.attempts[0].id);
        assert.equal(attempt.state, "response_received");
        assert.equal(attempt.requestVersion, "agent-model-compiler-v1:deepseek-json-v1");
        assert.equal(createHash("sha256").update(seen[0], "utf8").digest("hex"), attempt.requestDigest);
        assert.equal((await coreB.load(f.session, f.run.id)).turns.at(-1)?.status, "sampling");
        assert.equal(result.kind, "reply");
        if (result.kind !== "reply") throw Error("missing_model_reply");
        await coreA.saveModelTurn(f.token, turn.id, result.reply);
        assert.equal((await coreB.load(f.session, f.run.id)).turns.at(-1)?.status, "saved");
        assert.equal((await coreB.load(f.session, f.run.id)).run.modelCalls, 1);
        assert.equal(await count(f.run.id), 1);
      });

      await t.test("双 client 同一 prepared turn 并发只有一个 dispatch 和 transport", async () => {
        const f = await makeFixture(); await authorize(f);
        const { turn, value } = await request(f);
        let sends = 0;
        const s = sampler(async () => { sends++; return response(); });
        const outcomes = await Promise.all([
          runtime(coreA, ledgerA, s).execute(f.token, turn.id, value),
          runtime(coreB, ledgerB, s).execute(f.token, turn.id, value),
        ]);
        assert.equal(sends, 1); assert.equal(await count(f.run.id), 1);
        assert.ok(outcomes.some(item => item.kind === "reply"));
        assert.equal((await ledgerA.readSnapshot(f.session, f.run.id)).accounting.requestAttempts, 1);
      });

      await t.test("实际并发wake与过期接管不重发；晚回receipt仍需显式解除attention", async () => {
        const f = await makeFixture(); await authorize(f); await coreA.releaseLease(f.token);
        let entered!: () => void, release!: (value: Response) => void, sends = 0;
        const observed = new Promise<void>(resolve => { entered = resolve; });
        const transport = new Promise<Response>(resolve => { release = resolve; });
        const s = sampler(async () => { sends++; entered(); return transport; });
        const tools = new ToolRegistry([]);
        const first = runAgent({ repository: coreA, persistentModel: runtime(coreA, ledgerA, s), tools },
          { actor: f.worker, runId: f.run.id, workerId: "concurrent-original", leaseMs: 60000 });
        const settled = first.then(value => ({ ok: true as const, value }), error => ({ ok: false as const, error }));
        try {
          await Promise.race([observed, settled.then(() => { throw Error("transport_not_entered"); })]);
          const concurrent = await runAgent({ repository: coreB, persistentModel: runtime(coreB, ledgerB, s), tools },
            { actor: f.worker, runId: f.run.id, workerId: "concurrent-current", leaseMs: 60000 });
          assert.equal(concurrent.reason, "not_claimed");
          await a.agentRun.update({ where: { id: f.run.id }, data: { lease_expires_at: new Date(0) } });
          const replacement = await runAgent({ repository: coreB, persistentModel: runtime(coreB, ledgerB, s), tools },
            { actor: f.worker, runId: f.run.id, workerId: "concurrent-replacement", leaseMs: 60000 });
          assert.equal(replacement.status, "attention");
          assert.equal(replacement.reason, "usage_unresolved");
          release(response());
          const original = await settled;
          assert.equal(original.ok, true);
          if (original.ok) assert.equal(original.value.reason, "lease_lost");
          const fresh = new PrismaAgentRepository(client()), freshLedger = new PrismaModelLedger(client());
          assert.equal((await runAgent({ repository: fresh, persistentModel: runtime(fresh, freshLedger, s), tools },
            { actor: f.worker, runId: f.run.id, workerId: "ordinary-after-late" })).reason, "attention_required");
          const before = await fresh.load(f.session, f.run.id);
          assert.equal(before.turns.at(-1)?.status, "sampling");
          await fresh.resumeRun(f.session, f.run.id, before.run.revision);
          assert.equal((await runAgent({ repository: fresh, persistentModel: runtime(fresh, freshLedger, s), tools },
            { actor: f.worker, runId: f.run.id, workerId: "explicit-after-late" })).status, "completed");
          assert.equal(sends, 1); assert.equal(await count(f.run.id), 1);
          assert.equal((await fresh.load(f.session, f.run.id)).run.modelCalls, 1);
        } finally {
          release(response());
          await settled;
        }
      });

      await t.test("prepare 后异常保留 prepared；新 fence 可发原 attempt", async () => {
        const f = await makeFixture(); await authorize(f);
        const { turn, value } = await request(f);
        const gateFailure = new Proxy(ledgerA, { get(target, key, receiver) {
          if (key === "acquireDispatch") return async () => { throw Error("injected_gate_failure"); };
          const item = Reflect.get(target, key, receiver);
          return typeof item === "function" ? item.bind(target) : item;
        } }) as ModelLedger;
        let sends = 0;
        const s = sampler(async () => { sends++; return response(); });
        await assert.rejects(runtime(coreA, gateFailure, s).execute(f.token, turn.id, value), failure("model_repository_failure"));
        assert.equal(sends, 0); assert.equal(await count(f.run.id), 1);
        const first = (await ledgerB.readSnapshot(f.session, f.run.id)).attempts[0];
        assert.equal(first.state, "prepared");
        const replacement = await takeover(f);
        const restored = await runtime(coreB, ledgerB, s).execute(replacement, turn.id, value);
        assert.deepEqual(restored, { kind: "reply", reply });
        assert.equal(sends, 1); assert.equal((await ledgerA.readSnapshot(f.session, f.run.id)).attempts[0].id, first.id);
      });

      await t.test("gate 已提交后注入失败视为未知，重建不能重发", async () => {
        const f = await makeFixture(); await authorize(f);
        const { turn, value } = await request(f);
        const postGateFailure = new Proxy(ledgerA, { get(target, key, receiver) {
          if (key === "acquireDispatch") return async (...args: Parameters<ModelLedger["acquireDispatch"]>) => {
            await target.acquireDispatch(...args); throw Error("injected_after_gate");
          };
          const item = Reflect.get(target, key, receiver);
          return typeof item === "function" ? item.bind(target) : item;
        } }) as ModelLedger;
        let sends = 0;
        const s = sampler(async () => { sends++; return response(); });
        await assert.rejects(runtime(coreA, postGateFailure, s).execute(f.token, turn.id, value), failure("model_repository_failure"));
        assert.equal(sends, 0); assert.equal(await count(f.run.id), 1);
        const replacement = await takeover(f);
        const result = await runtime(coreB, ledgerB, s).execute(replacement, turn.id, value);
        assert.deepEqual(result, { kind: "blocked", reason: "usage_unresolved" });
        assert.equal(sends, 0); assert.equal((await ledgerB.readSnapshot(f.session, f.run.id)).attempts[0].state, "submitting");
      });

      await t.test("回执持久化失败不保存 core、不重发且向上返回固定错误", async () => {
        const f = await makeFixture(); await authorize(f);
        const { turn, value } = await request(f);
        const receiptFailure = new Proxy(ledgerA, { get(target, key, receiver) {
          if (key === "recordEvidence") return async () => { throw Error("injected_receipt_failure"); };
          const item = Reflect.get(target, key, receiver);
          return typeof item === "function" ? item.bind(target) : item;
        } }) as ModelLedger;
        let sends = 0;
        const s = sampler(async () => { sends++; return response(); });
        await assert.rejects(runtime(coreA, receiptFailure, s).execute(f.token, turn.id, value),
          failure("model_receipt_persistence_failed"));
        assert.equal(sends, 1); assert.equal((await coreB.load(f.session, f.run.id)).turns.at(-1)?.status, "sampling");
        const replacement = await takeover(f);
        assert.deepEqual(await runtime(coreB, ledgerB, s).execute(replacement, turn.id, value),
          { kind: "blocked", reason: "usage_unresolved" });
        assert.equal(sends, 1); assert.equal(await count(f.run.id), 1);
      });

      await t.test("receipt 已存而 core save 失败：新 client 只读原 completion 恢复", async () => {
        const f = await makeFixture(); await authorize(f);
        let sends = 0;
        const s = sampler(async () => { sends++; return response(); });
        await coreA.releaseLease(f.token);
        const failedCore = new Proxy(coreA, { get(target, key, receiver) {
          if (key === "saveModelTurn") return async () => { throw new AgentError("repository_failure"); };
          const item = Reflect.get(target, key, receiver);
          return typeof item === "function" ? item.bind(target) : item;
        } }) as AgentRepository;
        const tools = new ToolRegistry([]);
        await assert.rejects(runAgent({ repository: failedCore, persistentModel: runtime(failedCore, ledgerA, s), tools },
          { actor: f.worker, runId: f.run.id, workerId: "save-failure" }), failure("repository_failure"));
        assert.equal((await coreB.load(f.session, f.run.id)).turns.at(-1)?.status, "sampling");
        assert.equal(sends, 1); assert.equal(await count(f.run.id), 1);
        const restored = await runAgent({ repository: coreB, persistentModel: runtime(coreB, ledgerB, s), tools },
          { actor: f.worker, runId: f.run.id, workerId: "restored-save" });
        assert.equal(restored.status, "completed"); assert.equal(sends, 1);
        assert.equal((await coreA.load(f.session, f.run.id)).turns.at(-1)?.status, "saved");
      });

      await t.test("完整 receipt 之后撤销或过期仍可恢复，prepare/gate 不再调用", async () => {
        for (const change of ["revoke", "expire"] as const) {
          const f = await makeFixture(); const auth = await authorize(f);
          const { turn, value } = await request(f);
          let sends = 0, prepares = 0, gates = 0;
          const s = sampler(async () => { sends++; return response(); });
          assert.equal((await runtime(coreA, ledgerA, s).execute(f.token, turn.id, value)).kind, "reply");
          if (change === "revoke") await ledgerA.revoke(f.session, f.run.id, auth.authorization.id);
          else {
            await a.$executeRaw`UPDATE "AgentModelAuthorization" SET expires_at = created_at + INTERVAL '1 millisecond' WHERE id = ${auth.authorization.id}`;
            const [clock] = await a.$queryRaw<{ expired: boolean }[]>`SELECT expires_at <= clock_timestamp() AS expired FROM "AgentModelAuthorization" WHERE id = ${auth.authorization.id}`;
            assert.equal(clock.expired, true);
          }
          const replacement = await takeover(f);
          const spyLedger = new Proxy(ledgerB, { get(target, key, receiver) {
            if (key === "prepareAttempt") return async () => { prepares++; throw Error("prepare_must_not_run"); };
            if (key === "acquireDispatch") return async () => { gates++; throw Error("gate_must_not_run"); };
            const item = Reflect.get(target, key, receiver);
            return typeof item === "function" ? item.bind(target) : item;
          } }) as ModelLedger;
          assert.deepEqual(await runtime(coreB, spyLedger, s).execute(replacement, turn.id, value), { kind: "reply", reply });
          assert.equal(prepares, 0); assert.equal(gates, 0); assert.equal(sends, 1);
        }
      });

      await t.test("提交后 lease 到期、新 fence、取消和换计划只可记事实，不可保存旧 core", async t2 => {
        for (const scenario of ["expired", "new_fence", "cancelled", "changed_plan"] as const) {
          await t2.test(scenario, async () => {
            const f = await makeFixture(); await authorize(f);
            const { turn, value } = await request(f);
            let entered!: () => void, finish!: (result: Response) => void;
            const transportEntered = new Promise<void>(resolve => { entered = resolve; });
            const late = new Promise<Response>(resolve => { finish = resolve; });
            let sends = 0;
            const s = sampler(async () => { sends++; entered(); return late; });
            const pending = runtime(coreA, ledgerA, s).execute(f.token, turn.id, value);
            await transportEntered;
            if (scenario === "expired" || scenario === "new_fence") {
              await a.agentRun.update({ where: { id: f.run.id }, data: { lease_expires_at: new Date(0) } });
              if (scenario === "new_fence") assert.ok(await coreB.claimLease(f.worker, f.run.id, "new-fence", 60000));
            } else if (scenario === "cancelled") await coreB.cancelRun(f.session, f.run.id);
            else {
              const before = await coreB.load(f.session, f.run.id);
              await coreB.replacePlan(f.session, f.run.id, before.run.revision, { ...f.plan, revision: 2,
                actions: [{ ...f.plan.actions[0], input: { text: "new planned input" } }] });
            }
            finish(response());
            const result = await pending;
            assert.deepEqual(result, { kind: "blocked", reason: scenario === "expired" || scenario === "new_fence"
              ? "lease_lost" : scenario === "cancelled" ? "run_closed" : "plan_changed" });
            const receipt = (await ledgerB.readSnapshot(f.session, f.run.id)).attempts[0];
            assert.equal(receipt.state, "response_received");
            assert.equal((await coreB.load(f.session, f.run.id)).turns.at(-1)?.status, "sampling");
            assert.equal(sends, 1); assert.equal(await count(f.run.id), 1);
          });
        }
      });

      await t.test("同 turn 修改请求或策略固定冲突，原 attempt 不被替换", async () => {
        const f = await makeFixture(); await authorize(f);
        const historical = await coreA.getOrBeginModelTurn(f.token);
        await coreA.saveModelTurn(f.token, historical.id, { assistantText: "historical result", toolCalls: [], finish: "waiting_review" });
        await coreA.resumeRun(f.session, f.run.id, (await coreA.load(f.session, f.run.id)).run.revision);
        const { turn, value } = await request(f);
        let sends = 0;
        const s = sampler(async () => { sends++; return response(); });
        assert.equal((await runtime(coreA, ledgerA, s).execute(f.token, turn.id, value)).kind, "reply");
        const changed = structuredClone(value);
        changed.history[0].assistantText = "changed historical data";
        assert.deepEqual(await runtime(coreA, ledgerA, s).execute(f.token, turn.id, changed),
          { kind: "blocked", reason: "request_conflict" });
        const changedPolicy = { ...policy, fixedInputTokens: policy.fixedInputTokens + 1 };
        assert.deepEqual(await createPersistentModelExecutor({ repository: coreA, ledger: ledgerA, sampler: s,
          policy: changedPolicy }).execute(f.token, turn.id, value), { kind: "blocked", reason: "request_conflict" });
        assert.equal(await count(f.run.id), 1);
        assert.equal(sends, 1);
      });

      await t.test("缺 usage 或实际超额保留事实但不生成工具意图", async () => {
        for (const reported of [null, { ...usage, prompt_tokens: 20_000_000, total_tokens: 20_000_005,
          prompt_cache_miss_tokens: 20_000_000 }]) {
          const f = await makeFixture(); await authorize(f);
          const { turn, value } = await request(f);
          const s = sampler(async () => response(reply, reported));
          assert.deepEqual(await runtime(coreA, ledgerA, s).execute(f.token, turn.id, value),
            { kind: "blocked", reason: reported === null ? "usage_unresolved" : "usage_overage" });
          const core = await coreB.load(f.session, f.run.id);
          assert.equal(core.turns.at(-1)?.status, "sampling");
          assert.equal(core.steps.length, 0);
          assert.equal((await ledgerB.readSnapshot(f.session, f.run.id)).attempts[0].state, "response_received");
        }
      });

      await t.test("普通 wake 不解除 attention；可信原句柄晚回后显式 resume 消费 receipt", async () => {
        const f = await makeFixture(); await authorize(f);
        let entered!: () => void, finish!: (result: Response) => void;
        const transportEntered = new Promise<void>(resolve => { entered = resolve; });
        const pendingResponse = new Promise<Response>(resolve => { finish = resolve; });
        let sends = 0;
        const s = sampler(async () => { sends++; entered(); return pendingResponse; });
        const { turn, value } = await request(f);
        const work = runtime(coreA, ledgerA, s).execute(f.token, turn.id, value);
        await transportEntered;
        const pendingAttempt = (await ledgerA.readSnapshot(f.session, f.run.id)).attempts[0];
        await ledgerA.markUnknown(f.token, pendingAttempt.id);
        assert.equal((await ledgerB.readAttempt(f.session, f.run.id, pendingAttempt.id)).state, "unknown");
        await coreA.setStatus(f.token, "attention");
        const tools = new ToolRegistry([]);
        const ordinary = await runAgent({ repository: coreB, persistentModel: runtime(coreB, ledgerB, s), tools },
          { actor: f.worker, runId: f.run.id, workerId: "ordinary-wake" });
        assert.equal(ordinary.reason, "not_claimed");
        finish(response());
        assert.deepEqual(await work, { kind: "blocked", reason: "run_closed" });
        await coreA.releaseLease(f.token);
        const before = await runAgent({ repository: coreB, persistentModel: runtime(coreB, ledgerB, s), tools },
          { actor: f.worker, runId: f.run.id, workerId: "attention-wake" });
        assert.equal(before.reason, "attention_required");
        assert.equal((await coreA.load(f.session, f.run.id)).turns.at(-1)?.status, "sampling");
        await coreB.resumeRun(f.session, f.run.id, (await coreB.load(f.session, f.run.id)).run.revision);
        const resumed = await runAgent({ repository: coreB, persistentModel: runtime(coreB, ledgerB, s), tools },
          { actor: f.worker, runId: f.run.id, workerId: "resumed-wake" });
        assert.equal(resumed.status, "completed"); assert.equal(sends, 1); assert.equal(await count(f.run.id), 1);
      });

      await t.test("真实行锁等待中停止：新 turn 不留下计数，事务结束后可立即接管", async () => {
        const f = await makeFixture();
        const before = await coreA.load(f.session, f.run.id);
        assertAborted(await abortUnderRunLock(f.run.id, signal => coreB.getOrBeginModelTurn(f.token, signal)));
        const after = await coreA.load(f.session, f.run.id);
        assert.equal(after.run.modelCalls, before.run.modelCalls);
        assert.deepEqual(after.turns, before.turns);
        const original = await coreB.getOrBeginModelTurn(f.token);
        assert.equal(original.index, 0);
      });

      await t.test("真实行锁等待中停止：save reply 回滚，原 sampling turn 可继续", async () => {
        const f = await makeFixture();
        const { turn } = await request(f);
        const before = await coreA.load(f.session, f.run.id);
        assertAborted(await abortUnderRunLock(f.run.id, signal => coreB.saveModelTurn(f.token, turn.id, reply, signal)));
        assert.deepEqual(await coreA.load(f.session, f.run.id), before);
        await coreB.saveModelTurn(f.token, turn.id, reply);
        assert.equal((await coreA.load(f.session, f.run.id)).turns.at(-1)?.status, "saved");
      });

      await t.test("真实行锁等待中停止：claim 无租约副作用且等待事务结束", async () => {
        const f = await makeFixture();
        await coreA.releaseLease(f.token);
        const before = await coreA.load(f.session, f.run.id);
        assertAborted(await abortUnderRunLock(f.run.id, signal =>
          coreB.claimLease(f.worker, f.run.id, "aborted-claim", 60000, signal)));
        assert.deepEqual(await coreA.load(f.session, f.run.id), before);
        const next = await coreB.claimLease(f.worker, f.run.id, "valid-claim", 60000);
        assert.ok(next);
        assert.equal((await coreA.load(f.session, f.run.id)).run.lease?.workerId, "valid-claim");
      });
    } finally {
      for (const item of clients) await item.$disconnect();
    }
  });
  console.log("agent_model_runtime_postgres_stopped_and_cleaned");
});

function makeFixtureFactory(client: PrismaClient, repository: PrismaAgentRepository) {
  return async function makeFixture() {
    const userId = randomUUID();
    const session: ActorContext = { userId, source: "session", permissions: ["agent.model.authorize", "catalog.read"] };
    const worker: ActorContext = { userId, source: "worker", permissions: ["agent.model.execute", "catalog.read"] };
    await client.user.create({ data: { id: userId } });
    const thread = await repository.createThread(session);
    const plan: Plan = { revision: 1, pricingVersion: "runtime-policy-v1", actions: [
      { actionKey: "read", toolName: "catalog.read", input: { text: "private original input" }, quote: {}, requiresApproval: false },
    ] };
    const run = await repository.createRun(session, { threadId: thread.id, clientRequestId: randomUUID(), plan,
      limits: { maxModelCalls: 2, maxToolCalls: 1, budget: {} } });
    const token = (await repository.claimLease(worker, run.id, "original-worker", 60000))!;
    return { session, worker, plan, run, token };
  };
}
