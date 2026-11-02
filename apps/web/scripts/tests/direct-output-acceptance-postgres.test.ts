// 基于已归档质量门离线数据库fixture；只写隔离临时PostgreSQL。
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { startDirectPostgres } from "./helpers/direct-postgres";
import { callIdentity, inputDigest, parseCallInput, type SingleCall } from "../../lib/video-calls/contract";
import { consumeVideoCallCredits } from "../../lib/credits";
import { candidateKey, candidateIdentityDigest } from "../../lib/video/backend-runtime/collector";
import { processDirectSingleCall } from "../../lib/video/direct/processor";
import { DirectCallStore, frozenCallDigest } from "../../lib/video/direct/store";
import { DirectOutputQualityError, type DirectOutputEvidence } from "../../lib/video/direct/output-errors";
import type { DirectBinding, DirectRuntime } from "../../lib/video/direct/contracts";
import { DIRECT_SINGLE_CALL_ROUTE } from "../../lib/video/direct/route";
import { directConfiguration } from "../../lib/video/direct/production-profile";
import { videoData } from "../../lib/video/types";

const owner = "offline-quality-worker";
const configuration = { backendId: "offline.quality.v1", applicationId: "offline-app", mappingVersion: "fixture-v1", configurationDigest: "a".repeat(64), width: 432, height: 768 };
const candidate = { sha256: "c".repeat(64), sizeBytes: 1000, duration: 5, width: 720, height: 1280, fullDecodeVerified: true as const };

async function seed(db: PrismaClient, unlimited = false) {
  const requestId = randomUUID(), userId = `quality_${requestId}`, assetId = `asset_${requestId}`;
  const id = callIdentity(userId, requestId), accountId = `account_${requestId}`;
  await db.user.create({ data: { id: userId, credit_balance: 100, credits_unlimited: unlimited } });
  await db.videoAsset.create({ data: { id: assetId, user_id: userId, storage_key: assetId, mime: "video/mp4", size_bytes: 10 } });
  const input = parseCallInput({ request_id: requestId, motion_asset_id: assetId, reference_assets: [{ asset_id: assetId }], prompt: "离线质量退款回归", duration: 6, max_credits: 12 });
  const asset = { asset_id: assetId, key: assetId, mime: "video/mp4", size_bytes: 10, sha256: "b".repeat(64) };
  const call: SingleCall = { version: 1, kind: "single_call", request_id: requestId, input_digest: inputDigest(input), input,
    motion: asset, references: [{ ...asset, mime: "image/png" }], quote_credits: unlimited ? 0 : 12, max_credits: 12,
    billing: { mode: unlimited ? "internal_test" : "standard", charged_credits: 0, refunded_credits: 0 },
    submission_intent_at: "2026-10-27T00:00:00.000Z", provider_task_id: `original_${requestId}` };
  const binding: DirectBinding = { ...configuration, version: 1, accountId, credentialRef: "RUNNINGHUB_API_KEY_OFFLINE_FIXTURE",
    attemptId: `${id}:0:0`, inputDigest: call.input_digest, callDigest: "", state: "accepted", intentAt: call.submission_intent_at, taskId: call.provider_task_id };
  const data = { version: 1, generationMode: "single_call", backendId: DIRECT_SINGLE_CALL_ROUTE, segments: [], imageCalls: 0, singleCall: call, directBinding: binding };
  await db.videoJob.create({ data: { id, user_id: userId, source_asset_id: assetId, product_asset_id: assetId, title: "离线测试", status: "generating", phase: "reconcile",
    lease_owner: owner, lease_until: new Date(Date.now() + 90_000), data: data as unknown as Prisma.InputJsonValue } });
  await db.$transaction(async tx => {
    const debit = await consumeVideoCallCredits(tx, userId, id, call.quote_credits);
    call.billing.charged_credits = debit.chargedCredits;
    if (debit.transactionId) call.billing.debit_id = debit.transactionId;
    binding.callDigest = frozenCallDigest(call);
    await tx.videoJob.update({ where: { id }, data: { data: data as unknown as Prisma.InputJsonValue } });
  });
  await db.videoPermitAccount.create({ data: { id: accountId, credential_ref: binding.credentialRef, enabled: true, health: "ok", max_concurrency: 1, capabilities: ["single_call"] } });
  await db.videoPermit.create({ data: { attempt_id: binding.attemptId, account_id: accountId, job_id: id, segment_index: 0, backend_id: binding.backendId, status: "active", max_coins: 0 } });
  const job = await db.videoJob.findUniqueOrThrow({ where: { id } });
  const calls = { submits: 0, queries: [] as string[] };
  const runtime: DirectRuntime = { env: { NODE_ENV: "test" }, configuration: () => configuration, credentialConfigured: () => true,
    prepare: async () => { throw new Error("不得重新准备"); },
    backend: b => ({ backendId: b.backendId,
      capabilities: { submit: true, status: true, results: true, cancel: false, billing: false, enabledModes: [], sixReferences: { enabled: false, verification: "unknown" }, sourceWindow: { enabled: false, verification: "unknown" }, audio: { enabled: false, verification: "unknown" } },
      submit: async () => { calls.submits++; throw new Error("不得重投"); },
      status: async task => { calls.queries.push(task.taskId); return { kind: "completed" }; },
      results: async () => ({ kind: "completed", outputs: [{ downloadUrl: "https://offline.example/result.mp4", mediaType: "video", expiresAt: null }] }),
    }), collector: { recover: async () => null, collect: async () => { throw new Error("不使用单文件收取"); } },
    collectOutputs: async identity => { throw new DirectOutputQualityError({ version: 1, identityDigest: candidateIdentityDigest(identity), reason: "no_matching_output", candidates: [candidate] }); },
  };
  return { job, runtime, calls, binding, reload: () => db.videoJob.findUniqueOrThrow({ where: { id } }) };
}


import { singleCallDeliveryKey } from "../../lib/video/direct/delivery";
test("worker终态提交和交付路径接受±1秒与任意竖屏，且不提交供应商任务", { timeout: 180_000 }, async t => {
  const pg = await startDirectPostgres(), db = pg.db;
  try {
    for (const duration of [5, 6.583333, 7]) await t.test(`接受${duration}秒480x640`, async () => {
      const f = await seed(db), store = new DirectCallStore(f.job, owner, db, f.runtime), identity = store.identity();
      f.runtime.collectOutputs = async () => ({ key: candidateKey(identity), identityDigest: candidateIdentityDigest(identity),
        sha256: "d".repeat(64), sizeBytes: 1000, duration, width: 480, height: 640 });
      await processDirectSingleCall(f.job, owner, { db, runtime: f.runtime });
      const after = await f.reload();
      assert.equal(after.status, "completed");
      assert.ok(singleCallDeliveryKey(after));
      assert.equal(f.calls.submits, 0);
      assert.equal(videoData(after.data).singleCall!.billing.refunded_credits, 0);
      assert.equal((await db.videoPermit.findUniqueOrThrow({ where: { attempt_id: f.binding.attemptId } })).status, "released");
    });
    for (const [duration, width, height] of [[4.999999, 480, 640], [7.000001, 480, 640], [6, 640, 480], [6, 640, 640]]) {
      await t.test(`拒绝${duration}秒${width}x${height}的最终收据`, async () => {
        const f = await seed(db), store = new DirectCallStore(f.job, owner, db, f.runtime), identity = store.identity();
        await assert.rejects(store.finish({ key: candidateKey(identity), identityDigest: candidateIdentityDigest(identity),
          sha256: "d".repeat(64), sizeBytes: 1000, duration, width, height }));
        assert.equal((await f.reload()).status, "generating");
        assert.equal(f.calls.submits, 0);
      });
    }
  } finally { await pg.close(); }
});
