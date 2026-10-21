import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { PrismaAgentRepository } from "../../lib/agent/prisma-repository";
import { digest } from "../../lib/agent/policy";
import type { ActorContext, Plan } from "../../lib/agent/contracts";
import { PrismaModelLedger } from "../../lib/agent-model-ledger/repository";
import type { AuthorizeInput, PrepareInput } from "../../lib/agent-model-ledger/contracts";
import { withIsolatedAgentPostgres } from "./helpers/isolated-agent-postgres";

const requestDigest = digest({ version: "lock-test-v1", messages: ["private fixture"] });

test("真实 PostgreSQL 锁序、中止回滚与模型账本约束", { timeout: 180_000 }, async t => {
  await withIsolatedAgentPostgres(async url => {
    const clients: PrismaClient[] = [];
    const client = () => {
      const db = new PrismaClient({ datasourceUrl: url, log: [] });
      clients.push(db);
      return db;
    };
    const a = client(), b = client(), holder = client(), monitor = client();
    const coreA = new PrismaAgentRepository(a), coreB = new PrismaAgentRepository(b);
    const ledgerA = new PrismaModelLedger(a), ledgerB = new PrismaModelLedger(b);

    async function fixture() {
      const userId = randomUUID();
      const session: ActorContext = { userId, source: "session", permissions: ["agent.model.authorize", "catalog.read"] };
      const worker: ActorContext = { userId, source: "worker", permissions: ["agent.model.execute"] };
      await a.user.create({ data: { id: userId } });
      const thread = await coreA.createThread(session);
      const plan: Plan = { revision: 1, pricingVersion: "policy-v1", actions: [
        { actionKey: "read", toolName: "catalog.read", input: { text: "private fixture" }, quote: {}, requiresApproval: false },
      ] };
      const run = await coreA.createRun(session, { threadId: thread.id, clientRequestId: randomUUID(), plan,
        limits: { maxModelCalls: 8, maxToolCalls: 1, budget: {} } });
      const authorizationInput: AuthorizeInput = {
        runId: run.id, clientRequestId: randomUUID(), expectedRunRevision: run.revision, planDigest: run.planDigest,
        provider: "deepseek", model: "deepseek-flash", policyVersion: "policy-v1",
        maxRequests: 4, maxInputTokens: 80, maxOutputTokens: 40, expiresAt: Date.now() + 600_000,
      };
      const authorization = (await ledgerA.authorize(session, authorizationInput)).authorization;
      const token = (await coreA.claimLease(worker, run.id, "worker-lock-test", 60_000))!;
      const turn = await coreA.beginModelTurn(token);
      const prepare: PrepareInput = {
        turnId: turn.id, authorizationId: authorization.id, authorizationRevision: authorization.revision,
        requestDigest, requestVersion: "lock-test-v1", provider: "deepseek", model: "deepseek-flash",
        policyVersion: "policy-v1", reservedInputTokens: 10, reservedOutputTokens: 5,
      };
      return { session, worker, run, plan, authorization, token, turn, prepare };
    }

    // 观察 PostgreSQL 后端确实在等待 User 行锁；不以固定 sleep 猜测竞争窗口。
    async function waitForBlocked(count: number) {
      const deadline = Date.now() + 5_000;
      while (Date.now() < deadline) {
        const [row] = await monitor.$queryRaw<{ blocked: number }[]>`
          SELECT count(DISTINCT activity.pid)::int AS blocked
          FROM pg_stat_activity AS activity
          JOIN pg_locks AS lock ON lock.pid = activity.pid
          WHERE activity.wait_event_type = 'Lock' AND NOT lock.granted
            AND activity.query LIKE '%"User"%'
            AND activity.pid <> pg_backend_pid()`;
        if (row.blocked >= count) return;
        await new Promise(resolve => setTimeout(resolve, 25));
      }
      throw new Error("expected_user_row_lock_wait_not_observed");
    }

    async function withUserBarrier<T>(userId: string, work: (release: () => void) => Promise<T>): Promise<T> {
      let release!: () => void;
      let held!: () => void;
      const released = new Promise<void>(resolve => { release = resolve; });
      const locked = new Promise<void>(resolve => { held = resolve; });
      const holding = holder.$transaction(async tx => {
        await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;
        held();
        await released;
      }, { maxWait: 5_000, timeout: 15_000 });
      try {
        await locked;
        return await work(release);
      } finally {
        release();
        await holding;
      }
    }

    try {
      const migrations = path.resolve("prisma/migrations");
      for (const name of (await readdir(migrations)).filter(name => /^\d/.test(name)).sort()) {
        const sql = (await readFile(path.join(migrations, name, "migration.sql"), "utf8")).replace(/^\s*--.*$/gm, "");
        for (const statement of sql.split(";").map(part => part.trim()).filter(Boolean)) {
          try { await a.$executeRawUnsafe(statement); }
          catch { throw new Error("isolated_full_migration_chain_failed"); }
        }
      }

      await t.test("锁等待中 abort 后等待事务真正结束且无副作用", async () => {
        const f = await fixture();
        const beforeRun = await a.agentRun.findUniqueOrThrow({ where: { id: f.run.id } });
        const before = await ledgerA.readSnapshot(f.session, f.run.id);
        const controller = new AbortController();
        await withUserBarrier(f.session.userId, async release => {
          const writing = ledgerB.prepareAttempt(f.token, f.prepare, controller.signal);
          // 立即安装拒绝处理，避免在屏障观察期间出现未处理 rejection。
          const settled = writing.then(value => ({ ok: true as const, value }), error => ({ ok: false as const, error }));
          await waitForBlocked(1);
          controller.abort();
          release();
          const result = await settled;
          assert.equal(result.ok, false);
          if (!result.ok) {
            assert.ok(result.error instanceof Error);
            assert.equal(result.error.message, "request_aborted");
          }
        });
        assert.deepEqual(await ledgerA.readSnapshot(f.session, f.run.id), before);
        assert.equal(await a.agentModelAttempt.count({ where: { run_id: f.run.id } }), 0);
        const afterRun = await a.agentRun.findUniqueOrThrow({ where: { id: f.run.id } });
        assert.deepEqual(afterRun, beforeRun);
      });

      await t.test("core 取消、授权撤销、改计划与 gate 共用锁：先到者决定结果", async () => {
        for (const kind of ["cancel", "revoke", "plan"] as const) {
          for (const first of ["gate", "mutation"] as const) {
            const f = await fixture();
            const prepared = await ledgerA.prepareAttempt(f.token, f.prepare);
            const current = await coreA.load(f.session, f.run.id);
            const mutation = () => kind === "cancel"
              ? coreB.cancelRun(f.session, f.run.id)
              : kind === "revoke"
                ? ledgerB.revoke(f.session, f.run.id, f.authorization.id)
                : coreB.replacePlan(f.session, f.run.id,
                  current.run.revision, { ...f.plan, revision: 2, actions: [
                    { ...f.plan.actions[0], input: { text: "changed private fixture" } },
                  ] });
            // 在两个真实 waiter 都出现在 pg_stat_activity 后才释放屏障。
            const result = await withUserBarrier(f.session.userId, async release => {
              const one = first === "gate" ? ledgerA.acquireDispatch(f.token, prepared.attempt.id) : mutation();
              const oneSettled = one.then(value => ({ ok: true as const, value }), error => ({ ok: false as const, error }));
              await waitForBlocked(1);
              const two = first === "gate" ? mutation() : ledgerA.acquireDispatch(f.token, prepared.attempt.id);
              const twoSettled = two.then(value => ({ ok: true as const, value }), error => ({ ok: false as const, error }));
              await waitForBlocked(2);
              release();
              return { one: await oneSettled, two: await twoSettled };
            });
            assert.equal(result.one.ok, true, `${kind}/${first}: first lock waiter must win`);
            const gate = first === "gate" ? result.one : result.two;
            if (first === "gate") {
              assert.equal(gate.ok, true);
              if (gate.ok) assert.equal((gate.value as { kind: string }).kind, "dispatch");
              assert.equal(result.two.ok, true);
            } else {
              assert.equal(gate.ok, false);
              if (!gate.ok) {
                assert.ok(gate.error instanceof Error);
                assert.equal(gate.error.message, kind === "cancel" ? "run_closed"
                  : kind === "revoke" ? "authorization_revoked" : "plan_changed");
              }
            }
            const row = await a.agentModelAttempt.findUniqueOrThrow({ where: { id: prepared.attempt.id } });
            assert.equal(row.state, first === "gate" ? "submitting" : "prepared");
          }
        }
      });

      await t.test("数据库复合外键拒绝跨 owner/run/turn，CHECK 拒绝非法量和下标", async () => {
        const left = await fixture(), right = await fixture();
        const attempt = (await ledgerA.prepareAttempt(left.token, left.prepare)).attempt;
        const rejectConstraint = async (work: () => Promise<unknown>) => {
          // Prisma/PG 原始异常可能带 SQL 与连接内容，断言时不向测试输出传播。
          let rejected = false;
          try { await work(); } catch { rejected = true; }
          assert.equal(rejected, true, "database_constraint_did_not_reject");
        };
        await rejectConstraint(() => a.$executeRaw`
          UPDATE "AgentModelAuthorization" SET user_id = ${right.session.userId} WHERE id = ${left.authorization.id}`);
        await rejectConstraint(() => a.$executeRaw`
          UPDATE "AgentModelAuthorization" SET run_id = ${right.run.id} WHERE id = ${left.authorization.id}`);
        await rejectConstraint(() => a.$executeRaw`
          UPDATE "AgentModelAttempt" SET user_id = ${right.session.userId} WHERE id = ${attempt.id}`);
        await rejectConstraint(() => a.$executeRaw`
          UPDATE "AgentModelAttempt" SET run_id = ${right.run.id} WHERE id = ${attempt.id}`);
        await rejectConstraint(() => a.$executeRaw`
          UPDATE "AgentModelAttempt" SET turn_id = ${right.turn.id} WHERE id = ${attempt.id}`);
        await rejectConstraint(() => a.$executeRaw`
          UPDATE "AgentModelAuthorization" SET max_requests = 0 WHERE id = ${left.authorization.id}`);
        await rejectConstraint(() => a.$executeRaw`
          UPDATE "AgentModelAuthorization" SET max_input_tokens = -1 WHERE id = ${left.authorization.id}`);
        await rejectConstraint(() => a.$executeRaw`
          UPDATE "AgentModelAttempt" SET reserved_output_tokens = -1 WHERE id = ${attempt.id}`);
        await rejectConstraint(() => a.$executeRaw`
          UPDATE "AgentModelAttempt" SET attempt_index = -1 WHERE id = ${attempt.id}`);
        const gate = await ledgerA.acquireDispatch(left.token, attempt.id);
        assert.equal(gate.kind, "dispatch");
        await ledgerA.markUnknown(left.token, attempt.id);
        // CHECK 必须拒绝 SQL UNKNOWN；仅写 >0/regex/JSON等号会让NULL漏过。
        await rejectConstraint(() => a.$executeRaw`
          UPDATE "AgentModelAttempt" SET submission_fence = NULL WHERE id = ${attempt.id}`);
        await rejectConstraint(() => a.$executeRaw`
          UPDATE "AgentModelAttempt" SET evidence_digest = NULL WHERE id = ${attempt.id}`);
        await rejectConstraint(() => a.$executeRaw`
          UPDATE "AgentModelAttempt" SET evidence = '{}'::jsonb WHERE id = ${attempt.id}`);
        assert.equal((await a.agentModelAuthorization.findUniqueOrThrow({ where: { id: left.authorization.id } })).run_id, left.run.id);
        assert.equal((await a.agentModelAttempt.findUniqueOrThrow({ where: { id: attempt.id } })).turn_id, left.turn.id);
      });
    } finally {
      for (const db of clients) await db.$disconnect();
    }
  });
  console.log("agent_model_ledger_locks_postgres_stopped_and_cleaned");
});
