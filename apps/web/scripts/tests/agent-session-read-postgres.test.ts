import assert from "node:assert/strict";
import test from "node:test";
import { createHash, randomUUID } from "node:crypto";
import { lstat, mkdir, mkdtemp, readdir, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { PrismaClient } from "@prisma/client";
import { withIsolatedAgentPostgres } from "./helpers/isolated-agent-postgres";
import { PrismaAgentRepository } from "../../lib/agent/prisma-repository";
import type { ActorContext, JsonObject, Plan } from "../../lib/agent/contracts";
import { createImageBusinessPreparer, type ImageBusinessOptions } from "../../lib/jobs/image-business-preparer";
import { PrismaImageRepository, imageBusinessOutcome } from "../../lib/jobs/image-prisma-repository";
import { createPrismaImageArtifactStore } from "../../lib/jobs/image-prisma-artifacts";
import { createLocalImageStore } from "../../lib/jobs/image-local-store";
import { imageArtifactId } from "../../lib/jobs/image-provider-adapter";
import { generatedImageKey, type ImmutableImageStore } from "../../lib/jobs/image-storage-port";
import type { ImageJob, ImageInputDraft } from "../../lib/jobs/image-contracts";
import type { ImageArtifactScope } from "../../lib/jobs/image-provider-adapter-contracts";
import { createPrismaAgentReadRepository } from "../../lib/agent-session/read/repository";
import { createAgentReadService } from "../../lib/agent-session/read/service";
import { createAgentReadHandlers } from "../../lib/agent-session/read/http";
import { decodeCursor } from "../../lib/agent-session/read/pagination";
import { AgentReadError, type PageRequest } from "../../lib/agent-session/read/contracts";

const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const code = (value: string) => (error: unknown) => error instanceof AgentReadError && error.code === value;
const page = (limit: number, cursor: PageRequest["cursor"] = null): PageRequest => ({ limit, cursor });
class MemoryStore implements ImmutableImageStore {
  readonly objects = new Map<string, Buffer>();
  reads = 0; writes = 0;
  async putIfAbsent(key: string, bytes: Buffer, _mime: string) {
    this.writes++;
    const current = this.objects.get(key);
    if (current && !current.equals(bytes)) throw new Error("private_object_conflict");
    if (!current) this.objects.set(key, Buffer.from(bytes));
  }
  async read(key: string, maxBytes: number) {
    this.reads++;
    const value = this.objects.get(key);
    if (!value || value.length > maxBytes) throw new Error("private_object_unavailable");
    return Buffer.from(value);
  }
}

test("W3C 隔离 PostgreSQL 只读目录和真实图片作品", { timeout: 180000 }, async t => {
  await withIsolatedAgentPostgres(async url => {
    const clients: PrismaClient[] = [];
    const client = () => { const value = new PrismaClient({ datasourceUrl: url, log: [] }); clients.push(value); return value; };
    const a = client(), b = client();
    try {
      // helper 临时库应用所有既有 migration，不修改 schema 或生成客户端。
      for (const folder of (await readdir(path.resolve("prisma/migrations"))).filter(name => /^\d/.test(name)).sort()) {
        const sql = (await readFile(path.resolve("prisma/migrations", folder, "migration.sql"), "utf8")).replace(/^\s*--.*$/gm, "");
        for (const statement of sql.split(";").map(value => value.trim()).filter(Boolean)) await a.$executeRawUnsafe(statement);
      }
      const actor: ActorContext = { userId: randomUUID(), source: "session", permissions: ["image.generate"] };
      const other: ActorContext = { userId: randomUUID(), source: "session", permissions: ["image.generate"] };
      await a.user.create({ data: { id: actor.userId, credit_balance: 100 } });
      await b.user.create({ data: { id: other.userId, credit_balance: 100 } });
      const store = new MemoryStore();
      const image = await sharp({ create: { width: 4, height: 3, channels: 3, background: "white" } }).png().toBuffer();
      const secondImage = await sharp({ create: { width: 4, height: 3, channels: 3, background: "green" } }).png().toBuffer();
      const generated = await sharp({ create: { width: 5, height: 4, channels: 3, background: "blue" } }).png().toBuffer();
      const sharedTime = new Date("2026-01-02T03:04:05.000Z");
      const assetRows = [
        { id: "asset-z-bad", owner: actor, hash: "not-a-sha", bytes: image },
        { id: "asset-y-good", owner: actor, hash: sha(image), bytes: image },
        { id: "asset-x-good", owner: actor, hash: sha(secondImage), bytes: secondImage },
        { id: "asset-foreign", owner: other, hash: sha(image), bytes: image },
      ];
      for (const row of assetRows) {
        const location = `/uploads/${row.owner.userId}/${row.id}.png`;
        const content = await a.imageContent.create({ data: { user_id: row.owner.userId, sha256: row.hash,
          storage_url: location, mime: "image/png", size_bytes: row.bytes.length, width: 4, height: 3 } });
        await a.uploadedAsset.create({ data: { id: row.id, user_id: row.owner.userId, image_url: location,
          image_content_id: content.id, file_type: "image/png", width: 4, height: 3, created_at: sharedTime } });
        store.objects.set(location.slice(1), Buffer.from(row.bytes));
      }
      const crossContentLocation = `/uploads/${other.userId}/foreign-content.png`;
      const crossContent = await a.imageContent.create({ data: { user_id: other.userId, sha256: sha(secondImage),
        storage_url: crossContentLocation, mime: "image/png", size_bytes: secondImage.length, width: 4, height: 3 } });
      await a.uploadedAsset.create({ data: { id: "asset-cross-content", user_id: actor.userId,
        image_url: `/uploads/${actor.userId}/asset-cross-content.png`, image_content_id: crossContent.id,
        file_type: "image/png", width: 4, height: 3, created_at: sharedTime } });
      await a.agentThread.createMany({ data: ["thread-z", "thread-y", "thread-x"].map(id => ({ id,
        user_id: actor.userId, created_at: sharedTime })) });
      await b.agentThread.create({ data: { id: "thread-foreign", user_id: other.userId, created_at: sharedTime } });
      const observed: Array<{ model: string | undefined; operation: string; args: unknown }> = [];
      let dbWrites = 0;
      const traced = client().$extends({ query: { $allModels: { async $allOperations({ model, operation, args, query }) {
        if (/^(create|update|delete|upsert)/.test(operation)) dbWrites++;
        if (["UploadedAsset", "AgentThread", "AgentRun", "AgentImageSlot"].includes(model ?? "") &&
          ["findMany", "findFirst"].includes(operation)) observed.push({ model, operation, args: structuredClone(args) });
        return query(args);
      } } } }) as unknown as PrismaClient;
      const repository = createPrismaAgentReadRepository(traced), service = createAgentReadService({ repository, store });
      const handlers = createAgentReadHandlers({ authenticate: async () => ({ id: actor.userId }), service });
      const otherHandlers = createAgentReadHandlers({ authenticate: async () => ({ id: other.userId }), service });
      const keyset = async <T extends { id: string }>(kind: "assets" | "threads" | "runs" | "artifacts", fetch: (value: PageRequest) => Promise<{ items: T[]; nextCursor: string | null }>) => {
        const seen: T[] = []; let cursor: string | null = null;
        do {
          const result = await fetch(page(1, cursor ? decodeCursor(cursor, kind) : null));
          seen.push(...result.items); cursor = result.nextCursor;
        } while (cursor);
        return seen;
      };

      await t.test("素材/线程相同时间戳 keyset；坏候选空页推进且 owner/take 在 DB", async () => {
        const empty = await service.listAssets(actor, page(1));
        assert.deepEqual(empty.items, []); assert.ok(empty.nextCursor);
        const good = await service.listAssets(actor, page(1, decodeCursor(empty.nextCursor!, "assets")));
        assert.deepEqual(good.items.map(item => item.id), ["asset-y-good"]);
        assert.equal(good.items[0].contentPath, "/api/agent/assets/asset-y-good/content");
        assert.equal(good.items[0].mime, "image/png");
        assert.deepEqual((await keyset("assets", value => service.listAssets(actor, value))).map(item => item.id),
          ["asset-y-good", "asset-x-good"]);
        assert.deepEqual((await keyset("threads", value => service.listThreads(actor, value))).map(item => item.id),
          ["thread-z", "thread-y", "thread-x"]);
        assert.deepEqual((await service.listAssets(other, page(10))).items.map(item => item.id), ["asset-foreign"]);
        assert.equal(store.reads, 0);
        await assert.rejects(service.assetContent(actor, "asset-cross-content"), code("not_found"));
        const crossResponse = await handlers.assetContent(new Request("https://example.test/api/agent/assets/asset-cross-content/content"),
          { params: { id: "asset-cross-content" } });
        assert.equal(crossResponse.status, 404); assert.equal(store.reads, 0);
        for (const entry of observed.filter(row => row.operation === "findMany" && ["UploadedAsset", "AgentThread"].includes(row.model ?? ""))) {
          const args = entry.args as { where: { user_id?: string; image_content?: unknown }; take?: number; orderBy?: unknown };
          assert.ok([actor.userId, other.userId].includes(args.where.user_id!));
          assert.ok(args.take !== undefined && args.take <= 11);
          assert.deepEqual(args.orderBy, [{ created_at: "desc" }, { id: "desc" }]);
          if (entry.model === "UploadedAsset") assert.deepEqual((args.where.image_content as { is: { user_id: string } }).is.user_id,
            args.where.user_id);
        }
      });

      const pricing: ImageBusinessOptions = { pricing: { quote: input => ({ pricingVersion: "read-pg-price-1",
        outputCredits: input.prompts.map(() => 2) }) } };
      const core = new PrismaAgentRepository(a, { preparers: { "image.generate": createImageBusinessPreparer(pricing) } });
      const images = new PrismaImageRepository(a, pricing);
      const artifacts = createPrismaImageArtifactStore(a, store);
      async function imageRun(key: string) {
        const input: ImageInputDraft = { imageModel: "image_25", aspectRatio: "1_1", platformStyle: "brand_site",
          prompts: ["private first prompt", "private second prompt"], references: [{ asset_id: "asset-y-good", role: "scene",
            label: "verified scene", sha256: sha(image) }] };
        const plan: Plan = { revision: 1, pricingVersion: "read-pg-price-1", actions: [{ actionKey: "image-step",
          toolName: "image.generate", input: input as unknown as JsonObject, quote: { image_credit: 4 }, requiresApproval: true }] };
        const run = await core.createRun(actor, { threadId: "thread-z", clientRequestId: key, plan,
          limits: { maxModelCalls: 4, maxToolCalls: 1, budget: { image_credit: 4 } } });
        await core.grantApproval(actor, { runId: run.id, planDigest: run.planDigest, pricingVersion: plan.pricingVersion,
          allowedTools: ["image.generate"], expiresAt: Date.now() + 600000,
          limits: { maxToolCalls: 1, budget: { image_credit: 4 } } });
        const token = (await core.claimLease(actor, run.id, `core-${key}`, 600000))!;
        const turn = await core.beginModelTurn(token);
        await core.saveModelTurn(token, turn.id, { assistantText: "private model result", toolCalls: [{ toolCallId: "call-1",
          actionKey: "image-step", toolName: "image.generate", input: plan.actions[0].input }] });
        const decision = await core.beginSubmission(token, "image-step", { image_credit: 4 }, plan.pricingVersion);
        assert.ok(decision.step.jobId);
        const job = await images.get(actor, decision.step.jobId!);
        return { run, plan, token, job };
      }
      function scope(runId: string, job: ImageJob, index: number): ImageArtifactScope {
        return { userId: actor.userId, runId, stepKey: job.stepKey, jobId: job.id,
          attemptId: job.slots[index].attemptId, outputIndex: index, inputDigest: job.inputDigest,
          imageModel: job.input.imageModel, providerModel: job.input.providerModel };
      }
      const main = await imageRun("read-main");
      const claim = (await images.claim(actor, main.job.id, "image-read-worker", 60000))!;
      await images.beginSubmission(claim.lease, 0);
      const firstScope = scope(main.run.id, claim.job, 0), firstId = imageArtifactId(firstScope);
      await artifacts.writeOnce({ scope: firstScope, artifactId: firstId, bytes: generated,
        sha256: sha(generated), mime: "image/png", sizeBytes: generated.length });
      const running = await images.observe(claim.lease, 0, { kind: "succeeded", output: { artifactId: firstId, sha256: sha(generated) } });
      assert.equal(running.status, "running");

      await t.test("run 按 id 升序且无时间；成功 slot 在 running/attention/partial 中可见", async () => {
        const secondRun = await core.createRun(actor, { threadId: "thread-z", clientRequestId: "read-second",
          plan: main.plan, limits: { maxModelCalls: 4, maxToolCalls: 1, budget: { image_credit: 4 } } });
        const all = await keyset("runs", value => service.listRuns(actor, "thread-z", value));
        assert.deepEqual(all.map(item => item.id), [main.run.id, secondRun.id].sort());
        assert.ok(all.every(item => Object.keys(item).sort().join(",") === "id,revision,status"));
        await assert.rejects(service.listRuns(other, "thread-z", page(2)), code("not_found"));
        assert.deepEqual((await service.listRuns(other, "thread-foreign", page(2))).items, []);
        const runQueries = observed.filter(entry => entry.model === "AgentRun" && entry.operation === "findMany" &&
          (entry.args as { where: { thread_id: string } }).where.thread_id === "thread-z");
        assert.ok(runQueries.length >= 2);
        for (const entry of runQueries) {
          const args = entry.args as { where: { user_id: string; thread_id: string; id?: unknown }; take: number; orderBy: unknown };
          assert.equal(args.where.user_id, actor.userId); assert.equal(args.where.thread_id, "thread-z");
          assert.equal(args.take, 2); assert.deepEqual(args.orderBy, { id: "asc" });
        }
        async function visible(expectedStatus: string) {
          assert.equal((await images.get(actor, main.job.id)).status, expectedStatus);
          const reads = store.reads;
          const list = await service.listArtifacts(actor, main.run.id, page(1));
          assert.equal(store.reads, reads);
          assert.deepEqual(list.items.map(item => item.id), [firstId]);
          assert.equal(list.items[0].planDigest, main.run.planDigest);
          assert.equal(list.items[0].stepNumber, 1); assert.equal(list.items[0].position, 1);
          assert.equal(list.items[0].visualReview, "not_performed");
          assert.equal(list.items[0].contentPath, `/api/agent/artifacts/${firstId}/content`);
        }
        await visible("running");
        await images.beginSubmission(claim.lease, 1);
        const attention = await images.observe(claim.lease, 1, { kind: "unknown", code: "provider_result_unknown" });
        assert.equal(attention.slots[1].status, "unknown");
        await visible("attention");
        const partial = await images.observe(claim.lease, 1, { kind: "failed", code: "confirmed_failure" });
        assert.equal(partial.status, "partial"); await visible("partial");
        await core.recordOutcome(main.token, "image-step", (await core.load(actor, main.run.id)).steps[0].attemptId, imageBusinessOutcome(partial));
        await core.releaseLease(main.token);
        const current = (await core.load(actor, main.run.id)).run;
        await core.replacePlan(actor, main.run.id, current.revision, { ...main.plan, revision: 2, pricingVersion: "read-pg-price-2" });
        const historical = (await service.listArtifacts(actor, main.run.id, page(10))).items[0];
        assert.equal(historical.planDigest, main.run.planDigest);
        assert.notEqual(historical.planDigest, (await core.load(actor, main.run.id)).run.planDigest);
        for (const entry of observed.filter(row => row.model === "AgentImageSlot" && row.operation === "findMany")) {
          const args = entry.args as { where: { user_id: string; run_id: string; status: string; output_id: unknown;
            job: { is: { user_id: string; run_id: string } } }; take: number; orderBy: unknown };
          assert.equal(args.where.user_id, actor.userId); assert.equal(args.where.run_id, main.run.id);
          assert.equal(args.where.job.is.user_id, actor.userId); assert.equal(args.where.job.is.run_id, main.run.id);
          assert.equal(args.where.status, "succeeded"); assert.ok(args.where.output_id);
          assert.ok(args.take >= 2 && args.take <= 11); assert.deepEqual(args.orderBy, { output_id: "asc" });
        }
      });

      await t.test("两件正式发布作品按 OutputImage id 的 limit=1 keyset 无重漏", async () => {
        const two = await imageRun("two-published-artifacts");
        const claimed = (await images.claim(actor, two.job.id, "two-output-worker", 60000))!;
        const publishedIds: string[] = [];
        for (let index = 0; index < 2; index++) {
          await images.beginSubmission(claimed.lease, index);
          const bound = scope(two.run.id, claimed.job, index), id = imageArtifactId(bound);
          await artifacts.writeOnce({ scope: bound, artifactId: id, bytes: generated,
            sha256: sha(generated), mime: "image/png", sizeBytes: generated.length });
          await images.observe(claimed.lease, index, { kind: "succeeded", output: { artifactId: id, sha256: sha(generated) } });
          publishedIds.push(id);
        }
        assert.equal((await images.get(actor, two.job.id)).status, "completed");
        const queryStart = observed.length, storeReads = store.reads;
        const traversed = await keyset("artifacts", value => service.listArtifacts(actor, two.run.id, value));
        assert.deepEqual(traversed.map(item => item.id), [...publishedIds].sort());
        assert.deepEqual(traversed.map(item => item.position).sort(), [1, 2]);
        assert.equal(new Set(traversed.map(item => item.id)).size, 2);
        assert.equal(store.reads, storeReads);
        const queries = observed.slice(queryStart).filter(entry => entry.model === "AgentImageSlot" && entry.operation === "findMany");
        assert.equal(queries.length, 2);
        const [first, second] = queries.map(entry => entry.args as { where: { user_id: string; run_id: string;
          output_id: { not?: null; gt?: string } }; take: number; orderBy: unknown });
        for (const query of [first, second]) {
          assert.equal(query.where.user_id, actor.userId); assert.equal(query.where.run_id, two.run.id);
          assert.equal(query.take, 2); assert.deepEqual(query.orderBy, { output_id: "asc" });
        }
        assert.equal(second.where.output_id.gt, [...publishedIds].sort()[0]);
      });

      await t.test("receipt-only、旧输出、跨账户及损坏绑定失败关闭", async () => {
        const receiptOnly = await imageRun("receipt-only"), pending = (await images.claim(actor, receiptOnly.job.id, "receipt-worker", 60000))!;
        await images.beginSubmission(pending.lease, 0);
        const pendingScope = scope(receiptOnly.run.id, pending.job, 0), pendingId = imageArtifactId(pendingScope);
        await artifacts.writeOnce({ scope: pendingScope, artifactId: pendingId, bytes: generated,
          sha256: sha(generated), mime: "image/png", sizeBytes: generated.length });
        assert.deepEqual((await service.listArtifacts(actor, receiptOnly.run.id, page(10))).items, []);
        await assert.rejects(service.artifactContent(actor, pendingId), code("not_found"));
        const legacyJob = await a.generationJob.create({ data: { user_id: actor.userId, uploaded_asset_id: "asset-y-good",
          platform_style: "brand_site", aspect_ratio: "ratio_1_1", scene_kind: "custom" } });
        const legacy = await a.outputImage.create({ data: { job_id: legacyJob.id, image_url: "/generated/legacy.png" } });
        await assert.rejects(service.artifactContent(actor, legacy.id), code("not_found"));
        await assert.rejects(service.artifactContent(other, firstId), code("not_found"));
        await assert.rejects(service.assetContent(other, "asset-y-good"), code("not_found"));
        await assert.rejects(service.listArtifacts(other, main.run.id, page(10)), code("not_found"));
        const initialReads = store.reads;
        for (const [field, change] of [
          ["scope", { ...firstScope, runId: randomUUID() }], ["sha256", sha(Buffer.from("wrong"))],
          ["storage_key", generatedImageKey(firstId, "image/jpeg")],
        ] as const) {
          const old = await a.agentImageArtifact.findUniqueOrThrow({ where: { id: firstId } });
          await a.agentImageArtifact.update({ where: { id: firstId }, data: { [field]: change } });
          const beforeDamagedRead = store.reads;
          if (field === "sha256") assert.deepEqual((await service.listArtifacts(actor, main.run.id, page(10))).items.map(item => item.id), [firstId]);
          else await assert.rejects(service.listArtifacts(actor, main.run.id, page(10)), code("content_unavailable"));
          await assert.rejects(service.artifactContent(actor, firstId), code("content_unavailable"));
          assert.equal(store.reads, beforeDamagedRead + (field === "sha256" ? 1 : 0));
          await a.agentImageArtifact.update({ where: { id: firstId }, data: { [field]: old[field] } });
        }
        const extra = await a.outputImage.create({ data: { job_id: main.job.id, image_url: "/generated/extra.png" } });
        await a.agentImageSlot.update({ where: { attempt_id: firstScope.attemptId }, data: { output_id: extra.id } });
        await assert.rejects(service.listArtifacts(actor, main.run.id, page(10)), code("content_unavailable"));
        await assert.rejects(service.artifactContent(actor, extra.id), code("content_unavailable"));
        await a.agentImageSlot.update({ where: { attempt_id: firstScope.attemptId }, data: { output_id: firstId } });
        assert.equal(store.reads, initialReads + 1);
      });

      await t.test("两个内容 GET 原字节、坏字节与下载不标记；读取零 DB/对象写", async () => {
        const assetPath = { params: { id: "asset-y-good" } }, artifactPath = { params: { id: firstId } };
        const before = await Promise.all([
          a.agentRun.findUniqueOrThrow({ where: { id: main.run.id } }),
          a.agentApproval.findMany({ where: { run_id: main.run.id } }),
          a.agentImageSlot.findMany({ where: { run_id: main.run.id } }),
          a.agentReservation.findMany({ where: { run_id: main.run.id } }),
          a.creditTransaction.findMany({ where: { related_job_id: main.job.id } }),
          a.outputImage.findUniqueOrThrow({ where: { id: firstId } }),
          a.agentImageArtifact.findUniqueOrThrow({ where: { id: firstId } }),
        ]);
        const writes = { db: dbWrites, store: store.writes, objects: store.objects.size };
        const assetResponse = await handlers.assetContent(new Request("https://example.test/api/agent/assets/asset-y-good/content"), assetPath);
        assert.equal(assetResponse.status, 200); assert.equal(assetResponse.headers.get("cache-control"), "private, no-store");
        assert.equal(assetResponse.headers.get("x-content-type-options"), "nosniff");
        assert.match(assetResponse.headers.get("content-disposition")!, /^inline;/);
        assert.deepEqual(Buffer.from(await assetResponse.arrayBuffer()), image);
        const artifactResponse = await handlers.artifactContent(new Request(`https://example.test/api/agent/artifacts/${firstId}/content?download=1`), artifactPath);
        assert.equal(artifactResponse.status, 200); assert.match(artifactResponse.headers.get("content-disposition")!, /^attachment;/);
        assert.deepEqual(Buffer.from(await artifactResponse.arrayBuffer()), generated);
        const readsBeforeForeign = store.reads;
        assert.equal((await otherHandlers.artifactContent(new Request(`https://example.test/api/agent/artifacts/${firstId}/content`), artifactPath)).status, 404);
        assert.equal(store.reads, readsBeforeForeign);
        const assetKey = `uploads/${actor.userId}/asset-y-good.png`;
        store.objects.set(assetKey, Buffer.alloc(image.length, 0));
        const brokenAsset = await handlers.assetContent(new Request("https://example.test/api/agent/assets/asset-y-good/content"), assetPath);
        assert.equal(brokenAsset.status, 502); assert.equal((await brokenAsset.json()).error, "content_unavailable");
        store.objects.set(assetKey, Buffer.from(image));
        const readsBeforeCorrupt = store.reads, key = generatedImageKey(firstId, "image/png");
        store.objects.set(key, Buffer.from("broken-image"));
        const broken = await handlers.artifactContent(new Request(`https://example.test/api/agent/artifacts/${firstId}/content`), artifactPath);
        assert.equal(broken.status, 502); assert.equal((await broken.json()).error, "content_unavailable");
        store.objects.set(key, Buffer.from(generated));
        assert.equal(store.reads, readsBeforeCorrupt + 1);
        const after = await Promise.all([
          a.agentRun.findUniqueOrThrow({ where: { id: main.run.id } }),
          a.agentApproval.findMany({ where: { run_id: main.run.id } }),
          a.agentImageSlot.findMany({ where: { run_id: main.run.id } }),
          a.agentReservation.findMany({ where: { run_id: main.run.id } }),
          a.creditTransaction.findMany({ where: { related_job_id: main.job.id } }),
          a.outputImage.findUniqueOrThrow({ where: { id: firstId } }),
          a.agentImageArtifact.findUniqueOrThrow({ where: { id: firstId } }),
        ]);
        assert.deepEqual(after, before);
        assert.deepEqual({ db: dbWrites, store: store.writes, objects: store.objects.size }, writes);
        assert.equal(after[5].is_downloaded, false); assert.equal(after[5].downloaded_at, null);
        assert.equal(dbWrites, 0);
        const assetQuery = observed.find(entry => entry.model === "UploadedAsset" && entry.operation === "findFirst");
        assert.ok(assetQuery); assert.equal((assetQuery.args as { where: { user_id: string } }).where.user_id, actor.userId);
        const artifactQuery = observed.find(entry => entry.model === "AgentImageSlot" && entry.operation === "findFirst");
        assert.ok(artifactQuery); assert.equal((artifactQuery.args as { where: { user_id: string } }).where.user_id, actor.userId);
      });

      await t.test("真实临时 local store、PG receipt/OutputImage 与六个 GET 贯穿且重复读取无写入", async () => {
        const scratchParent = path.resolve("../../.codex-tmp/commerce-agent/core");
        const localRoot = await mkdtemp(path.join(scratchParent, "w3c-local-store-"));
        try {
          const originalDirectory = path.join(localRoot, "uploads", actor.userId);
          await mkdir(originalDirectory, { recursive: true });
          // 仅测试准备阶段落原始素材；读取 API 没有上传能力。
          await writeFile(path.join(originalDirectory, "asset-y-good.png"), image, { flag: "wx" });
          const local = await createLocalImageStore({ root: localRoot });
          let localReads = 0, localWrites = 0;
          const watchedStore: ImmutableImageStore = {
            read: async (key, maxBytes) => { localReads++; return local.read(key, maxBytes); },
            putIfAbsent: async (key, bytes, mime) => { localWrites++; return local.putIfAbsent(key, bytes, mime); },
          };
          const localRun = await imageRun("real-local-store");
          const localClaim = (await images.claim(actor, localRun.job.id, "local-read-worker", 60000))!;
          await images.beginSubmission(localClaim.lease, 0);
          const localScope = scope(localRun.run.id, localClaim.job, 0), localId = imageArtifactId(localScope);
          const localArtifacts = createPrismaImageArtifactStore(a, watchedStore);
          await localArtifacts.writeOnce({ scope: localScope, artifactId: localId, bytes: generated,
            sha256: sha(generated), mime: "image/png", sizeBytes: generated.length });
          await images.observe(localClaim.lease, 0, { kind: "succeeded", output: { artifactId: localId, sha256: sha(generated) } });
          assert.equal(localWrites, 1);
          const storedReceipt = await a.agentImageArtifact.findUniqueOrThrow({ where: { id: localId } });
          const storedOutput = await a.outputImage.findUniqueOrThrow({ where: { id: localId } });
          assert.equal(storedReceipt.storage_key, generatedImageKey(localId, "image/png"));
          assert.equal(storedOutput.job_id, localRun.job.id);
          assert.deepEqual(await readFile(path.join(localRoot, ...storedReceipt.storage_key.split("/"))), generated);

          async function files() {
            const result: Array<{ name: string; size: bigint; modified: bigint; hash: string }> = [];
            async function visit(directory: string): Promise<void> {
              for (const entry of (await readdir(directory, { withFileTypes: true })).sort((left, right) => left.name.localeCompare(right.name))) {
                const target = path.join(directory, entry.name);
                assert.equal(entry.isSymbolicLink(), false);
                if (entry.isDirectory()) await visit(target);
                else {
                  const info = await stat(target, { bigint: true });
                  result.push({ name: path.relative(localRoot, target), size: info.size, modified: info.mtimeNs, hash: sha(await readFile(target)) });
                }
              }
            }
            await visit(localRoot); return result;
          }
          const state = () => Promise.all([
            a.agentRun.findUniqueOrThrow({ where: { id: localRun.run.id } }),
            a.agentApproval.findMany({ where: { run_id: localRun.run.id }, orderBy: { id: "asc" } }),
            a.agentStep.findMany({ where: { run_id: localRun.run.id }, orderBy: { attempt_id: "asc" } }),
            a.agentImageJob.findUniqueOrThrow({ where: { job_id: localRun.job.id } }),
            a.agentImageSlot.findMany({ where: { run_id: localRun.run.id }, orderBy: { attempt_id: "asc" } }),
            a.agentReservation.findMany({ where: { run_id: localRun.run.id }, orderBy: [{ attempt_id: "asc" }, { unit: "asc" }] }),
            a.creditTransaction.findMany({ where: { related_job_id: localRun.job.id }, orderBy: { id: "asc" } }),
            a.outputImage.findUniqueOrThrow({ where: { id: localId } }),
            a.agentImageArtifact.findUniqueOrThrow({ where: { id: localId } }),
            a.generationJob.findUniqueOrThrow({ where: { id: localRun.job.id } }),
            a.agentModelTurn.findMany({ where: { run_id: localRun.run.id }, orderBy: { id: "asc" } }),
          ]);
          const before = { db: await state(), files: await files(), dbWrites, localWrites };
          assert.equal(before.files.length, 2);
          const realService = createAgentReadService({ repository, store: watchedStore });
          const realHandlers = createAgentReadHandlers({ authenticate: async () => ({ id: actor.userId }), service: realService });
          const foreignHandlers = createAgentReadHandlers({ authenticate: async () => ({ id: other.userId }), service: realService });
          for (let repeat = 0; repeat < 2; repeat++) {
            const get = (relative: string) => new Request(`https://example.test/api/agent/${relative}`);
            const readsBeforeLists = localReads;
            const lists = await Promise.all([
              realHandlers.listAssets(get("assets")), realHandlers.listThreads(get("threads")),
              realHandlers.listRuns(get("threads/thread-z/runs"), { params: { id: "thread-z" } }),
              realHandlers.listArtifacts(get(`runs/${localRun.run.id}/artifacts`), { params: { id: localRun.run.id } }),
            ]);
            const bodies: Array<{ items: Array<{ id: string }>; nextCursor: string | null }> = [];
            for (const response of lists) {
              assert.equal(response.status, 200); assert.equal(response.headers.get("cache-control"), "private, no-store");
              const body = await response.json();
              assert.deepEqual(Object.keys(body).sort(), ["items", "nextCursor"]);
              assert.equal(/private first prompt|private model result|storage_key|sha256|providerModel|attempt_id/.test(JSON.stringify(body)), false);
              bodies.push(body);
            }
            assert.ok(bodies[0].items.some(item => item.id === "asset-y-good"));
            assert.ok(bodies[1].items.some(item => item.id === "thread-z"));
            assert.ok(bodies[2].items.some(item => item.id === localRun.run.id));
            assert.deepEqual(bodies[3].items.map(item => item.id), [localId]);
            assert.equal(localReads, readsBeforeLists);
            for (const [kind, id, expected] of [["asset", "asset-y-good", image], ["artifact", localId, generated]] as const) {
              const method = kind === "asset" ? "assetContent" : "artifactContent";
              const route = { params: { id } }, suffix = repeat ? "?download=1" : "";
              const relative = `${kind}s/${id}/content${suffix}`;
              const response = await realHandlers[method](get(relative), route);
              assert.equal(response.status, 200); assert.equal(response.headers.get("content-type"), "image/png");
              assert.equal(response.headers.get("cache-control"), "private, no-store");
              assert.equal(response.headers.get("x-content-type-options"), "nosniff");
              assert.equal(response.headers.get("content-disposition"), `${repeat ? "attachment" : "inline"}; filename="${kind}-${id}.png"`);
              assert.deepEqual(Buffer.from(await response.arrayBuffer()), expected);
              const readsBeforeForeign = localReads;
              const denied = await foreignHandlers[method](get(relative), route);
              assert.equal(denied.status, 404); assert.deepEqual(await denied.json(), { error: "not_found" });
              assert.equal(localReads, readsBeforeForeign);
            }
          }
          assert.deepEqual({ db: await state(), files: await files(), dbWrites, localWrites }, before);
          assert.equal(dbWrites, 0);
          assert.equal((await a.outputImage.findUniqueOrThrow({ where: { id: localId } })).is_downloaded, false);
          assert.equal((await a.outputImage.findUniqueOrThrow({ where: { id: localId } })).downloaded_at, null);
        } finally {
          // 删除前验证绝对路径和目录身份，仅清理本测试创建的独占目录。
          const resolved = path.resolve(localRoot), info = await lstat(resolved);
          assert.equal(path.dirname(resolved), scratchParent);
          assert.ok(path.basename(resolved).startsWith("w3c-local-store-"));
          assert.equal(info.isSymbolicLink(), false); assert.equal(info.isDirectory(), true);
          assert.equal(await realpath(resolved), resolved);
          await rm(resolved, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
          await assert.rejects(lstat(resolved), (error: unknown) => (error as NodeJS.ErrnoException).code === "ENOENT");
        }
      });
    } finally { await Promise.all(clients.map(value => value.$disconnect())); }
  });
});
