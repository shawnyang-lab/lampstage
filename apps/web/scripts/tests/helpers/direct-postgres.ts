import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { chmod, cp, lstat, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { PrismaClient } from "@prisma/client";

const require = createRequire(import.meta.url);
const prefix = "lamp-direct-pg-";
const windows = process.platform === "win32";

async function loopbackPort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No loopback port");
  await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return address.port;
}

/** Linux 包的动态库链接有时未经过 postinstall，按包内清单补齐。 */
async function hydrateSymlinks(native: string): Promise<void> {
  const manifest = path.join(native, "pg-symlinks.json");
  const list = await readFile(manifest, "utf8")
    .then(value => JSON.parse(value) as { source: string; target: string }[])
    .catch(() => []);
  for (const item of list) {
    const source = path.resolve(native, "..", item.source);
    const target = path.resolve(native, "..", item.target);
    if (!source.startsWith(native + path.sep) || !target.startsWith(native + path.sep)) continue;
    if (!(await lstat(source).catch(() => null)) || (await lstat(target).catch(() => null))) continue;
    try { await symlink(path.basename(source), target); } catch { /* 已创建或平台不允许 */ }
  }
}

// Only synthetic test schemas. Ledger SQL is applied exclusively to this newly created database.
const ddl = [
  `CREATE TYPE "Role" AS ENUM ('USER', 'ADMIN')`,
  `CREATE TYPE "CreditTxType" AS ENUM ('grant', 'consume', 'refund', 'manual_adjustment')`,
  `CREATE TABLE "User" (
    "id" TEXT PRIMARY KEY, "name" TEXT, "email" TEXT UNIQUE, "phone" TEXT UNIQUE,
    "password_hash" TEXT, "email_verified" TIMESTAMP(3), "credit_balance" INTEGER NOT NULL DEFAULT 0,
    "credits_unlimited" BOOLEAN NOT NULL DEFAULT false, "role" "Role" NOT NULL DEFAULT 'USER',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE TABLE "VideoAsset" (
    "id" TEXT PRIMARY KEY, "user_id" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
    "storage_key" TEXT NOT NULL UNIQUE, "mime" TEXT NOT NULL, "size_bytes" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending', "sha256" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE TABLE "GenerationJob" ("id" TEXT PRIMARY KEY, "user_id" TEXT REFERENCES "User"("id"))`,
  `CREATE TABLE "ApiKey" ("id" TEXT PRIMARY KEY, "user_id" TEXT NOT NULL REFERENCES "User"("id"),
    "name" TEXT NOT NULL DEFAULT 'fixture', "key_prefix" TEXT NOT NULL, "key_hash" TEXT NOT NULL UNIQUE,
    "secret_ciphertext" TEXT, "usage_count" INTEGER NOT NULL DEFAULT 0, "usage_limit" INTEGER,
    "credit_limit" INTEGER, "credits_used" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_used_at" TIMESTAMP(3), "revoked_at" TIMESTAMP(3), "expires_at" TIMESTAMP(3))`,
  `CREATE TABLE "VideoJob" (
    "id" TEXT PRIMARY KEY, "user_id" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
    "source_asset_id" TEXT NOT NULL REFERENCES "VideoAsset"("id"), "template_version_id" TEXT,
    "product_asset_id" TEXT NOT NULL, "title" TEXT NOT NULL, "instructions" TEXT NOT NULL DEFAULT '',
    "preserve_audio" BOOLEAN NOT NULL DEFAULT true, "status" TEXT NOT NULL DEFAULT 'draft',
    "phase" TEXT NOT NULL DEFAULT 'prepare', "stage" TEXT NOT NULL DEFAULT 'waiting',
    "data" JSONB NOT NULL, "error" TEXT, "lease_owner" TEXT, "lease_until" TIMESTAMP(3),
    "revision" INTEGER NOT NULL DEFAULT 0, "not_before" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE TABLE "CreditTransaction" (
    "id" TEXT PRIMARY KEY, "user_id" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
    "type" "CreditTxType" NOT NULL, "amount" INTEGER NOT NULL,
    "related_job_id" TEXT REFERENCES "GenerationJob"("id"), "note" TEXT, "api_key_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE TABLE "VideoPermitAccount" (
    "id" TEXT PRIMARY KEY, "provider" TEXT NOT NULL DEFAULT 'runninghub', "label" TEXT,
    "credential_ref" TEXT, "max_concurrency" INTEGER NOT NULL DEFAULT 5,
    "enabled" BOOLEAN NOT NULL DEFAULT false, "health" TEXT NOT NULL DEFAULT 'ok',
    "cooldown_until" TIMESTAMP(3), "weight" INTEGER NOT NULL DEFAULT 100,
    "capabilities" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[], "lock_version" INTEGER NOT NULL DEFAULT 0,
    "last_error_code" TEXT, "last_error_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE TABLE "VideoPermit" (
    "attempt_id" TEXT PRIMARY KEY, "account_id" TEXT NOT NULL REFERENCES "VideoPermitAccount"("id"),
    "job_id" TEXT NOT NULL, "segment_index" INTEGER NOT NULL, "reserved_coins" INTEGER,
    "max_coins" INTEGER NOT NULL, "status" TEXT NOT NULL DEFAULT 'active',
    "backend_id" TEXT, "unknown_at" TIMESTAMP(3), "released_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE TABLE "VideoAccountAudit" (
    "id" TEXT PRIMARY KEY, "account_id" TEXT NOT NULL REFERENCES "VideoPermitAccount"("id"),
    "action" TEXT NOT NULL, "detail" TEXT NOT NULL DEFAULT '', "actor" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE TABLE "VideoWorker" ("id" TEXT PRIMARY KEY, "heartbeat_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "image_ready" BOOLEAN NOT NULL DEFAULT false, "video_ready" BOOLEAN NOT NULL DEFAULT false,
    "sixref_ready" BOOLEAN NOT NULL DEFAULT false, "detail" TEXT)`,
  `CREATE INDEX "VideoJob_user_id_created_at_idx" ON "VideoJob"("user_id", "created_at")`,
  `CREATE INDEX "VideoJob_status_created_at_idx" ON "VideoJob"("status", "created_at")`,
  `CREATE INDEX "CreditTransaction_user_id_created_at_idx" ON "CreditTransaction"("user_id", "created_at")`,
  `CREATE INDEX "VideoPermit_job_id_segment_index_idx" ON "VideoPermit"("job_id", "segment_index")`,
];

/** 为一次事务测试启动独立 PostgreSQL；调用方必须 await close()。 */
export async function startDirectPostgres(options: { ledgerMigration?: boolean; originalMigration?: boolean; minimal?: boolean } = {}): Promise<{ db: PrismaClient; close(): Promise<void> }> {
  const tempRoot = path.resolve(os.tmpdir());
  if (!/^[\x00-\x7F]+$/.test(tempRoot) || await realpath(tempRoot) !== tempRoot) {
    throw new Error("Embedded PostgreSQL requires a direct ASCII temp path");
  }
  const workspace = await mkdtemp(path.join(tempRoot, prefix));
  await chmod(workspace, 0o700);
  const native = path.join(workspace, "native");
  const data = path.join(workspace, "data");
  const passwordFile = path.join(workspace, "password.tmp");
  const bin = (name: string) => path.join(native, "bin", windows ? `${name}.exe` : name);
  let startAttempted = false;
  let closed = false;
  let db: PrismaClient | undefined;
  const nativeEnv: NodeJS.ProcessEnv = { NODE_ENV: "test", TEMP: workspace, TMP: workspace };
  for (const key of ["PATH", "Path", "SystemRoot", "SYSTEMROOT", "WINDIR", "COMSPEC", "SYSTEMDRIVE", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "PATHEXT"])
    if (process.env[key] !== undefined) nativeEnv[key] = process.env[key];
  const command = (name: string, args: string[]): Promise<void> => new Promise((resolve, reject) => {
    const child = spawn(bin(name), args, { cwd: workspace, env: nativeEnv, windowsHide: true, stdio: "ignore" });
    let timedOut = false;
    const timeout = setTimeout(() => { timedOut = true; child.kill(); }, 60_000);
    child.once("error", () => { clearTimeout(timeout); reject(new Error(`${name} could not start`)); });
    child.once("close", code => {
      clearTimeout(timeout);
      if (timedOut) reject(new Error(`${name} timed out`));
      else if (code === 0) resolve();
      else reject(new Error(`${name} exited with code ${code}`));
    });
  });
  const close = async () => {
    if (closed) return;
    await db?.$disconnect();
    await rm(passwordFile, { force: true });
    if (startAttempted) {
      // 停库失败时保留数据目录，避免删除仍在运行的进程所用文件。
      await command("pg_ctl", ["-D", data, "stop", "-m", "fast", "-w", "-t", "30"]);
    }
    const stat = await lstat(workspace);
    if (stat.isSymbolicLink() || !stat.isDirectory() || path.dirname(path.resolve(workspace)) !== tempRoot ||
        !path.basename(workspace).startsWith(prefix) || await realpath(workspace) !== workspace) {
      throw new Error("Refusing to remove an unexpected PostgreSQL temp directory");
    }
    await rm(workspace, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    closed = true;
  };
  try {
    const binaryPackage = windows ? "@embedded-postgres/windows-x64" : "@embedded-postgres/linux-x64";
    const nativeSource = path.resolve(path.dirname(require.resolve(binaryPackage)), "..", "native");
    await cp(nativeSource, native, { recursive: true });
    if (!windows) {
      await hydrateSymlinks(native);
      for (const name of ["initdb", "pg_ctl", "postgres"]) await chmod(bin(name), 0o755);
    }
    const port = await loopbackPort();
    const password = randomBytes(32).toString("hex");
    await writeFile(passwordFile, password, { mode: 0o600, flag: "wx" });
    await chmod(passwordFile, 0o600);
    await command("initdb", ["-D", data, "-U", "direct_test", "--auth=scram-sha-256",
      `--pwfile=${passwordFile}`, "--encoding=UTF8", "--locale=C"]);
    await rm(passwordFile);
    startAttempted = true;
    await command("pg_ctl", ["-D", data, "-l", path.join(workspace, "postgres.log"),
      "-o", `-p ${port} -h 127.0.0.1`, "start", "-w", "-t", "30"]);
    const url = `postgresql://direct_test:${password}@127.0.0.1:${port}/postgres?schema=public`;
    db = new PrismaClient({ datasourceUrl: url, log: [] });
    const minimal = [
      `CREATE TYPE "CreditTxType" AS ENUM ('grant','consume','refund','manual_adjustment')`,
      `CREATE TABLE "User" (id TEXT PRIMARY KEY)`,
      `CREATE TABLE "VideoAsset" (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES "User"(id))`,
      `CREATE TABLE "GenerationJob" (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES "User"(id))`,
      `CREATE TABLE "VideoJob" (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES "User"(id), source_asset_id TEXT NOT NULL REFERENCES "VideoAsset"(id))`,
      `CREATE TABLE "CreditTransaction" (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES "User"(id), type "CreditTxType" NOT NULL,
        amount INTEGER NOT NULL, related_job_id TEXT REFERENCES "GenerationJob"(id), note TEXT, api_key_id TEXT, created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
    ];
    for (const statement of options.minimal ? minimal : ddl) await db.$executeRawUnsafe(statement);
    if (options.ledgerMigration !== false) await applyVideoLedgerMigration(db);
    if (options.originalMigration ?? !options.minimal) await applyVideoOriginalMigration(db);
    // 仅冻结候选的离线验证附件：将旧夹具升级到生产已应用的字段，不改测试断言。
    if (!options.minimal && process.env.ADMIN_RELEASE_FIXTURE_SCHEMA === "1") {
      const migrations = ["20261029120000_admin_account_management"];
      if (process.env.ADMIN_RELEASE_FIXTURE_POOL === "1") migrations.unshift("20261028120000_unified_account_pool");
      for (const migration of migrations) {
        const sql = await readFile(new URL(`../../../prisma/migrations/${migration}/migration.sql`, import.meta.url), "utf8");
        for (const statement of sql.split(";").map(s=>s.trim()).filter(Boolean)) await db.$executeRawUnsafe(statement);
      }
    }
    return { db, close, url };
  } catch (error) {
    await close();
    throw error;
  }
}

export async function applyVideoLedgerMigration(db: PrismaClient) {
  const sql = await readFile(new URL("../../../prisma/migrations/20261025150000_video_call_settlement/migration.sql", import.meta.url), "utf8");
  const statements = sql.split(";").map(part => part.trim()).filter(part => part && part !== "BEGIN" && part !== "COMMIT");
  await db.$transaction(async tx => { for (const statement of statements) await tx.$executeRawUnsafe(statement); });
  return statements.length;
}

export async function applyVideoOriginalMigration(db: PrismaClient) {
  const sql = await readFile(new URL("../../../prisma/migrations/20261025170000_video_original_source/migration.sql", import.meta.url), "utf8");
  const statements = sql.split(";").map(s => s.trim()).filter(Boolean);
  await db.$transaction(async tx => { for (const statement of statements) await tx.$executeRawUnsafe(statement); });
  return statements.length;
}
