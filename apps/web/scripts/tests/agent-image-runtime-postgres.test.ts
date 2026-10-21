import assert from "node:assert/strict";
import test from "node:test";
import { createHash, randomUUID } from "node:crypto";
import { lstat, mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import sharp from "sharp";
import { PrismaClient, type Prisma } from "@prisma/client";
import { withIsolatedAgentPostgres } from "./helpers/isolated-agent-postgres";
import { PrismaAgentRepository } from "../../lib/agent/prisma-repository";
import type { ActorContext, ModelReply } from "../../lib/agent/contracts";
import { FakeModel, type ModelClient } from "../../lib/agent/model-client";
import { createAgentSessionService } from "../../lib/agent-session/service";
import { createSessionCompiler } from "../../lib/agent-session/compiler";
import { createPrismaSessionAssetResolver } from "../../lib/agent-session/assets";
import { createImageAgentBinding } from "../../lib/jobs/image-agent-tool";
import { wakeImageAgent } from "../../lib/jobs/image-agent-runtime";
import { PrismaImageRepository } from "../../lib/jobs/image-prisma-repository";
import { createImageProcessor } from "../../lib/jobs/image-processor";
import { createImageProviderAdapter, imageArtifactId } from "../../lib/jobs/image-provider-adapter";
import { createPrismaImageArtifactStore, createPrismaImageUsageRecorder } from "../../lib/jobs/image-prisma-artifacts";
import { createPrismaImageReferenceLoader } from "../../lib/jobs/image-prisma-references";
import { createLocalImageStore } from "../../lib/jobs/image-local-store";
import { getImageModel } from "../../lib/image-models";
import type { ImageJob, ImageLease, ImageObservation, ImageProviderPort } from "../../lib/jobs/image-contracts";
import type { ImageArtifactScope, ImageArtifactWriterPort } from "../../lib/jobs/image-provider-adapter-contracts";
import type { GenInput, GenSingleResult } from "../../lib/providers/types";

const hash = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
function deferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}
function barrier() { return { entered: deferred(), resume: deferred(), pid: 0 }; }
async function bounded<T>(promise: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try { return await Promise.race([promise, new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("controlled_barrier_timeout")), 5000);
  })]); } finally { clearTimeout(timer); }
}
async function entered(gate: ReturnType<typeof barrier>, operation: Promise<unknown>) {
  await bounded(Promise.race([gate.entered.promise, operation.then(() => { throw new Error("barrier_not_reached"); })]));
}
async function blocked(db: PrismaClient, gate: ReturnType<typeof barrier>, minimum = 1) {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    // 同行竞争可能形成 tuple/transactionid 锁链，检查全部间接阻塞者。
    const rows = await db.$queryRaw<{ pid: number }[]>`WITH RECURSIVE waiters(pid) AS (
      SELECT pid FROM pg_stat_activity WHERE wait_event_type = 'Lock'
        AND ${gate.pid}::integer = ANY(pg_blocking_pids(pid))
      UNION
      SELECT a.pid FROM pg_stat_activity a JOIN waiters w ON w.pid = ANY(pg_blocking_pids(a.pid))
        WHERE a.wait_event_type = 'Lock'
    ) SELECT pid FROM waiters`;
    if (rows.length >= minimum) return;
    await delay(10);
  }
  throw new Error("postgres_lock_wait_not_observed");
}
// 在 callback 返回提交之前暂停，真实行锁由 PostgreSQL 保持。
function transactionBarrier(db: PrismaClient, gate: ReturnType<typeof barrier>): PrismaClient {
  return new Proxy(db, { get(target, key) {
    if (key === "$transaction") return (work: (tx: Prisma.TransactionClient) => Promise<unknown>, options?: object) =>
      target.$transaction(async tx => { const result = await work(tx);
        gate.pid = (await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`)[0].pid;
        gate.entered.resolve(); await gate.resume.promise; return result; }, options);
    const value = Reflect.get(target, key, target); return typeof value === "function" ? value.bind(target) : value;
  } });
}
// 暂停在 SQL 已完成、图片事务最后停止检查尚未执行的位置。
function statementBarrier(db: PrismaClient, table: string, method: string, gate: ReturnType<typeof barrier>): PrismaClient {
  return new Proxy(db, { get(target, key) {
    if (key === "$transaction") return (work: (tx: Prisma.TransactionClient) => Promise<unknown>, options?: object) =>
      target.$transaction(tx => work(new Proxy(tx, { get(inner, field) {
        const delegate = Reflect.get(inner, field, inner);
        if (field !== table) return typeof delegate === "function" ? delegate.bind(inner) : delegate;
        return new Proxy(delegate, { get(model, operation) {
          const value = Reflect.get(model, operation, model);
          if (operation !== method) return typeof value === "function" ? value.bind(model) : value;
          return async (...args: unknown[]) => { const result = await Reflect.apply(value, model, args);
            gate.entered.resolve(); await gate.resume.promise; return result; };
        } });
      } })), options);
    const value = Reflect.get(target, key, target); return typeof value === "function" ? value.bind(target) : value;
  } });
}

test("图片 W3B：真实 PG、session/core 有界 wake、取消锁与本地不可变媒体", { timeout: 240000 }, async t => {
  const savedFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("network_forbidden_in_image_runtime_tests"); };
  const parent = await realpath(path.resolve("../../.codex-tmp/commerce-agent/image"));
  const root = await mkdtemp(path.join(parent, "w3b-pg-store-"));
  try {
    const store = await createLocalImageStore({ root });
    const output = await sharp({ create: { width: 6, height: 6, channels: 3, background: "white" } }).png().toBuffer();
    const ok = (): GenSingleResult => ({ ok: true, bytes: output, mime: "image/png",
      attempt: { status: "response_received", http_status: 200 } });
    await withIsolatedAgentPostgres(async url => {
      const clients: PrismaClient[] = [];
      const client = () => { const db = new PrismaClient({ datasourceUrl: url, log: [] }); clients.push(db); return db; };
      const a = client(), b = client();
      try {
        for (const folder of (await readdir(path.resolve("prisma/migrations"))).filter(name => /^\d/.test(name)).sort()) {
          const sql = (await readFile(path.resolve("prisma/migrations", folder, "migration.sql"), "utf8")).replace(/^\s*--.*$/gm, "");
          for (const statement of sql.split(";").map(value => value.trim()).filter(Boolean)) await a.$executeRawUnsafe(statement);
        }
        const pricing = { quote: (input: { prompts: string[] }) => ({ pricingVersion: "w3b-price-v1", outputCredits: input.prompts.map(() => 2) }) };
        const binding = createImageAgentBinding({ pricing });
        const core = (db = a) => new PrismaAgentRepository(db, { preparers: { "image.generate": binding.preparer } });
        const images = (db = a) => new PrismaImageRepository(db, { pricing });
        function service(db = a) {
          return createAgentSessionService({ repository: core(db), wake: { enqueue: async () => {} }, compiler: createSessionCompiler({
            assets: createPrismaSessionAssetResolver(db), pricing,
            planner: { mode: "offline", propose: async input => ({ prompts: Array.from({ length: input.imageCount }, (_, i) => `private frozen prompt ${i}`) }) },
            policy: { compilerVersion: "w3b-test-v1", imageModel: "image_25", platformStyle: "brand_site", maxModelCalls: 4 },
          }) });
        }
        async function fixture(count = 1, free = false, approved = true) {
          const actor: ActorContext = { userId: randomUUID(), source: "session", permissions: ["image.generate"] };
          await a.user.create({ data: { id: actor.userId, credit_balance: 100, credits_unlimited: free } });
          const id = randomUUID(), key = `uploads/${actor.userId}/${id}.png`;
          await mkdir(path.join(root, "uploads", actor.userId), { recursive: true });
          await writeFile(path.join(root, ...key.split("/")), output, { flag: "wx" });
          const content = await a.imageContent.create({ data: { user_id: actor.userId, sha256: hash(output), storage_url: `/${key}`,
            mime: "image/png", size_bytes: output.length, width: 6, height: 6 } });
          await a.uploadedAsset.create({ data: { id, user_id: actor.userId, image_content_id: content.id,
            image_url: `/${key}`, file_type: "image/png", width: 6, height: 6 } });
          const session = service(), thread = await session.createThread(actor);
          const body = { brief: "private brief", image_count: count, reference_assets: [{ asset_id: id, role: "product", label: "product" }] };
          const created = await session.createRun(actor, thread.id, "same-request", body), runId = created.runId;
          if (approved) { const run = (await core().load(actor, runId)).run;
            await session.approve(actor, runId, "human-approval", { expectedRevision: run.revision, planDigest: run.planDigest }); }
          const action = (await core().load(actor, runId)).run.plan.actions[0];
          const call: ModelReply = { assistantText: "", toolCalls: [{ toolCallId: "image-call", actionKey: action.actionKey,
            toolName: action.toolName, input: action.input }] };
          const model = () => new FakeModel([request => request.history.length ? { assistantText: "done", toolCalls: [] } : call,
            { assistantText: "done", toolCalls: [] }]);
          return { actor, runId, action, call, model, session, thread, body, assetId: id, contentId: content.id };
        }
        type Fixture = Awaited<ReturnType<typeof fixture>>;
        async function prepared(f: Fixture, db = a) {
          const c = core(db), token = (await c.claimLease(f.actor, f.runId, "prepare", 10000))!;
          try { const turn = await c.beginModelTurn(token); await c.saveModelTurn(token, turn.id, f.call);
            const step = (await c.load(f.actor, f.runId)).steps[0];
            const result = await c.beginSubmission(token, step.stepKey, f.action.quote, pricing.quote({ prompts: [] }).pricingVersion);
            return await images(db).get(f.actor, result.step.jobId!);
          } finally { await c.releaseLease(token); }
        }
        const scope = (job: ImageJob, index = 0): ImageArtifactScope => ({ userId: job.userId, runId: job.runId,
          stepKey: job.stepKey, jobId: job.id, attemptId: job.slots[index].attemptId, outputIndex: index,
          inputDigest: job.inputDigest, imageModel: job.input.imageModel, providerModel: job.input.providerModel });
        const artifact = (job: ImageJob, index = 0) => ({ scope: scope(job, index), artifactId: imageArtifactId(scope(job, index)),
          sha256: hash(output), bytes: output, mime: "image/png" as const, sizeBytes: output.length });
        function pipeline(db = a, behavior?: (input: GenInput, index: number) => Promise<GenSingleResult>, writer?: ImageArtifactWriterPort) {
          const repository = images(db), artifacts = writer ?? createPrismaImageArtifactStore(db, store);
          let calls = 0, posts = 0;
          const adapter = createImageProviderAdapter({ jobs: repository, references: createPrismaImageReferenceLoader(db, store), artifacts,
            usage: createPrismaImageUsageRecorder(db), providers: [{ imageModel: "image_25", providerModel: getImageModel("image_25").apiModel,
              create: () => ({ name: "offline-image", generate: async input => {
                const index = calls++;
                const request = { ...input, beforeSend: async () => { await input.beforeSend!(); posts++; } };
                if (behavior) return behavior(request, index);
                await request.beforeSend(); return ok();
              } }) }] });
          const submissions: Promise<ImageObservation>[] = [];
          const provider: ImageProviderPort = { ...adapter, submit: (...args) => {
            const submission = adapter.submit(...args); submissions.push(submission); return submission;
          } };
          return { repository, artifacts, provider, submissions, processor: createImageProcessor(repository, provider), calls: () => calls, posts: () => posts };
        }
        async function wake(f: Fixture, h: ReturnType<typeof pipeline>, db = a, model: ModelClient = f.model(), options = {}) {
          const c = core(db);
          return wakeImageAgent({ core: c, images: h.repository, provider: h.provider, model,
            tool: binding.createTool({ core: c, images: h.repository }) }, { actor: f.actor, runId: f.runId,
            workerId: `wake-${randomUUID()}`, timeoutMs: 10000, coreLeaseMs: 5000, imageLeaseMs: 5000, ...options });
        }
        const getJob = async (f: Fixture) => images().get(f.actor, (await core().load(f.actor, f.runId)).steps[0].jobId!);
        const count = (job: ImageJob) => a.outputImage.count({ where: { job_id: job.id } });
        const balance = async (f: Fixture) => (await a.user.findUniqueOrThrow({ where: { id: f.actor.userId } })).credit_balance;
        const expire = (job: ImageJob) => a.agentImageJob.update({ where: { job_id: job.id }, data: { lease_expires_at: new Date(0) } });

        await t.test("session 人工批准到两轮 FakeModel 完成；并发、重复请求只消费及发送一次", async () => {
          const f = await fixture(2, false, false), first = pipeline();
          assert.equal((await wake(f, first)).status, "waiting_approval"); assert.equal(first.posts(), 0);
          const view = await f.session.getRun(f.actor, f.runId);
          await f.session.approve(f.actor, f.runId, "approve-later", { expectedRevision: view.revision, planDigest: view.planDigest });
          assert.equal((await service(b).createRun(f.actor, f.thread.id, "same-request", f.body)).runId, f.runId);
          const second = pipeline(b);
          await Promise.all([wake(f, first), wake(f, second, b)]);
          await wake(f, second, b); await wake(f, first);
          const state = await core().load(f.actor, f.runId), job = await getJob(f);
          assert.equal(state.run.status, "completed"); assert.equal(first.posts() + second.posts(), 2);
          assert.equal(await a.generationJob.count({ where: { user_id: f.actor.userId } }), 1);
          assert.equal(await a.creditTransaction.count({ where: { related_job_id: job.id, type: "consume" } }), 1);
          assert.equal(await count(job), 2); assert.equal(await balance(f), 96);
          assert.equal(state.reservations[0].settledAmount, 4); assert.equal(state.run.modelCalls, 2);
        });

        await t.test("准备提交后、tool 返回后、图片终态后三个崩溃窗口用新 client 原映射恢复", async () => {
          for (const window of ["prepared", "tool-returned", "image-final"] as const) {
            const f = await fixture(), job = await prepared(f), before = await core().load(f.actor, f.runId);
            const c = core(), tool = binding.createTool({ core: c, images: images() });
            if (window !== "prepared") { const step = before.steps[0];
              await tool.execute({ actor: f.actor, runId: f.runId, stepKey: step.stepKey, attemptId: step.attemptId,
                inputDigest: step.inputDigest, fence: before.run.fence, jobId: job.id }, step.input); }
            const original = pipeline();
            if (window === "image-final") assert.equal((await original.processor.run(f.actor, job.id, "pre-crash", 5000)).job?.status, "completed");
            const fresh = client(), restarted = pipeline(fresh);
            assert.equal((await wake(f, restarted, fresh)).status, "completed");
            const after = await core(fresh).load(f.actor, f.runId), restored = await getJob(f);
            assert.equal(after.steps[0].attemptId, before.steps[0].attemptId); assert.equal(after.steps[0].jobId, job.id);
            assert.equal(restored.slots[0].attemptId, job.slots[0].attemptId);
            assert.equal(original.posts() + restarted.posts(), 1); assert.equal(await count(job), 1);
            assert.equal(await a.creditTransaction.count({ where: { related_job_id: job.id, type: "consume" } }), 1);
          }
        });

        await t.test("四张两成功一未知一queued；原 receipt 找回后只发送剩余 queued", async () => {
          const f = await fixture(4), h = pipeline(a, async (input, index) => { await input.beforeSend!();
            return index === 2 ? { ok: false, attempt: { status: "unknown", http_status: null } } : ok(); });
          await wake(f, h); const job = await getJob(f);
          assert.deepEqual(job.slots.map(s => s.status), ["succeeded", "succeeded", "unknown", "queued"]);
          await wake(f, h); assert.equal(h.posts(), 3); assert.equal(await balance(f), 92);
          assert.equal(job.reservation.reserved, 4); assert.equal(job.refundedCredits, 0);
          await h.artifacts.writeOnce(artifact(job, 2));
          const fresh = client(), restored = pipeline(fresh);
          assert.equal((await wake(f, restored, fresh)).status, "completed");
          assert.equal(restored.posts(), 1); assert.equal(await count(job), 4);
          assert.equal((await getJob(f)).reservation.settled, 8);
        });

        await t.test("partial、全失败、免费账户保留准确输出、实际退款和授权份额", async () => {
          for (const free of [false, true]) for (const partial of [false, true]) {
            const f = await fixture(2, free), job = await prepared(f), h = pipeline();
            const provider: ImageProviderPort = { submit: async (request, gate) => {
              await gate(); if (partial && request.outputIndex === 0) { await h.artifacts.writeOnce(artifact(job));
                return { kind: "succeeded", output: { artifactId: artifact(job).artifactId, sha256: hash(output) } }; }
              return { kind: "failed", code: "confirmed-failure" };
            } };
            const result = (await createImageProcessor(images(), provider).run(f.actor, job.id, "partial", 5000)).job!;
            assert.equal(result.status, partial ? "partial" : "failed"); assert.equal(await count(job), partial ? 1 : 0);
            assert.equal(await balance(f), free ? 100 : partial ? 98 : 100);
            assert.equal(result.refundedCredits, free ? 0 : partial ? 2 : 4);
            assert.equal(result.reservation.settled, partial ? 2 : 0); assert.equal(result.reservation.released, partial ? 2 : 4);
            await wake(f, h); assert.equal(h.posts(), 0);
          }
        });

        await t.test("取消与 gate 真实事务 barrier 两种顺序，未知不结束取消且 queued 只退一次", async () => {
          for (const free of [false, true]) for (const order of ["cancel-first", "gate-first"] as const) {
            const f = await fixture(2, free), job = await prepared(f), r = images(), lease = (await r.claim(f.actor, job.id, "cancel-race", 10000))!.lease;
            const gate = barrier(), pending: Promise<unknown>[] = [];
            try {
              if (order === "cancel-first") {
                const cancelling = core(transactionBarrier(b, gate)).cancelRun(f.actor, f.runId); pending.push(cancelling);
                await entered(gate, cancelling);
                const sending = r.beginSubmission(lease, 0), rejected = assert.rejects(sending, /image_/); pending.push(sending, rejected);
                await blocked(a, gate); gate.resume.resolve(); await cancelling; await rejected;
              } else {
                const sending = images(transactionBarrier(b, gate)).beginSubmission(lease, 0); pending.push(sending); await entered(gate, sending);
                const cancelling = core().cancelRun(f.actor, f.runId); pending.push(cancelling);
                await blocked(a, gate); gate.resume.resolve(); await sending; await cancelling;
              }
            } finally { gate.resume.resolve(); await Promise.allSettled(pending); }
            await Promise.all([r.cancelQueued(lease), images(b).cancelQueued(lease)]);
            const held = await r.get(f.actor, job.id);
            assert.equal(held.refundedCredits, free ? 0 : order === "cancel-first" ? 4 : 2);
            assert.equal(held.slots[0].status, order === "cancel-first" ? "failed" : "submitting");
            await r.release(lease);
            const h = pipeline(); await wake(f, h);
            if (order === "gate-first") {
              assert.equal((await core().load(f.actor, f.runId)).run.status, "cancel_requested");
              assert.equal((await getJob(f)).reservation.reserved, 2);
              await h.artifacts.writeOnce(artifact(job)); await wake(f, h);
            }
            assert.equal((await core().load(f.actor, f.runId)).run.status, "cancelled"); assert.equal(h.posts(), 0);
            assert.equal(await balance(f), free || order === "cancel-first" ? 100 : 98);
            const refunds = await a.creditTransaction.count({ where: { related_job_id: job.id, type: "refund" } });
            if (free) assert.equal(refunds, 0);
            await core().cancelRun(f.actor, f.runId); await wake(f, h);
            assert.equal(await a.creditTransaction.count({ where: { related_job_id: job.id, type: "refund" } }), refunds);
          }
        });

        await t.test("审批撤销/过期、报价/素材变化只进入 attention，明确取消才退款", async () => {
          for (const reason of ["revoked", "expired", "price", "asset"] as const) {
            const f = await fixture(), job = await prepared(f), h = pipeline();
            if (reason === "revoked") await core().revokeApproval(f.actor, f.runId, job.approvalId);
            if (reason === "expired") await a.agentApproval.update({ where: { id: job.approvalId }, data: { expires_at: new Date(0) } });
            if (reason === "asset") await a.imageContent.update({ where: { id: f.contentId }, data: { sha256: "0".repeat(64) } });
            const r = reason === "price" ? new PrismaImageRepository(a, { pricing: { quote: input => ({ pricingVersion: "changed", outputCredits: input.prompts.map(() => 3) }) } }) : images();
            const processor = createImageProcessor(r, h.provider);
            assert.equal((await processor.run(f.actor, job.id, "changed", 5000)).job?.status, "attention");
            await processor.run(f.actor, job.id, "attention-stays", 5000);
            assert.equal(h.posts(), 0); assert.equal(await balance(f), 98); assert.equal((await getJob(f)).refundedCredits, 0);
            await core().cancelRun(f.actor, f.runId);
            assert.equal((await processor.run(f.actor, job.id, "explicit-cancel", 5000)).job?.status, "failed");
            assert.equal(await balance(f), 100);
          }
        });

        await t.test("真实 DB 心跳支持慢 provider 超过原短 lease；旧 worker 同名 fence 无法写入", async () => {
          const f = await fixture(), h = pipeline(a, async input => { await input.beforeSend!(); await delay(700); return ok(); });
          let heartbeats = 0; const original = h.repository.heartbeat.bind(h.repository);
          h.repository.heartbeat = async (...args) => { heartbeats++; return original(...args); };
          assert.equal((await wake(f, h, a, f.model(), { imageLeaseMs: 400, coreLeaseMs: 1500,
            heartbeat: { intervalMs: 60, timeoutMs: 150 } })).status, "completed");
          assert.ok(heartbeats >= 2); const stopped = heartbeats; await delay(150); assert.equal(heartbeats, stopped);
          const second = await fixture(), job = await prepared(second), r = images();
          const old = (await r.claim(second.actor, job.id, "same-worker", 10000))!.lease;
          await assert.rejects(r.heartbeat(old, 3600001), /bad_image_lease/); await expire(job);
          await assert.rejects(r.heartbeat(old, 10000), /image_lease_lost/);
          const current = (await images(b).claim(second.actor, job.id, "same-worker", 10000))!.lease;
          assert.ok(current.fencingToken > old.fencingToken);
          for (const operation of [() => r.heartbeat(old, 10000), () => r.beginSubmission(old, 0), () => r.release(old)])
            await assert.rejects(operation(), /image_lease_lost/);
          assert.equal((await r.get(second.actor, job.id)).lease?.workerId, "same-worker"); await images(b).release(current);
        });

        await t.test("心跳丢失后迟到真实 receipt 可恢复，旧执行不 observe、不发下一张", async () => {
          const f = await fixture(2), job = await prepared(f), response = deferred<GenSingleResult>(), started = deferred(), published = deferred();
          const writer = createPrismaImageArtifactStore(a, store);
          const h = pipeline(a, async input => { await input.beforeSend!(); started.resolve(); return response.promise; }, {
            find: writer.find.bind(writer), writeOnce: async value => { const receipt = await writer.writeOnce(value); published.resolve(); return receipt; },
          });
          h.repository.heartbeat = async () => { throw new Error("controlled_heartbeat_loss"); };
          const processing = h.processor.run(f.actor, job.id, "losing-worker", 5000, { timeoutMs: 5000, heartbeat: { intervalMs: 120, timeoutMs: 500 } });
          try {
            await bounded(Promise.race([started.promise, processing.then(() => { throw new Error("provider_not_started"); })]));
            assert.equal((await processing).reason, "image_heartbeat_lost");
            const submission = h.submissions[0]; assert.ok(submission);
            response.resolve(ok());
            await bounded(Promise.race([published.promise, submission.then(() => { throw new Error("receipt_not_published"); })]));
            await submission;
          } finally { response.resolve(ok()); await Promise.allSettled([processing, ...h.submissions]); }
          assert.equal(await count(job), 0); assert.equal(h.posts(), 1); assert.equal((await getJob(f)).refundedCredits, 0);
          assert.equal((await getJob(f)).slots[1].status, "queued"); await expire(job);
          const fresh = client(), restored = pipeline(fresh); assert.equal((await wake(f, restored, fresh)).status, "completed");
          assert.equal(restored.posts(), 1); assert.equal(await count(job), 2);
        });

        await t.test("claim 等锁期间执行超时：无迟到 fence/lease/状态变化，下轮可立即领取", async () => {
          for (const submitting of [false, true]) {
            const f = await fixture(), job = await prepared(f), r = images();
            if (submitting) { const old = (await r.claim(f.actor, job.id, "expired", 10000))!.lease;
              await r.beginSubmission(old, 0); await expire(job); }
            const before = await r.get(f.actor, job.id), gate = barrier(), stopped = deferred();
            const original = r.claim.bind(r); r.claim = async (...args) => {
              assert.ok(args[4]); args[4].addEventListener("abort", () => stopped.resolve(), { once: true }); return original(...args);
            };
            const lock = b.$transaction(async tx => { await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${f.actor.userId} FOR UPDATE`;
              gate.pid = (await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`)[0].pid;
              gate.entered.resolve(); await gate.resume.promise; }, { timeout: 10000 });
            let work: Promise<unknown> | undefined, finished = false;
            try {
              await entered(gate, lock);
              const running = createImageProcessor(r, { submit: async () => { throw new Error("no_provider_expected"); } })
                .run(f.actor, job.id, "late-claim", 3600000, { timeoutMs: 500 })
                .then(result => { finished = true; return result; }); work = running;
              await blocked(a, gate); await bounded(stopped.promise); assert.equal(finished, false);
              gate.resume.resolve(); await lock; assert.equal((await running).reason, "image_execution_timeout");
            } finally { gate.resume.resolve(); await Promise.allSettled([lock, ...(work ? [work] : [])]); }
            assert.deepEqual(await images().get(f.actor, job.id), before);
            const next = await images(b).claim(f.actor, job.id, "immediate-next", 10000); assert.ok(next);
            assert.equal(next.lease.fencingToken, before.fencingToken + 1); await images(b).release(next.lease);
          }
        });

        await t.test("锁等待时停止：所有图片写入口回滚且不延长、退款、提交或释放", async () => {
          const operations: Array<(r: PrismaImageRepository, lease: ImageLease, signal: AbortSignal) => Promise<unknown>> = [
            (r, l, s) => r.beginSubmission(l, 0, s), (r, l, s) => r.heartbeat(l, 10000, s),
            (r, l, s) => r.cancelQueued(l, s), (r, l, s) => r.failBeforeSubmission(l, 0, s),
            (r, l, s) => r.attention(l, "manual", s), (r, l, s) => r.release(l, s),
          ];
          for (const [index, operation] of operations.entries()) {
            const f = await fixture(), job = await prepared(f), r = images(), lease = (await r.claim(f.actor, job.id, "blocked", 10000))!.lease;
            if (index === 2) await core().cancelRun(f.actor, f.runId);
            const before = await r.get(f.actor, job.id), gate = barrier(), controller = new AbortController();
            const lock = b.$transaction(async tx => { await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${f.actor.userId} FOR UPDATE`;
              gate.pid = (await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`)[0].pid;
              gate.entered.resolve(); await gate.resume.promise; }, { timeout: 10000 });
            const pending: Promise<unknown>[] = [lock];
            try {
              await entered(gate, lock);
              const writing = operation(r, lease, controller.signal), rejected = assert.rejects(writing, /image_execution_stopped/);
              pending.push(writing, rejected); await blocked(a, gate);
              controller.abort(); gate.resume.resolve(); await lock; await rejected;
            } finally { controller.abort(); gate.resume.resolve(); await Promise.allSettled(pending); }
            assert.deepEqual(await r.get(f.actor, job.id), before); assert.equal(await balance(f), 98);
          }
        });

        await t.test("事务内 SQL 后停止撤销 OutputImage 和结算；receipt 保留供新执行恢复", async () => {
          const f = await fixture(), job = await prepared(f), r = images(), lease = (await r.claim(f.actor, job.id, "in-transaction", 10000))!.lease;
          await r.beginSubmission(lease, 0); const h = pipeline(); await h.artifacts.writeOnce(artifact(job));
          const gate = barrier(), controller = new AbortController(), paused = images(statementBarrier(b, "outputImage", "create", gate));
          const observation: ImageObservation = { kind: "succeeded", output: { artifactId: artifact(job).artifactId, sha256: hash(output) } };
          const writing = paused.observe(lease, 0, observation, controller.signal), rejected = assert.rejects(writing, /image_execution_stopped/);
          try { await entered(gate, writing); controller.abort(); gate.resume.resolve(); await rejected; }
          finally { controller.abort(); gate.resume.resolve(); await Promise.allSettled([writing, rejected]); }
          assert.equal(await count(job), 0); assert.equal((await getJob(f)).reservation.reserved, 2);
          assert.equal(await a.agentImageArtifact.count({ where: { job_id: job.id } }), 1);
          await r.release(lease); assert.equal((await wake(f, pipeline(b), b)).status, "completed"); assert.equal(await count(job), 1);
        });

        await t.test("observe 与 heartbeat 等锁超时后等待真实事务清理，执行 deadline 不当作清理完成", async () => {
          const f = await fixture(), job = await prepared(f), r = images(), lease = (await r.claim(f.actor, job.id, "seed", 10000))!.lease;
          await r.beginSubmission(lease, 0); const h = pipeline(); await h.artifacts.writeOnce(artifact(job)); await r.release(lease);
          const block = barrier(), recovering = deferred(), aborted = deferred(); let lock: Promise<unknown> | undefined, heartbeats = 0;
          const provider: ImageProviderPort = { ...h.provider, recoverArtifact: async request => {
            const found = await h.provider.recoverArtifact!(request);
            lock = b.$transaction(async tx => { await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${f.actor.userId} FOR UPDATE`;
              block.pid = (await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`)[0].pid;
              block.entered.resolve(); await block.resume.promise; }, { timeout: 10000 });
            await entered(block, lock); recovering.resolve(); return found;
          } };
          const original = r.heartbeat.bind(r); r.heartbeat = async (...args) => { heartbeats++;
            args[2]!.addEventListener("abort", () => aborted.resolve(), { once: true }); return original(...args); };
          let finished = false;
          const work = createImageProcessor(r, provider).run(f.actor, job.id, "lock-stop", 5000,
            { timeoutMs: 5000, heartbeat: { intervalMs: 60, timeoutMs: 80 } }).then(result => { finished = true; return result; });
          try {
            await bounded(recovering.promise); await blocked(a, block, 2); await bounded(aborted.promise);
            assert.equal(finished, false); assert.ok(heartbeats > 0);
            block.resume.resolve(); await lock; assert.equal((await work).reason, "image_heartbeat_lost");
          } finally { block.resume.resolve(); await Promise.allSettled([work, ...(lock ? [lock] : [])]); }
          assert.equal(await count(job), 0); assert.equal((await getJob(f)).reservation.reserved, 2);
          const stopped = heartbeats; await delay(160); assert.equal(heartbeats, stopped);
          await expire(job); assert.equal((await wake(f, pipeline(b), b)).status, "completed");
        });

        await t.test("总 deadline 覆盖第一和第二轮模型；迟到结果不能保存或再发图", async () => {
          for (const pass of [1, 2]) {
            const f = await fixture(), h = pipeline(), late = deferred<ModelReply>(), reached = deferred();
            const model = new FakeModel(pass === 1 ? [async () => { reached.resolve(); return late.promise; }]
              : [f.call, async () => { reached.resolve(); return late.promise; }]);
            const running = wake(f, h, a, model, { timeoutMs: 1000 });
            try {
              await bounded(Promise.race([reached.promise, running.then(() => { throw new Error("model_not_reached"); })]));
              const result = await running; assert.equal(result.status, "stopped"); assert.equal(result.reason, "image_execution_timeout");
            } finally { late.resolve(pass === 1 ? f.call : { assistantText: "late done", toolCalls: [] }); await running; }
            const releaseDeadline = Date.now() + 5000;
            while ((await core().load(f.actor, f.runId)).run.lease && Date.now() < releaseDeadline) await delay(10);
            const snapshot = await core().load(f.actor, f.runId);
            assert.equal(snapshot.run.lease, null);
            assert.equal(snapshot.turns.at(-1)?.status, "sampling"); assert.equal(h.posts(), pass === 1 ? 0 : 1);
            assert.notEqual(snapshot.run.status, "completed");
          }
        });

        await t.test("gate 前/后及 POST 后中断都不重复发送；可信未提交证据才退款", async () => {
          for (const phase of ["before-gate", "after-gate", "after-post", "not-submitted"] as const) {
            const f = await fixture(), job = await prepared(f); let posts = 0;
            const provider: ImageProviderPort = { submit: async (request, gate) => {
              if (phase === "before-gate") throw new Error("local_interrupt");
              await gate(); if (phase === "after-gate") throw new Error("before_post_interrupt");
              if (phase === "not-submitted") return { kind: "not_submitted", code: "proven_absence", noSubmissionEvidence: {
                source: "local_preflight", attemptId: request.attemptId, reference: "controlled-no-post" } };
              posts++; throw new Error("response_lost");
            } };
            const p = createImageProcessor(images(), provider); await p.run(f.actor, job.id, "interrupt", 5000);
            await p.run(f.actor, job.id, "repeat", 5000); const current = await getJob(f);
            assert.equal(posts, phase === "after-post" ? 1 : 0);
            assert.equal(current.refundedCredits, phase === "not-submitted" ? 2 : 0);
            assert.equal(await balance(f), phase === "not-submitted" ? 100 : 98);
            assert.equal(current.slots[0].status, phase === "before-gate" ? "queued" : phase === "not-submitted" ? "failed" : "unknown");
          }
        });
      } finally { await Promise.all(clients.map(db => db.$disconnect())); }
    });
  } finally {
    globalThis.fetch = savedFetch;
    const resolved = path.resolve(root), stat = await lstat(resolved);
    assert.equal(path.dirname(resolved), parent); assert.ok(path.basename(resolved).startsWith("w3b-pg-store-"));
    assert.equal(await realpath(resolved), resolved); assert.equal(stat.isSymbolicLink(), false);
    await rm(resolved, { recursive: true, force: true });
  }
  console.log("image_w3b_postgres_and_local_objects_stopped_and_cleaned");
});
