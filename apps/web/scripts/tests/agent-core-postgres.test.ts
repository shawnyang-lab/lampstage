import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { withIsolatedAgentPostgres } from "./helpers/isolated-agent-postgres";
import { PrismaAgentRepository } from "../../lib/agent/prisma-repository";
import type { BusinessPreparer } from "../../lib/agent/business-preparer";
import type { ActorContext, Plan, ReservationRef, SlotEvidence } from "../../lib/agent/contracts";
import { allocateReservationSlotsInTransaction, settleAgentReservationInTransaction } from "../../lib/agent/prisma-settlement";
import { reservationHeld, reservationUnresolved } from "../../lib/agent/policy";
import { runAgent } from "../../lib/agent/runner";
import { FakeModel } from "../../lib/agent/model-client";
import { ToolRegistry } from "../../lib/agent/tools/registry";

test("真实隔离 PostgreSQL：完整 migration、跨实例并发、事务准备器与重启恢复", { timeout: 120000 }, async t => {
  await withIsolatedAgentPostgres(async url => {
    const clients: PrismaClient[] = [];
    const client = () => { const c = new PrismaClient({ datasourceUrl: url, log: [] }); clients.push(c); return c; };
    const a = client(), b = client();
    try {
      const migrations = path.resolve("prisma/migrations");
      for (const name of (await readdir(migrations)).filter(n => /^\d/.test(n)).sort()) {
        const sql = (await readFile(path.join(migrations, name, "migration.sql"), "utf8")).replace(/^\s*--.*$/gm, "");
        for (const statement of sql.split(";").map(s => s.trim()).filter(Boolean)) await a.$executeRawUnsafe(statement);
      }
      await a.$executeRawUnsafe('CREATE TABLE "AgentTestJob" (id TEXT PRIMARY KEY, attempt_id TEXT UNIQUE NOT NULL REFERENCES "AgentStep"(attempt_id), approval_revision INT NOT NULL)');
      await a.$executeRawUnsafe('CREATE TABLE "AgentTestLedger" (entry_key TEXT PRIMARY KEY, job_id TEXT NOT NULL REFERENCES "AgentTestJob"(id), amount BIGINT NOT NULL)');
      const preparer = (fail = false): BusinessPreparer => async ({ tx, actor, step, approval, reservationRefs, reservations }) => {
        assert.equal(approval?.revision, step.approvalRevision);
        assert.equal(reservations[0].reservedAmount, step.quote.image_credit);
        const count = Number(step.input.count ?? 1);
        await allocateReservationSlotsInTransaction(tx, actor, reservationRefs[0], Array.from({ length: count }, (_, i) => ({
          slotAttemptId: `${step.attemptId}.${i}`, amount: 1,
        })));
        const jobId = `job-${step.attemptId}`;
        await tx.$executeRaw`INSERT INTO "AgentTestJob" (id, attempt_id, approval_revision) VALUES (${jobId}, ${step.attemptId}, ${approval!.revision})`;
        await tx.$executeRaw`INSERT INTO "AgentTestLedger" (entry_key, job_id, amount) VALUES (${`debit-${step.attemptId}`}, ${jobId}, ${-BigInt(count)})`;
        if (fail) throw new Error("injected_private_database_failure");
        return { jobId };
      };
      const repository = (c = a, fail = false) => new PrismaAgentRepository(c, { preparers: { "image.generate": preparer(fail) } });
      async function fixture(options: { maximum?: number; actions?: number; count?: number; fail?: boolean; c?: PrismaClient } = {}) {
        const count = options.count ?? 1, maximum = options.maximum ?? 1;
        const c = options.c ?? a;
        const actor: ActorContext = { userId: randomUUID(), source: "session", permissions: ["image.generate"] };
        await c.user.create({ data: { id: actor.userId } });
        const repo = repository(c, options.fail), other = repository(b);
        const thread = await repo.createThread(actor);
        const plan: Plan = { revision: 1, pricingVersion: "price-1", actions: Array.from({ length: options.actions ?? 1 }, (_, i) => ({
          actionKey: `step-${i}`, toolName: "image.generate", input: { count, prompt: "private-user-input" }, quote: { image_credit: count }, requiresApproval: true,
        })) };
        const input = { threadId: thread.id, clientRequestId: "request", plan, limits: { maxModelCalls: 5, maxToolCalls: maximum, budget: { image_credit: maximum * count } } };
        const run = await repo.createRun(actor, input);
        const approval = await repo.grantApproval(actor, { runId: run.id, planDigest: run.planDigest, pricingVersion: "price-1", allowedTools: ["image.generate"],
          expiresAt: Date.now() + 600000, limits: { maxToolCalls: maximum, budget: { image_credit: maximum * count } } });
        const token = (await repo.claimLease(actor, run.id, "first-worker", 60000))!;
        const turn = await repo.beginModelTurn(token);
        await repo.saveModelTurn(token, turn.id, { assistantText: "private-model-output", toolCalls: plan.actions.map((action, i) => ({
          toolCallId: `call-${i}`, actionKey: action.actionKey, toolName: action.toolName, input: action.input,
        })) });
        return { actor, repo, other, thread, input, run, approval, token, turn };
      }
      async function settle(c: PrismaClient, actor: ActorContext, ref: ReservationRef, evidence: SlotEvidence, fail = false) {
        return c.$transaction(async tx => {
          const result = await settleAgentReservationInTransaction(tx, actor, ref, evidence);
          if (result.changed && evidence.kind === "final" && evidence.releasedAmount) {
            await tx.$executeRaw`INSERT INTO "AgentTestLedger" (entry_key, job_id, amount) VALUES (${`refund-${evidence.slotAttemptId}`}, ${`job-${ref.attemptId}`}, ${BigInt(evidence.releasedAmount)})`;
          }
          if (fail) throw new Error("injected_settlement_failure");
          return result;
        });
      }
      const refOf = (runId: string, attemptId: string): ReservationRef => ({ runId, attemptId, unit: "image_credit" });
      const countRows = async (attemptId: string) => {
        const [row] = await a.$queryRaw<{ count: bigint }[]>`SELECT count(*) AS count FROM "AgentTestJob" WHERE attempt_id = ${attemptId}`;
        return Number(row.count);
      };

      await t.test("两 client 并发 10 次同请求只有一个 run；冲突与跨账户访问拒绝", async () => {
        const f = await fixture();
        const runs = await Promise.all(Array.from({ length: 10 }, (_, i) => (i % 2 ? f.repo : f.other).createRun(f.actor, { ...f.input, clientRequestId: "parallel" })));
        assert.equal(new Set(runs.map(r => r.id)).size, 1);
        assert.equal(await a.agentRun.count({ where: { thread_id: f.thread.id } }), 2);
        await assert.rejects(f.other.createRun(f.actor, { ...f.input, plan: { ...f.input.plan, pricingVersion: "changed" } }), /idempotency_conflict/);
        const stranger = { ...f.actor, userId: randomUUID() };
        await b.user.create({ data: { id: stranger.userId } });
        await assert.rejects(f.other.loadThread(stranger, f.thread.id), /not_found/);
        await assert.rejects(f.other.createRun(stranger, f.input), /not_found/);
        for (const operation of [() => f.other.load(stranger, f.run.id), () => f.other.publicEvents(stranger, f.run.id),
          () => f.other.cancelRun(stranger, f.run.id), () => f.other.claimLease(stranger, f.run.id, "x", 1000)]) await assert.rejects(operation, /not_found/);
      });
      await t.test("最后一次额度争用；10 次重复提交复用 job、slot 和单笔扣费", async () => {
        const f = await fixture({ actions: 2 });
        const results = await Promise.allSettled([f.repo.beginSubmission(f.token, "step-0", { image_credit: 1 }, "price-1"),
          f.other.beginSubmission(f.token, "step-1", { image_credit: 1 }, "price-1")]);
        assert.equal(results.filter(r => r.status === "fulfilled").length, 1);
        const state = await f.other.load(f.actor, f.run.id), step = state.steps.find(s => s.status === "submitting")!;
        const repeated = await Promise.all(Array.from({ length: 10 }, (_, i) => (i % 2 ? f.repo : f.other).beginSubmission(f.token, step.stepKey, { image_credit: 1 }, "price-1")));
        assert.ok(repeated.every(r => r.kind === "existing" && r.step.jobId === step.jobId));
        assert.equal(state.run.toolCalls, 1); assert.equal(state.reservations.length, 1); assert.equal(await countRows(step.attemptId), 1);
        const [ledger] = await a.$queryRaw<{ count: bigint; sum: bigint }[]>`SELECT count(*) AS count, sum(amount) AS sum FROM "AgentTestLedger" WHERE job_id = ${step.jobId}`;
        assert.equal(Number(ledger.count), 1); assert.equal(Number(ledger.sum), -1);
        assert.equal(step.approvalRevision, 1);
      });
      await t.test("准备器失败时预算、job、账务、step、事件一起回滚；缺少准备器失败关闭", async () => {
        const f = await fixture({ fail: true });
        const before = await f.repo.load(f.actor, f.run.id), events = await f.repo.publicEvents(f.actor, f.run.id);
        await assert.rejects(f.repo.beginSubmission(f.token, "step-0", { image_credit: 1 }, "price-1"), /^AgentError: repository_failure$/);
        assert.deepEqual(await f.repo.load(f.actor, f.run.id), before);
        assert.deepEqual(await f.repo.publicEvents(f.actor, f.run.id), events);
        assert.equal(await countRows(before.steps[0].attemptId), 0);
        assert.equal(await a.agentReservationSlot.count({ where: { run_id: f.run.id } }), 0);
        await assert.rejects(new PrismaAgentRepository(b).beginSubmission(f.token, "step-0", { image_credit: 1 }, "price-1"), /business_preparer_required/);
        assert.deepEqual(await f.repo.load(f.actor, f.run.id), before);
        const successful = await f.other.beginSubmission(f.token, "step-0", { image_credit: 1 }, "price-1");
        assert.equal(successful.kind, "dispatch"); assert.ok(successful.step.jobId);
      });
      await t.test("销毁 client 后完整模型回合、步骤、attempt 恢复；结果保存后重启不执行工具", async () => {
        const first = client();
        const f = await fixture({ c: first });
        const before = await f.repo.load(f.actor, f.run.id);
        await f.repo.releaseLease(f.token); await first.$disconnect();
        const second = client(), restored = repository(second);
        const state = await restored.load(f.actor, f.run.id);
        assert.deepEqual(state.turns, before.turns); assert.deepEqual(state.steps, before.steps);
        let executions = 0;
        const tools = new ToolRegistry([{ name: "image.generate", requiresApproval: true, validateInput: () => true,
          quote: () => ({ pricingVersion: "price-1", budget: { image_credit: 1 } }),
          execute: async context => {
            executions++; assert.equal(context.jobId, `job-${context.attemptId}`);
            await settle(second, f.actor, refOf(f.run.id, context.attemptId), { kind: "final", slotAttemptId: `${context.attemptId}.0`, reference: "trusted-final", settledAmount: 1, releasedAmount: 0 });
            return { kind: "succeeded", output: { artifactRef: "stored-private-result" } };
          } }]);
        const result = await runAgent({ repository: restored, tools, model: new FakeModel([]) }, { actor: f.actor, runId: f.run.id, workerId: "restore", maxToolCallsPerWake: 1 });
        // 工具结果已提交，下一次模型采样不可用；重启后人工恢复同一已保存回合。
        assert.equal(executions, 1); assert.equal(result.status, "attention");
        await second.$disconnect();
        const third = client(), finalRepo = repository(third), model = new FakeModel([{ assistantText: "done", toolCalls: [] }]);
        await finalRepo.resumeRun(f.actor, f.run.id, (await finalRepo.load(f.actor, f.run.id)).run.revision);
        const done = await runAgent({ repository: finalRepo, tools, model }, { actor: f.actor, runId: f.run.id, workerId: "final" });
        assert.equal(done.status, "completed"); assert.equal(executions, 1);
        assert.equal(model.requests[0].history[0].modelTurnId, f.turn.id);
        assert.equal(model.requests[0].history[0].results[0].attemptId, before.steps[0].attemptId);
      });
      await t.test("数据库时钟接管 submitting；旧 fence 无权提交/写回/释放，取消保留 unknown 预算", async () => {
        const f = await fixture();
        const decision = await f.repo.beginSubmission(f.token, "step-0", { image_credit: 1 }, "price-1");
        const step = decision.step;
        await a.agentRun.update({ where: { id: f.run.id }, data: { lease_expires_at: new Date(0) } });
        const next = (await f.other.claimLease(f.actor, f.run.id, "new-worker", 60000))!;
        assert.equal(next.fence, f.token.fence + 1);
        const afterClaim = await f.other.load(f.actor, f.run.id);
        await assert.rejects(f.repo.assertDispatch(f.token, step.stepKey, step.attemptId), /lease_lost/);
        await assert.rejects(f.repo.recordOutcome(f.token, step.stepKey, step.attemptId, { kind: "unknown" }), /lease_lost/);
        await f.repo.releaseLease(f.token);
        assert.deepEqual(await f.other.load(f.actor, f.run.id), afterClaim);
        assert.equal(await f.repo.claimLease(f.actor, f.run.id, "busy-worker", 60000), null);
        assert.deepEqual(await f.other.load(f.actor, f.run.id), afterClaim);
        assert.equal((await f.other.beginSubmission(next, step.stepKey, step.quote, "price-1")).kind, "existing");
        await assert.rejects(f.other.assertDispatch(next, step.stepKey, step.attemptId), /submission_owned/);
        await f.other.recordOutcome(next, step.stepKey, step.attemptId, { kind: "pending", jobId: step.jobId!, nextCheckAt: Date.now() + 30000 });
        await f.repo.cancelRun(f.actor, f.run.id);
        await f.other.recordOutcome(next, step.stepKey, step.attemptId, { kind: "unknown", jobId: step.jobId! });
        assert.equal(await f.other.finishCancellation(next), false);
        assert.equal(reservationHeld((await f.other.load(f.actor, f.run.id)).reservations[0]), 1);
        await assert.rejects(f.other.recordOutcome(next, step.stepKey, step.attemptId, { kind: "failed", code: "failed", disposition: "not_submitted",
          noSubmissionEvidence: { source: "authoritative_lookup", attemptId: step.attemptId, reference: "no-provider-call" } }), /invalid_submission_evidence/);
        await settle(b, f.actor, refOf(f.run.id, step.attemptId), { kind: "final", slotAttemptId: `${step.attemptId}.0`, reference: "refunded", settledAmount: 0, releasedAmount: 1 });
        await f.other.recordOutcome(next, step.stepKey, step.attemptId, { kind: "failed", code: "before_provider", disposition: "charged" });
        assert.equal(await f.other.finishCancellation(next), true);
        assert.equal((await f.other.load(f.actor, f.run.id)).steps[0].jobId, step.jobId);
      });
      await t.test("4 slots：2成功、1退款、1unknown；结算与业务退款同事务，迟到/重复证据不覆盖", async () => {
        const f = await fixture({ count: 4 });
        const { step } = await f.repo.beginSubmission(f.token, "step-0", { image_credit: 4 }, "price-1");
        const ref = refOf(f.run.id, step.attemptId);
        for (let i = 0; i < 2; i++) await settle(i ? b : a, f.actor, ref, { kind: "final", slotAttemptId: `${step.attemptId}.${i}`, reference: `success-${i}`, settledAmount: 1, releasedAmount: 0 });
        const refund: SlotEvidence = { kind: "final", slotAttemptId: `${step.attemptId}.2`, reference: "trusted-not-sent-refunded", settledAmount: 0, releasedAmount: 1 };
        const beforeFailure = await f.repo.load(f.actor, f.run.id);
        await assert.rejects(settle(b, f.actor, ref, refund, true), /injected_settlement_failure/);
        assert.deepEqual(await f.repo.load(f.actor, f.run.id), beforeFailure);
        await settle(a, f.actor, ref, refund);
        const unknown: SlotEvidence = { kind: "unknown", slotAttemptId: `${step.attemptId}.3`, reference: "provider-timeout" };
        await settle(a, f.actor, ref, unknown);
        await f.repo.recordOutcome(f.token, step.stepKey, step.attemptId, { kind: "unknown", jobId: step.jobId! });
        const state = await f.repo.load(f.actor, f.run.id), events = await f.repo.publicEvents(f.actor, f.run.id), r = state.reservations[0];
        assert.equal(r.reservedAmount, 4); assert.equal(r.settledAmount, 2); assert.equal(r.releasedAmount, 1);
        assert.equal(reservationUnresolved(r), 1); assert.equal(reservationHeld(r), 3); assert.equal(state.run.toolCalls, 1);
        assert.equal(r.status, "unknown");
        assert.equal((await settle(b, f.actor, ref, refund)).changed, false);
        assert.equal((await settle(b, f.actor, ref, unknown)).changed, false);
        await assert.rejects(settle(b, f.actor, ref, { ...refund, settledAmount: 1, releasedAmount: 0, reference: "late-success" }), /settlement_conflict/);
        await assert.rejects(f.repo.recordOutcome(f.token, step.stepKey, step.attemptId, { kind: "succeeded", output: {} }), /business_settlement_pending/);
        assert.deepEqual(await f.repo.load(f.actor, f.run.id), state);
        assert.deepEqual(await f.repo.publicEvents(f.actor, f.run.id), events);
        const [ledger] = await a.$queryRaw<{ sum: bigint; count: bigint }[]>`SELECT sum(amount) AS sum, count(*) AS count FROM "AgentTestLedger" WHERE job_id = ${step.jobId}`;
        assert.equal(Number(ledger.sum), -3); assert.equal(Number(ledger.count), 2);
        await settle(b, f.actor, ref, { kind: "final", slotAttemptId: `${step.attemptId}.3`, reference: "authoritative-success", settledAmount: 1, releasedAmount: 0 });
        await f.other.recordOutcome(f.token, step.stepKey, step.attemptId, { kind: "succeeded", output: { successfulSlots: 3 } });
        const settled = await f.repo.load(f.actor, f.run.id);
        assert.equal(settled.reservations[0].settledAmount, 3); assert.equal(settled.reservations[0].releasedAmount, 1);
        const finalEvents = await f.repo.publicEvents(f.actor, f.run.id);
        await f.other.recordOutcome(f.token, step.stepKey, step.attemptId, { kind: "succeeded", output: { successfulSlots: 3 } });
        assert.deepEqual(await f.repo.load(f.actor, f.run.id), settled);
        assert.deepEqual(await f.repo.publicEvents(f.actor, f.run.id), finalEvents);
        assert.deepEqual(finalEvents.map(e => e.seq), finalEvents.map((_, i) => i + 1));
        assert.equal(/private|prompt|job-|artifactRef|reference/.test(JSON.stringify(finalEvents)), false);
        assert.deepEqual(await f.repo.publicEvents(f.actor, f.run.id, 2), finalEvents.filter(e => e.seq > 2));
      });
      await t.test("业务 job 建立后供应商发送前明确失败：实际退款收敛，job 映射保留", async () => {
        const f = await fixture();
        const { step } = await f.repo.beginSubmission(f.token, "step-0", { image_credit: 1 }, "price-1");
        await settle(b, f.actor, refOf(f.run.id, step.attemptId), { kind: "final", slotAttemptId: `${step.attemptId}.0`, reference: "pre-provider-refund", settledAmount: 0, releasedAmount: 1 });
        await f.other.recordOutcome(f.token, step.stepKey, step.attemptId, { kind: "failed", disposition: "charged", code: "local_validation_failed" });
        const state = await f.repo.load(f.actor, f.run.id);
        assert.equal(state.steps[0].jobId, step.jobId); assert.equal(state.steps[0].status, "failed");
        assert.equal(state.reservations[0].settledAmount, 0); assert.equal(state.reservations[0].releasedAmount, 1); assert.equal(state.run.toolCalls, 1);
        assert.equal(await countRows(step.attemptId), 1);
      });
      await t.test("pending 重启只查原 job；没有权威结果时 unknown 继续占用", async () => {
        const f = await fixture();
        const { step } = await f.repo.beginSubmission(f.token, "step-0", { image_credit: 1 }, "price-1");
        await f.repo.recordOutcome(f.token, step.stepKey, step.attemptId, { kind: "pending", jobId: step.jobId!, nextCheckAt: 0 });
        await f.repo.releaseLease(f.token);
        let executions = 0, recoveries = 0;
        const tools = new ToolRegistry([{ name: "image.generate", requiresApproval: true, validateInput: () => true,
          quote: () => ({ pricingVersion: "price-1", budget: { image_credit: 1 } }),
          execute: async () => { executions++; return { kind: "unknown" }; },
          recover: async context => {
            recoveries++; assert.equal(context.jobId, step.jobId); assert.equal(context.attemptId, step.attemptId);
            return { kind: "unknown", jobId: context.jobId! };
          } }]);
        const fresh = repository(client());
        const result = await runAgent({ repository: fresh, tools, model: new FakeModel([]) }, { actor: f.actor, runId: f.run.id, workerId: "query-original" });
        assert.equal(executions, 0); assert.equal(recoveries, 1); assert.equal(result.status, "attention");
        const state = await fresh.load(f.actor, f.run.id);
        assert.equal(state.run.toolCalls, 1); assert.equal(reservationHeld(state.reservations[0]), 1);
        assert.equal(await countRows(step.attemptId), 1);
      });
      await t.test("只读零费用工具无需准备器；DB 保存实际零费用结果", async () => {
        const actor: ActorContext = { userId: randomUUID(), source: "session", permissions: ["catalog.read"] };
        await a.user.create({ data: { id: actor.userId } });
        const repo = new PrismaAgentRepository(a), thread = await repo.createThread(actor);
        const run = await repo.createRun(actor, { threadId: thread.id, clientRequestId: "read", limits: { maxModelCalls: 2, maxToolCalls: 1, budget: {} },
          plan: { revision: 1, pricingVersion: "free", actions: [{ actionKey: "read", toolName: "catalog.read", input: {}, quote: {}, requiresApproval: false }] } });
        let executions = 0;
        const tools = new ToolRegistry([{ name: "catalog.read", requiresApproval: false, validateInput: () => true,
          quote: () => ({ pricingVersion: "free", budget: {} }), execute: async () => { executions++; return { kind: "succeeded", output: { count: 2 } }; } }]);
        const result = await runAgent({ repository: repo, tools, model: new FakeModel([
          { assistantText: "read", toolCalls: [{ toolCallId: "read-call", actionKey: "read", toolName: "catalog.read", input: {} }] },
          { assistantText: "done", toolCalls: [] },
        ]) }, { actor, runId: run.id, workerId: "read-worker" });
        assert.equal(result.status, "completed"); assert.equal(executions, 1);
        const saved = await new PrismaAgentRepository(b).load(actor, run.id);
        assert.equal(saved.steps[0].businessManaged, false); assert.equal(saved.steps[0].jobId, null); assert.equal(saved.reservations.length, 0);
      });
      await t.test("审批 revision 持久化；撤销后 dispatch 拒绝；原 run 不能挂到他人线程", async () => {
        const f = await fixture();
        const { step } = await f.repo.beginSubmission(f.token, "step-0", { image_credit: 1 }, "price-1");
        await f.other.revokeApproval(f.actor, f.run.id, f.approval.id);
        await f.other.revokeApproval(f.actor, f.run.id, f.approval.id);
        assert.equal((await f.repo.load(f.actor, f.run.id)).approvals[0].revision, 2);
        await assert.rejects(f.repo.assertDispatch(f.token, step.stepKey, step.attemptId), /approval_revoked/);
        const stranger = await fixture();
        await assert.rejects(a.agentRun.update({ where: { id: f.run.id }, data: { thread_id: stranger.thread.id } }), { code: "P2003" });
        await assert.rejects(a.agentStep.update({ where: { attempt_id: step.attemptId }, data: { approval_id: stranger.approval.id } }), { code: "P2003" });
        await assert.rejects(a.agentReservation.updateMany({ where: { run_id: f.run.id }, data: { user_id: stranger.actor.userId } }), { code: "P2003" });
        await assert.rejects(a.agentReservation.updateMany({ where: { run_id: f.run.id }, data: { approval_id: stranger.approval.id } }), { code: "P2003" });
      });
    } finally {
      for (const c of clients) await c.$disconnect();
    }
  });
  console.log("agent_postgres_stopped_and_cleaned");
});
