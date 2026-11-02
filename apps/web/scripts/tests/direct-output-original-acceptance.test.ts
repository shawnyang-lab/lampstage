import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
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
const proof = (taskId: string, reason: VideoTerminalFailure["reason"] = "execution_timeout"): VideoTerminalFailure =>
  ({ version: 1, provider: "runninghub", taskId, reason, observedAt: new Date().toISOString() });

async function fixture(db: PrismaClient, options: { policy?: boolean; enabled?: boolean; mode?: "original_images" } = {}) {
  const suffix = randomUUID(), userId = `u_${suffix}`, assetId = `a_${suffix}`, accountId = `q_${suffix}`;
  const original = options.mode === "original_images";
  const id = callIdentity(userId, suffix), config = original ? originalConfiguration(accountId, 576, 1024) : directConfiguration(accountId, 704, 1280);
  const credentialRef = `RUNNINGHUB_API_KEY_OFFLINE_${suffix.replaceAll("-", "_")}`;
  const taskId = "123456789";
  await db.user.create({ data: { id: userId, credit_balance: 100 } });
  await db.videoAsset.create({ data: { id: assetId, user_id: userId, storage_key: assetId, mime: "video/mp4", size_bytes: 10 } });
  const referenceInput = parseCallInput({ request_id: suffix, motion_asset_id: assetId,
    reference_assets: [{ asset_id: assetId }], prompt: "offline bounded retry", duration: 8, max_credits: 10,
    ...(options.policy === false ? {} : { delivery_policy: "bounded_retry@1" }) });
  const asset = { asset_id: assetId, key: assetId, mime: "video/mp4", size_bytes: 10, sha256: "b".repeat(64) };
  const originalReferences = [0, 1, 2].map(i => ({ asset_id: `image_${i}_${suffix}`, key: `fixture/${suffix}/${i}.png`,
    sha256: String(i + 1).repeat(64), size_bytes: 128, mime: "image/png", role: i === 0 ? "scene" : "detail", label: `Image ${i}` }));
  const preview = parseOriginalCallInput({ input_contract: "video-call-input@2", mode: "original_images",
    reference_assets: originalReferences.map(({ asset_id, role, label }) => ({ asset_id, role, label })),
    prompt: "offline original retry", duration: 6, delivery_policy: "bounded_retry@1" }, true);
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
    resultsMode: "completed" as "completed" | "failed", failure: proof(taskId) as VideoTerminalFailure | undefined };
  const configuration = (id: string) => original ? originalConfiguration(id, 576, 1024) : directConfiguration(id, 704, 1280);
  const runtime: DirectRuntime = { mode: original ? "original_images" : "reference_video", env: { NODE_ENV: "test", VIDEO_EXECUTION_MODE: "formal",
    VIDEO_PAID_GENERATION_ENABLED: "true", VIDEO_WORKER_PAUSED: "false", VIDEO_SINGLE_CALL_QUOTE_CREDITS: "10", VIDEO_ORIGINAL_QUOTE_CREDITS: "10",
    VIDEO_DIRECT_BOUNDED_RETRY_ENABLED: options.enabled === false ? "false" : "true" },
    configuration, credentialConfigured: ref => ref === credentialRef,
    recoveryConfigured: current => current.credentialRef === credentialRef,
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
        if (io.mode === "failed") return { kind: "failed", code: "provider_task_failed", ...(io.failure ? { failure: io.failure } : {}) };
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
  return { id, taskId, runtime, io, snapshot };
}


import { singleCallDeliveryKey } from "../../lib/video/direct/delivery";
test("原创v2 worker最终写入和交付接受5、7秒边界及任意竖屏尺寸", { timeout: 180_000 }, async t => {
  const pg = await startDirectPostgres(), db = pg.db;
  try {
    for (const duration of [5, 6.583333, 7]) await t.test(`原创${duration}秒480x640`, async () => {
      const f = await fixture(db, { mode: "original_images" });
      f.io.mode = "completed";
      f.runtime.collectOutputs = async identity => ({ identityDigest: candidateIdentityDigest(identity), key: candidateKey(identity),
        sha256: "a".repeat(64), sizeBytes: 1024, duration, width: 480, height: 640 });
      await processDirectSingleCall((await f.snapshot()).job, owner, { db, runtime: f.runtime });
      const after = await f.snapshot();
      assert.equal(after.job.status, "completed");
      assert.ok(singleCallDeliveryKey(after.job));
      assert.equal(f.io.submits, 0); assert.equal(f.io.prepares, 0);
      assert.equal(after.ledger.filter(v => v.type === "refund").length, 0);
    });
  } finally { await pg.close(); }
});
