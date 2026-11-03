import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { startDirectPostgres } from "./helpers/direct-postgres";
import { consumeVideoCallCredits } from "../../lib/credits";
import { callIdentity, inputDigest, parseCallInput, type SingleCall } from "../../lib/video-calls/contract";
import { adminAttempts, adminDiagnosis } from "../../lib/video/admin-operations";
import { processDirectSingleCall } from "../../lib/video/direct/processor";
import { DirectCallStore, frozenCallDigest } from "../../lib/video/direct/store";
import { DIRECT_SINGLE_CALL_ROUTE } from "../../lib/video/direct/route";
import type { DirectBinding, DirectRuntime } from "../../lib/video/direct/contracts";
import { videoData } from "../../lib/video/types";

const owner = "offline-terminal-worker";
const configuration = { backendId: "offline.terminal.v1", applicationId: "fixture-app", mappingVersion: "fixture-v1", configurationDigest: "a".repeat(64), width: 432, height: 768 };

async function seed(db: PrismaClient, at: "status" | "results" | "read_error") {
  const requestId = randomUUID(), userId = `terminal_${requestId}`, assetId = `asset_${requestId}`;
  const id = callIdentity(userId, requestId), accountId = `account_${requestId}`, taskId = "9000000000000000001";
  await db.user.create({ data: { id: userId, credit_balance: 100 } });
  await db.videoAsset.create({ data: { id: assetId, user_id: userId, storage_key: assetId, mime: "video/mp4", size_bytes: 10 } });
  const input = parseCallInput({ request_id: requestId, motion_asset_id: assetId, reference_assets: [{ asset_id: assetId }], prompt: "离线终态证据回归", duration: 6, max_credits: 12 });
  const asset = { asset_id: assetId, key: assetId, mime: "video/mp4", size_bytes: 10, sha256: "b".repeat(64) };
  const call: SingleCall = { version: 1, kind: "single_call", request_id: requestId, input_digest: inputDigest(input), input,
    motion: asset, references: [{ ...asset, mime: "image/png" }], quote_credits: 12, max_credits: 12,
    billing: { mode: "standard", charged_credits: 0, refunded_credits: 0 },
    submission_intent_at: "2026-10-27T00:00:00.000Z", provider_task_id: taskId };
  const binding: DirectBinding = { ...configuration, version: 1, accountId, credentialRef: "RUNNINGHUB_API_KEY_OFFLINE_FIXTURE",
    attemptId: `${id}:0:0`, inputDigest: call.input_digest, callDigest: "", state: "accepted", intentAt: call.submission_intent_at, taskId };
  const data = { version: 1, generationMode: "single_call", backendId: DIRECT_SINGLE_CALL_ROUTE, segments: [], imageCalls: 0, singleCall: call, directBinding: binding };
  await db.videoJob.create({ data: { id, user_id: userId, source_asset_id: assetId, product_asset_id: assetId, title: "离线测试", status: "generating", phase: "reconcile",
    lease_owner: owner, lease_until: new Date(Date.now() + 90_000), data: data as unknown as Prisma.InputJsonValue } });
  await db.$transaction(async tx => {
    const debit = await consumeVideoCallCredits(tx, userId, id, 12);
    call.billing.charged_credits = debit.chargedCredits;
    if (debit.transactionId) call.billing.debit_id = debit.transactionId;
    binding.callDigest = frozenCallDigest(call);
    await tx.videoJob.update({ where: { id }, data: { data: data as unknown as Prisma.InputJsonValue } });
  });
  await db.videoPermitAccount.create({ data: { id: accountId, credential_ref: binding.credentialRef, enabled: true, health: "ok", max_concurrency: 1, capabilities: ["single_call"] } });
  await db.videoPermit.create({ data: { attempt_id: binding.attemptId, account_id: accountId, job_id: id, segment_index: 0, backend_id: binding.backendId, status: "active", max_coins: 0 } });
  const calls = { submits: 0, status: 0, results: 0 };
  const runtime: DirectRuntime = { env: { NODE_ENV: "test" }, configuration: () => configuration, credentialConfigured: () => true,
    prepare: async () => { throw new Error("不得重新准备"); },
    backend: b => ({ backendId: b.backendId,
      capabilities: { submit: true, status: true, results: true, cancel: false, billing: false, enabledModes: [], sixReferences: { enabled: false, verification: "unknown" }, sourceWindow: { enabled: false, verification: "unknown" }, audio: { enabled: false, verification: "unknown" } },
      submit: async () => { calls.submits++; throw new Error("不得重投"); },
      status: async task => { calls.status++; assert.equal(task.taskId, taskId); return at === "status" ? { kind: "failed", code: "provider_task_failed" } : at === "read_error" ? { kind: "read_error", code: "provider_transport_unavailable", retryable: true } : { kind: "completed" }; },
      results: async task => { calls.results++; return { kind: "failed", code: "provider_task_failed", failure: { version: 1, provider: "runninghub", taskId: task.taskId, reason: "model_timeout", observedAt: new Date().toISOString() } }; },
    }), collector: { recover: async () => null, collect: async () => { throw new Error("不得下载"); } },
  };
  return { job: await db.videoJob.findUniqueOrThrow({ where: { id } }), runtime, calls, binding, userId,
    reload: () => db.videoJob.findUniqueOrThrow({ where: { id } }) };
}

test("原供应商终态、结算和管理员诊断在隔离数据库贯通", { timeout: 180_000 }, async t => {
  const pg = await startDirectPostgres(), db = pg.db;
  try {
    for (const at of ["status", "results"] as const) await t.test(`${at}明确失败保存本次观测且仅退款一次`, async () => {
      const f = await seed(db, at);
      await processDirectSingleCall(f.job, owner, { db, runtime: f.runtime });
      const after = await f.reload(), binding = videoData(after.data).directBinding!;
      assert.equal(after.status, "failed");
      assert.ok(binding.failedObservedAt, "供应商终态不能只更新平台status却丢失独立观测");
      assert.equal(binding.failedObservedReason, at === "status" ? "provider_task_failed" : "model_timeout");
      assert.equal(adminAttempts(after.data)[0].provider_observation, "failed_observed");
      assert.equal(adminDiagnosis(after.data, after.status).code, "provider_failed");
      assert.equal((await db.user.findUniqueOrThrow({ where: { id: f.userId } })).credit_balance, 100);
      assert.equal((await db.creditTransaction.count({ where: { user_id: f.userId, type: "refund" } })), 1);
      assert.equal((await db.videoPermit.findUniqueOrThrow({ where: { attempt_id: f.binding.attemptId } })).status, "released");
      assert.equal(f.calls.submits, 0);
      assert.equal(f.calls.results, at === "status" ? 0 : 1);
    });
    await t.test("查询失败仍等待原任务，不伪造供应商终态或退款", async () => {
      const f = await seed(db, "read_error");
      await processDirectSingleCall(f.job, owner, { db, runtime: f.runtime });
      const after = await f.reload();
      assert.equal(after.status, "queued");
      assert.equal(videoData(after.data).directBinding!.failedObservedAt, undefined);
      assert.equal(adminAttempts(after.data)[0].provider_observation, "unverified");
      assert.equal((await db.creditTransaction.count({ where: { user_id: f.userId, type: "refund" } })), 0);
      assert.equal(f.calls.submits, 0);
    });
    await t.test("错误taskId的失败证明不得结算或持久化", async () => {
      const f = await seed(db, "status"), store = new DirectCallStore(f.job, owner, db, f.runtime);
      await assert.rejects(store.finish(undefined, { taskId: "9000000000000000002", reason: "provider_task_failed" }));
      assert.equal((await f.reload()).status, "generating");
      assert.equal((await db.creditTransaction.count({ where: { user_id: f.userId, type: "refund" } })), 0);
    });
    await t.test("同一失败结算重复调用不得再次退款", async () => {
      const f = await seed(db, "status"), store = new DirectCallStore(f.job, owner, db, f.runtime);
      const proof = { taskId: f.binding.taskId!, reason: "provider_task_failed" as const };
      await store.finish(undefined, proof);
      const first = await f.reload();
      await assert.rejects(store.finish(undefined, proof));
      assert.equal((await f.reload()).revision, first.revision);
      assert.equal(await db.creditTransaction.count({ where: { user_id: f.userId, type: "refund" } }), 1);
    });
    for (const guard of ["completed", "expired_lease", "unknown", "released_permit"] as const) await t.test(`${guard}阻止失败观测与退款提交`, async () => {
      const f = await seed(db, "status");
      const data = videoData(f.job.data);
      if (guard === "completed") data.directBinding!.completedObservedAt = new Date().toISOString();
      if (guard === "unknown") data.directBinding!.state = "unknown";
      await db.videoJob.update({ where: { id: f.job.id }, data: {
        data: data as unknown as Prisma.InputJsonValue,
        ...(guard === "expired_lease" ? { lease_until: new Date(Date.now() - 1000) } : {}),
      } });
      if (guard === "released_permit") await db.videoPermit.update({ where: { attempt_id: f.binding.attemptId }, data: { status: "released" } });
      const job = await f.reload(), beforeBalance = (await db.user.findUniqueOrThrow({ where: { id: f.userId } })).credit_balance;
      const guardedStore = new DirectCallStore(job, owner, db, f.runtime);
      await assert.rejects(guardedStore.finish(undefined, { taskId: f.binding.taskId!, reason: "provider_task_failed" }));
      const after = await f.reload();
      assert.equal(after.status, job.status);
      assert.equal(after.revision, job.revision);
      assert.equal(videoData(after.data).directBinding!.failedObservedAt, undefined);
      assert.equal(videoData(after.data).singleCall!.terminal_failure, undefined);
      assert.equal(await db.creditTransaction.count({ where: { user_id: f.userId, type: "refund" } }), 0);
      assert.equal((await db.user.findUniqueOrThrow({ where: { id: f.userId } })).credit_balance, beforeBalance);
    });
  } finally { await pg.close(); }
});
