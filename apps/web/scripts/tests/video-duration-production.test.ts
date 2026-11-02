import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { createHash } from "node:crypto";
import { createProductionDirectState } from "../../lib/video/direct/production-factory";
import { DIRECT_BINDINGS, DIRECT_ASPECT_RATIO, matchingPublishedSchema } from "../../lib/video/direct/production-profile";
import { ORIGINAL_BINDINGS, matchingOriginalPublishedSchema } from "../../lib/video/direct/original-profile";
import { parseCallInput, inputDigest, type SingleCall } from "../../lib/video-calls/contract";
import { parseOriginalCallInput, originalFrozenInputDigest, originalInputDigest } from "../../lib/video-calls/original-contract";
import { GET as capabilities } from "../../app/api/v1/capabilities/route";
import { MCP_TOOLS } from "../../lib/mcp-tools";

// 按官方节点结构构造离线响应；这里的数值范围来自2026-11-02认证只读白名单证据。
function schema(original: boolean, maximum = 15, step = .1) {
  return (original ? ORIGINAL_BINDINGS : DIRECT_BINDINGS).map(b => {
    const base = { nodeId: b.nodeId, fieldName: b.fieldName, fieldValue: "None" };
    if (b.inputKey.startsWith("image")) return { ...base, fieldType: "IMAGE" };
    if (b.inputKey === "video") return { ...base, fieldType: "VIDEO" };
    if (b.inputKey === "prompt") return { ...base, fieldType: "STRING" };
    if (b.inputKey === "aspectRatio") return { ...base, fieldType: "LIST", fieldData: JSON.stringify(original ? [["9:16"], {}] : ["COMBO", { options: [DIRECT_ASPECT_RATIO] }]) };
    if (b.inputKey === "durationMode") return { ...base, fieldType: "SWITCH", fieldData: JSON.stringify([{ index: 1 }]) };
    const type = ["sourceSeconds", "height", "width"].includes(b.inputKey) ? "INT" : "FLOAT";
    const range = b.inputKey === "durationSeconds" ? { min: original ? 0 : -9223372036854776000, max: maximum, step }
      : b.inputKey === "sourceSeconds" ? { min: 1, max: 31, step: 1 }
      : ["height", "width"].includes(b.inputKey) ? { min: 32, max: 4096, step: 32 }
      : { min: 0, max: 2, step: .1 };
    return { ...base, fieldType: type, fieldData: JSON.stringify([type, range]) };
  });
}

test("两模式只读schema必须覆盖5–15整数；旧8秒上限与不兼容步长均关闭新提交", () => {
  for (const original of [false, true]) {
    const matches = original ? matchingOriginalPublishedSchema : matchingPublishedSchema;
    assert.equal(matches(schema(original)), true);
    assert.equal(matches(schema(original, 8)), false);
    assert.equal(matches(schema(original, 15, 2)), false);
  }
});

test("capabilities和已有MCP分段schema公布同一连续5–15范围", async () => {
  const expected = Array.from({ length: 11 }, (_, i) => i + 5);
  const body = await capabilities().json();
  const call = body.capabilities.find((entry: { id: string }) => entry.id === "video.single_call");
  assert.deepEqual(call.limits.durations_seconds, expected);
  assert.deepEqual(call.modes.original_images.durations_seconds, expected);
  assert.deepEqual(call.modes.reference_video.durations_seconds, expected);
  assert.equal(call.modes.reference_video.input_contract, undefined);
  assert.deepEqual(call.modes.reference_video.omitted_request_fields, ["input_contract", "mode"]);
  const tool = MCP_TOOLS.find(tool => tool.name === "create_video_job")!;
  assert.deepEqual(tool.inputSchema.properties.segment_plan?.items.properties.duration.enum, expected);
});

test("正式worker装配到上传参数：两模式5和15秒逐值保留且不发送生成请求", async () => {
  for (const original of [false, true]) for (const duration of [5, 15]) {
    const mode = original ? "original_images" as const : "reference_video" as const;
    const bytes = await Promise.all([1, 2, 3].map(i => sharp({ create: { width: 16, height: 16, channels: 3, background: { r: i * 40, g: 10, b: 20 } } }).png().toBuffer()));
    const sha256 = (value: Buffer) => createHash("sha256").update(value).digest("hex");
    const refs = bytes.map((value, i) => ({ asset_id: `image${i}`, key: `videos/job/single-call/reference${i}.png`, sha256: sha256(value), size_bytes: value.length, mime: "image/png" }));
    const motionBytes = Buffer.from("offline-motion");
    const motion = { asset_id: "motion", key: "videos/job/single-call/motion.mp4", sha256: sha256(motionBytes), size_bytes: motionBytes.length, mime: "video/mp4" };
    const all = new Map([[motion.key, motionBytes], ...refs.map((r, i) => [r.key, bytes[i]] as const)]);
    let uploads = 0;
    const state = await createProductionDirectState({ mode,
      env: { NODE_ENV: "test", VIDEO_EXECUTION_MODE: "formal", VIDEO_DEFAULT_BACKEND: "single_call=runninghub-direct", VIDEO_DIRECT_SINGLE_CALL_ENABLED: "true",
        VIDEO_DIRECT_OUTPUT_WIDTH: "704", VIDEO_DIRECT_OUTPUT_HEIGHT: "1280", VIDEO_DIRECT_DOWNLOAD_HOSTS: "media.example.invalid",
        VIDEO_ORIGINAL_BACKEND: "runninghub-direct", VIDEO_ORIGINAL_ENABLED: "true", VIDEO_ORIGINAL_OUTPUT_WIDTH: "576", VIDEO_ORIGINAL_OUTPUT_HEIGHT: "1024", VIDEO_ORIGINAL_DOWNLOAD_HOSTS: "media.example.invalid",
        RUNNINGHUB_API_KEY_DURATION_OFFLINE: "offline-fixture-value" },
      accounts: async () => [{ id: "account", provider: "runninghub", credential_ref: "RUNNINGHUB_API_KEY_DURATION_OFFLINE", enabled: true, health: "ok", cooldown_until: null, max_concurrency: 1, capabilities: [original ? "original_images" : "single_call"], unknownPermits: 0 }],
      storage: { putIfAbsent: async () => { throw new Error("unexpected_storage_write"); }, read: async () => null },
      mediaReady: async () => true,
      readAsset: async asset => { const value = all.get(asset.key); assert.ok(value); return value; },
      probeSource: async () => ({ duration, width: 720, height: 1280, hasAudio: true, audioCodec: "aac", videoCodec: "h264", fps: 30 }),
      fetch: async (url, init) => {
        const pathname = new URL(url).pathname;
        if (pathname === "/api/webapp/apiCallDemo") {
          assert.equal(init?.method, "GET");
          return Response.json({ code: 0, data: { nodeInfoList: schema(original) } });
        }
        assert.equal(pathname, "/openapi/v2/media/upload/binary");
        assert.equal(init?.method, "POST");
        uploads++;
        return Response.json({ code: 0, data: { fileName: `offline/file${uploads}.png` } });
      },
    });
    assert.equal(state.readiness.ready, true, state.readiness.reasons.join(","));
    assert.ok(state.runtime);
    try {
      const input = parseCallInput({ request_id: "request", max_credits: 0, motion_asset_id: "motion", reference_assets: refs.map(({ asset_id }) => ({ asset_id })), prompt: "完整动作", duration });
      const preview = parseOriginalCallInput({ input_contract: "video-call-input@2", mode: "original_images", reference_assets: input.reference_assets, prompt: input.prompt, duration }, true);
      const approved = parseOriginalCallInput({ ...preview, request_id: "request", max_credits: 0, review_binding: { version: 1, project_id: "project", revision_id: "revision", script_digest: "a".repeat(64), plan_digest: "b".repeat(64), frozen_input_digest: originalFrozenInputDigest(preview, refs) } });
      const common = { kind: "single_call" as const, request_id: "request", quote_credits: 0, max_credits: 0, references: refs, billing: { mode: "internal_test" as const, charged_credits: 0, refunded_credits: 0 } };
      const call: SingleCall = original ? { ...common, version: 2, input: approved, input_digest: originalInputDigest(approved, refs) }
        : { ...common, version: 1, input, input_digest: inputDigest(input), motion };
      const binding = { ...state.runtime.configuration("account"), version: 1 as const, accountId: "account", credentialRef: "RUNNINGHUB_API_KEY_DURATION_OFFLINE", attemptId: "job:0:0", inputDigest: call.input_digest, callDigest: "a".repeat(64), state: "bound" as const };
      const prepared = await state.runtime.prepare(call, binding);
      assert.equal(prepared.values.durationSeconds, String(duration));
      assert.equal(uploads, original ? 3 : 4);
    } finally { state.runtime.cancel?.(); }
  }
});
