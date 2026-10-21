import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { PrismaAgentRepository } from "../../lib/agent/prisma-repository";
import { digest } from "../../lib/agent/policy";
import type { ActorContext, LeaseToken, Plan } from "../../lib/agent/contracts";
import { PrismaModelLedger } from "../../lib/agent-model-ledger/repository";
import type { AuthorizeInput, ModelEvidence, PrepareInput } from "../../lib/agent-model-ledger/contracts";
import { withIsolatedAgentPostgres } from "./helpers/isolated-agent-postgres";

const requestDigest = digest({ version: "request-v1", messages: ["private fixture request"] });
const usage = (inputTokens = 7, outputTokens = 3) => ({
  source: "provider_reported" as const, state: "complete" as const,
  inputTokens, outputTokens, totalTokens: inputTokens + outputTokens,
  cacheHitTokens: 0, cacheMissTokens: inputTokens,
});
const response = (replyText = "private completion", reportedUsage: ReturnType<typeof usage> | null = usage()): ModelEvidence => ({
  kind: "response_received", requestDigest, providerRequestId: null, usage: reportedUsage,
  outcome: { kind: "completion", reply: { assistantText: replyText, toolCalls: [], finish: "waiting_review" } },
});
const noSend: ModelEvidence = {
  kind: "not_submitted", requestDigest, source: "connector_preflight", code: "connector_preflight_failed",
};
const unknown: ModelEvidence = { kind: "unknown", requestDigest, code: "connector_unknown" };

async function rejectsCode(work: () => Promise<unknown>, ...codes: string[]) {
  await assert.rejects(work, error => {
    assert.ok(error instanceof Error);
    assert.ok(codes.includes(error.message), `expected ${codes.join("/")}, received ${error.message}`);
    return true;
  });
}

test("真实隔离 PostgreSQL：模型授权、单次提交门与持久回执", { timeout: 180000 }, async t => {
  await withIsolatedAgentPostgres(async url => {
    const clients: PrismaClient[] = [];
    const client = () => {
      const result = new PrismaClient({ datasourceUrl: url, log: [] });
      clients.push(result);
      return result;
    };
    const a = client(), b = client();
    const coreA = new PrismaAgentRepository(a), coreB = new PrismaAgentRepository(b);
    const ledgerA = new PrismaModelLedger(a), ledgerB = new PrismaModelLedger(b);
    type Fixture = Awaited<ReturnType<typeof fixture>>;

    async function fixture(options: { maxRequests?: number; maxInputTokens?: number; maxOutputTokens?: number; authorize?: boolean } = {}) {
      const userId = randomUUID();
      const session: ActorContext = { userId, source: "session", permissions: ["agent.model.authorize", "catalog.read"] };
      const worker: ActorContext = { userId, source: "worker", permissions: ["agent.model.execute"] };
      await a.user.create({ data: { id: userId } });
      const thread = await coreA.createThread(session);
      const plan: Plan = { revision: 1, pricingVersion: "policy-v1", actions: [
        { actionKey: "read", toolName: "catalog.read", input: { text: "private original input" }, quote: {}, requiresApproval: false },
      ] };
      const run = await coreA.createRun(session, { threadId: thread.id, clientRequestId: randomUUID(), plan,
        limits: { maxModelCalls: 8, maxToolCalls: 1, budget: {} } });
      const authInput: AuthorizeInput = {
        runId: run.id, clientRequestId: "model-key-1", expectedRunRevision: run.revision, planDigest: run.planDigest,
        provider: "deepseek", model: "deepseek-flash", policyVersion: "policy-v1",
        maxRequests: options.maxRequests ?? 4, maxInputTokens: options.maxInputTokens ?? 80,
        maxOutputTokens: options.maxOutputTokens ?? 40, expiresAt: Date.now() + 600_000,
      };
      const authorization = options.authorize === false ? null : (await ledgerA.authorize(session, authInput)).authorization;
      const token = (await coreA.claimLease(worker, run.id, "worker-1", 60_000))!;
      const turn = await coreA.beginModelTurn(token);
      const prepare = (turnId = turn.id, reservedInputTokens = 10, reservedOutputTokens = 5): PrepareInput => ({
        turnId, authorizationId: authorization?.id ?? randomUUID(), authorizationRevision: authorization?.revision ?? 1,
        requestDigest, requestVersion: "request-v1", provider: "deepseek", model: "deepseek-flash",
        policyVersion: "policy-v1", reservedInputTokens, reservedOutputTokens,
      });
      return { session, worker, plan, run, authInput, authorization, token, turn, prepare };
    }

    async function nextTurn(f: Fixture) {
      await coreA.saveModelTurn(f.token, f.turn.id, { assistantText: "historical private reply", toolCalls: [], finish: "waiting_review" });
      const beforeResume = await coreA.load(f.session, f.run.id);
      await coreA.resumeRun(f.session, f.run.id, beforeResume.run.revision);
      const current = await coreA.beginModelTurn(f.token);
      f.turn = current;
      return current;
    }

    async function takeover(f: Fixture) {
      await a.agentRun.update({ where: { id: f.run.id }, data: { lease_expires_at: new Date(0) } });
      return (await coreB.claimLease(f.worker, f.run.id, "worker-2", 60_000))!;
    }

    try {
      const migrations = path.resolve("prisma/migrations");
      for (const name of (await readdir(migrations)).filter(name => /^\d/.test(name)).sort()) {
        const sql = (await readFile(path.join(migrations, name, "migration.sql"), "utf8")).replace(/^\s*--.*$/gm, "");
        for (const statement of sql.split(";").map(statement => statement.trim()).filter(Boolean)) {
          try { await a.$executeRawUnsafe(statement); }
          catch { throw Error("isolated_full_migration_chain_failed"); }
        }
      }

      await t.test("session 独立授权、过时 core revision 回放、单授权与撤销", async () => {
        const f = await fixture({ authorize: false });
        const legacy = await coreA.grantApproval(f.session, {
          runId: f.run.id, planDigest: f.run.planDigest, pricingVersion: f.plan.pricingVersion,
          allowedTools: ["catalog.read"], limits: { maxToolCalls: 1, budget: {} }, expiresAt: Date.now() + 600_000,
        });
        assert.ok(legacy.id);
        await rejectsCode(() => ledgerA.prepareAttempt(f.token, f.prepare()), "authorization_required", "invalid_authorization");
        await rejectsCode(() => ledgerA.authorize(f.worker, f.authInput), "forbidden");
        const createdInput = { ...f.authInput, expectedRunRevision: (await coreA.load(f.session, f.run.id)).run.revision };
        const first = await ledgerA.authorize(f.session, createdInput);
        assert.equal(first.created, true);
        const replay = await ledgerB.authorize(f.session, createdInput);
        assert.equal(replay.created, false);
        assert.equal(replay.authorization.id, first.authorization.id);
        assert.equal(replay.authorization.expiresAt, first.authorization.expiresAt);
        await rejectsCode(() => ledgerA.authorize(f.session, { ...createdInput, maxRequests: 5 }), "idempotency_conflict");
        await rejectsCode(() => ledgerB.authorize(f.session, { ...createdInput, clientRequestId: "model-key-2" }), "authorization_conflict");
        const revoked = await ledgerA.revoke(f.session, f.run.id, first.authorization.id);
        assert.equal(revoked.revision, first.authorization.revision + 1);
        assert.deepEqual(await ledgerB.revoke(f.session, f.run.id, first.authorization.id), revoked);
        const after = await ledgerA.authorize(f.session, createdInput);
        assert.equal(after.created, false);
        assert.equal(after.validity, "revoked");
        await rejectsCode(() => ledgerA.prepareAttempt(f.token, { ...f.prepare(), authorizationId: first.authorization.id,
          authorizationRevision: revoked.revision }), "authorization_revoked");
      });

      await t.test("历史请求次数和 token 占用参与当前 turn 的双 client 争用", async () => {
        const f = await fixture({ maxRequests: 2, maxInputTokens: 20, maxOutputTokens: 10 });
        const historical = await ledgerA.prepareAttempt(f.token, f.prepare());
        assert.equal(historical.created, true);
        const sent = await ledgerA.acquireDispatch(f.token, historical.attempt.id);
        assert.equal(sent.kind, "dispatch");
        if (sent.kind !== "dispatch") throw Error("missing dispatch handle");
        await ledgerA.recordEvidence(f.worker, sent.handle, response("historical response", usage(7, 3)));
        const current = await nextTurn(f);
        const input = f.prepare(current.id);
        const prepared = await Promise.all([ledgerA.prepareAttempt(f.token, input), ledgerB.prepareAttempt(f.token, input)]);
        assert.equal(prepared.filter(item => item.created).length, 1);
        assert.equal(new Set(prepared.map(item => item.attempt.id)).size, 1);
        assert.equal(await a.agentModelAttempt.count({ where: { run_id: f.run.id } }), 2);
        const accounting = (await ledgerA.readSnapshot(f.session, f.run.id)).accounting;
        assert.equal(accounting.requestAttempts, 2);
        assert.equal(accounting.inputTokensDecimal, "17");
        assert.equal(accounting.outputTokensDecimal, "8");
        await rejectsCode(() => ledgerB.prepareAttempt(f.token, { ...input, requestDigest: digest("different request") }), "attempt_conflict");
        const decisions = await Promise.all([ledgerA.acquireDispatch(f.token, prepared[0].attempt.id), ledgerB.acquireDispatch(f.token, prepared[0].attempt.id)]);
        let sendCount = 0;
        for (const decision of decisions) if (decision.kind === "dispatch") sendCount++;
        assert.equal(sendCount, 1);
        assert.equal(decisions.filter(decision => decision.kind === "existing").length, 1);
        assert.equal((await ledgerB.acquireDispatch(f.token, prepared[0].attempt.id)).kind, "existing");
      });

      await t.test("prepared 接管保留 attempt；submitting/unknown 重建不再发送", async () => {
        const f = await fixture();
        const original = await ledgerA.prepareAttempt(f.token, f.prepare());
        const newToken = await takeover(f);
        await rejectsCode(() => ledgerA.acquireDispatch(f.token, original.attempt.id), "lease_lost");
        const replay = await ledgerB.prepareAttempt(newToken, f.prepare());
        assert.equal(replay.created, false);
        assert.equal(replay.attempt.id, original.attempt.id);
        const dispatched = await ledgerB.acquireDispatch(newToken, original.attempt.id);
        assert.equal(dispatched.kind, "dispatch");
        const restored = new PrismaModelLedger(client());
        assert.equal((await restored.acquireDispatch(newToken, original.attempt.id)).kind, "existing");
        await restored.markUnknown(newToken, original.attempt.id);
        assert.equal((await new PrismaModelLedger(client()).acquireDispatch(newToken, original.attempt.id)).kind, "existing");
        assert.equal((await ledgerA.readSnapshot(f.session, f.run.id)).accounting.unresolved, true);
      });

      await t.test("旧 turn 已保存不能 gate；prepared 明确放弃仅释放 token", async () => {
        const f = await fixture();
        const first = await ledgerA.prepareAttempt(f.token, f.prepare());
        await nextTurn(f);
        await rejectsCode(() => ledgerA.acquireDispatch(f.token, first.attempt.id), "invalid_turn");
        const abandoned = await ledgerB.abandonPrepared(f.token, first.attempt.id);
        assert.equal(abandoned.state, "abandoned");
        const accounting = (await ledgerA.readSnapshot(f.session, f.run.id)).accounting;
        assert.equal(accounting.requestAttempts, 1);
        assert.equal(accounting.inputTokensDecimal, "0");
        assert.equal(accounting.outputTokensDecimal, "0");
        await rejectsCode(() => ledgerB.prepareAttempt(f.token, f.prepare()), "invalid_turn");
        assert.equal((await ledgerB.acquireDispatch(f.token, first.attempt.id)).kind, "existing");
      });

      await t.test("撤销或计划变化阻止 prepared gate，但不抹掉先前占用", async () => {
        const revoked = await fixture();
        const first = await ledgerA.prepareAttempt(revoked.token, revoked.prepare());
        await ledgerB.revoke(revoked.session, revoked.run.id, revoked.authorization!.id);
        await rejectsCode(() => ledgerA.acquireDispatch(revoked.token, first.attempt.id), "authorization_revoked");
        assert.equal((await ledgerA.readSnapshot(revoked.session, revoked.run.id)).accounting.requestAttempts, 1);
        const changed = await fixture();
        const second = await ledgerA.prepareAttempt(changed.token, changed.prepare());
        const current = await coreA.load(changed.session, changed.run.id);
        await coreA.replacePlan(changed.session, changed.run.id, current.run.revision, {
          ...changed.plan, revision: 2, actions: [{ ...changed.plan.actions[0], input: { text: "changed input" } }],
        });
        await rejectsCode(() => ledgerB.acquireDispatch(changed.token, second.attempt.id), "plan_changed");
      });

      await t.test("回执先落库后 core 未保存：重建恢复私有 completion 且不重复发送", async () => {
        const f = await fixture();
        const prepared = await ledgerA.prepareAttempt(f.token, f.prepare());
        const gate = await ledgerA.acquireDispatch(f.token, prepared.attempt.id);
        assert.equal(gate.kind, "dispatch");
        if (gate.kind !== "dispatch") throw Error("missing dispatch handle");
        const result = await ledgerA.recordEvidence(f.worker, gate.handle, response());
        assert.equal(result.changed, true);
        const restored = new PrismaModelLedger(client());
        const receipt = await restored.readAttempt(f.session, f.run.id, prepared.attempt.id);
        assert.deepEqual(receipt.evidence, response());
        assert.equal((await restored.acquireDispatch(f.token, prepared.attempt.id)).kind, "existing");
        assert.equal((await coreB.load(f.session, f.run.id)).turns.at(-1)?.status, "sampling");
        const repeated = await restored.recordEvidence(f.worker, gate.handle, response());
        assert.equal(repeated.changed, false);
        await rejectsCode(() => restored.recordEvidence(f.worker, gate.handle, response("contradictory")), "receipt_conflict");
        await rejectsCode(() => restored.recordEvidence(f.worker, gate.handle, noSend), "receipt_conflict");
      });

      await t.test("可信未发送证据结清 token 而保留次数，未知可由原句柄收敛", async () => {
        const f = await fixture();
        const prepared = await ledgerA.prepareAttempt(f.token, f.prepare());
        const gate = await ledgerA.acquireDispatch(f.token, prepared.attempt.id);
        assert.equal(gate.kind, "dispatch");
        if (gate.kind !== "dispatch") throw Error("missing dispatch handle");
        await ledgerA.markUnknown(f.token, prepared.attempt.id);
        const result = await ledgerB.recordEvidence(f.worker, gate.handle, noSend);
        assert.equal(result.attempt.state, "not_submitted");
        assert.equal(result.attempt.evidence?.kind, "not_submitted");
        const accounting = (await ledgerA.readSnapshot(f.session, f.run.id)).accounting;
        assert.equal(accounting.requestAttempts, 1);
        assert.equal(accounting.inputTokensDecimal, "0");
        assert.equal(accounting.outputTokensDecimal, "0");
        assert.equal(accounting.unresolved, false);
        assert.equal((await ledgerB.recordEvidence(f.worker, gate.handle, noSend)).changed, false);
        await rejectsCode(() => ledgerB.recordEvidence(f.worker, gate.handle, response()), "receipt_conflict");
      });

      await t.test("旧句柄跨新 fence、撤销和取消仍记录事实而不改 core", async () => {
        const f = await fixture();
        const prepared = await ledgerA.prepareAttempt(f.token, f.prepare());
        const gate = await ledgerA.acquireDispatch(f.token, prepared.attempt.id);
        assert.equal(gate.kind, "dispatch");
        if (gate.kind !== "dispatch") throw Error("missing dispatch handle");
        await takeover(f);
        await ledgerB.revoke(f.session, f.run.id, f.authorization!.id);
        await coreB.cancelRun(f.session, f.run.id);
        const before = await coreB.load(f.session, f.run.id);
        const recorded = await ledgerB.recordEvidence(f.worker, gate.handle, response());
        assert.equal(recorded.attempt.state, "response_received");
        assert.deepEqual(await coreB.load(f.session, f.run.id), before);
        await rejectsCode(() => ledgerA.recordEvidence(f.worker, { ...gate.handle, submissionFence: gate.handle.submissionFence + 1 }, response()), "invalid_handle");
      });

      await t.test("缺失 usage 与 unknown 均保守阻止后续 dispatch", async () => {
        for (const evidence of [response("missing usage", null), unknown]) {
          const f = await fixture();
          const prepared = await ledgerA.prepareAttempt(f.token, f.prepare());
          const gate = await ledgerA.acquireDispatch(f.token, prepared.attempt.id);
          assert.equal(gate.kind, "dispatch");
          if (gate.kind !== "dispatch") throw Error("missing dispatch handle");
          await ledgerA.recordEvidence(f.worker, gate.handle, evidence);
          assert.equal((await ledgerB.readSnapshot(f.session, f.run.id)).accounting.unresolved, true);
          const turn = await nextTurn(f);
          const later = await ledgerB.prepareAttempt(f.token, f.prepare(turn.id));
          await rejectsCode(() => ledgerB.acquireDispatch(f.token, later.attempt.id), "usage_unresolved");
          assert.equal((await ledgerA.acquireDispatch(f.token, prepared.attempt.id)).kind, "existing");
        }
      });

      await t.test("真实 input 超预留完整入账，后续准备和发送阻断", async () => {
        const f = await fixture({ maxInputTokens: 20, maxOutputTokens: 10 });
        const prepared = await ledgerA.prepareAttempt(f.token, f.prepare());
        const gate = await ledgerA.acquireDispatch(f.token, prepared.attempt.id);
        assert.equal(gate.kind, "dispatch");
        if (gate.kind !== "dispatch") throw Error("missing dispatch handle");
        const actual = usage(24, 3);
        const recorded = await ledgerA.recordEvidence(f.worker, gate.handle, response("overage", actual));
        assert.deepEqual(recorded.attempt.evidence, response("overage", actual));
        assert.equal(recorded.attempt.overage, true);
        const accounting = (await ledgerB.readSnapshot(f.session, f.run.id)).accounting;
        assert.equal(accounting.inputTokensDecimal, "24");
        assert.equal(accounting.outputTokensDecimal, "3");
        assert.equal(accounting.overage, true);
        const turn = await nextTurn(f);
        await rejectsCode(() => ledgerB.prepareAttempt(f.token, f.prepare(turn.id)), "usage_overage", "limit_exceeded");
      });

      await t.test("replacePlan 后旧句柄只按冻结 action 校验；新计划 input 不能冒充", async () => {
        const f = await fixture();
        const prepared = await ledgerA.prepareAttempt(f.token, f.prepare());
        const gate = await ledgerA.acquireDispatch(f.token, prepared.attempt.id);
        assert.equal(gate.kind, "dispatch");
        if (gate.kind !== "dispatch") throw Error("missing dispatch handle");
        const before = await coreA.load(f.session, f.run.id);
        await coreA.replacePlan(f.session, f.run.id, before.run.revision, { ...f.plan, revision: 2,
          actions: [{ ...f.plan.actions[0], input: { text: "new private input" } }] });
        const forged: ModelEvidence = { kind: "response_received", requestDigest, providerRequestId: null, usage: usage(),
          outcome: { kind: "completion", reply: { assistantText: "new plan result", toolCalls: [
            { toolCallId: "c1", actionKey: "read", toolName: "catalog.read", input: { text: "new private input" } },
          ] } } };
        const rejected = await ledgerB.recordEvidence(f.worker, gate.handle, forged);
        assert.deepEqual(rejected.attempt.evidence && rejected.attempt.evidence.kind === "response_received"
          ? rejected.attempt.evidence.outcome : null, { kind: "failure", code: "invalid_completion" });
        assert.equal(rejected.attempt.actions[0].inputDigest, digest({ text: "private original input" }));
      });

      await t.test("外人读取固定 not_found，不写行", async () => {
        const f = await fixture();
        const prepared = await ledgerA.prepareAttempt(f.token, f.prepare());
        const stranger: ActorContext = { userId: randomUUID(), source: "session", permissions: ["agent.model.authorize"] };
        await a.user.create({ data: { id: stranger.userId } });
        const before = await ledgerA.readSnapshot(f.session, f.run.id);
        await rejectsCode(() => ledgerB.readSnapshot(stranger, f.run.id), "not_found");
        await rejectsCode(() => ledgerB.readAttempt(stranger, f.run.id, prepared.attempt.id), "not_found");
        assert.deepEqual(await ledgerA.readSnapshot(f.session, f.run.id), before);
      });

      await t.test("创建 CAS、DB 过期、模型策略和执行权限均拒绝额外授权或提交", async () => {
        const f = await fixture({ authorize: false });
        const current = await coreA.load(f.session, f.run.id);
        await rejectsCode(() => ledgerA.authorize(f.session, f.authInput), "revision_conflict");
        const valid = { ...f.authInput, expectedRunRevision: current.run.revision };
        await rejectsCode(() => ledgerA.authorize(f.session, { ...valid, expiresAt: Date.now() - 1 }), "invalid_authorization");
        await rejectsCode(() => ledgerA.authorize(f.session, { ...valid, expiresAt: Date.now() + 8 * 86400000 }), "invalid_authorization");
        const auth = (await ledgerA.authorize(f.session, valid)).authorization;
        const request = { ...f.prepare(), authorizationId: auth.id };
        await rejectsCode(() => ledgerA.prepareAttempt({ ...f.token, actor: { ...f.worker, permissions: [] } }, request), "forbidden");
        await rejectsCode(() => ledgerA.prepareAttempt(f.token, { ...request, model: "deepseek-v4-pro" }), "scope_changed");
        await rejectsCode(() => ledgerA.prepareAttempt(f.token, { ...request, policyVersion: "other" }), "scope_changed");
        const prepared = await ledgerA.prepareAttempt(f.token, request);
        // 测试只改变新授权的时间，使用真实DB时钟确认过期；不读业务datasource。
        await a.$executeRaw`UPDATE "AgentModelAuthorization" SET expires_at = created_at + INTERVAL '1 millisecond' WHERE id = ${auth.id}`;
        const [expired] = await a.$queryRaw<{ expired: boolean }[]>`SELECT expires_at <= clock_timestamp() AS expired FROM "AgentModelAuthorization" WHERE id = ${auth.id}`;
        assert.equal(expired.expired, true);
        await rejectsCode(() => ledgerB.acquireDispatch(f.token, prepared.attempt.id), "authorization_expired");
        assert.equal((await ledgerB.authorize(f.session, valid)).validity, "expired");
        assert.equal((await ledgerB.abandonPrepared(f.token, prepared.attempt.id)).state, "abandoned");
      });

      await t.test("保守次数不回补、token不足不写新attempt、不可嫁接请求或句柄", async () => {
        const f = await fixture({ maxRequests: 1 });
        const first = await ledgerA.prepareAttempt(f.token, f.prepare());
        await ledgerA.abandonPrepared(f.token, first.attempt.id);
        const turn = await nextTurn(f);
        await rejectsCode(() => ledgerA.prepareAttempt(f.token, f.prepare(turn.id)), "limit_exceeded");
        assert.equal((await ledgerA.readSnapshot(f.session, f.run.id)).accounting.requestAttempts, 1);
        const tight = await fixture({ maxInputTokens: 9, maxOutputTokens: 4 });
        await rejectsCode(() => ledgerA.prepareAttempt(tight.token, tight.prepare()), "limit_exceeded");
        assert.equal(await a.agentModelAttempt.count({ where: { run_id: tight.run.id } }), 0);
        const sent = await fixture();
        const prepared = await ledgerA.prepareAttempt(sent.token, sent.prepare());
        const decision = await ledgerA.acquireDispatch(sent.token, prepared.attempt.id);
        if (decision.kind !== "dispatch") throw Error("missing_dispatch");
        await rejectsCode(() => ledgerA.abandonPrepared(sent.token, prepared.attempt.id), "attempt_not_prepared");
        await rejectsCode(() => ledgerA.recordEvidence(sent.worker, decision.handle, { ...response(), requestDigest: digest("other") }), "invalid_evidence");
        await rejectsCode(() => ledgerA.recordEvidence(sent.worker, { ...decision.handle, submissionId: randomUUID() }, response()), "invalid_handle");
        assert.equal((await ledgerA.readAttempt(sent.session, sent.run.id, prepared.attempt.id)).state, "submitting");
      });

      await t.test("迟到unknown收敛Response、无效usage终态不可补写、冻结旧action仍可恢复", async () => {
        const f = await fixture();
        const prepared = await ledgerA.prepareAttempt(f.token, f.prepare());
        const gate = await ledgerA.acquireDispatch(f.token, prepared.attempt.id);
        if (gate.kind !== "dispatch") throw Error("missing_dispatch");
        await ledgerA.recordEvidence(f.worker, gate.handle, unknown);
        assert.equal((await ledgerB.recordEvidence(f.worker, gate.handle, unknown)).changed, false);
        const current = await coreA.load(f.session, f.run.id);
        await coreA.replacePlan(f.session, f.run.id, current.run.revision, { ...f.plan, revision: 2,
          actions: [{ ...f.plan.actions[0], input: { text: "replacement" } }] });
        const original: ModelEvidence = { kind: "response_received", requestDigest, providerRequestId: null, usage: usage(), outcome: {
          kind: "completion", reply: { assistantText: "original result", toolCalls: [{ toolCallId: "original-call", actionKey: "read",
            toolName: "catalog.read", input: { text: "private original input" } }] } } };
        assert.deepEqual((await ledgerB.recordEvidence(f.worker, gate.handle, original)).attempt.evidence, original);
        const invalid = await fixture();
        const p = await ledgerA.prepareAttempt(invalid.token, invalid.prepare());
        const d = await ledgerA.acquireDispatch(invalid.token, p.attempt.id);
        if (d.kind !== "dispatch") throw Error("missing_dispatch");
        const bad = response("invalid usage", { ...usage(), totalTokens: 999 });
        const recorded = await ledgerA.recordEvidence(invalid.worker, d.handle, bad);
        assert.equal(recorded.attempt.accountedInputTokens, 10);
        assert.equal(recorded.attempt.accountedOutputTokens, 5);
        assert.equal(recorded.attempt.evidence?.kind === "response_received" && recorded.attempt.evidence.usage?.state, "invalid");
        await rejectsCode(() => ledgerB.recordEvidence(invalid.worker, d.handle, response("invalid usage")), "receipt_conflict");
      });
    } finally {
      for (const connected of clients) await connected.$disconnect();
    }
  });
  console.log("agent_model_ledger_postgres_stopped_and_cleaned");
});
