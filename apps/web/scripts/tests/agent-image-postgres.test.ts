import assert from "node:assert/strict";
import test from "node:test";
import { createHash, randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { PrismaClient } from "@prisma/client";
import { withIsolatedAgentPostgres } from "./helpers/isolated-agent-postgres";
import { PrismaAgentRepository } from "../../lib/agent/prisma-repository";
import type { ActorContext, JsonObject, Plan } from "../../lib/agent/contracts";
import { digest } from "../../lib/agent/policy";
import { createImageBusinessPreparer, type ImageBusinessOptions } from "../../lib/jobs/image-business-preparer";
import { PrismaImageRepository, imageBusinessOutcome } from "../../lib/jobs/image-prisma-repository";
import { createPrismaImageReferenceLoader } from "../../lib/jobs/image-prisma-references";
import { createPrismaImageArtifactStore, createPrismaImageUsageRecorder } from "../../lib/jobs/image-prisma-artifacts";
import { createImageProviderAdapter, imageArtifactId } from "../../lib/jobs/image-provider-adapter";
import { createImageProcessor } from "../../lib/jobs/image-processor";
import { getImageModel } from "../../lib/image-models";
import { recordedImageInputs } from "../../lib/image-reference-contract";
import { imageInputDigest } from "../../lib/jobs/image-service";
import { generatedImageKey, originalImageKey, generatedImageLocation, type ImmutableImageStore } from "../../lib/jobs/image-storage-port";
import { ImageJobError, type ImageCreateIntent, type ImageInputDraft, type ImageJob, type ImageProviderRequest } from "../../lib/jobs/image-contracts";
import type { ImageArtifactScope, StoredImageArtifact } from "../../lib/jobs/image-provider-adapter-contracts";
import type { GenInput, GenSingleResult } from "../../lib/providers/types";

const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
class FakeStore implements ImmutableImageStore {
  readonly objects = new Map<string, Buffer>();
  puts = 0; reads = 0; corruptGenerated = false; failPut = false;
  async putIfAbsent(key: string, bytes: Buffer) {
    this.puts++;
    if (this.failPut) throw new Error("private-storage-failure");
    const old = this.objects.get(key);
    if (old && !old.equals(bytes)) throw new Error("private-content-conflict");
    if (!old) this.objects.set(key, Buffer.from(bytes));
  }
  async read(key: string, maxBytes: number) {
    this.reads++;
    if (this.corruptGenerated && key.startsWith("generated/")) return Buffer.from("corrupt");
    const bytes = this.objects.get(key);
    if (!bytes || bytes.length > maxBytes) throw new Error("private-object-unavailable");
    return Buffer.from(bytes);
  }
}
const requestFor = (job: ImageJob, index = 0): ImageProviderRequest => ({ userId: job.userId, runId: job.runId,
  stepKey: job.stepKey, jobId: job.id, attemptId: job.slots[index].attemptId, outputIndex: index, inputDigest: job.inputDigest, input: job.input });
const scopeFor = (job: ImageJob, index = 0): ImageArtifactScope => ({ userId: job.userId, runId: job.runId, stepKey: job.stepKey,
  jobId: job.id, attemptId: job.slots[index].attemptId, outputIndex: index, inputDigest: job.inputDigest,
  imageModel: job.input.imageModel, providerModel: job.input.providerModel });
const commandFor = (job: ImageJob, idempotencyKey = job.idempotencyKey): ImageCreateIntent => ({ actor: { userId: job.userId },
  runId: job.runId, stepKey: job.stepKey, idempotencyKey, approvalId: job.approvalId, approvalRevision: job.approvalRevision,
  input: job.input, inputDigest: job.inputDigest });

test("图片 W2C：真实全量 migration、业务表、共享预算及注入媒体闭环", { timeout: 180000 }, async t => {
  const savedFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("network_forbidden_in_image_database_tests"); };
  try { await withIsolatedAgentPostgres(async url => {
    const clients: PrismaClient[] = [];
    const client = () => { const value = new PrismaClient({ datasourceUrl: url, log: [] }); clients.push(value); return value; };
    const a = client(), b = client();
    try {
      const migrations = path.resolve("prisma/migrations");
      for (const folder of (await readdir(migrations)).filter(n => /^\d/.test(n)).sort()) {
        const sql = (await readFile(path.join(migrations, folder, "migration.sql"), "utf8")).replace(/^\s*--.*$/gm, "");
        for (const statement of sql.split(";").map(s => s.trim()).filter(Boolean)) await a.$executeRawUnsafe(statement);
      }
      const output = await sharp({ create: { width: 6, height: 6, channels: 3, background: "white" } }).png().toBuffer();
      const options: ImageBusinessOptions = { pricing: { quote: input => ({ pricingVersion: "image-local-v1", outputCredits: input.prompts.map(() => 2) }) } };
      const core = (c = a, settings = options) => new PrismaAgentRepository(c, { preparers: { "image.generate": createImageBusinessPreparer(settings) } });
      const repo = (c = a, settings = options) => new PrismaImageRepository(c, settings);
      async function fixture(settings: { count?: number; balance?: number; unlimited?: boolean; character?: boolean; dedupAsset?: boolean;
        c?: PrismaClient; mutateInput?: (input: ImageInputDraft) => void; quote?: number; pricingVersion?: string } = {}) {
        const c = settings.c ?? a, count = settings.count ?? 1;
        const actor: ActorContext = { userId: randomUUID(), source: "session", permissions: ["image.generate"] };
        await c.user.create({ data: { id: actor.userId, credit_balance: settings.balance ?? 100, credits_unlimited: settings.unlimited ?? false } });
        const store = new FakeStore();
        const references: ImageInputDraft["references"] = [];
        let characterId: string | undefined;
        for (let i = 0; i < 2; i++) {
          const bytes = await sharp({ create: { width: 3, height: 3, channels: 3, background: { r: i * 80, g: 21, b: 123 } } }).png().toBuffer();
          const assetId = randomUUID(), location = `/uploads/${actor.userId}/${assetId}.png`;
          store.objects.set(location.slice(1), bytes);
          const content = await c.imageContent.create({ data: { user_id: actor.userId, sha256: sha(bytes), storage_url: location,
            mime: "image/png", size_bytes: bytes.length, width: 3, height: 3 } });
          const assetLocation = settings.dedupAsset && i === 0 ? `/uploads/${actor.userId}/deduplicated.png` : location;
          store.objects.set(assetLocation.slice(1), bytes);
          await c.uploadedAsset.create({ data: { id: assetId, user_id: actor.userId, image_url: assetLocation,
            image_content_id: content.id, file_type: "image/png", width: 3, height: 3 } });
          const reference: ImageInputDraft["references"][number] = { asset_id: assetId, sha256: sha(bytes), role: i === 0 ? "scene" : "product", label: `ref-${i}` };
          if (settings.character && i === 1) {
            const character = await c.characterProfile.create({ data: { user_id: actor.userId, code: "person", name: "test" } });
            characterId = character.id;
            const version = await c.characterVersion.create({ data: { character_id: character.id, version: 1, description: "", content_digest: sha(bytes) } });
            await c.characterVersionImage.create({ data: { version_id: version.id, position: 0, asset_id: assetId, image_content_id: content.id, label: "person" } });
            Object.assign(reference, { role: "character", character_version_id: version.id, image_index: 0 });
          }
          references.push(reference);
        }
        const input: ImageInputDraft = { imageModel: "image_25", aspectRatio: "1_1", platformStyle: "brand_site",
          prompts: Array.from({ length: count }, (_, i) => `\n  private final prompt ${i}  \n`), references };
        settings.mutateInput?.(input);
        const runtime = core(c), thread = await runtime.createThread(actor);
        const plan: Plan = { revision: 1, pricingVersion: settings.pricingVersion ?? "image-local-v1", actions: [{ actionKey: "image-step", toolName: "image.generate",
          input: input as unknown as JsonObject, quote: { image_credit: settings.quote ?? count * 2 }, requiresApproval: true }] };
        const run = await runtime.createRun(actor, { threadId: thread.id, clientRequestId: "request", plan,
          limits: { maxModelCalls: 3, maxToolCalls: 1, budget: { image_credit: count * 2 } } });
        const approval = await runtime.grantApproval(actor, { runId: run.id, planDigest: run.planDigest, pricingVersion: plan.pricingVersion,
          allowedTools: ["image.generate"], expiresAt: Date.now() + 600000, limits: { maxToolCalls: 1, budget: { image_credit: count * 2 } } });
        const token = (await runtime.claimLease(actor, run.id, "core-worker", 600000))!;
        const turn = await runtime.beginModelTurn(token);
        await runtime.saveModelTurn(token, turn.id, { assistantText: "", toolCalls: [{ toolCallId: "image-call", actionKey: "image-step",
          toolName: "image.generate", input: plan.actions[0].input }] });
        const start = async () => {
          const result = await runtime.beginSubmission(token, "image-step", plan.actions[0].quote, plan.pricingVersion);
          assert.ok(result.step.jobId); return repo(c).get(actor, result.step.jobId);
        };
        return { actor, store, input, plan, run, runtime, token, approval, start, characterId };
      }
      type Fixture = Awaited<ReturnType<typeof fixture>>;
      function pipeline(f: Fixture, job: ImageJob, behavior?: (input: GenInput, index: number) => Promise<GenSingleResult>, c = a) {
        const repository = repo(c), artifacts = createPrismaImageArtifactStore(c, f.store), inputs: GenInput[] = [];
        let posts = 0;
        const adapter = createImageProviderAdapter({ jobs: repository,
          providers: [{ imageModel: job.input.imageModel, providerModel: getImageModel(job.input.imageModel).apiModel, create: () => ({ name: "offline-provider",
            generate: async input => { const index = inputs.length; inputs.push(input);
              if (behavior) return behavior(input, index);
              await input.beforeSend?.(); posts++;
              return { ok: true, bytes: output, mime: "image/png", attempt: { status: "response_received", http_status: 200 } };
            } }) }], references: createPrismaImageReferenceLoader(c, f.store), artifacts, usage: createPrismaImageUsageRecorder(c) });
        return { repository, artifacts, adapter, inputs, posts: () => posts, processor: createImageProcessor(repository, adapter) };
      }
      function artifactFor(job: ImageJob, index = 0, bytes = output): StoredImageArtifact {
        const scope = scopeFor(job, index);
        return { scope, artifactId: imageArtifactId(scope), bytes, sha256: sha(bytes), mime: "image/png", sizeBytes: bytes.length };
      }

      await t.test("十次并发 core 准备与 replay：唯一真实业务/扣费/共享slots，保留场景首参考和prompt字节", async () => {
        const f = await fixture({ count: 4 });
        const results = await Promise.all(Array.from({ length: 10 }, (_, i) => core(i % 2 ? a : b).beginSubmission(f.token, "image-step", { image_credit: 8 }, "image-local-v1")));
        assert.equal(new Set(results.map(result => result.step.jobId)).size, 1);
        const job = await f.start(), sidecar = await a.agentImageJob.findUniqueOrThrow({ where: { job_id: job.id } });
        assert.equal(await a.generationJob.count({ where: { user_id: f.actor.userId } }), 1);
        assert.equal(await a.creditTransaction.count({ where: { related_job_id: job.id, type: "consume" } }), 1);
        assert.equal((await a.user.findUniqueOrThrow({ where: { id: f.actor.userId } })).credit_balance, 92);
        assert.equal(await a.agentReservation.count({ where: { run_id: f.run.id } }), 1);
        assert.equal(await a.agentReservationSlot.count({ where: { run_id: f.run.id } }), 4);
        assert.notEqual(sidecar.core_input_digest, sidecar.input_digest);
        assert.equal(sidecar.core_input_digest, digest(f.input)); assert.equal(sidecar.input_digest, imageInputDigest(f.input));
        assert.deepEqual(job.input.prompts, f.input.prompts);
        const business = await a.generationJob.findUniqueOrThrow({ where: { id: job.id } });
        assert.equal(business.uploaded_asset_id, f.input.references[0].asset_id); assert.equal(business.scene_kind, "custom");
        const manifest = recordedImageInputs(business.metadata); assert.ok("reference_assets" in manifest);
        assert.equal(manifest.reference_assets[0].role, "scene");
        const alias = commandFor(job, "alternate-key");
        await Promise.all(Array.from({ length: 10 }, (_, i) => repo(i % 2 ? a : b).createAtomic({ ...alias, quote: job.quote })));
        assert.equal((await repo(b).findCreated(alias))?.id, job.id);
        const changed = structuredClone(alias); changed.input.prompts[0] += "changed";
        await assert.rejects(repo().createAtomic({ ...changed, quote: job.quote }), /image_idempotency_conflict/);
        await assert.rejects(repo().createAtomic({ ...alias, runId: "unbound", stepKey: "new", idempotencyKey: "unbound", quote: job.quote }), /image_preparer_required/);
        assert.equal(await a.creditTransaction.count({ where: { related_job_id: job.id } }), 1);
      });

      await t.test("余额不足和准备器后段失败使预算/job/扣费/slot/映射/事件全部回滚", async () => {
        for (const failure of ["balance", "after-create"] as const) {
          const f = await fixture({ balance: failure === "balance" ? 0 : 100 });
          const before = await f.runtime.load(f.actor, f.run.id), events = await f.runtime.publicEvents(f.actor, f.run.id);
          const runtime = failure === "balance" ? f.runtime : new PrismaAgentRepository(a, { preparers: { "image.generate": async input => {
            await createImageBusinessPreparer(options)(input); throw new Error("private-preparation-failure");
          } } });
          await assert.rejects(runtime.beginSubmission(f.token, "image-step", { image_credit: 2 }, "image-local-v1"), /^AgentError: repository_failure$/);
          assert.deepEqual(await f.runtime.load(f.actor, f.run.id), before); assert.deepEqual(await f.runtime.publicEvents(f.actor, f.run.id), events);
          for (const total of [await a.generationJob.count({ where: { user_id: f.actor.userId } }), await a.agentImageJob.count({ where: { user_id: f.actor.userId } }),
            await a.creditTransaction.count({ where: { user_id: f.actor.userId } }), await a.agentReservation.count({ where: { run_id: f.run.id } }),
            await a.agentReservationSlot.count({ where: { run_id: f.run.id } })]) assert.equal(total, 0);
        }
      });

      await t.test("真实 DB + fake 媒体链路：一次生成、不可变receipt、OutputImage与授权结算", async () => {
        const f = await fixture({ character: true }), job = await f.start(), h = pipeline(f, job);
        const result = await h.processor.execute(f.actor, job.id, "image-worker");
        assert.equal(result.status, "completed"); assert.equal(result.reservation.settled, 2); assert.equal(result.refundedCredits, 0);
        assert.equal(h.posts(), 1); assert.equal(h.inputs[0].prompt, job.input.prompts[0]);
        assert.equal(await a.outputImage.count({ where: { job_id: job.id } }), 1);
        assert.equal(await a.agentImageArtifact.count({ where: { job_id: job.id } }), 1);
        const saved = await a.outputImage.findFirstOrThrow({ where: { job_id: job.id } });
        assert.match(saved.image_url, /^\/generated\/agent-images\/image-[a-f0-9]{64}\.png$/);
        await h.processor.execute(f.actor, job.id, "repeat"); await h.processor.reconcile(f.actor, job.id, "repeat-recovery");
        assert.equal(h.posts(), 1); assert.equal(await a.outputImage.count({ where: { job_id: job.id } }), 1);
        const reservations = await a.agentReservation.findMany({ where: { run_id: f.run.id } });
        await f.runtime.recordOutcome(f.token, "image-step", (await f.runtime.load(f.actor, f.run.id)).steps[0].attemptId, imageBusinessOutcome(result));
        assert.deepEqual(await a.agentReservation.findMany({ where: { run_id: f.run.id } }), reservations);
      });

      await t.test("真实job/消费账本/core映射写入分别报错时同一事务完整回滚", async () => {
        for (const phase of ["job", "ledger", "mapping"] as const) {
          const f = await fixture(), before = await f.runtime.load(f.actor, f.run.id), events = await f.runtime.publicEvents(f.actor, f.run.id);
          const table = phase === "job" ? "GenerationJob" : phase === "ledger" ? "CreditTransaction" : "AgentStep";
          const clause = phase === "mapping" ? `run_id <> '${f.run.id}' OR job_id IS NULL` : `user_id <> '${f.actor.userId}'`;
          await a.$executeRawUnsafe(`ALTER TABLE "${table}" ADD CONSTRAINT "test_create_rollback" CHECK (${clause})`);
          try { await assert.rejects(f.start(), /^AgentError: repository_failure$/); }
          finally { await a.$executeRawUnsafe(`ALTER TABLE "${table}" DROP CONSTRAINT "test_create_rollback"`); }
          assert.deepEqual(await f.runtime.load(f.actor, f.run.id), before); assert.deepEqual(await f.runtime.publicEvents(f.actor, f.run.id), events);
          assert.equal((await a.user.findUniqueOrThrow({ where: { id: f.actor.userId } })).credit_balance, 100);
          assert.equal(await a.generationJob.count({ where: { user_id: f.actor.userId } }), 0);
          assert.equal(await a.agentImageJob.count({ where: { user_id: f.actor.userId } }), 0);
          assert.equal(await a.creditTransaction.count({ where: { user_id: f.actor.userId } }), 0);
          assert.equal(await a.agentReservationSlot.count({ where: { run_id: f.run.id } }), 0);
          assert.equal(await a.agentImageIdempotency.count({ where: { user_id: f.actor.userId } }), 0);
        }
      });

      await t.test("收费/免费四图：2成功+1未提交退款+1unknown；模式变化不增币、重复回填不再结算", async () => {
        for (const unlimited of [false, true]) {
          const f = await fixture({ count: 4, unlimited }), job = await f.start(), r = repo(), artifacts = createPrismaImageArtifactStore(a, f.store);
          const claim = (await r.claim(f.actor, job.id, "mixed-worker", 60000))!;
          for (const i of [0, 1]) {
            await r.beginSubmission(claim.lease, i); const receipt = await artifacts.writeOnce(artifactFor(job, i));
            await r.observe(claim.lease, i, { kind: "succeeded", output: receipt });
            await r.observe(claim.lease, i, { kind: "failed", code: "late-conflict" });
          }
          await a.user.update({ where: { id: f.actor.userId }, data: { credits_unlimited: !unlimited } });
          await r.beginSubmission(claim.lease, 2);
          const absence = { kind: "not_submitted" as const, code: "local", noSubmissionEvidence: { source: "local_preflight" as const,
            attemptId: job.slots[2].attemptId, reference: "trusted-local-preflight" } };
          await r.observe(claim.lease, 2, absence); await r.observe(claim.lease, 2, absence);
          await r.beginSubmission(claim.lease, 3);
          const mixed = await r.observe(claim.lease, 3, { kind: "unknown", code: "timeout", taskId: "accepted-task" });
          assert.deepEqual(mixed.reservation, { unit: "platform_credits", reserved: 2, settled: 4, released: 2, outputCount: 4 });
          assert.equal(mixed.chargedCredits, unlimited ? 0 : 8); assert.equal(mixed.refundedCredits, unlimited ? 0 : 2);
          assert.equal((await a.user.findUniqueOrThrow({ where: { id: f.actor.userId } })).credit_balance, unlimited ? 100 : 94);
          assert.equal((await a.generationJob.findUniqueOrThrow({ where: { id: job.id } })).status, "generating");
          assert.equal(await a.outputImage.count({ where: { job_id: job.id } }), 2);
          await assert.rejects(r.observe(claim.lease, 3, { ...absence, noSubmissionEvidence: { source: "authoritative_lookup", attemptId: job.slots[3].attemptId, reference: "contradiction" } }), /invalid_submission_evidence/);
          const parent = (await f.runtime.load(f.actor, f.run.id)).steps[0];
          await assert.rejects(f.runtime.recordOutcome(f.token, parent.stepKey, parent.attemptId, { kind: "failed", code: "no_submit", disposition: "not_submitted", jobId: job.id }), /invalid_submission_evidence/);
          const receipt = await artifacts.writeOnce(artifactFor(job, 3));
          const final = await r.observe(claim.lease, 3, { kind: "succeeded", output: receipt });
          assert.equal(final.status, "partial"); assert.equal(final.reservation.reserved, 0); assert.equal(final.reservation.settled, 6);
          assert.equal((await a.generationJob.findUniqueOrThrow({ where: { id: job.id } })).status, "completed");
          const budgetBefore = await a.agentReservation.findMany({ where: { run_id: f.run.id } });
          await f.runtime.recordOutcome(f.token, parent.stepKey, parent.attemptId, imageBusinessOutcome(final));
          await f.runtime.recordOutcome(f.token, parent.stepKey, parent.attemptId, imageBusinessOutcome(final));
          assert.deepEqual(await a.agentReservation.findMany({ where: { run_id: f.run.id } }), budgetBefore);
          assert.equal(await a.creditTransaction.count({ where: { related_job_id: job.id, type: "refund" } }), unlimited ? 0 : 1);
        }
      });

      await t.test("退款事务故障不产生半提交；全失败保留业务job并回填core终态", async () => {
        const f = await fixture(), job = await f.start(), r = repo(), claim = (await r.claim(f.actor, job.id, "refund-worker", 60000))!;
        await a.$executeRawUnsafe(`ALTER TABLE "CreditTransaction" ADD CONSTRAINT "test_refund_failure" CHECK (related_job_id <> '${job.id}' OR type <> 'refund')`);
        try {
          await assert.rejects(r.failBeforeSubmission(claim.lease, 0), /image_repository_failure/);
          const unchanged = await r.get(f.actor, job.id);
          assert.equal(unchanged.slots[0].status, "queued"); assert.equal(unchanged.reservation.reserved, 2); assert.equal(unchanged.refundedCredits, 0);
          assert.equal((await a.user.findUniqueOrThrow({ where: { id: f.actor.userId } })).credit_balance, 98);
        } finally { await a.$executeRawUnsafe('ALTER TABLE "CreditTransaction" DROP CONSTRAINT "test_refund_failure"'); }
        const failed = await r.failBeforeSubmission(claim.lease, 0), parent = (await f.runtime.load(f.actor, f.run.id)).steps[0];
        assert.equal(failed.status, "failed"); assert.equal(failed.reservation.released, 2);
        await f.runtime.recordOutcome(f.token, parent.stepKey, parent.attemptId, imageBusinessOutcome(failed));
        const state = await f.runtime.load(f.actor, f.run.id);
        assert.equal(state.steps[0].jobId, job.id); assert.equal(state.steps[0].status, "failed");
        assert.equal((await a.user.findUniqueOrThrow({ where: { id: f.actor.userId } })).credit_balance, 100);
      });

      await t.test("销毁client后恢复同一attempt；并发claim唯一、过期接管阻止旧fence写回和释放", async () => {
        const first = client(), f = await fixture({ c: first }), job = await f.start(), firstRepo = repo(first);
        const old = (await firstRepo.claim(f.actor, job.id, "old-worker", 60000))!;
        await firstRepo.beginSubmission(old.lease, 0); await first.$disconnect();
        await a.agentImageJob.update({ where: { job_id: job.id }, data: { lease_expires_at: new Date(0) } });
        const nextClient = client(), candidates = await Promise.all([repo(nextClient).claim(f.actor, job.id, "new-one", 60000), repo(b).claim(f.actor, job.id, "new-two", 60000)]);
        const claims = candidates.filter(c => c !== null); assert.equal(claims.length, 1); const next = claims[0]!;
        assert.equal(next.job.slots[0].attemptId, job.slots[0].attemptId); assert.equal(next.job.slots[0].status, "unknown");
        assert.equal(next.lease.fencingToken, old.lease.fencingToken + 1);
        for (const operation of [() => repo().release(old.lease), () => repo().beginSubmission(old.lease, 0),
          () => repo().observe(old.lease, 0, { kind: "failed", code: "stale" })]) await assert.rejects(operation, /image_lease_lost/);
        await assert.rejects(repo().observe(next.lease, 0, { kind: "not_submitted", code: "no", noSubmissionEvidence: {
          source: "local_preflight", attemptId: job.slots[0].attemptId, reference: "late-local-proof" } }), /invalid_submission_evidence/);
        const h = pipeline(f, job, undefined, nextClient);
        await repo().release(next.lease); await h.processor.execute(f.actor, job.id, "must-not-send"); await h.processor.reconcile(f.actor, job.id, "not-found");
        assert.equal(h.inputs.length, 0); assert.equal((await repo().get(f.actor, job.id)).refundedCredits, 0);
        const receipt = await h.artifacts.writeOnce(artifactFor(job));
        const recovered = await h.processor.reconcile(f.actor, job.id, "found-after-restart");
        assert.equal(recovered.status, "completed"); assert.equal(recovered.slots[0].output?.artifactId, receipt.artifactId); assert.equal(h.inputs.length, 0);
      });

      await t.test("预处理暂停后旧worker失去lease：只有新worker的gate可产生一次POST", async () => {
        const f = await fixture(), job = await f.start();
        let ready!: () => void, resume!: () => void, oldPosts = 0;
        const reached = new Promise<void>(resolve => { ready = resolve; }), paused = new Promise<void>(resolve => { resume = resolve; });
        const old = pipeline(f, job, async input => { ready(); await paused; await input.beforeSend?.(); oldPosts++;
          return { ok: true, bytes: output, mime: "image/png", attempt: { status: "response_received", http_status: 200 } }; });
        const running = old.processor.execute(f.actor, job.id, "paused-worker"); await reached;
        await a.agentImageJob.update({ where: { job_id: job.id }, data: { lease_expires_at: new Date(0) } });
        const fresh = pipeline(f, job, undefined, b);
        assert.equal((await fresh.processor.execute(f.actor, job.id, "active-worker")).status, "completed");
        resume(); await running;
        assert.equal(oldPosts, 0); assert.equal(fresh.posts(), 1); assert.equal(await a.outputImage.count({ where: { job_id: job.id } }), 1);
      });

      await t.test("预处理后撤权、过期、计划变化、取消、降额度、参考变化或人物归档均零POST", async () => {
        for (const mode of ["revoke", "expiry", "plan", "cancel", "limit", "location", "character"] as const) {
          const f = await fixture({ character: true }), job = await f.start(); let posts = 0;
          const h = pipeline(f, job, async input => {
            if (mode === "revoke") await f.runtime.revokeApproval(f.actor, f.run.id, f.approval.id);
            if (mode === "expiry") await a.agentApproval.update({ where: { id: f.approval.id }, data: { expires_at: new Date(0) } });
            if (mode === "plan") {
              const state = await f.runtime.load(f.actor, f.run.id);
              await assert.rejects(f.runtime.replacePlan(f.actor, f.run.id, state.run.revision, { ...f.plan, revision: 2 }), /plan_locked/);
              await a.agentRun.update({ where: { id: f.run.id }, data: { plan_digest: "0".repeat(64) } });
            }
            if (mode === "cancel") await f.runtime.cancelRun(f.actor, f.run.id);
            if (mode === "limit") await a.agentApproval.update({ where: { id: f.approval.id }, data: { limits: { maxToolCalls: 1, budget: { image_credit: 0 } } } });
            if (mode === "location") await a.uploadedAsset.update({ where: { id: f.input.references[0].asset_id }, data: { image_url: `/uploads/${f.actor.userId}/changed.png` } });
            if (mode === "character") await a.characterProfile.update({ where: { id: f.characterId }, data: { archived: true } });
            await input.beforeSend?.(); posts++; return { ok: false, attempt: { status: "unknown", http_status: null } };
          });
          const result = await h.processor.execute(f.actor, job.id, `blocked-${mode}`);
          assert.equal(posts, 0); assert.equal(result.status, "attention"); assert.equal(result.refundedCredits, 0); assert.equal(result.reservation.reserved, 2);
          assert.equal(result.slots[0].submissionIntent, undefined);
        }
      });

      await t.test("core已进入waiting_job且随后取消，仍找回已提交产物，不重发", async () => {
        const f = await fixture(), job = await f.start(), parent = (await f.runtime.load(f.actor, f.run.id)).steps[0];
        await f.runtime.recordOutcome(f.token, parent.stepKey, parent.attemptId, { kind: "pending", jobId: job.id, nextCheckAt: 1 });
        const r = repo(), claim = (await r.claim(f.actor, job.id, "pending-core-worker", 60000))!;
        await r.beginSubmission(claim.lease, 0);
        await r.observe(claim.lease, 0, { kind: "unknown", code: "lost-response" }); await r.release(claim.lease);
        await f.runtime.cancelRun(f.actor, f.run.id); await f.runtime.revokeApproval(f.actor, f.run.id, f.approval.id);
        const h = pipeline(f, job); await h.artifacts.writeOnce(artifactFor(job));
        const result = await h.processor.reconcile(f.actor, job.id, "cancelled-recovery");
        assert.equal(result.status, "completed"); assert.equal(h.inputs.length, 0);
        await f.runtime.recordOutcome(f.token, parent.stepKey, parent.attemptId, imageBusinessOutcome(result));
        assert.equal((await f.runtime.load(f.actor, f.run.id)).steps[0].jobId, job.id);
      });

      await t.test("旧素材按SHA去重后资产URL不同仍可使用；独立固定两条归属路径", async () => {
        const f = await fixture({ dedupAsset: true }), job = await f.start(), h = pipeline(f, job);
        const asset = await a.uploadedAsset.findUniqueOrThrow({ where: { id: f.input.references[0].asset_id }, include: { image_content: true } });
        assert.notEqual(asset.image_url, asset.image_content!.storage_url);
        assert.equal((await h.processor.execute(f.actor, job.id, "dedup-worker")).status, "completed");
        assert.equal(h.posts(), 1); assert.equal(sha(h.inputs[0].referenceImages![0].bytes), f.input.references[0].sha256);
      });

      await t.test("报价、模型/输入覆盖、跨用户素材或人物绑定在创建前失败并原子回滚", async () => {
        for (const settings of [
          { quote: 1 }, { pricingVersion: "stale-price" },
          { mutateInput: (input: ImageInputDraft) => { Object.assign(input, { providerModel: "override" }); } },
          { mutateInput: (input: ImageInputDraft) => { Object.assign(input, { storagePath: "private-path" }); } },
          { mutateInput: (input: ImageInputDraft) => { input.references[0].sha256 = "0".repeat(64); } },
        ]) {
          const f = await fixture(settings);
          await assert.rejects(f.start(), "pricingVersion" in settings ? /^AgentError: quote_changed$/ : /^AgentError: repository_failure$/);
          assert.equal(await a.generationJob.count({ where: { user_id: f.actor.userId } }), 0);
          assert.equal(await a.creditTransaction.count({ where: { user_id: f.actor.userId } }), 0);
          assert.equal(await a.agentReservation.count({ where: { run_id: f.run.id } }), 0);
        }
        const foreign = await fixture({ character: true });
        for (const mode of ["asset", "character"] as const) {
          const f = await fixture({ mutateInput: input => {
            if (mode === "asset") input.references[0] = foreign.input.references[0];
            else Object.assign(input.references[1], { role: "character", character_version_id: foreign.input.references[1].character_version_id, image_index: 0 });
          } });
          await assert.rejects(f.start(), /^AgentError: repository_failure$/);
          assert.equal(await a.generationJob.count({ where: { user_id: f.actor.userId } }), 0);
        }
      });

      await t.test("跨账户job/run/approval/artifact拼接由读取校验和复合FK拒绝", async () => {
        const f = await fixture(), other = await fixture(), job = await f.start(), otherJob = await other.start();
        await assert.rejects(repo(b).get(other.actor, job.id), /image_job_not_found/);
        await assert.rejects(repo().claim(other.actor, job.id, "foreign-worker", 60000), /image_job_not_found/);
        await assert.rejects(a.agentImageJob.update({ where: { job_id: job.id }, data: { approval_id: other.approval.id } }));
        await assert.rejects(a.agentImageJob.update({ where: { job_id: job.id }, data: { run_id: other.run.id } }));
        await assert.rejects(a.agentImageJob.update({ where: { job_id: job.id }, data: { user_id: other.actor.userId } }));
        await assert.rejects(a.agentImageSlot.update({ where: { attempt_id: job.slots[0].attemptId }, data: { job_id: otherJob.id } }));
        const r = repo(), claim = (await r.claim(f.actor, job.id, "owned", 60000))!; await r.beginSubmission(claim.lease, 0);
        const artifacts = createPrismaImageArtifactStore(a, f.store), artifact = artifactFor(job);
        await assert.rejects(artifacts.writeOnce({ ...artifact, scope: { ...artifact.scope, userId: other.actor.userId } }), /image_job_not_found/);
        await artifacts.writeOnce(artifact);
        await assert.rejects(a.agentImageArtifact.update({ where: { id: artifact.artifactId }, data: { user_id: other.actor.userId } }));
        await assert.rejects(artifacts.find({ ...artifact.scope, inputDigest: "0".repeat(64) }), /image_artifact_scope_mismatch/);
        const alias = "same-user-key";
        await repo().createAtomic({ ...commandFor(job, alias), quote: job.quote });
        await repo().createAtomic({ ...commandFor(otherJob, alias), quote: otherJob.quote });
        assert.equal(await a.agentImageIdempotency.count({ where: { idempotency_key: alias } }), 2);
      });

      await t.test("持久input/prompt/order/model、loader摘要与当前本地报价变化拒绝发送", async () => {
        for (const field of ["prompt", "order", "model"] as const) {
          const f = await fixture(), job = await f.start(), input = structuredClone(job.input);
          if (field === "prompt") input.prompts[0] += "changed";
          if (field === "order") input.references.reverse();
          if (field === "model") input.providerModel = "different-model";
          await a.agentImageJob.update({ where: { job_id: job.id }, data: { input } });
          await assert.rejects(repo().get(f.actor, job.id), /image_input_changed/);
        }
        const f = await fixture(), job = await f.start(), loader = createPrismaImageReferenceLoader(a, f.store);
        const wrong = structuredClone(job.input.references); wrong.reverse();
        await assert.rejects(loader.load(scopeFor(job), wrong), /image_reference_manifest_changed/);
        const location = await a.uploadedAsset.findUniqueOrThrow({ where: { id: job.input.references[0].asset_id }, include: { image_content: true } });
        f.store.objects.set(location.image_content!.storage_url.slice(1), output);
        await assert.rejects(loader.load(scopeFor(job), job.input.references), /image_reference_content_changed/);
        const changedPrice = repo(a, { pricing: { quote: input => ({ pricingVersion: "image-local-v1", outputCredits: input.prompts.map(() => 3) }) } });
        const claim = (await changedPrice.claim(f.actor, job.id, "price-changed", 60000))!;
        await assert.rejects(changedPrice.beginSubmission(claim.lease, 0), /image_quote_changed/);
        assert.equal((await repo().get(f.actor, job.id)).slots[0].submissionIntent, undefined);
      });

      await t.test("对象写成但receipt发布失败：孤儿不能恢复；可信同内容发布后才恢复且不再次生成", async () => {
        const f = await fixture(), job = await f.start(), h = pipeline(f, job);
        await a.$executeRawUnsafe(`ALTER TABLE "AgentImageArtifact" ADD CONSTRAINT "test_publish_failure" CHECK (job_id <> '${job.id}')`);
        try {
          const failed = await h.processor.execute(f.actor, job.id, "publish-failed");
          assert.equal(failed.status, "attention"); assert.equal(h.posts(), 1);
          assert.equal(await a.agentImageArtifact.count({ where: { job_id: job.id } }), 0);
          assert.ok(f.store.objects.has(generatedImageKey(imageArtifactId(scopeFor(job)), "image/png")));
        } finally { await a.$executeRawUnsafe('ALTER TABLE "AgentImageArtifact" DROP CONSTRAINT "test_publish_failure"'); }
        assert.equal(await h.artifacts.find(scopeFor(job)), null);
        await h.processor.reconcile(f.actor, job.id, "orphan-not-success"); await h.processor.execute(f.actor, job.id, "no-repeat");
        assert.equal(h.posts(), 1); assert.equal(await a.outputImage.count({ where: { job_id: job.id } }), 0);
        await h.artifacts.writeOnce(artifactFor(job));
        assert.equal((await h.processor.reconcile(f.actor, job.id, "published-repair")).status, "completed");
        assert.equal(h.posts(), 1); assert.equal(await a.outputImage.count({ where: { job_id: job.id } }), 1);
      });

      await t.test("receipt已提交而observe失败：新client找回原产物并只创建一次OutputImage", async () => {
        const f = await fixture(), job = await f.start(), h = pipeline(f, job);
        await a.$executeRawUnsafe(`ALTER TABLE "OutputImage" ADD CONSTRAINT "test_observe_failure" CHECK (job_id <> '${job.id}')`);
        try {
          const failed = await h.processor.execute(f.actor, job.id, "observe-failed");
          assert.equal(failed.status, "attention"); assert.equal(h.posts(), 1);
          assert.equal(await a.agentImageArtifact.count({ where: { job_id: job.id } }), 1);
          assert.equal(await a.outputImage.count({ where: { job_id: job.id } }), 0);
          assert.equal(failed.reservation.reserved, 2); assert.equal(failed.refundedCredits, 0);
        } finally { await a.$executeRawUnsafe('ALTER TABLE "OutputImage" DROP CONSTRAINT "test_observe_failure"'); }
        const contradictionClaim = (await repo(b).claim(f.actor, job.id, "contradictory-observer", 60000))!;
        for (const observation of [
          { kind: "failed" as const, code: "contradictory-failure" },
          { kind: "not_submitted" as const, code: "contradictory-absence", noSubmissionEvidence: {
            source: "authoritative_lookup" as const, attemptId: job.slots[0].attemptId, reference: "wrong-absence-proof" } },
        ]) await assert.rejects(repo(b).observe(contradictionClaim.lease, 0, observation), /image_submission_evidence_conflict/);
        const protectedJob = await repo().get(f.actor, job.id);
        assert.equal(protectedJob.refundedCredits, 0); assert.equal(protectedJob.reservation.reserved, 2);
        assert.equal(await a.creditTransaction.count({ where: { related_job_id: job.id, type: "refund" } }), 0);
        await repo(b).release(contradictionClaim.lease);
        const restarted = pipeline(f, job, undefined, client());
        const restored = await restarted.processor.reconcile(f.actor, job.id, "observe-recovery");
        assert.equal(restored.status, "completed"); assert.equal(restarted.inputs.length, 0);
        await restarted.processor.reconcile(f.actor, job.id, "recovery-repeat");
        assert.equal(await a.outputImage.count({ where: { job_id: job.id } }), 1);
        assert.equal(await a.creditTransaction.count({ where: { related_job_id: job.id } }), 1);
      });

      await t.test("成功事务响应丢失，重复回调仍保留同一OutputImage和结算", async () => {
        const f = await fixture(), job = await f.start(), h = pipeline(f, job), original = h.repository.observe.bind(h.repository);
        let lost = false;
        h.repository.observe = async (...args) => {
          const result = await original(...args);
          if (args[2].kind === "succeeded" && !lost) { lost = true; throw new ImageJobError("image_simulated_response_lost"); }
          return result;
        };
        const result = await h.processor.execute(f.actor, job.id, "lost-response");
        assert.equal(result.status, "completed"); assert.equal(h.posts(), 1);
        await h.processor.reconcile(f.actor, job.id, "new-observer"); await h.processor.execute(f.actor, job.id, "new-executor");
        assert.equal(h.posts(), 1); assert.equal(await a.outputImage.count({ where: { job_id: job.id } }), 1); assert.equal(result.reservation.settled, 2);
      });

      await t.test("同attempt不可变内容冲突、读回损坏和存储失败都不生成伪作品", async () => {
        const f = await fixture(), job = await f.start(), r = repo(), claim = (await r.claim(f.actor, job.id, "artifact-worker", 60000))!;
        await r.beginSubmission(claim.lease, 0);
        const artifacts = createPrismaImageArtifactStore(a, f.store), artifact = artifactFor(job);
        const receipts = await Promise.all([artifacts.writeOnce(artifact), createPrismaImageArtifactStore(b, f.store).writeOnce(artifact)]);
        assert.deepEqual(receipts[0], receipts[1]);
        const different = await sharp({ create: { width: 7, height: 7, channels: 3, background: "red" } }).png().toBuffer();
        assert.notEqual(sha(different), sha(output));
        await assert.rejects(artifacts.writeOnce(artifactFor(job, 0, different)), /image_repository_failure/);
        await r.observe(claim.lease, 0, { kind: "unknown", code: "waiting" }); await r.release(claim.lease);
        f.store.corruptGenerated = true; const h = pipeline(f, job);
        assert.equal((await h.processor.reconcile(f.actor, job.id, "corrupt-object")).status, "attention");
        assert.equal(await a.outputImage.count({ where: { job_id: job.id } }), 0);
        f.store.corruptGenerated = false;
        assert.equal((await h.processor.reconcile(f.actor, job.id, "valid-object")).status, "completed"); assert.equal(h.posts(), 0);
        const g = await fixture(), second = await g.start(), broken = pipeline(g, second); g.store.failPut = true;
        assert.equal((await broken.processor.execute(g.actor, second.id, "store-failure")).status, "attention");
        assert.equal(await a.agentImageArtifact.count({ where: { job_id: second.id } }), 0);
        assert.equal(await a.outputImage.count({ where: { job_id: second.id } }), 0);
      });

      await t.test("usage按scope幂等存报告值；缺失留空，冲突拒绝且不变更积分", async () => {
        const f = await fixture(), job = await f.start(), recorder = createPrismaImageUsageRecorder(a), scope = scopeFor(job);
        assert.equal((await a.agentImageSlot.findUniqueOrThrow({ where: { attempt_id: scope.attemptId } })).usage, null);
        const report = { source: "provider_reported" as const, input_tokens: 7, output_tokens: null, total_tokens: null, cached_tokens: null };
        await recorder.record(scope, report); await createPrismaImageUsageRecorder(b).record(scope, report);
        await assert.rejects(recorder.record(scope, { ...report, input_tokens: 8 }), /image_usage_conflict/);
        await assert.rejects(recorder.record({ ...scope, userId: "other-user" }, report), /image_job_not_found/);
        assert.deepEqual((await a.agentImageSlot.findUniqueOrThrow({ where: { attempt_id: scope.attemptId } })).usage, report);
        assert.equal((await a.user.findUniqueOrThrow({ where: { id: f.actor.userId } })).credit_balance, 98);
      });

      await t.test("receipt发布与失败观察两种顺序：成功证据阻止退款，失败先提交则拒绝迟到发布", async () => {
        for (const order of ["receipt-first", "failure-first"] as const) {
          const f = await fixture(), job = await f.start(), r = repo(), claim = (await r.claim(f.actor, job.id, "racing-worker", 60000))!;
          await r.beginSubmission(claim.lease, 0);
          if (order === "receipt-first") {
            const artifacts = createPrismaImageArtifactStore(b, f.store); await artifacts.writeOnce(artifactFor(job));
            const conflicts = await Promise.allSettled([
              r.observe(claim.lease, 0, { kind: "failed", code: "late-failure" }),
              repo(b).observe(claim.lease, 0, { kind: "not_submitted", code: "late-absence", noSubmissionEvidence: {
                source: "local_preflight", attemptId: job.slots[0].attemptId, reference: "wrong-preflight" } }),
            ]);
            assert.ok(conflicts.every(result => result.status === "rejected" && result.reason instanceof ImageJobError && result.reason.code === "image_submission_evidence_conflict"));
            assert.equal((await r.get(f.actor, job.id)).reservation.reserved, 2);
            await r.observe(claim.lease, 0, { kind: "unknown", code: "resume-original" }); await r.release(claim.lease);
            const h = pipeline(f, job), recovered = await h.processor.reconcile(f.actor, job.id, "original-recovery");
            assert.equal(recovered.status, "completed"); assert.equal(recovered.reservation.settled, 2); assert.equal(recovered.refundedCredits, 0);
            assert.equal(await a.outputImage.count({ where: { job_id: job.id } }), 1); assert.equal(h.inputs.length, 0);
          } else {
            let ready!: () => void, resume!: () => void;
            const reached = new Promise<void>(resolve => { ready = resolve; }), paused = new Promise<void>(resolve => { resume = resolve; });
            const basePut = f.store.putIfAbsent.bind(f.store);
            const delayed: ImmutableImageStore = { read: f.store.read.bind(f.store), putIfAbsent: async (key, bytes) => {
              await basePut(key, bytes); ready(); await paused;
            } };
            const writing = createPrismaImageArtifactStore(b, delayed).writeOnce(artifactFor(job)); await reached;
            const failed = await r.observe(claim.lease, 0, { kind: "failed", code: "confirmed-failure" });
            resume(); await assert.rejects(writing, /image_artifact_attempt_invalid/);
            assert.equal(failed.status, "failed"); assert.equal(failed.refundedCredits, 2); assert.equal(failed.reservation.released, 2);
            await r.observe(claim.lease, 0, { kind: "failed", code: "duplicate" });
            assert.equal(await a.agentImageArtifact.count({ where: { job_id: job.id } }), 0);
            assert.equal(await a.outputImage.count({ where: { job_id: job.id } }), 0);
            assert.equal(await a.creditTransaction.count({ where: { related_job_id: job.id, type: "refund" } }), 1);
          }
        }
      });

      await t.test("数据库检查拒绝负报价/越界slot/超额退款；受控路径拒绝任意URL", async () => {
        const f = await fixture(), job = await f.start();
        for (const data of [{ quoted_credits: 0 }, { output_index: 4 }, { refunded_credits: 3 }])
          await assert.rejects(a.agentImageSlot.update({ where: { attempt_id: job.slots[0].attemptId }, data }));
        await assert.rejects(a.agentImageJob.update({ where: { job_id: job.id }, data: { refunded_credits: 3 } }));
        for (const location of ["https://foreign.invalid/picture.png", `/uploads/${f.actor.userId}/../other.png`,
          `/uploads/${f.actor.userId}/%2e%2e/other.png`, `/uploads/foreign-user/x.png`]) assert.throws(() => originalImageKey(f.actor.userId, location, {}));
        assert.throws(() => generatedImageLocation("https://foreign.invalid/picture.png", {}));
        const id = imageArtifactId(scopeFor(job));
        assert.equal(generatedImageLocation(generatedImageKey(id, "image/png"), { publicBase: "https://media.example.test" }),
          `https://media.example.test/generated/agent-images/${id}.png`);
      });
    } finally { await Promise.all(clients.map(c => c.$disconnect())); }
  }); } finally { globalThis.fetch = savedFetch; }
  console.log("image_postgres_stopped_and_cleaned");
});
