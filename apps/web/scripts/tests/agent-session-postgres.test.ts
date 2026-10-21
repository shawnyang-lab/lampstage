import assert from "node:assert/strict";
import test from "node:test";
import { createHash, randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { withIsolatedAgentPostgres } from "./helpers/isolated-agent-postgres";
import { AgentError, type ActorContext, type Plan } from "../../lib/agent/contracts";
import { PrismaAgentRepository } from "../../lib/agent/prisma-repository";
import { reservationHeld } from "../../lib/agent/policy";
import { allocateReservationSlotsInTransaction, settleAgentReservationInTransaction } from "../../lib/agent/prisma-settlement";
import type { BusinessPreparer } from "../../lib/agent/business-preparer";
import { runAgent } from "../../lib/agent/runner";
import { FakeModel } from "../../lib/agent/model-client";
import { ToolRegistry } from "../../lib/agent/tools/registry";
import { createPrismaSessionAssetResolver } from "../../lib/agent-session/assets";
import { createSessionCompiler } from "../../lib/agent-session/compiler";
import { createAgentSessionService } from "../../lib/agent-session/service";
import { createAgentSessionHandlers } from "../../lib/agent-session/http";
import type { ImageAssetReference } from "../../lib/image-reference-contract";

const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const code = (name: string) => (error: unknown) => error instanceof AgentError && error.code === name;
const price = { quote: (input: { prompts: string[] }) => ({ pricingVersion: "session-pg-price-1", outputCredits: input.prompts.map(() => 2) }) };

test("W3A 隔离 PostgreSQL：原始需求、归属、审批、取消与只读重放", { timeout: 180000 }, async t => {
  await withIsolatedAgentPostgres(async url => {
    const clients: PrismaClient[] = [];
    const client = () => { const value = new PrismaClient({ datasourceUrl: url, log: [] }); clients.push(value); return value; };
    const a = client(), b = client();
    try {
      // 只向 helper 新建的临时库应用仓库全量 migration。
      for (const folder of (await readdir(path.resolve("prisma/migrations"))).filter(name => /^\d/.test(name)).sort()) {
        const sql = (await readFile(path.resolve("prisma/migrations", folder, "migration.sql"), "utf8")).replace(/^\s*--.*$/gm, "");
        for (const statement of sql.split(";").map(value => value.trim()).filter(Boolean)) await a.$executeRawUnsafe(statement);
      }
      const actor: ActorContext = { userId: randomUUID(), source: "session", permissions: ["image.generate"] };
      const foreign: ActorContext = { userId: randomUUID(), source: "session", permissions: ["image.generate"] };
      await a.user.create({ data: { id: actor.userId, credit_balance: 100 } });
      await b.user.create({ data: { id: foreign.userId, credit_balance: 100 } });
      const assets: ImageAssetReference[] = [];
      for (const [index, owner] of [actor, actor, foreign].entries()) {
        const id = randomUUID(), sha256 = hash(`session-image-${index}`), location = `/uploads/${owner.userId}/${id}.png`;
        const content = await a.imageContent.create({ data: { user_id: owner.userId, sha256, storage_url: location,
          mime: "image/png", size_bytes: 42, width: 3, height: 3 } });
        await a.uploadedAsset.create({ data: { id, user_id: owner.userId, image_url: location,
          image_content_id: content.id, file_type: "image/png", width: 3, height: 3 } });
        assets.push({ asset_id: id, role: index === 0 ? "scene" : "product", label: `asset-${index}` });
      }
      const character = await a.characterProfile.create({ data: { user_id: actor.userId, code: "person", name: "test" } });
      const second = await a.uploadedAsset.findUniqueOrThrow({ where: { id: assets[1].asset_id } });
      const version = await a.characterVersion.create({ data: { character_id: character.id, version: 1,
        description: "", content_digest: hash("character-version") } });
      await a.characterVersionImage.create({ data: { version_id: version.id, position: 0,
        asset_id: second.id, image_content_id: second.image_content_id!, label: "person" } });
      const characterRef: ImageAssetReference = { ...assets[1], role: "character", character_version_id: version.id, image_index: 0 };
      const body = { brief: "  private customer brief  ", reference_assets: [assets[0], characterRef], image_count: 2 };
      const queue: Array<{ userId: string; runId: string; reason: "created" | "approved" | "cancelled" }> = [];
      let planned = 0, resolved = 0;
      const preparer: BusinessPreparer = async ({ tx, actor: owner, step, reservationRefs, reservations }) => {
        assert.equal(reservations[0].reservedAmount, 4);
        await allocateReservationSlotsInTransaction(tx, owner, reservationRefs[0], [0, 1].map(index => ({
          slotAttemptId: `${step.attemptId}.${index}`, amount: 2,
        })));
        return { jobId: `fake-job-${step.attemptId}` };
      };
      const repo = (db: PrismaClient) => new PrismaAgentRepository(db, { preparers: { "image.generate": preparer } });
      const ra = repo(a), rb = repo(b);
      function service(db: PrismaClient, repository: ReturnType<typeof repo>) {
        const source = createPrismaSessionAssetResolver(db);
        const compiler = createSessionCompiler({ assets: { resolve: async (owner, refs) => {
          resolved++; return source.resolve(owner, refs);
        } }, planner: { mode: "offline", propose: async input => {
          planned++; return { prompts: Array.from({ length: input.imageCount }, (_, index) => `private prompt ${index} ${randomUUID()}`) };
        } }, pricing: price, policy: { compilerVersion: "session-pg-v1", imageModel: "image_25",
          platformStyle: "brand_site", maxModelCalls: 4 } });
        return createAgentSessionService({ repository, compiler, wake: { enqueue: async hint => { queue.push(hint); } } });
      }
      const sa = service(a, ra), sb = service(b, rb), thread = await sa.createThread(actor);

      await t.test("两 client 十路随机规划竞争；原始需求冲突与重建重放", async () => {
        const replies = await Promise.all(Array.from({ length: 10 }, (_, index) =>
          (index % 2 ? sa : sb).createRun(actor, thread.id, "same-request", body)));
        assert.equal(new Set(replies.map(reply => reply.runId)).size, 1);
        const runId = replies[0].runId, snapshot = await rb.load(actor, runId);
        assert.equal(await a.agentRun.count({ where: { user_id: actor.userId, thread_id: thread.id } }), 1);
        assert.equal(snapshot.run.plan.sessionRequest?.request.brief, "private customer brief");
        assert.equal(snapshot.run.plan.actions[0].quote.image_credit, 4);
        assert.equal(snapshot.run.limits.budget.image_credit, 4);
        assert.equal(snapshot.run.limits.maxToolCalls, 1);
        assert.equal(snapshot.run.plan.actions[0].input.imageModel, "image_25");
        assert.equal(snapshot.run.plan.actions[0].input.aspectRatio, "1_1");
        assert.deepEqual((snapshot.run.plan.actions[0].input.references as unknown as Array<{ asset_id: string; sha256: string }>).map(ref => ref.asset_id),
          [assets[0].asset_id, assets[1].asset_id]);
        assert.deepEqual((snapshot.run.plan.actions[0].input.references as unknown as Array<{ sha256: string }>).map(ref => ref.sha256),
          [hash("session-image-0"), hash("session-image-1")]);
        const before = { planned, resolved };
        let replayWakes = 0;
        const restartedClient = client(), restarted = createAgentSessionService({ repository: repo(restartedClient),
          compiler: { compile: async () => { throw new Error("planner_must_not_run_on_replay"); } },
          wake: { enqueue: async () => { replayWakes++; } } });
        assert.equal((await restarted.createRun(actor, thread.id, "same-request", { ...body, brief: "private customer brief" })).runId, runId);
        assert.deepEqual({ planned, resolved }, before); assert.equal(replayWakes, 0);
        for (const changed of [{ ...body, brief: "changed" }, { ...body, image_count: 1 },
          { ...body, reference_assets: [characterRef, assets[0]] }])
          await assert.rejects(restarted.createRun(actor, thread.id, "same-request", changed), code("idempotency_conflict"));
        const changedPlan: Plan = { ...snapshot.run.plan, revision: 2, pricingVersion: "session-pg-price-2" };
        await restartedClient.$disconnect();
        const fresh = client(), freshRepo = repo(fresh), freshService = createAgentSessionService({ repository: freshRepo,
          compiler: { compile: async () => { throw new Error("planner_must_not_run_after_replace"); } },
          wake: { enqueue: async () => { replayWakes++; } } });
        await freshRepo.replacePlan(actor, runId, snapshot.run.revision, { ...changedPlan, sessionRequest: undefined });
        const replaced = (await freshRepo.load(actor, runId)).run;
        assert.deepEqual(replaced.plan.sessionRequest, snapshot.run.plan.sessionRequest);
        assert.equal((await freshService.createRun(actor, thread.id, "same-request", body)).runId, runId);
        assert.equal(replayWakes, 0);
        await assert.rejects(freshRepo.replacePlan(actor, runId, replaced.revision, { ...replaced.plan, revision: 3,
          sessionRequest: { ...replaced.plan.sessionRequest!, compilerVersion: "forged" } }), code("session_request_changed"));
        await fresh.$disconnect();
      });

      await t.test("真实 UploadedAsset 与人物版本关系由服务器固定", async () => {
        const resolver = createPrismaSessionAssetResolver(a);
        assert.deepEqual(await resolver.resolve(actor, [characterRef, assets[0]]), [
          { ...characterRef, sha256: hash("session-image-1") }, { ...assets[0], sha256: hash("session-image-0") },
        ]);
        for (const bad of [[assets[2]], [{ ...assets[0], sha256: hash("forged") }],
          [{ ...characterRef, image_index: 1 }], [{ ...characterRef, character_version_id: randomUUID() }]])
          await assert.rejects(resolver.resolve(actor, bad as ImageAssetReference[]), code("reference_unavailable"));
        const contentless = randomUUID();
        await a.uploadedAsset.create({ data: { id: contentless, user_id: actor.userId,
          image_url: `/uploads/${actor.userId}/${contentless}.png`, file_type: "image/png", width: 3, height: 3 } });
        await assert.rejects(resolver.resolve(actor, [{ asset_id: contentless, role: "product", label: "missing" }]), code("reference_unavailable"));
        await assert.rejects(resolver.resolve(actor, [{ asset_id: randomUUID(), role: "product", label: "deleted" }]), code("reference_unavailable"));
        await assert.rejects(resolver.resolve(actor, [assets[0], assets[0]]), code("reference_unavailable"));
        const alias = randomUUID(), original = await a.uploadedAsset.findUniqueOrThrow({ where: { id: assets[0].asset_id } });
        await a.uploadedAsset.create({ data: { id: alias, user_id: actor.userId,
          image_url: `/uploads/${actor.userId}/${alias}.png`, image_content_id: original.image_content_id,
          file_type: "image/png", width: 3, height: 3 } });
        await assert.rejects(resolver.resolve(actor, [assets[0], { asset_id: alias, role: "product", label: "same-content" }]),
          code("reference_unavailable"));
      });

      await t.test("审批并发同 key、历史过期与撤销重放不续期不唤醒", async () => {
        const created = await sa.createRun(actor, thread.id, "approval-run", body);
        const state = await sa.getRun(actor, created.runId), input = { expectedRevision: state.revision, planDigest: state.planDigest };
        const receipts = await Promise.all(Array.from({ length: 10 }, (_, index) =>
          (index % 2 ? sa : sb).approve(actor, created.runId, "approval-key", input)));
        assert.equal(receipts.filter(receipt => receipt.created).length, 1);
        assert.equal(new Set(receipts.map(receipt => receipt.expiresAt)).size, 1);
        assert.equal(await a.agentApproval.count({ where: { run_id: created.runId } }), 1);
        assert.equal(queue.filter(hint => hint.runId === created.runId && hint.reason === "approved").length, 1);
        await assert.rejects(sa.approve(actor, created.runId, "approval-key", { ...input, planDigest: hash("different-plan") }), code("idempotency_conflict"));
        await assert.rejects(sa.approve(actor, created.runId, "stale-key", input), code("revision_conflict"));
        const unauthorized: ActorContext = { ...actor, permissions: [] };
        const denied = await sa.createRun(actor, thread.id, "permission-run", body);
        const deniedState = await sa.getRun(actor, denied.runId);
        await assert.rejects(sb.approve(unauthorized, denied.runId, "no-tool", {
          expectedRevision: deniedState.revision, planDigest: deniedState.planDigest,
        }), code("tool_forbidden"));
        assert.equal(await b.agentApproval.count({ where: { run_id: denied.runId } }), 0);
        const approval = (await ra.load(actor, created.runId)).approvals[0];
        await rb.revokeApproval(actor, created.runId, approval.id);
        const count = queue.length, revoked = await sb.approve(actor, created.runId, "approval-key", input);
        assert.equal(revoked.created, false); assert.equal(revoked.validity, "revoked");
        assert.equal(revoked.expiresAt, receipts[0].expiresAt); assert.equal(queue.length, count);
        await a.agentApproval.update({ where: { id: approval.id }, data: { revoked_at: null, expires_at: new Date(0) } });
        const expired = await sa.approve(actor, created.runId, "approval-key", input);
        assert.equal(expired.created, false); assert.equal(expired.validity, "expired"); assert.equal(expired.expiresAt, 0);
        assert.equal(queue.length, count); assert.equal(await a.agentApproval.count({ where: { run_id: created.runId } }), 1);
        const changed = await sa.createRun(actor, thread.id, "approval-plan-change", body);
        const old = (await ra.load(actor, changed.runId)).run;
        await sa.approve(actor, changed.runId, "historical-plan", { expectedRevision: old.revision, planDigest: old.planDigest });
        const current = (await ra.load(actor, changed.runId)).run;
        await rb.replacePlan(actor, changed.runId, current.revision, { ...current.plan, revision: 2, pricingVersion: "changed-price" });
        const beforePlanReplay = queue.length;
        const historical = await sb.approve(actor, changed.runId, "historical-plan", {
          expectedRevision: old.revision, planDigest: old.planDigest,
        });
        assert.equal(historical.created, false); assert.equal(historical.validity, "plan_changed");
        assert.equal(queue.length, beforePlanReplay); assert.equal(await a.agentApproval.count({ where: { run_id: changed.runId } }), 1);
        const closed = await sa.createRun(actor, thread.id, "approval-closed", body);
        const open = (await ra.load(actor, closed.runId)).run;
        await sa.approve(actor, closed.runId, "historical-closed", { expectedRevision: open.revision, planDigest: open.planDigest });
        await rb.cancelRun(actor, closed.runId, (await rb.load(actor, closed.runId)).run.revision);
        const beforeClosedReplay = queue.length;
        const closedReplay = await sb.approve(actor, closed.runId, "historical-closed", {
          expectedRevision: open.revision, planDigest: open.planDigest,
        });
        assert.equal(closedReplay.created, false); assert.equal(closedReplay.validity, "run_closed");
        assert.equal(queue.length, beforeClosedReplay); assert.equal(await a.agentApproval.count({ where: { run_id: closed.runId } }), 1);
      });

      await t.test("旧部分审批的公开状态允许补批，完整审批仍有效且重放不唤醒", async () => {
        for (const [index, scope] of [
          { allowedTools: ["image.generate"], limits: { maxToolCalls: 1, budget: { image_credit: 3 } } },
          { allowedTools: [], limits: { maxToolCalls: 1, budget: { image_credit: 4 } } },
          { allowedTools: ["image.generate"], limits: { maxToolCalls: 0, budget: { image_credit: 4 } } },
          { allowedTools: ["image.generate"], limits: { maxToolCalls: 1, budget: { image_credit: 4 } } },
        ].entries()) {
          const created = await sa.createRun(actor, thread.id, `legacy-scope-${index}`, body);
          const run = (await ra.load(actor, created.runId)).run;
          await rb.grantApproval(actor, { runId: run.id, planDigest: run.planDigest, pricingVersion: run.plan.pricingVersion,
            ...scope, expiresAt: Date.now() + 60000 });
          const before = await ra.load(actor, run.id), dto = await sb.getRun(actor, run.id), partial = index < 3;
          assert.equal(dto.approval.validity, partial ? "scope_insufficient" : "active");
          assert.equal(dto.actions.approve, partial);
          assert.deepEqual(await rb.load(actor, run.id), before);
          if (partial) {
            const input = { expectedRevision: dto.revision, planDigest: dto.planDigest };
            assert.equal((await sa.approve(actor, run.id, "full-scope", input)).created, true);
            const approved = await sb.getRun(actor, run.id);
            assert.equal(approved.approval.validity, "active"); assert.equal(approved.actions.approve, false);
            const hints = queue.length, replay = await sb.approve(actor, run.id, "full-scope", input);
            assert.equal(replay.created, false); assert.equal(replay.validity, "active"); assert.equal(queue.length, hints);
          }
        }
      });

      await t.test("审批与替换计划及取消抢同一锁；CAS 取消重放", async () => {
        async function waitForBlocked(count: number) {
          for (let attempt = 0; attempt < 400; attempt++) {
            const [row] = await b.$queryRaw<{ count: bigint }[]>`SELECT count(*)::bigint AS count FROM pg_stat_activity
              WHERE wait_event_type = 'Lock' AND query ILIKE '%User%' AND query ILIKE '%FOR UPDATE%'`;
            if (Number(row.count) >= count) return;
            await new Promise(resolve => setTimeout(resolve, 20));
          }
          throw new Error("account_lock_waiters_not_observed");
        }
        async function orderedRace(firstAction: () => Promise<unknown>, secondAction: () => Promise<unknown>) {
          let release!: () => void, entered!: () => void;
          const gate = new Promise<void>(resolve => { release = resolve; });
          const ready = new Promise<void>(resolve => { entered = resolve; });
          const holder = a.$transaction(async tx => {
            await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${actor.userId} FOR UPDATE`;
            entered(); await gate;
          }, { timeout: 12000 });
          await Promise.race([ready, holder.then(() => { throw new Error("lock_holder_exited_early"); })]);
          let first: Promise<unknown> | undefined, second: Promise<unknown> | undefined;
          try {
            first = firstAction(); void first.catch(() => {}); await waitForBlocked(1);
            second = secondAction(); void second.catch(() => {}); await waitForBlocked(2);
          } finally { release(); await holder; }
          return Promise.allSettled([first!, second!]);
        }
        for (const contender of ["replace", "cancel"] as const) for (const firstKind of ["approval", "mutation"] as const) {
          const created = await sa.createRun(actor, thread.id, `race-${contender}-${firstKind}`, body);
          const before = (await ra.load(actor, created.runId)).run;
          const approval = () => sa.approve(actor, created.runId, `race-approval-${contender}-${firstKind}`,
            { expectedRevision: before.revision, planDigest: before.planDigest });
          const mutation = () => contender === "replace"
            ? rb.replacePlan(actor, created.runId, before.revision, { ...before.plan, revision: 2, pricingVersion: "changed" })
            : rb.cancelRun(actor, created.runId, before.revision);
          const results = firstKind === "approval" ? await orderedRace(approval, mutation) : await orderedRace(mutation, approval);
          assert.equal(results[0].status, "fulfilled");
          assert.equal(results[1].status, "rejected");
          if (results[1].status === "rejected") assert.equal(code("revision_conflict")(results[1].reason), true);
          const after = await ra.load(actor, created.runId);
          assert.equal(after.approvals.length, firstKind === "approval" ? 1 : 0);
          if (contender === "cancel" && firstKind === "mutation") {
            const revision = after.run.revision;
            await sa.cancel(actor, created.runId, { expectedRevision: before.revision });
            assert.equal((await ra.load(actor, created.runId)).run.revision, revision);
            assert.equal((await ra.load(actor, created.runId)).run.status, "cancel_requested");
          }
          if (contender === "replace" && firstKind === "mutation") assert.equal(after.run.plan.revision, 2);
        }
        const created = await sa.createRun(actor, thread.id, "cancel-cas", body);
        const before = (await ra.load(actor, created.runId)).run;
        await assert.rejects(sb.cancel(actor, created.runId, { expectedRevision: before.revision + 1 }), code("revision_conflict"));
        assert.equal((await rb.load(actor, created.runId)).run.status, "queued");
        await Promise.all([sa.cancel(actor, created.runId, { expectedRevision: before.revision }),
          sb.cancel(actor, created.runId, { expectedRevision: before.revision })]);
        assert.equal((await ra.load(actor, created.runId)).run.status, "cancel_requested");
        assert.equal(queue.filter(hint => hint.runId === created.runId && hint.reason === "cancelled").length, 1);
      });

      await t.test("SSE 数据库限 100 条、游标续读、公开字段和跨账户隔离", async () => {
        const created = await sa.createRun(actor, thread.id, "events", body), runId = created.runId;
        const original = await a.agentEvent.count({ where: { run_id: runId } });
        await a.agentEvent.createMany({ data: Array.from({ length: 104 }, (_, index) => ({ run_id: runId,
          user_id: actor.userId, event_seq: original + index + 1, type: "run_status", run_status: "queued" })) });
        const eventQueries: Array<{ after: number | undefined; take: number | undefined; ascending: boolean }> = [];
        let abortAfterOwnership: AbortController | null = null, wakeCalls = 0;
        const traced = client().$extends({ query: {
          agentRun: { async findFirst({ args, query }) {
            const row = await query(args);
            if (args.where?.id === runId && abortAfterOwnership) abortAfterOwnership.abort();
            return row;
          } },
          agentEvent: { async findMany({ args, query }) {
            const cursor = args.where?.event_seq;
            eventQueries.push({ after: typeof cursor === "number" ? undefined : cursor?.gt as number | undefined, take: args.take,
              ascending: JSON.stringify(args.orderBy) === '{"event_seq":"asc"}' });
            return query(args);
          } },
        } }) as unknown as PrismaClient;
        const tracedRepository = repo(traced);
        tracedRepository.load = async () => { throw new Error("private_load_forbidden_on_sse"); };
        const tracedService = createAgentSessionService({ repository: tracedRepository,
          compiler: { compile: async () => { throw new Error("planner_forbidden_on_sse"); } },
          wake: { enqueue: async () => { wakeCalls++; } } });
        const handlers = createAgentSessionHandlers({ authenticate: async () => ({ id: actor.userId }),
          permissions: () => ["image.generate"], service: tracedService });
        const pathId = { params: { id: runId } };
        const request = (after: number) => new Request(`https://example.test/api/agent/runs/${runId}/events?after=${after}`);
        const first = await handlers.events(request(0), pathId), text = await first.text();
        assert.equal(first.headers.get("cache-control"), "private, no-store");
        assert.equal((text.match(/^id: /gm) ?? []).length, 100);
        assert.equal(/private customer brief|private prompt|sessionRequest|sha256|storage_url|image_url/.test(text), false);
        const ids = [...text.matchAll(/^id: (\d+)$/gm)].map(match => Number(match[1]));
        assert.deepEqual(ids, Array.from({ length: 100 }, (_, index) => index + 1));
        assert.deepEqual(eventQueries, [{ after: 0, take: 100, ascending: true }]);
        const secondResponse = await handlers.events(new Request(`https://example.test/api/agent/runs/${runId}/events?after=0`,
          { headers: { "Last-Event-ID": "100" } }), pathId);
        const secondText = await secondResponse.text();
        assert.deepEqual([...secondText.matchAll(/^id: (\d+)$/gm)].map(match => Number(match[1])), [101, 102, 103, 104, 105]);
        assert.deepEqual(eventQueries, [{ after: 0, take: 100, ascending: true }, { after: 100, take: 100, ascending: true }]);
        const publicHandlers = createAgentSessionHandlers({ authenticate: async () => ({ id: actor.userId }),
          permissions: () => ["image.generate"], service: sa });
        const runResponse = await publicHandlers.getRun(new Request(`https://example.test/api/agent/runs/${runId}`), pathId);
        const publicRun = await runResponse.text();
        assert.equal(runResponse.headers.get("cache-control"), "private, no-store");
        assert.equal(/private customer brief|private prompt|sessionRequest|sha256|storage_url|image_url/.test(publicRun), false);
        assert.equal((await a.agentRun.findUniqueOrThrow({ where: { id: runId } })).status, "queued");
        assert.deepEqual(await ra.publicEventPage(actor, runId, 0, 100), await ra.publicEventPage(actor, runId, 0, 100));
        await assert.rejects(ra.publicEventPage(foreign, runId, 0, 100), code("not_found"));
        const beforeAbort = { queries: eventQueries.length, hints: queue.length, eventRows: await a.agentEvent.count({ where: { run_id: runId } }) };
        const controller = new AbortController(); abortAfterOwnership = controller;
        const aborted = await handlers.events(new Request(`https://example.test/api/agent/runs/${runId}/events?after=100`,
          { signal: controller.signal }), pathId);
        abortAfterOwnership = null;
        assert.equal(aborted.status, 499); assert.equal(controller.signal.aborted, true);
        assert.equal(eventQueries.length, beforeAbort.queries); assert.equal(queue.length, beforeAbort.hints);
        assert.equal(await a.agentEvent.count({ where: { run_id: runId } }), beforeAbort.eventRows);
        assert.equal(wakeCalls, 0);
        assert.equal((await createAgentSessionHandlers({ authenticate: async () => ({ id: foreign.userId }),
          permissions: () => ["image.generate"], service: tracedService }).events(request(0), pathId)).status, 404);
        assert.equal(eventQueries.length, beforeAbort.queries);
      });

      await t.test("手工取 wake 队列驱动真实 PG runner：等待审批、完成及 unknown 取消占用", async () => {
        const created = await sa.createRun(actor, thread.id, "runner-flow", body), runId = created.runId;
        const action = (await ra.load(actor, runId)).run.plan.actions[0];
        let executions = 0;
        const tools = new ToolRegistry([{ name: "image.generate", requiresApproval: true, validateInput: () => true,
          quote: () => ({ pricingVersion: "session-pg-price-1", budget: { image_credit: 4 } }),
          execute: async context => {
            executions++;
            assert.ok(context.jobId?.startsWith("fake-job-"));
            await a.$transaction(async tx => {
              for (let index = 0; index < 2; index++) await settleAgentReservationInTransaction(tx, actor,
                { runId, attemptId: context.attemptId, unit: "image_credit" },
                { kind: "final", slotAttemptId: `${context.attemptId}.${index}`, reference: `fake-settlement-${index}`,
                  settledAmount: 2, releasedAmount: 0 });
            });
            return { kind: "succeeded", output: { artifactRef: "fake-result" } };
          } }]);
        const model = new FakeModel([{ assistantText: "private model response", toolCalls: [{ toolCallId: "call-1",
          actionKey: action.actionKey, toolName: action.toolName, input: action.input }] },
          { assistantText: "done", toolCalls: [] }]);
        await sa.getRun(actor, runId); await sa.events(actor, runId, 0);
        assert.equal(model.requests.length, 0); assert.equal(executions, 0);
        const firstHint = queue.find(hint => hint.runId === runId && hint.reason === "created")!;
        await runAgent({ repository: ra, tools, model }, { actor, runId: firstHint.runId, workerId: "before-approval" });
        const waiting = await sa.getRun(actor, runId);
        assert.equal(waiting.status, "waiting_approval"); assert.equal(executions, 0);
        await sb.approve(actor, runId, "runner-approve", { expectedRevision: waiting.revision, planDigest: waiting.planDigest });
        assert.equal(queue.filter(hint => hint.runId === runId && hint.reason === "approved").length, 1);
        await runAgent({ repository: ra, tools, model }, { actor, runId, workerId: "after-approval" });
        assert.equal((await sa.getRun(actor, runId)).status, "completed"); assert.equal(executions, 1);
        assert.equal((await ra.load(actor, runId)).reservations[0].settledAmount, 4);

        const uncertain = await sa.createRun(actor, thread.id, "unknown-cancel", body), uncertainId = uncertain.runId;
        const uncertainRun = (await ra.load(actor, uncertainId)).run;
        await sa.approve(actor, uncertainId, "unknown-approve", { expectedRevision: uncertainRun.revision, planDigest: uncertainRun.planDigest });
        const token = (await ra.claimLease(actor, uncertainId, "unknown-worker", 60000))!;
        const turn = await ra.beginModelTurn(token);
        const uncertainAction = uncertainRun.plan.actions[0];
        await ra.saveModelTurn(token, turn.id, { assistantText: "private uncertain", toolCalls: [{ toolCallId: "uncertain-call",
          actionKey: uncertainAction.actionKey, toolName: uncertainAction.toolName, input: uncertainAction.input }] });
        const stepKey = (await ra.load(actor, uncertainId)).steps[0].stepKey;
        const submitted = await ra.beginSubmission(token, stepKey, { image_credit: 4 }, "session-pg-price-1");
        assert.equal(submitted.kind, "dispatch");
        await ra.recordOutcome(token, submitted.step.stepKey, submitted.step.attemptId,
          { kind: "unknown", jobId: submitted.step.jobId! });
        const beforeCancel = (await rb.load(actor, uncertainId)).run;
        await sb.cancel(actor, uncertainId, { expectedRevision: beforeCancel.revision });
        const held = await ra.load(actor, uncertainId);
        assert.equal(held.steps[0].status, "unknown");
        assert.equal(held.steps[0].jobId, submitted.step.jobId);
        assert.equal(reservationHeld(held.reservations[0]), 4);
        assert.equal((await sa.getRun(actor, uncertainId)).budget.units.find(unit => unit.unit === "image_credit")?.unresolved, 4);
        assert.equal(await ra.finishCancellation(token), false);
        await ra.releaseLease(token);
      });
    } finally {
      await Promise.all(clients.map(db => db.$disconnect()));
    }
  });
});
