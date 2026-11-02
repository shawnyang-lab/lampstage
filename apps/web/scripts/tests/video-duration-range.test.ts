import test from "node:test";
import assert from "node:assert/strict";
import { parseAnyCallInput, inputDigest, callIdentity, callBillingAuthorized, callBillingPolicy } from "../../lib/video-calls/contract";
import { originalFrozenInputDigest, originalInputDigest, parseOriginalCallInput } from "../../lib/video-calls/original-contract";
import { directValues } from "../../lib/video/direct/production-profile";
import { originalValues } from "../../lib/video/direct/original-profile";
import { hasPublicSingleCallShape } from "../../lib/video-calls/public-status";
import { verifiedSingleCall, videoSettlementFacts } from "../../lib/video-calls/settlement";
import { directAttemptIndex, DIRECT_MAX_ATTEMPTS, DIRECT_RETRY_DELAYS } from "../../lib/video/direct/attempts";
import { directRecoveryTaskId } from "../../lib/video/direct/contracts";
import { directConfiguration } from "../../lib/video/direct/production-profile";
import { frozenCallDigest } from "../../lib/video/direct/digest";
import { DIRECT_SINGLE_CALL_ROUTE } from "../../lib/video/direct/route";
import { parseSixReferencePlan, sixPlanDigest } from "../../lib/video/six-reference-plan";
import { preparedJobDigest, validatePreparedJob } from "../../lib/video/backend-runtime/preparation";
import { validateRenderConsent } from "../../lib/video/consent";
import type { VideoPreparation } from "../../lib/video/backend-runtime/binding";
import type { ReferenceSingleCall } from "../../lib/video-calls/contract";
import type { Prisma } from "@prisma/client";

const reference = (duration: number) => ({ motion_asset_id: "motion", reference_assets: [{ asset_id: "image" }], prompt: "完整动作", duration });
const refs = [1, 2, 3].map(i => ({ asset_id: `image${i}`, key: `images/${i}.png`, sha256: String(i).repeat(64), size_bytes: 10, mime: "image/png" }));
const original = (duration: number) => ({ input_contract: "video-call-input@2", mode: "original_images", reference_assets: refs.map(({ asset_id }) => ({ asset_id })), prompt: "完整动作", duration });
const approvedOriginal = (duration: number) => {
  const preview = parseOriginalCallInput(original(duration), true);
  return { ...preview, request_id: "request", max_credits: 10, review_binding: { version: 1, project_id: "project", revision_id: "revision", script_digest: "a".repeat(64), plan_digest: "b".repeat(64), frozen_input_digest: originalFrozenInputDigest(preview, refs) } };
};

test("两模式预览和新提交接受每个5–15整数，拒绝4、16、小数和非数值", () => {
  for (let duration = 5; duration <= 15; duration++) {
    assert.equal(parseAnyCallInput(reference(duration), true).duration, duration);
    assert.equal(parseAnyCallInput({ ...reference(duration), request_id: "request", max_credits: 10 }).duration, duration);
    assert.equal(parseAnyCallInput(original(duration), true).duration, duration);
    assert.equal(parseAnyCallInput(approvedOriginal(duration)).duration, duration);
  }
  for (const duration of [4, 16, 5.5, 14.9, NaN, Infinity, "5", null]) {
    for (const body of [reference(5), original(5)]) {
      assert.throws(() => parseAnyCallInput({ ...body, duration }, true), /invalid_duration/);
      assert.throws(() => parseAnyCallInput({ ...body, duration, request_id: "request", max_credits: 10 }), /invalid_duration/);
    }
  }
});

test("原创冻结输入拒绝时长变更；报价和预算仍使用同一笔固定调用价格", () => {
  const env = { VIDEO_SINGLE_CALL_QUOTE_CREDITS: "10", VIDEO_ORIGINAL_QUOTE_CREDITS: "12" };
  for (const duration of [5, 15]) {
    const input = parseOriginalCallInput(approvedOriginal(duration));
    assert.match(originalInputDigest(input, refs), /^[a-f0-9]{64}$/);
    assert.throws(() => originalInputDigest({ ...input, duration: duration === 5 ? 15 : 5 }, refs), /review_binding_mismatch/);
    for (const version of [1, 2] as const) {
      const policy = callBillingPolicy(false, env, version === 2);
      const call = { version, quote_credits: policy.credits!, max_credits: policy.credits!, billing: { mode: "standard" as const, charged_credits: policy.credits!, refunded_credits: 0 } };
      assert.equal(callBillingAuthorized(call, false, env), true);
      assert.equal(callBillingAuthorized({ ...call, max_credits: call.max_credits - 1 }, false, env), false);
    }
  }
});

test("两模式供应商参数保留每个5–15整数，不裁短或四舍五入", () => {
  for (let duration = 5; duration <= 15; duration++) {
    assert.equal(directValues({ references: ["image"], video: "motion", prompt: "动作", sourceSeconds: duration, duration }).durationSeconds, String(duration));
    assert.equal(originalValues({ references: ["one", "two", "three"], prompt: "动作", width: 576, height: 1024, duration }).durationSeconds, String(duration));
  }
  for (const duration of [16, 5.5]) {
    assert.throws(() => directValues({ references: ["image"], video: "motion", prompt: "动作", sourceSeconds: 10, duration }));
    assert.throws(() => originalValues({ references: ["one", "two", "three"], prompt: "动作", width: 576, height: 1024, duration }));
  }
});

test("已冻结4秒参考任务保留原摘要、读取、结算和原ID恢复，三次策略不变", () => {
  const input = { ...reference(4), request_id: "historical", max_credits: 0, delivery_policy: "bounded_retry@1" as const } as ReferenceSingleCall["input"];
  const asset = { asset_id: "motion", key: "videos/history/source.mp4", sha256: "a".repeat(64), size_bytes: 10, mime: "video/mp4" };
  const call: ReferenceSingleCall = { version: 1, kind: "single_call", request_id: "historical", input, input_digest: inputDigest(input), motion: asset,
    references: [{ ...asset, asset_id: "image", mime: "image/png" }], quote_credits: 0, max_credits: 0,
    billing: { mode: "internal_test", charged_credits: 0, refunded_credits: 0 }, submission_intent_at: "2026-10-30T00:00:00.000Z", provider_task_id: "historical-task" };
  const id = callIdentity("owner", call.request_id);
  const data = { version: 1, generationMode: "single_call", backendId: DIRECT_SINGLE_CALL_ROUTE, segments: [], imageCalls: 0, singleCall: call,
    directBinding: { ...directConfiguration("account", 704, 1280), version: 1 as const, accountId: "account", credentialRef: "RUNNINGHUB_API_KEY_TEST", attemptId: `${id}:0:0`, inputDigest: call.input_digest,
      callDigest: frozenCallDigest(call), state: "accepted" as const, intentAt: call.submission_intent_at, taskId: call.provider_task_id } };
  const job = { id, user_id: "owner", data: data as unknown as Prisma.JsonValue };
  assert.equal(hasPublicSingleCallShape(call), true);
  assert.equal(verifiedSingleCall(job).input_digest, call.input_digest);
  assert.equal(videoSettlementFacts(job, []).state, "no_charge");
  assert.equal(directAttemptIndex(data, id), 0);
  assert.equal(directRecoveryTaskId(data, id), "historical-task");
  assert.equal(DIRECT_MAX_ATTEMPTS, 3);
  assert.deepEqual(DIRECT_RETRY_DELAYS, [30_000, 120_000]);
});

test("六参考冻结计划、准备校验和预算支持5–15秒并绑定时长", () => {
  for (const duration of [5, 7, 15]) {
    const data = parseSixReferencePlan({ reference_assets: [{ asset_id: "image", role: "start_state", label: "起态" }], segment_plan: [
      { start: 0, source_duration: duration, duration, instructions: "完整动作", before_state: "起态", after_state: "终态" },
    ] });
    data.sourceDuration = duration;
    data.segments[0].clipKey = "videos/job/segments/0/source.mp4";
    data.segments[0].referenceImages![0] = { ...data.segments[0].referenceImages![0], key: "videos/job/segments/0/references/0.png", sha256: "a".repeat(64) };
    const before = sixPlanDigest(data);
    const job = { id: "job", user_id: "owner", source_asset_id: "motion", product_asset_id: "image", instructions: "完整动作", preserve_audio: false, status: "review", phase: "prepare_sixref", lease_owner: null, lease_until: null, data };
    const p = { version: 1, jobId: "job", userId: "owner", mode: "six_references", preparedJobDigest: preparedJobDigest(job),
      materials: [{ kind: "uploaded_asset", assetId: "image" }], segments: [{ index: 0, duration, window: { start: 0, end: duration } }] } as VideoPreparation;
    assert.equal(validatePreparedJob(job, p, true), true);
    assert.equal(validateRenderConsent(data, 10, 10).ok, true);
    assert.equal(validateRenderConsent(data, 9, 10).ok, false);
    data.segments[0].duration = duration === 5 ? 6 : 5;
    assert.notEqual(sixPlanDigest(data), before);
    assert.equal(validatePreparedJob(job, p, true), false);
  }
});
