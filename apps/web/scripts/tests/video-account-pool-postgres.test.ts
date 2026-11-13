/**
 * S2 号池的真实 PostgreSQL 并发验收。
 *
 * SPEC `2026-10-21-runninghub-account-pool-spec.md` §4 阶段 A 第 3 项：
 * 2 个账号、每个上限 2，开 10 个并发 acquire，最后 active 名额总数等于 4，
 * 没有任何一个账号超过上限，不出现死锁。
 *
 * 单元测试（`video-account-pool.test.ts`）只覆盖纯函数，算不出并发下的行为；
 * 这个测试跑在真的 PostgreSQL 上，用真的行锁和真的事务隔离级别。
 *
 * 显式运行：
 *   RUN_VIDEO_DATABASE_TESTS=1 npx tsx --test scripts/tests/video-account-pool-postgres.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { chmod, cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { PrismaClient } from "@prisma/client";

const require = createRequire(import.meta.url);
const enabled = process.env.RUN_VIDEO_DATABASE_TESTS === "1";
const binaryPackage = process.platform === "win32" ? "@embedded-postgres/windows-x64" : "@embedded-postgres/linux-x64";
const isWindows = process.platform === "win32";

async function freeLoopbackPort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Could not reserve a loopback port");
  await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return address.port;
}

/** Linux 包的动态库在 .so.18 之类的文件名上，postinstall 负责建软链；这里补一次，CI 上也能跑。 */
async function hydrateSymlinks(native: string): Promise<void> {
  const manifest = path.join(native, "pg-symlinks.json");
  const list = await readFile(manifest, "utf8").then(text => JSON.parse(text) as { source: string; target: string }[]).catch(() => []);
  for (const item of list) {
    const source = path.resolve(native, "..", item.source);
    const target = path.resolve(native, "..", item.target);
    if (!(await readFile(source).catch(() => null)) || (await readFile(target).catch(() => null))) continue;
    try { await symlink(path.basename(source), target); } catch { /* 竞态或无权限：链接已存在即可 */ }
  }
}

async function isolatedPostgres() {
  const tempBase = path.resolve(os.tmpdir());
  if (!/^[\x00-\x7F]+$/.test(tempBase)) throw new Error("Embedded PostgreSQL requires an ASCII temp path");
  const workspace = await mkdtemp(path.join(tempBase, "lamp-pool-pg-"));
  const nativeSource = path.resolve(path.dirname(require.resolve(binaryPackage)), "..", "native");
  const native = path.join(workspace, "native");
  const data = path.join(workspace, "data");
  const passwordFile = path.join(workspace, "password.tmp");
  const port = await freeLoopbackPort();
  const password = randomBytes(20).toString("hex");
  const user = "pool_test";
  const database = "pool_test";
  let started = false;
  const bin = (name: string) => path.join(native, "bin", isWindows ? `${name}.exe` : name);
  const command = (name: string, args: string[]): Promise<void> => new Promise((resolve, reject) => {
    // pg_ctl starts a long-lived postgres child. Ignored stdio lets us wait for
    // pg_ctl's exit rather than inherited pipes that remain open until shutdown.
    const child = spawn(bin(name), args, { cwd: workspace, windowsHide: true, stdio: "ignore" });
    const timeout = setTimeout(() => { child.kill(); reject(new Error(`${name} timed out`)); }, 60_000);
    child.once("error", error => { clearTimeout(timeout); reject(error); });
    child.once("close", code => {
      clearTimeout(timeout);
      if (code === 0) resolve(); else reject(new Error(`${name} exited with code ${code}`));
    });
  });
  const cleanup = async () => {
    if (started) {
      await command("pg_ctl", ["-D", data, "stop", "-m", "fast", "-w", "-t", "30"]).catch(() => undefined);
      started = false;
    }
    // The exact mkdtemp child is the only recursive deletion target.
    const resolved = path.resolve(workspace);
    assert.equal(path.dirname(resolved), tempBase);
    assert.ok(path.basename(resolved).startsWith("lamp-pool-pg-"));
    // Windows may retain a native file handle briefly after pg_ctl reports shutdown.
    await rm(resolved, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  };
  try {
    // Postgres binaries are copied under ASCII temp because this repository path may contain CJK characters.
    await cp(nativeSource, native, { recursive: true });
    await hydrateSymlinks(native);
    if (!isWindows) {
      for (const name of ["initdb", "pg_ctl", "postgres"]) await chmod(bin(name), 0o755).catch(() => undefined);
    }
    await writeFile(passwordFile, password, { mode: 0o600 });
    await command("initdb", ["-D", data, "-U", user, "--auth=scram-sha-256",
      `--pwfile=${passwordFile}`, "--encoding=UTF8", "--locale=C"]);
    await rm(passwordFile);
    await command("pg_ctl", ["-D", data, "-l", path.join(workspace, "postgres.log"),
      "-o", `-p ${port} -h 127.0.0.1`, "start", "-w", "-t", "30"]);
    started = true;
    const adminUrl = `postgresql://${user}:${password}@127.0.0.1:${port}/postgres?schema=public`;
    const admin = new PrismaClient({ datasourceUrl: adminUrl });
    try { await admin.$executeRawUnsafe(`CREATE DATABASE ${database}`); }
    finally { await admin.$disconnect(); }
    const url = `postgresql://${user}:${password}@127.0.0.1:${port}/${database}?schema=public`;
    const schemaClient = new PrismaClient({ datasourceUrl: url });
    try {
      await schemaClient.$executeRawUnsafe(`CREATE TABLE "VideoJob" (
        "id" TEXT PRIMARY KEY, "status" TEXT NOT NULL, "phase" TEXT NOT NULL,
        "lease_owner" TEXT, "lease_until" TIMESTAMP(3), "data" JSONB NOT NULL,
        "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`);
      const migrations = path.join(process.cwd(), "prisma", "migrations");
      const base = await readFile(path.join(migrations, "20261015120000_video_permits", "migration.sql"), "utf8");
      // The base migration also alters VideoWorker, which this isolated schema does not have.
      const permitOnly = base.split('ALTER TABLE "VideoWorker"')[0];
      assert.match(permitOnly, /CREATE TABLE "VideoPermit"/);
      const pool = await readFile(path.join(migrations, "20261022120000_video_account_pool", "migration.sql"), "utf8");
      for (const statement of permitOnly.split(";").map(sql => sql.trim()).filter(Boolean)) {
        await schemaClient.$executeRawUnsafe(statement);
      }
      for (const statement of pool.split(";").map(sql => sql.trim()).filter(Boolean)) {
        await schemaClient.$executeRawUnsafe(statement);
      }
      // 当前账号池实现依赖后续的加法字段；隔离库只补测试所需列，不改正式迁移。
      for (const statement of [
        'ALTER TABLE "VideoPermitAccount" ADD COLUMN "account_type" TEXT NOT NULL DEFAULT \'video\'',
        'ALTER TABLE "VideoPermitAccount" ADD COLUMN "api_base_url" TEXT',
        'ALTER TABLE "VideoPermitAccount" ADD COLUMN "model" TEXT',
        'ALTER TABLE "VideoPermitAccount" ADD COLUMN "secret_ciphertext" TEXT',
        'ALTER TABLE "VideoPermitAccount" ADD COLUMN "deleted_at" TIMESTAMP(3)',
      ]) await schemaClient.$executeRawUnsafe(statement);
    } finally { await schemaClient.$disconnect(); }
    return { url, cleanup };
  } catch (error) {
    await cleanup();
    throw error;
  }
}

test("并发 acquire 不会超卖：2 个账号各上限 2，10 个并发请求后 active 名额总数为 4",
  { skip: !enabled, timeout: 180_000 }, async () => {
    const { acquirePooledPermit } = await import("../../lib/video/account-pool-store");
    const cluster = await isolatedPostgres();
    const clients: PrismaClient[] = [];
    const client = () => {
      const db = new PrismaClient({ datasourceUrl: cluster.url });
      clients.push(db);
      return db;
    };
    try {
      const fixture = client();
      // runninghub.account01 是迁移预置的历史账号，enabled=false，号池不会选到它。
      for (const id of ["pool.accountA", "pool.accountB"]) {
        await fixture.videoPermitAccount.create({ data: {
          id, provider: "runninghub", label: id, credential_ref: `RUNNINGHUB_API_KEY_${id.slice(-1)}`,
          max_concurrency: 2, enabled: true, health: "ok", weight: 100, capabilities: ["single_call"] } });
      }
      const attempts = Array.from({ length: 10 }, (_, i) => `job-concurrent-${i}:0:0`);
      const results = await Promise.allSettled(attempts.map((attemptId, i) =>
        acquirePooledPermit({
          attemptId, jobId: `job-concurrent-${i}`, segmentIndex: 0, capability: "single_call",
          reservedCoins: null, maxCoins: 0,
        }, client())));

      const acquired = results.filter(r => r.status === "fulfilled" && r.value.acquired);
      const refused = results.filter(r => r.status === "fulfilled" && !r.value.acquired);
      // 失败的请求必须是明确的"池已满"，不能是数据库错误或未捕获的异常。
      for (const failure of results) {
        if (failure.status === "rejected") {
          const message = String((failure.reason as Error)?.message ?? failure.reason);
          assert.ok(!/deadlock|40P01|timeout/i.test(message), `并发下出现了不该有的错误：${message}`);
          throw new Error(`并发 acquire 抛出了异常而不是返回 pool_busy：${message}`);
        }
      }
      assert.equal(acquired.length, 4, `期望恰好占用 4 个名额，实际占用 ${acquired.length}`);
      assert.equal(refused.length, 6);
      for (const refusal of refused) {
        assert.equal((refusal as PromiseFulfilledResult<{ acquired: boolean; reason: string }>).value.reason, "pool_busy");
      }

      // 没有任何一个账号超过自己的并发上限。
      const active = await fixture.videoPermit.findMany({ where: { status: "active" } });
      assert.equal(active.length, 4);
      const perAccount = new Map<string, number>();
      for (const permit of active) perAccount.set(permit.account_id, (perAccount.get(permit.account_id) ?? 0) + 1);
      for (const [accountId, count] of perAccount) {
        assert.ok(count <= 2, `账号 ${accountId} 占了 ${count} 个名额，超过上限 2`);
      }
      assert.equal(perAccount.size, 2, "两个账号都应有名额");
    } finally {
      for (const db of clients) await db.$disconnect().catch(() => undefined);
      await cluster.cleanup();
    }
  });

test("真实 PostgreSQL upsert 不会因 advisory lock 的 void 返回值失败", { skip: !enabled, timeout: 180_000 }, async () => {
  const { upsertPoolAccount } = await import("../../lib/video/account-pool-store");
  const cluster = await isolatedPostgres();
  const client = new PrismaClient({ datasourceUrl: cluster.url });
  const previousSecret = process.env.API_KEY_ENCRYPTION_SECRET;
  process.env.API_KEY_ENCRYPTION_SECRET = "isolated-account-pool-test-secret";
  try {
    const row = await upsertPoolAccount({
      id: "pool.upsert",
      accountType: "video",
      provider: "runninghub",
      label: "isolated-upsert",
      apiKey: "synthetic-provider-key",
      maxConcurrency: 2,
      weight: 100,
      enabled: false,
      capabilities: ["single_call"],
    }, client);
    assert.equal(row.id, "pool.upsert");
    assert.equal(row.provider, "runninghub");
    assert.notEqual(row.secret_ciphertext, null);
  } finally {
    if (previousSecret === undefined) delete process.env.API_KEY_ENCRYPTION_SECRET;
    else process.env.API_KEY_ENCRYPTION_SECRET = previousSecret;
    await client.$disconnect();
    await cluster.cleanup();
  }
});

test("同一个 attemptId 重复 acquire 返回原账号，不新占名额", { skip: !enabled, timeout: 180_000 }, async () => {
  const { acquirePooledPermit } = await import("../../lib/video/account-pool-store");
  const cluster = await isolatedPostgres();
  const clients: PrismaClient[] = [];
  const client = () => {
    const db = new PrismaClient({ datasourceUrl: cluster.url });
    clients.push(db);
    return db;
  };
  try {
    const fixture = client();
    await fixture.videoPermitAccount.create({ data: {
      id: "pool.repeat", provider: "runninghub", label: "repeat", credential_ref: "RUNNINGHUB_API_KEY_R",
      max_concurrency: 5, enabled: true, health: "ok", weight: 100, capabilities: ["single_call"] } });
    const request = { attemptId: "job-repeat:0:0", jobId: "job-repeat", segmentIndex: 0,
      capability: "single_call" as const, reservedCoins: null, maxCoins: 0 };
    const first = await acquirePooledPermit(request, client());
    assert.equal(first.acquired, true);
    assert.equal(first.acquired && first.alreadyAcquired, false);
    const second = await acquirePooledPermit(request, client());
    assert.equal(second.acquired, true);
    assert.equal(second.acquired && second.alreadyAcquired, true);
    assert.equal(second.acquired && second.accountId, first.acquired && first.accountId);
    assert.equal(await fixture.videoPermit.count({ where: { status: "active" } }), 1);
  } finally {
    for (const db of clients) await db.$disconnect().catch(() => undefined);
    await cluster.cleanup();
  }
});

test("有未核清名额的账号被跳过并置为 quarantined", { skip: !enabled, timeout: 180_000 }, async () => {
  const { acquirePooledPermit } = await import("../../lib/video/account-pool-store");
  const cluster = await isolatedPostgres();
  const clients: PrismaClient[] = [];
  const client = () => {
    const db = new PrismaClient({ datasourceUrl: cluster.url });
    clients.push(db);
    return db;
  };
  try {
    const fixture = client();
    for (const id of ["pool.stale", "pool.fresh"]) {
      await fixture.videoPermitAccount.create({ data: {
        id, provider: "runninghub", label: id, credential_ref: `RUNNINGHUB_API_KEY_${id.slice(-1)}`,
        max_concurrency: 2, enabled: true, health: "ok", weight: 100, capabilities: ["single_call"] } });
    }
    // 一个上游状态不明的名额，可能还在烧钱：这个账号不能再接新任务。
    await fixture.videoPermit.create({ data: { attempt_id: "job-stale:0:0", account_id: "pool.stale",
      job_id: "job-stale", segment_index: 0, max_coins: 0, status: "unknown", unknown_at: new Date() } });
    const result = await acquirePooledPermit({ attemptId: "job-fresh:0:0", jobId: "job-fresh", segmentIndex: 0,
      capability: "single_call", reservedCoins: null, maxCoins: 0 }, client());
    assert.equal(result.acquired, true);
    assert.equal(result.acquired && result.accountId, "pool.fresh");
    const stale = await fixture.videoPermitAccount.findUniqueOrThrow({ where: { id: "pool.stale" } });
    assert.equal(stale.health, "quarantined");
  } finally {
    for (const db of clients) await db.$disconnect().catch(() => undefined);
    await cluster.cleanup();
  }
});

test("号池里没有可用账号时返回 pool_unavailable", { skip: !enabled, timeout: 180_000 }, async () => {
  const { acquirePooledPermit } = await import("../../lib/video/account-pool-store");
  const cluster = await isolatedPostgres();
  const clients: PrismaClient[] = [];
  const client = () => {
    const db = new PrismaClient({ datasourceUrl: cluster.url });
    clients.push(db);
    return db;
  };
  try {
    const fixture = client();
    await fixture.videoPermitAccount.create({ data: {
      id: "pool.disabled", provider: "runninghub", label: "disabled", credential_ref: "RUNNINGHUB_API_KEY_D",
      max_concurrency: 2, enabled: false, health: "ok", weight: 100, capabilities: ["single_call"] } });
    const result = await acquirePooledPermit({ attemptId: "job-none:0:0", jobId: "job-none", segmentIndex: 0,
      capability: "single_call", reservedCoins: null, maxCoins: 0 }, client());
    assert.equal(result.acquired, false);
    assert.equal(result.acquired === false && result.reason, "pool_unavailable");
  } finally {
    for (const db of clients) await db.$disconnect().catch(() => undefined);
    await cluster.cleanup();
  }
});
