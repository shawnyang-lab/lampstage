import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
import type { Prisma, PrismaClient, VideoJob } from "@prisma/client";
import { startDirectPostgres } from "./helpers/direct-postgres";
import { callIdentity, inputDigest, parseCallInput, type SingleCall } from "../../lib/video-calls/contract";
import { parseOriginalCallInput, originalFrozenInputDigest, originalInputDigest } from "../../lib/video-calls/original-contract";
import { consumeVideoCallCredits } from "../../lib/credits";
import { directConfiguration } from "../../lib/video/direct/production-profile";
import { originalConfiguration } from "../../lib/video/direct/original-profile";
import { frozenCallDigest, DirectCallStore } from "../../lib/video/direct/store";
import { DIRECT_SINGLE_CALL_ROUTE, ORIGINAL_SINGLE_CALL_ROUTE } from "../../lib/video/direct/route";
import { candidateIdentityDigest, candidateKey } from "../../lib/video/backend-runtime/collector";
import type { DirectRuntime } from "../../lib/video/direct/contracts";
import type { VideoTerminalFailure } from "../../lib/video/backends/contracts";
import { videoData } from "../../lib/video/types";
import { processDirectSingleCall } from "../../lib/video/direct/processor";
import { claimDirectRecovery } from "../../lib/video/direct/recovery";
import { claimJob } from "../../lib/video/repository";

const owner = "offline-bounded-retry";
const proof = (taskId: string, reason: VideoTerminalFailure["reason"] = "execution_timeout", observedAt = new Date().toISOString()): VideoTerminalFailure =>
  ({ version: 1, provider: "runninghub", taskId, reason, observedAt });

function childClaim(url: string, jobId: string, ownerId: string, now: Date, mode = "reference_video"): Promise<{ claimed: boolean; revision: number | null }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["--import", "tsx", fileURLToPath(new URL("./helpers/retry-worker-child.ts", import.meta.url)), jobId, ownerId, now.toISOString(), mode], {
      cwd: path.resolve(process.cwd()), env: { ...process.env, DATABASE_URL: url, VIDEO_EXECUTION_MODE: "formal" }, stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "", error = "";
    child.stdout.on("data", chunk => { output += chunk; });
    child.stderr.on("data", chunk => { error += chunk; });
    child.once("error", reject);
    child.once("exit", code => {
      if (code !== 0) return reject(new Error(`retry_worker_child_exit_${code}:${error}`));
      try { resolve(JSON.parse(output) as { claimed: boolean; revision: number | null }); } catch { reject(new Error(`retry_worker_child_output:${output}`)); }
    });
  });
}

function childProcess(url: string, jobId: string, ownerId: string, mode = "reference_video"): Promise<{
  pid: number; startedAt: string; endedAt: string; claimed: boolean; result: "safe" | "needs_review" | null;
  state: { status: string; phase: string; error: string | null; revision: number; leaseOwner: string | null; leaseUntil: string | null;
    notBefore: string | null; attempt: number | null; nextAttemptAt: string | null; bindingState: string | null }; stderr?: string;
}> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["--import", "tsx", fileURLToPath(new URL("./helpers/retry-processor-worker-child.ts", import.meta.url)), jobId, ownerId, mode], {
      cwd: path.resolve(process.cwd()), env: { ...process.env, DATABASE_URL: url, VIDEO_EXECUTION_MODE: "formal" }, stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "", error = "";
    child.stdout.on("data", chunk => { output += chunk; });
    child.stderr.on("data", chunk => { error += chunk; });
    child.once("error", reject);
    child.once("exit", code => {
      if (code !== 0) return reject(new Error(`retry_processor_worker_child_exit_${code}:${error}`));
      try {
        const parsed = JSON.parse(output) as Awaited<ReturnType<typeof childProcess>>;
        resolve({ ...parsed, stderr: error });
      }
      catch { reject(new Error(`retry_processor_worker_child_output:${output}:${error}`)); }
    });
  });
}

async function fixture(db: PrismaClient, options: { policy?: "bounded_retry@1" | "bounded_retry@2"; enabled?: boolean; mode?: "original_images" } = {}) {
  const suffix = randomUUID(), userId = `u_${suffix}`, assetId = `a_${suffix}`, accountId = `q_${suffix}`;
  const original = options.mode === "original_images";
  const id = callIdentity(userId, suffix), config = original ? originalConfiguration(accountId, 576, 1024) : directConfiguration(accountId, 704, 1280);
  const credentialRef = `RUNNINGHUB_API_KEY_OFFLINE_${suffix.replaceAll("-", "_")}`;
  const taskId = "123456789";
  await db.user.create({ data: { id: userId, credit_balance: 100 } });
  await db.videoAsset.create({ data: { id: assetId, user_id: userId, storage_key: assetId, mime: "video/mp4", size_bytes: 10 } });
  const referenceInput = parseCallInput({ request_id: suffix, motion_asset_id: assetId,
    reference_assets: [{ asset_id: assetId }], prompt: "offline bounded retry", duration: 8, max_credits: 10,
    delivery_policy: options.policy ?? "bounded_retry@2" });
  const asset = { asset_id: assetId, key: assetId, mime: "video/mp4", size_bytes: 10, sha256: "b".repeat(64) };
  const originalReferences = [0, 1, 2].map(i => ({ asset_id: `image_${i}_${suffix}`, key: `fixture/${suffix}/${i}.png`,
    sha256: String(i + 1).repeat(64), size_bytes: 128, mime: "image/png", role: i === 0 ? "scene" : "detail", label: `Image ${i}` }));
  const preview = parseOriginalCallInput({ input_contract: "video-call-input@2", mode: "original_images",
    reference_assets: originalReferences.map(({ asset_id, role, label }) => ({ asset_id, role, label })),
    prompt: "offline original retry", duration: 6, delivery_policy: options.policy ?? "bounded_retry@2" }, true);
  const originalInput = parseOriginalCallInput({ ...preview, request_id: suffix, max_credits: 10,
    review_binding: { version: 1, project_id: "project_1", revision_id: "revision_1", script_digest: "a".repeat(64),
      plan_digest: "b".repeat(64), frozen_input_digest: originalFrozenInputDigest(preview, originalReferences) } });
  const base = { kind: "single_call" as const, request_id: suffix, quote_credits: 10, max_credits: 10,
    billing: { mode: "standard", charged_credits: 0, refunded_credits: 0 },
    submission_intent_at: new Date().toISOString(), provider_task_id: taskId } as const;
  const call: SingleCall = original ? { ...base, version: 2, input: originalInput,
    input_digest: originalInputDigest(originalInput, originalReferences), references: originalReferences }
    : { ...base, version: 1, input: referenceInput, input_digest: inputDigest(referenceInput),
      motion: asset, references: [{ ...asset, mime: "image/png" }] };
  await db.videoJob.create({ data: { id, user_id: userId, source_asset_id: original ? null : assetId, product_asset_id: assetId,
    source_mode: original ? "original_images" : "reference_video", title: "offline bounded retry", status: "generating", phase: "reconcile",
    lease_owner: owner, lease_until: new Date(Date.now() + 90_000),
    data: { version: 1, generationMode: "single_call", backendId: original ? ORIGINAL_SINGLE_CALL_ROUTE : DIRECT_SINGLE_CALL_ROUTE,
      segments: [], imageCalls: 0, singleCall: call } as unknown as Prisma.InputJsonValue } });
  const debit = await consumeVideoCallCredits(db, userId, id, 10);
  call.billing = { mode: debit.billingMode, charged_credits: debit.chargedCredits, refunded_credits: 0,
    ...(debit.transactionId ? { debit_id: debit.transactionId } : {}) };
  const binding = { ...config, version: 1 as const, accountId, credentialRef,
    attemptId: `${id}:0:0`, inputDigest: call.input_digest, callDigest: frozenCallDigest(call),
    state: "accepted" as const, intentAt: call.submission_intent_at, taskId };
  await db.videoJob.update({ where: { id }, data: { data: { version: 1, generationMode: "single_call",
    backendId: original ? ORIGINAL_SINGLE_CALL_ROUTE : DIRECT_SINGLE_CALL_ROUTE, segments: [], imageCalls: 0, singleCall: call,
    directBinding: binding } as unknown as Prisma.InputJsonValue } });
  await db.videoPermitAccount.create({ data: { id: accountId, provider: "runninghub", enabled: true,
    credential_ref: binding.credentialRef, capabilities: [original ? "original_images" : "single_call"], health: "ok" } });
  await db.videoPermit.create({ data: { attempt_id: binding.attemptId, account_id: accountId, job_id: id,
    segment_index: 0, status: "active", backend_id: binding.backendId, max_coins: 0 } });
  const io = { submits: 0, queries: [] as string[], prepares: 0, mode: "failed" as "failed" | "completed" | "running" | "read_error",
    resultsMode: "completed" as "completed" | "failed", failure: proof(taskId) as VideoTerminalFailure | undefined, failureOverride: false };
  const configuration = (id: string) => original ? originalConfiguration(id, 576, 1024) : directConfiguration(id, 704, 1280);
  const runtime: DirectRuntime = { mode: original ? "original_images" : "reference_video", env: { NODE_ENV: "test", VIDEO_EXECUTION_MODE: "formal",
    VIDEO_PAID_GENERATION_ENABLED: "true", VIDEO_WORKER_PAUSED: "false", VIDEO_SINGLE_CALL_QUOTE_CREDITS: "10", VIDEO_ORIGINAL_QUOTE_CREDITS: "10",
    VIDEO_DIRECT_BOUNDED_RETRY_ENABLED: options.enabled === false ? "false" : "true" },
    configuration, credentialConfigured: ref => ref.startsWith(credentialRef),
    recoveryConfigured: current => current.credentialRef.startsWith(credentialRef),
    prepare: async (_call, current) => { io.prepares++; return { ...configuration(current.accountId), values: { prompt: "offline" } }; },
    backend: (current, gate) => ({ backendId: current.backendId,
      capabilities: { submit: true, status: true, results: true, cancel: false, billing: false, enabledModes: [],
        sixReferences: { enabled: false, verification: "unknown" }, sourceWindow: { enabled: false, verification: "unknown" },
        audio: { enabled: false, verification: "unknown" } },
      submit: async request => {
        const decision = await gate.claim(request.intent, { ...configuration(current.accountId), values: request.values });
        if (decision !== "claimed") return { kind: "definite_not_submitted", code: "authorization_denied" };
        io.submits++;
        return { kind: "accepted", taskId: String(123456789 + io.submits) };
      },
      status: async task => {
        io.queries.push(task.taskId);
        if (io.mode === "failed") return { kind: "failed", code: "provider_task_failed", ...(io.failure ? { failure: io.failureOverride ? { ...io.failure, taskId: task.taskId } : proof(task.taskId, io.failure.reason) } : {}) };
        if (io.mode === "read_error") return { kind: "read_error", code: "provider_transport_unavailable", retryable: true };
        return { kind: io.mode };
      },
      results: async task => io.resultsMode === "failed"
        ? { kind: "failed", code: "provider_task_failed", failure: proof(task.taskId) }
        : { kind: "completed", outputs: [{ downloadUrl: "https://offline.example/video.mp4",
          mediaType: "video", expiresAt: null }] },
    }),
    collector: { recover: async () => null, collect: async () => { throw new Error("unexpected download"); } },
    collectOutputs: async identity => ({ identityDigest: candidateIdentityDigest(identity), key: candidateKey(identity),
      sha256: "a".repeat(64), sizeBytes: 1024, duration: original ? 6 : 8,
      width: original ? 576 : 704, height: original ? 1024 : 1280 }),
  };
  const snapshot = async () => ({ job: await db.videoJob.findUniqueOrThrow({ where: { id } }),
    permits: await db.videoPermit.findMany({ where: { job_id: id }, orderBy: { attempt_id: "asc" } }),
    ledger: await db.creditTransaction.findMany({ where: { user_id: userId } }),
    user: await db.user.findUniqueOrThrow({ where: { id: userId } }) });
  return { id, taskId, runtime, io, snapshot, accountId, credentialRef,
    addAccount: async (tag: string) => { const next = `${accountId}_${tag}`;
      await db.videoPermitAccount.create({ data: { id: next, provider: "runninghub", enabled: true,
        credential_ref: `${credentialRef}_${tag}`, capabilities: [original ? "original_images" : "single_call"], health: "ok" } });
      return next;
    } };
}



async function reclaim(db: PrismaClient, id: string) {
  const job = await db.videoJob.findUniqueOrThrow({ where: { id } }), data = videoData(job.data);
  // 只移动合成夹具时钟，保持完整历史间隔；不等待真实退避、不改生产时间。
  if (data.directAttempts && !data.directBinding) {
    const shift = Math.max(0, Date.parse(data.directAttempts.nextAttemptAt) - Date.now() + 10);
    for (const entry of data.directAttempts.failures) {
      entry.binding.intentAt = new Date(Date.parse(entry.binding.intentAt!) - shift).toISOString();
      entry.failure.observedAt = new Date(Date.parse(entry.failure.observedAt) - shift).toISOString();
    }
    data.directAttempts.nextAttemptAt = new Date(Date.parse(data.directAttempts.nextAttemptAt) - shift).toISOString();
  }
  return db.videoJob.update({ where: { id }, data: { data: data as unknown as Prisma.InputJsonValue,
    status: "generating", not_before: null, lease_owner: owner, lease_until: new Date(Date.now() + 90_000) } });
}

test("新策略真实PG：固定A三次再B五次，退款及紧急告警一次，旧策略仍三次", { timeout: 180_000 }, async t => {
  const pg = await startDirectPostgres(), db = pg.db;
  try {
    for (const mode of [undefined, "original_images"] as const) await t.test(mode ?? "reference_video", async () => {
      const f = await fixture(db, { mode });
      const b = await f.addAccount("b"); await f.addAccount("c");
      for (let i = 0; i < 8; i++) {
        const job = i === 0 ? (await f.snapshot()).job : await reclaim(db, f.id);
        await processDirectSingleCall(job, owner, { db, runtime: f.runtime });
        const snap = await f.snapshot();
        assert.equal(snap.permits.length, i + 1);
        assert.equal(snap.permits[i].account_id, i < 3 ? f.accountId : b);
        assert.equal(snap.job.status, i < 7 ? "queued" : "failed");
        assert.equal(snap.ledger.filter(x => x.type === "refund").length, i < 7 ? 0 : 1);
      }
      const done = await f.snapshot();
      assert.equal(done.job.error, "model_at_capacity");
      assert.equal(done.job.stage, "模型处于使用高峰期，请耐心等候");
      assert.equal(done.user.credit_balance, 100);
      assert.equal(done.ledger.filter(x => x.type === "consume").length, 1);
      assert.equal(done.permits.filter(x => x.status !== "released").length, 0);
      assert.equal(f.io.submits, 7);
      const alerts = await db.videoAccountAudit.findMany({ where: { id: `retry_exhausted:${f.id}` } });
      assert.equal(alerts.length, 1); assert.equal(JSON.parse(alerts[0].detail).attempts, 8);
      await processDirectSingleCall(done.job, owner, { db, runtime: f.runtime });
      assert.equal((await f.snapshot()).ledger.length, 2); assert.equal(f.io.submits, 7);
      assert.equal(await db.videoAccountAudit.count({ where: { id: alerts[0].id } }), 1);
    });
    await t.test("@1保留最多3次", async () => {
      const f = await fixture(db, { policy: "bounded_retry@1" });
      for (let i = 0; i < 3; i++) await processDirectSingleCall(i ? await reclaim(db, f.id) : (await f.snapshot()).job, owner, { db, runtime: f.runtime });
      const done = await f.snapshot();
      assert.equal(done.job.status, "failed"); assert.equal(done.permits.length, 3); assert.equal(f.io.submits, 2);
      assert.equal(await db.videoAccountAudit.count({ where: { id: `retry_exhausted:${f.id}` } }), 0);
    });
    await t.test("status read_error不重投且保留原任务隔离", async () => {
      const f = await fixture(db);
      f.io.mode = "read_error";
      const before = await f.snapshot();
      await processDirectSingleCall(before.job, owner, { db, runtime: f.runtime });
      const after = await f.snapshot();
      assert.equal(f.io.submits, 0);
      assert.deepEqual(f.io.queries, [f.taskId]);
      assert.equal(after.ledger.filter(x => x.type === "refund").length, 0);
      assert.equal(after.permits[0].status, "active");
      assert.equal(after.job.status, "queued");
    });
    await t.test("供应商completed但收取失败不重投且不退款", async () => {
      const f = await fixture(db);
      f.io.mode = "completed";
      f.runtime.collectOutputs = async () => { throw new Error("unexpected download"); };
      const before = await f.snapshot();
      await processDirectSingleCall(before.job, owner, { db, runtime: f.runtime });
      const after = await f.snapshot();
      assert.equal(f.io.submits, 0);
      assert.equal(f.io.queries.length, 1);
      assert.equal(after.ledger.filter(x => x.type === "refund").length, 0);
      assert.equal(after.job.status, "attention");
      assert.equal(after.permits[0].status, "unknown");
    });
    for (const options of [{ policy: "bounded_retry@1" as const }, { policy: "bounded_retry@2" as const, enabled: false }]) await t.test(`明确容量失败${options.policy}在不开重试时终态退款一次`, async () => {
      const f = await fixture(db, options);
      f.io.failure = proof(f.taskId, "model_capacity");
      const before = await f.snapshot();
      await processDirectSingleCall(before.job, owner, { db, runtime: f.runtime });
      const after = await f.snapshot();
      assert.equal(after.job.status, "failed");
      assert.equal(after.permits[0].status, "released");
      assert.equal(after.user.credit_balance, 100);
      assert.equal(after.ledger.filter(x => x.type === "refund").length, 1);
      assert.equal(f.io.submits, 0);
      await processDirectSingleCall(after.job, owner, { db, runtime: f.runtime });
      assert.equal((await f.snapshot()).ledger.filter(x => x.type === "refund").length, 1);
    });
    for (const observedAt of [new Date(Date.now() + 60_000).toISOString(), new Date(Date.now() - 6 * 60_000).toISOString()]) await t.test("容量失败证明时间越界不得退款", async () => {
      const f = await fixture(db, { policy: "bounded_retry@1" });
      f.io.failure = proof(f.taskId, "model_capacity", observedAt);
      f.io.failureOverride = true;
      const before = await f.snapshot();
      await processDirectSingleCall(before.job, owner, { db, runtime: f.runtime });
      const after = await f.snapshot();
      assert.equal(after.job.status, "attention");
      assert.equal(after.user.credit_balance, 90);
      assert.equal(after.ledger.filter(x => x.type === "refund").length, 0);
      assert.equal(after.permits[0].status, "unknown");
    });
    await t.test("隔离worker子进程退出后新PID从持久nextAttemptAt恢复claim", async () => {
      const f = await fixture(db);
      const base = await f.snapshot();
      const now = new Date();
      await db.videoJob.update({ where: { id: f.id }, data: { status: "attention", phase: "reconcile", lease_owner: null, lease_until: null, not_before: null } });
      const first = await childClaim((pg as { url: string }).url, f.id, "child-worker-1", now);
      assert.ok(first.claimed, `child claim failed: ${JSON.stringify(first)}`);
      const afterFirst = await f.snapshot();
      const firstProgress = videoData(afterFirst.job.data).directRecovery!;
      assert.equal(firstProgress.probes, 1);
      assert.ok(Date.parse(firstProgress.nextProbeAt) > now.getTime());
      const secondNow = new Date(Math.max(Date.parse(firstProgress.nextProbeAt), afterFirst.job.lease_until!.getTime()) + 1);
      const second = await childClaim((pg as { url: string }).url, f.id, "child-worker-2", secondNow);
      assert.equal(second.claimed, true);
      const afterSecond = await f.snapshot();
      assert.equal(videoData(afterSecond.job.data).directRecovery!.probes, 2);
      assert.notEqual(afterSecond.job.lease_owner, base.job.lease_owner);
    });
    await t.test("真实processor子进程从持久nextAttemptAt恢复并继续调度", { timeout: 90_000 }, async () => {
      const isolatedPg = await startDirectPostgres(), isolatedDb = isolatedPg.db;
      try {
        const f = await fixture(isolatedDb);
        const url = (isolatedPg as { url: string }).url;
        await isolatedDb.videoJob.update({ where: { id: f.id }, data: { status: "queued", phase: "render", lease_owner: null, lease_until: null, not_before: null } });
        const first = await childProcess(url, f.id, "processor-worker-1");
        assert.equal(first.claimed, true, JSON.stringify(first));
        assert.equal(first.result, "safe", JSON.stringify(first));
        const afterFirst = await f.snapshot();
        const firstData = videoData(afterFirst.job.data);
        assert.equal(firstData.directAttempts?.current, 1);
        assert.equal(afterFirst.job.status, "queued");
        assert.equal(afterFirst.job.phase, "render");
        assert.equal(afterFirst.job.lease_owner, null);
        assert.ok(firstData.directAttempts?.nextAttemptAt);
        assert.ok(Date.parse(firstData.directAttempts.nextAttemptAt) > Date.now());
        const firstPid = first.pid;
        const waitMs = Math.max(0, Date.parse(firstData.directAttempts.nextAttemptAt) - Date.now() + 25);
        await new Promise(resolve => setTimeout(resolve, waitMs));
        const second = await childProcess(url, f.id, "processor-worker-2");
        assert.equal(second.claimed, true, JSON.stringify(second));
        assert.equal(second.result, "safe", JSON.stringify(second));
        assert.notEqual(second.pid, firstPid);
        const afterSecond = await f.snapshot();
        const secondData = videoData(afterSecond.job.data);
        assert.equal(secondData.directAttempts?.current, 2, JSON.stringify(second));
        assert.equal(afterSecond.job.status, "queued");
        assert.equal(afterSecond.job.phase, "render");
        assert.equal(afterSecond.job.lease_owner, null);
        assert.ok(secondData.directAttempts?.nextAttemptAt);
        assert.ok(Date.parse(secondData.directAttempts.nextAttemptAt) > Date.now());
        assert.equal(afterSecond.job.error, null);
        const evidenceDir = path.resolve(process.cwd(), "..", "..", ".codex-tmp", "opencode-rework-20261104", "processor-retry-20261105");
        await mkdir(evidenceDir, { recursive: true });
        await writeFile(path.join(evidenceDir, "true-processor-recovery.json"), JSON.stringify({
          recordedAt: new Date().toISOString(), jobId: f.id, policy: "bounded_retry@2", providerCalls: "synthetic backend only",
          firstWorker: first, firstPersistedState: { revision: afterFirst.job.revision, status: afterFirst.job.status, phase: afterFirst.job.phase,
            leaseOwner: afterFirst.job.lease_owner, nextAttemptAt: firstData.directAttempts?.nextAttemptAt ?? null, attempt: firstData.directAttempts?.current ?? null },
          secondWorker: second, secondPersistedState: { revision: afterSecond.job.revision, status: afterSecond.job.status, phase: afterSecond.job.phase,
            leaseOwner: afterSecond.job.lease_owner, nextAttemptAt: secondData.directAttempts?.nextAttemptAt ?? null, attempt: secondData.directAttempts?.current ?? null },
        }, null, 2) + "\n", "utf8");
      } finally { await isolatedPg.close(); }
    });
  } finally { await pg.close(); }
});
