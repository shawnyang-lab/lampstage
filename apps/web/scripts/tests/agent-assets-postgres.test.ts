// 仅在统筹明确释放隔离PG/generated-client时段之后运行；纯测试命令不得包含本文件。
import assert from "node:assert/strict";
import test from "node:test";
import { createHash, randomUUID } from "node:crypto";
import { lstat, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { PrismaClient } from "@prisma/client";
import { withIsolatedAgentPostgres } from "./helpers/isolated-agent-postgres";
import type { ActorContext } from "../../lib/agent/contracts";
import type { AgentUploadStore } from "../../lib/agent-assets/contracts";
import { AgentAssetUploadError } from "../../lib/agent-assets/errors";
import { withUploadDeadline } from "../../lib/agent-assets/control";
import { createAgentAssetUploadService } from "../../lib/agent-assets/service";
import { createAgentAssetUploadHandler } from "../../lib/agent-assets/http";
import { createLocalAgentUploadStore } from "../../lib/agent-assets/local-store";
import { createPrismaAgentReadRepository } from "../../lib/agent-session/read/repository";
import { createAgentReadService } from "../../lib/agent-session/read/service";
import { createPrismaSessionAssetResolver } from "../../lib/agent-session/assets";
import { createSessionCompiler } from "../../lib/agent-session/compiler";

const hash = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const failure = (expected: string) => (error: unknown) => error instanceof AgentAssetUploadError && error.code === expected;

test("W5C 真实隔离PG注册/并发/历史复用/停止与冻结read/compiler贯通", { timeout: 180_000 }, async t => {
  await withIsolatedAgentPostgres(async url => {
    const clients: PrismaClient[] = [];
    const client = () => { const db = new PrismaClient({ datasourceUrl: url, log: [] }); clients.push(db); return db; };
    const a = client(), b = client(), observer = client();
    const parent = await realpath(os.tmpdir()), root = await mkdtemp(path.join(parent, "lamp-agent-assets-pg-"));
    const identity = await lstat(root, { bigint: true }), inFlight = new Set<Promise<unknown>>(), releases = new Set<() => void>();
    const track = <T>(promise: Promise<T>): Promise<T> => {
      inFlight.add(promise); void promise.then(() => inFlight.delete(promise), () => inFlight.delete(promise)); return promise;
    };
    function gate() {
      let release!: () => void;
      const wait = new Promise<void>(resolve => { release = resolve; });
      let timedOut = false;
      const timer = setTimeout(() => { timedOut = true; release(); }, 10_000), done = () => { clearTimeout(timer); release(); };
      releases.add(done); return { wait, release: done, get timedOut() { return timedOut; } };
    }
    try {
      for (const folder of (await readdir(path.resolve("prisma/migrations"))).filter(name => /^\d/.test(name)).sort()) {
        const sql = (await readFile(path.resolve("prisma/migrations", folder, "migration.sql"), "utf8")).replace(/^\s*--.*$/gm, "");
        for (const statement of sql.split(";").map(value => value.trim()).filter(Boolean)) await a.$executeRawUnsafe(statement);
      }
      const bytes = await sharp({ create: { width: 4, height: 3, channels: 3, background: "#224466" } }).png().toBuffer();
      const otherBytes = await sharp({ create: { width: 4, height: 3, channels: 3, background: "#992244" } }).png().toBuffer();
      const base = createLocalAgentUploadStore({ root }), storage = {};
      const owner = async () => {
        const actor: ActorContext = { userId: randomUUID(), source: "session", permissions: ["agent.assets.upload", "image.generate"] };
        await a.user.create({ data: { id: actor.userId, credit_balance: 100 } }); return actor;
      };
      const service = (db: PrismaClient = a, store: AgentUploadStore = base) => createAgentAssetUploadService({ client: db, store, storage });
      const upload = (actor: ActorContext, db = a, store: AgentUploadStore = base, value = bytes, signal?: AbortSignal) =>
        track(withUploadDeadline(control => service(db, store).upload(actor, { bytes: value, mime: "image/png" }, control), { signal }));
      const counts = async (actor: ActorContext) => ({ contents: await a.imageContent.count({ where: { user_id: actor.userId } }),
        assets: await a.uploadedAsset.count({ where: { user_id: actor.userId } }) });
      function beforeTransaction(db: PrismaClient, before: () => Promise<void>): PrismaClient {
        return new Proxy(db, { get(target, property) {
          const value = Reflect.get(target, property, target);
          if (property !== "$transaction") return value;
          return async (...args: unknown[]) => { await before(); return Reflect.apply(value, target, args); };
        } });
      }
      async function historical(actor: ActorContext, name: string, value = bytes, width = 4) {
        const location = `/uploads/${actor.userId}/${name}.png`, directory = path.join(root, "uploads", actor.userId);
        await mkdir(directory, { recursive: true }); await writeFile(path.join(directory, `${name}.png`), value);
        return a.imageContent.create({ data: { user_id: actor.userId, sha256: hash(bytes), storage_url: location,
          mime: "image/png", size_bytes: bytes.length, width, height: 3 } });
      }

      await t.test("双client同owner同bytes并发唯一content与有效asset；内容重放恢复原ID", async () => {
        const actor = await owner();
        const results = await Promise.all(Array.from({ length: 8 }, (_, index) => upload(actor, index % 2 ? a : b)));
        assert.equal(new Set(results.map(result => result.asset.id)).size, 1);
        assert.equal(results.filter(result => !result.reused).length, 1);
        assert.deepEqual(await counts(actor), { contents: 1, assets: 1 });
        assert.equal((await upload(actor, b)).asset.id, results[0].asset.id);
        const changed = await upload(actor, a, base, otherBytes);
        assert.notEqual(changed.asset.id, results[0].asset.id);
        assert.deepEqual(await counts(actor), { contents: 2, assets: 2 });
      });

      await t.test("不同owner独立身份和位置，冻结read跨账户404且零对象读取", async () => {
        const actor = await owner(), foreign = await owner(), first = await upload(actor), second = await upload(foreign, b);
        assert.notEqual(first.asset.id, second.asset.id);
        const rows = await a.imageContent.findMany({ where: { user_id: { in: [actor.userId, foreign.userId] } } });
        assert.equal(rows.length, 2); assert.equal(new Set(rows.map(row => row.storage_url)).size, 2);
        let reads = 0;
        const reader = createAgentReadService({ repository: createPrismaAgentReadRepository(a, storage), store: {
          async read(key, maxBytes) { reads++; return (await withUploadDeadline(control => base.read(key, maxBytes, control))).bytes; },
        } });
        const page = await reader.listAssets(actor, { limit: 10, cursor: null });
        assert.deepEqual(page.items.map(item => item.id), [first.asset.id]); assert.equal(reads, 0);
        await assert.rejects(reader.assetContent(foreign, first.asset.id), (error: unknown) =>
          !!error && typeof error === "object" && "code" in error && error.code === "not_found");
        assert.equal(reads, 0);
        const content = await reader.assetContent(actor, first.asset.id);
        assert.deepEqual(content.bytes, bytes); assert.equal(hash(content.bytes), hash(bytes));
        const compiler = createSessionCompiler({ assets: createPrismaSessionAssetResolver(a, storage),
          planner: { mode: "offline", propose: async () => ({ prompts: ["offline asset registration check"] }) },
          pricing: { quote: input => ({ pricingVersion: "assets-w5c-offline-1", outputCredits: input.prompts.map(() => 2) }) },
          policy: { compilerVersion: "assets-w5c-1", imageModel: "image_25", platformStyle: "brand_site", maxModelCalls: 4 } });
        const plan = await compiler.compile(actor, { brief: "offline check", reference_assets: [
          { asset_id: first.asset.id, role: "product", label: "verified fixture" },
        ], image_count: 1 });
        const refs = plan.plan.actions[0].input.references as unknown as Array<{ asset_id: string; sha256: string }>;
        assert.equal(refs[0].asset_id, first.asset.id); assert.equal(refs[0].sha256, hash(bytes));
        assert.equal(await a.agentRun.count(), 0); assert.equal(await a.agentImageJob.count(), 0);
      });

      await t.test("合法非canonical历史对象原位复用，按createdAt/id稳定跳过无效asset", async () => {
        const actor = await owner(), content = await historical(actor, "history-original"), created = new Date("2026-01-02T03:04:05.000Z");
        for (const [id, image_url] of [["000-invalid", `/uploads/${actor.userId}/alias.png`],
          ["asset-b", content.storage_url], ["asset-a", content.storage_url]]) {
          await a.uploadedAsset.create({ data: { id: `${actor.userId}-${id}`, user_id: actor.userId, image_content_id: content.id,
            image_url, file_type: "png", width: 4, height: 3, created_at: created } });
        }
        let writes = 0;
        const store: AgentUploadStore = { read: base.read, async putIfAbsent(...args) { writes++; return base.putIfAbsent(...args); } };
        const result = await upload(actor, a, store);
        assert.equal(result.reused, true); assert.equal(result.asset.id, `${actor.userId}-asset-a`); assert.equal(writes, 0);
        assert.equal((await a.imageContent.findUniqueOrThrow({ where: { id: content.id } })).storage_url, content.storage_url);
        assert.deepEqual(await readdir(path.join(root, "uploads", actor.userId)), ["history-original.png"]);
      });

      await t.test("同SHA错误metadata与污染对象拒绝且不修改既有行/对象", async () => {
        for (const mode of ["metadata", "object"]) {
          const actor = await owner(), content = await historical(actor, "polluted", mode === "object" ? otherBytes : bytes,
            mode === "metadata" ? 9 : 4);
          await assert.rejects(upload(actor), failure("content_conflict"));
          assert.deepEqual(await counts(actor), { contents: 1, assets: 0 });
          assert.deepEqual(await a.imageContent.findUniqueOrThrow({ where: { id: content.id } }), content);
        }
      });

      await t.test("历史asset创建时间优先于id，非法旧location不触发对象读取", async () => {
        const actor = await owner(), content = await historical(actor, "history-time");
        for (const [id, created_at] of [["z-old", new Date("2025-01-02T00:00:00.000Z")],
          ["a-new", new Date("2026-01-02T00:00:00.000Z")]] as const) {
          await a.uploadedAsset.create({ data: { id: `${actor.userId}-${id}`, user_id: actor.userId, image_content_id: content.id,
            image_url: content.storage_url, file_type: "png", width: 4, height: 3, created_at } });
        }
        assert.equal((await upload(actor)).asset.id, `${actor.userId}-z-old`);
        const bad = await owner();
        await a.imageContent.create({ data: { user_id: bad.userId, sha256: hash(bytes), storage_url: "https://untrusted.invalid/p.png",
          mime: "image/png", size_bytes: bytes.length, width: 4, height: 3 } });
        let reads = 0, writes = 0;
        const store: AgentUploadStore = { async read(...args) { reads++; return base.read(...args); },
          async putIfAbsent(...args) { writes++; return base.putIfAbsent(...args); } };
        await assert.rejects(upload(bad, a, store), failure("content_conflict"));
        assert.equal(reads, 0); assert.equal(writes, 0); assert.deepEqual(await counts(bad), { contents: 1, assets: 0 });
      });

      await t.test("确定性无→有CAS回到事务外核验，三轮变化耗尽固定409", async () => {
        const actor = await owner(); let transactions = 0, reads = 0, committed: { asset: { id: string } } | undefined;
        const wrapped = beforeTransaction(a, async () => { if (transactions++ === 0) committed = await upload(actor, b); });
        const store: AgentUploadStore = { putIfAbsent: base.putIfAbsent, async read(...args) { reads++; return base.read(...args); } };
        const result = await upload(actor, wrapped, store);
        assert.equal(result.asset.id, committed!.asset.id); assert.equal(result.reused, true);
        assert.equal(transactions, 2); assert.equal(reads, 2); assert.deepEqual(await counts(actor), { contents: 1, assets: 1 });
        const changing = await owner(), content = await historical(changing, "changing"); let changes = 0;
        const unstable = beforeTransaction(a, async () => {
          changes++; await b.imageContent.update({ where: { id: content.id }, data: {
            created_at: new Date(content.created_at.getTime() + changes),
          } });
        });
        await assert.rejects(upload(changing, unstable), failure("content_conflict"));
        assert.equal(changes, 3); assert.deepEqual(await counts(changing), { contents: 1, assets: 0 });
      });

      await t.test("事务外核验后metadata发生变化：锁内CAS不信旧快照", async () => {
        const actor = await owner(), content = await historical(actor, "cas-original"), entered = gate(), release = gate();
        let once = true;
        const store: AgentUploadStore = { putIfAbsent: base.putIfAbsent, async read(...args) {
          const result = await base.read(...args);
          if (once) { once = false; entered.release(); await release.wait; } return result;
        } };
        const pending = upload(actor, a, store);
        try {
          await entered.wait; assert.equal(entered.timedOut, false);
          await b.imageContent.update({ where: { id: content.id }, data: { width: 9 } }); release.release();
          await assert.rejects(pending, failure("content_conflict"));
          assert.deepEqual(await counts(actor), { contents: 1, assets: 0 });
        } finally { release.release(); }
      });

      await t.test("发布后事务中asset失败回滚content，完整孤儿对象可由重试复用", async () => {
        const actor = await owner();
        const failedClient = a.$extends({ query: { uploadedAsset: { async create() { throw new Error("private database failure"); } } } }) as unknown as PrismaClient;
        await assert.rejects(upload(actor, failedClient), failure("upload_unavailable"));
        assert.deepEqual(await counts(actor), { contents: 0, assets: 0 });
        const original = path.join(root, "uploads", actor.userId, `${hash(bytes)}.png`);
        assert.deepEqual(await readFile(original), bytes);
        const result = await upload(actor, b); assert.equal(result.reused, false);
        assert.deepEqual(await counts(actor), { contents: 1, assets: 1 });
        assert.deepEqual(await readdir(path.dirname(original)), [`${hash(bytes)}.png`]);
      });

      await t.test("真实提交后HTTP丢失回执503，重试同bytes收敛原asset且无job扣费", async () => {
        const actor = await owner(), actual = service(); let lost = true;
        const handler = createAgentAssetUploadHandler({ origin: "https://fixture.invalid", authenticate: async () => actor, service: {
          async upload(...args) { const result = await actual.upload(...args); if (lost) { lost = false; throw new Error("lost receipt"); } return result; },
        } });
        const request = () => { const form = new FormData(); form.set("file", new File([new Uint8Array(bytes)], "ignored-name.png", { type: "image/png" }));
          return new Request("https://fixture.invalid/api/agent/assets", { method: "POST", headers: { Origin: "https://fixture.invalid" }, body: form }); };
        assert.equal((await handler(request())).status, 503);
        const committed = await a.uploadedAsset.findFirstOrThrow({ where: { user_id: actor.userId } });
        const retry = await handler(request()); assert.equal(retry.status, 200);
        const result = await retry.json(); assert.equal(result.asset.id, committed.id); assert.equal(result.reused, true);
        assert.deepEqual(await counts(actor), { contents: 1, assets: 1 });
        assert.equal(await a.agentImageJob.count(), 0); assert.equal(await a.creditTransaction.count({ where: { type: "consume" } }), 0);
      });

      await t.test("发布后停止与late store返回均不注册，真实等待port settle后清理", async () => {
        const actor = await owner(), entered = gate(), release = gate(), stop = new AbortController(); let settled = false;
        const store: AgentUploadStore = { read: base.read, async putIfAbsent(...args) {
          await base.putIfAbsent(...args); entered.release(); await release.wait; settled = true;
        } };
        let returned = false;
        const pending = track(upload(actor, a, store, bytes, stop.signal).finally(() => { returned = true; }));
        try {
          await entered.wait; assert.equal(entered.timedOut, false); stop.abort(); await Promise.resolve(); assert.equal(returned, false); release.release();
          await assert.rejects(pending, failure("request_aborted")); assert.equal(settled, true);
          assert.deepEqual(await counts(actor), { contents: 0, assets: 0 });
          assert.deepEqual(await readFile(path.join(root, "uploads", actor.userId, `${hash(bytes)}.png`)), bytes);
        } finally { release.release(); }
      });

      await t.test("真实User锁等待中abort，拿锁后回滚且不注册资产", async () => {
        const actor = await owner(), entered = gate(), release = gate(), stop = new AbortController();
        const holder = track(b.$transaction(async tx => {
          await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${actor.userId} FOR UPDATE`;
          entered.release(); await release.wait;
        }, { maxWait: 15_000, timeout: 15_000 }));
        let pending: Promise<unknown> | undefined;
        try {
          await entered.wait; assert.equal(entered.timedOut, false); pending = upload(actor, a, base, bytes, stop.signal);
          const until = Date.now() + 5_000; let waiting = false;
          while (Date.now() < until) {
            const rows = await observer.$queryRaw<Array<{ count: bigint }>>`SELECT count(*) AS count FROM pg_stat_activity
              WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE '%FOR UPDATE%'`;
            if (Number(rows[0].count) > 0) { waiting = true; break; }
          }
          assert.equal(waiting, true); stop.abort(); release.release();
          await assert.rejects(pending, failure("request_aborted")); await holder;
          assert.deepEqual(await counts(actor), { contents: 0, assets: 0 });
        } finally { release.release(); await Promise.allSettled([holder, ...(pending ? [pending] : [])]); }
      });
    } finally {
      for (const release of releases) release();
      await Promise.allSettled([...inFlight]);
      const disconnected = await Promise.allSettled(clients.map(db => db.$disconnect()));
      let rootRemoved = false;
      try {
        const current = await lstat(root, { bigint: true });
        assert.equal(path.dirname(root), parent); assert.ok(path.basename(root).startsWith("lamp-agent-assets-pg-"));
        assert.equal(await realpath(root), root); assert.equal(current.isSymbolicLink(), false);
        assert.equal(current.dev, identity.dev); assert.equal(current.ino, identity.ino);
        await rm(root, { recursive: true, force: true }); rootRemoved = true;
      } catch { /* 只报告固定清理错误，不回显数据库或文件系统异常。 */ }
      assert.ok(disconnected.every(result => result.status === "fulfilled"), "asset_test_clients_cleanup_failed");
      assert.equal(rootRemoved, true, "asset_test_root_cleanup_failed");
    }
  });
});
