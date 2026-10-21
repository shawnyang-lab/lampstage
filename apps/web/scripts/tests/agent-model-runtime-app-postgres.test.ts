import assert from "node:assert/strict";
import test from "node:test";
import { createHash, randomUUID } from "node:crypto";
import { lstat, mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import sharp from "sharp";
import { PrismaClient } from "@prisma/client";
import { withIsolatedAgentPostgres } from "./helpers/isolated-agent-postgres";
import { createAgentApp, type AgentApp, type AgentAppExecutionPolicy } from "../../lib/agent-app/factory";
import { PrismaAgentRepository } from "../../lib/agent/prisma-repository";
import { PrismaModelLedger } from "../../lib/agent-model-ledger/repository";
import type { ModelLedger } from "../../lib/agent-model-ledger/contracts";
import { createPersistentModelExecutor } from "../../lib/agent-model-runtime/executor";
import { createDeepSeekJsonSampler } from "../../lib/agent-model/sampler";
import type { ModelReply, ModelToolCall } from "../../lib/agent/contracts";
import { createLocalImageStore } from "../../lib/jobs/image-local-store";
import { getImageModel } from "../../lib/image-models";

const hash = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");
const policy = { policyVersion: "runtime-policy-v1", inputTokensPerByte: 1,
  fixedInputTokens: 4096, maxBodyBytes: 65536, cleanupTimeoutMs: 30000 } as const;
const execution: AgentAppExecutionPolicy = { workerId: "w5d-app", timeoutMs: 15000,
  coreLeaseMs: 10000, imageLeaseMs: 10000, heartbeat: { intervalMs: 2500, timeoutMs: 2000 },
  maxModelCallsPerWake: 4, maxOutputsPerWake: 4, maxRecoveriesPerWake: 4,
  providerRequestTimeoutMs: 10000, mediaTimeoutMs: 5000 };
const origin = "http://offline.invalid";

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}
async function bounded<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try { return await Promise.race([work, new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("controlled_barrier_timeout")), 10000);
  })]); } finally { clearTimeout(timer); }
}
function response(reply: ModelReply): Response {
  return new Response(JSON.stringify({ object: "chat.completion", id: "app-offline-request", model: "deepseek-flash",
    choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: JSON.stringify(reply) } }],
    usage: { prompt_tokens: 12, completion_tokens: 5, total_tokens: 17,
      prompt_cache_hit_tokens: 0, prompt_cache_miss_tokens: 12 } }),
  { status: 200, headers: { "Content-Type": "application/json" } });
}
function route(method: string, pathname: string, body?: object, key?: string) {
  return new Request(`${origin}${pathname}`, { method, headers: { origin,
    ...(body ? { "Content-Type": "application/json" } : {}), ...(key ? { "Idempotency-Key": key } : {}) },
  ...(body ? { body: JSON.stringify(body) } : {}) });
}

test("W5D app：隔离 PG/store、双模型回合、独立授权及迟到事实清理", { timeout: 240000 }, async t => {
  const parent = path.resolve("../../.codex-tmp/commerce-agent/core/w5d");
  await mkdir(parent, { recursive: true });
  const verifiedParent = await realpath(parent);
  assert.equal(verifiedParent, parent);
  assert.equal((await lstat(parent)).isSymbolicLink(), false);
  const root = await mkdtemp(path.join(parent, "app-store-"));
  const identity = await lstat(root, { bigint: true });
  const cleanup = { pgStopped: false, clientsClosed: true, storeRemoved: false };
  try {
    await withIsolatedAgentPostgres(async url => {
      const db = new PrismaClient({ datasourceUrl: url, log: [] });
      cleanup.clientsClosed = false;
      const apps: AgentApp[] = [];
      const releases: Array<() => void> = [];
      try {
        // 和原隔离 PG 测试一样应用完整 migration 链；不触碰已有数据库。
        const migrations = path.resolve("prisma/migrations");
        for (const name of (await readdir(migrations)).filter(x => /^\d/.test(x)).sort()) {
          const sql = (await readFile(path.join(migrations, name, "migration.sql"), "utf8")).replace(/^\s*--.*$/gm, "");
          for (const statement of sql.split(";").map(x => x.trim()).filter(Boolean)) {
            try { await db.$executeRawUnsafe(statement); }
            catch { throw new Error("isolated_full_migration_chain_failed"); }
          }
        }
        const output = await sharp({ create: { width: 8, height: 8, channels: 3,
          background: "#89a8c4" } }).png().toBuffer();
        const store = await createLocalImageStore({ root, timeoutMs: 30000 });
        const userId = randomUUID(), assetId = randomUUID();
        const owner = { userId, source: "session" as const,
          permissions: ["image.generate", "agent.model.execute", "agent.model.authorize"] };
        let permissions: string[] = [...owner.permissions];
        await db.user.create({ data: { id: userId, credit_balance: 100 } });
        const upload = `uploads/${userId}/${assetId}.png`;
        await mkdir(path.join(root, "uploads", userId), { recursive: true });
        await writeFile(path.join(root, ...upload.split("/")), output, { flag: "wx" });
        const content = await db.imageContent.create({ data: { user_id: userId, sha256: hash(output),
          storage_url: `/${upload}`, mime: "image/png", size_bytes: output.length, width: 8, height: 8 } });
        await db.uploadedAsset.create({ data: { id: assetId, user_id: userId, image_content_id: content.id,
          image_url: `/${upload}`, file_type: "image/png", width: 8, height: 8 } });
        let sends = 0, providerCalls = 0;
        const bodies: string[] = [];
        let holdResponse: ReturnType<typeof deferred<Response>> | undefined;
        let responseEntered: ReturnType<typeof deferred<void>> | undefined;
        const sampler = createDeepSeekJsonSampler({ endpoint: "https://api.deepseek.com/chat/completions",
          model: "deepseek-flash", maxTokens: 128, maxRequestBytes: 65536, maxResponseBytes: 65536,
          timeoutMs: 30000, cleanupGraceMs: 1000, credential: async () => "offline-fixture-credential",
          transport: async (_endpoint, request) => {
            sends++; bodies.push(request.body);
            const body = JSON.parse(request.body) as { messages: { content: string }[] };
            const data = JSON.parse(body.messages[1].content) as { plan: { actions: ModelToolCall[] }; history: unknown[] };
            if (holdResponse) { responseEntered?.resolve(undefined); return holdResponse.promise; }
            const reply: ModelReply = data.history.length ? { assistantText: "done", toolCalls: [], finish: "completed" }
              : { assistantText: "", toolCalls: [{ toolCallId: "offline-image-call",
                actionKey: data.plan.actions[0].actionKey, toolName: data.plan.actions[0].toolName,
                input: data.plan.actions[0].input }] };
            return response(reply);
          } });
        const rawLedger = new PrismaModelLedger(db);
        let recordGate: ReturnType<typeof deferred<void>> | undefined;
        let recordEntered: ReturnType<typeof deferred<AbortSignal | undefined>> | undefined;
        let failRecord = false;
        const ledger = new Proxy(rawLedger, { get(target, key) {
          if (key === "recordEvidence") return async (...args: Parameters<ModelLedger["recordEvidence"]>) => {
            if (recordGate) { recordEntered?.resolve(args[3]); await recordGate.promise; }
            if (failRecord) throw new Error("controlled_receipt_persistence_failure");
            return target.recordEvidence(...args);
          };
          const method = Reflect.get(target, key, target) as unknown;
          return typeof method === "function" ? method.bind(target) : method;
        } }) as ModelLedger;
        const repository = new PrismaAgentRepository(db);
        const persistentModel = createPersistentModelExecutor({ repository, ledger, sampler, policy });
        const app = createAgentApp({ client: db, store, storage: {}, pricing: { quote: input => ({ pricingVersion: "offline-demo-v1",
          outputCredits: input.prompts.map(() => 2) }) },
          compilerPolicy: { compilerVersion: "offline-demo-v1", imageModel: "image_25",
            platformStyle: "brand_site", maxModelCalls: 4 },
          planner: { mode: "offline", propose: async input => ({ prompts: Array.from({ length: input.imageCount }, (_, i) => `Offline sample ${i + 1}`) }) },
          persistentModel,
          providers: [{ imageModel: "image_25", providerModel: getImageModel("image_25").apiModel,
            create: () => ({ name: "offline-png", generate: async input => {
              await input.beforeSend!(); providerCalls++;
              return { ok: true, bytes: output, mime: "image/png",
                attempt: { status: "response_received", http_status: 200 } };
            } }) }], authenticate: async () => ({ id: userId }), permissions: () => [...permissions],
          wakeHint: { enqueue: async () => {} }, execution });
        apps.push(app);
        async function fixture() {
          const threadResponse = await app.sessionHandlers.createThread(route("POST", "/api/agent/threads", {}));
          assert.equal(threadResponse.status, 201);
          const thread = await threadResponse.json() as { id: string };
          const runResponse = await app.sessionHandlers.createRun(route("POST", `/api/agent/threads/${thread.id}/runs`,
            { brief: "Create an offline product image", image_count: 1,
              reference_assets: [{ asset_id: assetId, role: "product", label: "Sample" }] }, randomUUID()), { params: { id: thread.id } });
          assert.equal(runResponse.status, 202);
          const created = await runResponse.json() as { runId: string };
          const runId = created.runId;
          const viewResponse = await app.sessionHandlers.getRun(route("GET", `/api/agent/runs/${runId}`), { params: { id: runId } });
          assert.equal(viewResponse.status, 200);
          const view = await viewResponse.json() as { revision: number; planDigest: string };
          return { runId, view };
        }
        async function approve(runId: string, view: { revision: number; planDigest: string }) {
          const approved = await app.sessionHandlers.approve(route("POST", `/api/agent/runs/${runId}/approve`,
            { expectedRevision: view.revision, planDigest: view.planDigest }, randomUUID()), { params: { id: runId } });
          assert.equal(approved.status, 200);
        }
        async function authorize(runId: string) {
          const current = await repository.load(owner, runId);
          await rawLedger.authorize(owner, { runId, clientRequestId: randomUUID(),
            expectedRunRevision: current.run.revision, planDigest: current.run.planDigest,
            provider: "deepseek", model: "deepseek-flash", policyVersion: policy.policyVersion,
            maxRequests: 4, maxInputTokens: 10_000_000, maxOutputTokens: 10_000,
            expiresAt: Date.now() + 600_000 });
        }
        const wake = (runId: string, signal?: AbortSignal) => app.wakeOwnedRun(owner, runId, { signal });

        await t.test("模型授权、工具审批与每次 wake 可信权限分别生效", async () => {
          const f = await fixture();
          permissions = ["image.generate", "agent.model.authorize"];
          await assert.rejects(wake(f.runId), { code: "model_execution_forbidden" });
          assert.equal(await db.agentModelAttempt.count({ where: { run_id: f.runId } }), 0);
          assert.equal(sends, 0);
          permissions = [...owner.permissions];
          await approve(f.runId, f.view);
          const noAuth = await wake(f.runId);
          assert.equal(noAuth.status, "attention");
          assert.equal(sends, 0);
          assert.equal(await db.agentModelAttempt.count({ where: { run_id: f.runId } }), 0);
          await authorize(f.runId);
          const stillAttention = await wake(f.runId);
          assert.equal(stillAttention.status, "attention");
          assert.equal(sends, 0);
          const current = await repository.load(owner, f.runId);
          await repository.resumeRun(owner, f.runId, current.run.revision);
          assert.equal((await wake(f.runId)).status, "completed");
          assert.equal(sends, 2); assert.equal(providerCalls, 1);
          const attempts = (await rawLedger.readSnapshot(owner, f.runId)).attempts;
          assert.equal(attempts.length, 2);
          for (let i = 0; i < attempts.length; i++) {
            assert.equal(attempts[i].requestDigest, hash(bodies[i]));
            assert.equal(attempts[i].state, "response_received");
          }
          const job = await db.agentImageJob.findFirstOrThrow({ where: { run_id: f.runId } });
          assert.equal(await db.creditTransaction.count({ where: { related_job_id: job.job_id, type: "consume" } }), 1);
          const outputImage = await db.outputImage.findFirstOrThrow({ where: { job_id: job.job_id } });
          const receipt = await db.agentImageArtifact.findFirstOrThrow({ where: { job_id: job.job_id } });
          assert.equal(receipt.sha256, hash(output));
          assert.equal(outputImage.job_id, job.job_id);
          const saved = await store.read(receipt.storage_key, 1024 * 1024);
          assert.deepEqual(saved, output);
          assert.equal((await wake(f.runId)).status, "completed");
          assert.equal(sends, 2); assert.equal(providerCalls, 1);
          assert.equal(await db.creditTransaction.count({ where: { related_job_id: job.job_id, type: "consume" } }), 1);
        });

        await t.test("缺少工具审批时模型可回答，但 provider 保持零提交", async () => {
          const f = await fixture(), before = providerCalls;
          await authorize(f.runId);
          const result = await wake(f.runId);
          assert.equal(result.status, "waiting_approval");
          assert.equal(providerCalls, before);
          assert.equal(await db.agentImageJob.count({ where: { run_id: f.runId } }), 0);
        });

        await t.test("取消后 app.waitForIdle 等待迟到 transport 与独立 receipt", async () => {
          const f = await fixture(); await approve(f.runId, f.view); await authorize(f.runId);
          const stop = new AbortController();
          holdResponse = deferred<Response>(); responseEntered = deferred<void>();
          recordGate = deferred<void>(); recordEntered = deferred<AbortSignal | undefined>();
          const working = wake(f.runId, stop.signal);
          releases.push(() => { holdResponse?.resolve(response({ assistantText: "late", toolCalls: [], finish: "completed" })); recordGate?.resolve(undefined); });
          await bounded(responseEntered.promise);
          stop.abort();
          let idle = false;
          const draining = app.waitForIdle().then(() => { idle = true; });
          await delay(30); assert.equal(idle, false);
          holdResponse.resolve(response({ assistantText: "late", toolCalls: [], finish: "completed" }));
          const cleanupSignal = await bounded(recordEntered.promise);
          assert.equal(cleanupSignal?.aborted, false);
          await delay(30); assert.equal(idle, false);
          recordGate.resolve(undefined);
          await bounded(working); await bounded(draining);
          const core = await repository.load(owner, f.runId);
          assert.equal(core.turns.at(-1)?.status, "sampling");
          assert.equal(core.steps.length, 0);
          assert.equal(core.run.lease, null);
          const attempt = (await rawLedger.readSnapshot(owner, f.runId)).attempts[0];
          assert.ok(attempt);
          assert.equal(attempt.state, "response_received");
          const recorded = await rawLedger.readAttempt(owner, f.runId, attempt.id);
          assert.equal(recorded.evidence?.kind, "response_received");
          if (recorded.evidence?.kind === "response_received") {
            assert.equal(recorded.evidence.outcome.kind, "failure");
            if (recorded.evidence.outcome.kind === "failure") assert.equal(recorded.evidence.outcome.code, "aborted");
            assert.equal(recorded.evidence.usage, null);
          }
          assert.equal((await rawLedger.readSnapshot(owner, f.runId)).accounting.unresolved, true);
          holdResponse = undefined; responseEntered = undefined; recordGate = undefined; recordEntered = undefined;
        });

        await t.test("取消后迟到回执写失败仍向调用方报告固定错误并结清真实工作", async () => {
          const f = await fixture(); await approve(f.runId, f.view); await authorize(f.runId);
          const stop = new AbortController();
          holdResponse = deferred<Response>(); responseEntered = deferred<void>();
          recordGate = deferred<void>(); recordEntered = deferred<AbortSignal | undefined>();
          failRecord = true;
          const working = wake(f.runId, stop.signal);
          void working.catch(() => undefined);
          releases.push(() => { holdResponse?.resolve(response({ assistantText: "late", toolCalls: [], finish: "completed" })); recordGate?.resolve(undefined); });
          await bounded(responseEntered.promise);
          stop.abort();
          let idle = false;
          const draining = app.waitForIdle().then(() => { idle = true; });
          await delay(30); assert.equal(idle, false);
          holdResponse.resolve(response({ assistantText: "late", toolCalls: [], finish: "completed" }));
          const cleanupSignal = await bounded(recordEntered.promise);
          assert.equal(cleanupSignal?.aborted, false);
          await delay(30); assert.equal(idle, false);
          recordGate.resolve(undefined);
          await assert.rejects(bounded(working), { code: "model_receipt_persistence_failed" });
          await bounded(draining);
          const core = await repository.load(owner, f.runId);
          assert.equal(core.turns.at(-1)?.status, "sampling");
          assert.equal(core.steps.length, 0);
          assert.equal(core.run.lease, null);
          const attempt = (await rawLedger.readSnapshot(owner, f.runId)).attempts[0];
          assert.ok(attempt && ["submitting", "unknown"].includes(attempt.state));
          assert.equal(await db.agentImageJob.count({ where: { run_id: f.runId } }), 0);
          failRecord = false; holdResponse = undefined; responseEntered = undefined; recordGate = undefined; recordEntered = undefined;
        });
      } finally {
        for (const release of releases) release();
        await Promise.allSettled(apps.map(app => app.waitForIdle()));
        await db.$disconnect(); cleanup.clientsClosed = true;
      }
    });
    cleanup.pgStopped = true;
  } finally {
    const now = await lstat(root, { bigint: true });
    assert.equal(path.dirname(path.resolve(root)), parent);
    assert.ok(path.basename(root).startsWith("app-store-"));
    assert.equal(now.isDirectory() && !now.isSymbolicLink(), true);
    assert.equal(await realpath(root), root);
    assert.equal(now.dev, identity.dev); assert.equal(now.ino, identity.ino);
    assert.equal(await realpath(parent), parent);
    if (cleanup.clientsClosed) {
      await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
      cleanup.storeRemoved = true;
    }
    console.log("agent_model_runtime_app_cleanup", cleanup);
  }
});
