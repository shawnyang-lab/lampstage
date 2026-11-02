import test from "node:test";
import assert from "node:assert/strict";
import { matchesDirectOutput } from "../../lib/video/direct/output-contract";
import { collectDirectOutputs } from "../../lib/video/direct/production-outputs";
import type { CollectorIdentity, StoredCandidate } from "../../lib/video/backend-runtime/collector";

const identity: CollectorIdentity = { userId: "offline-user", jobId: "offline-job", inputDigest: "a".repeat(64),
  segmentIndex: 0, attempt: 0, requestedDuration: 6, width: 720, height: 1280, outputPolicy: "portrait-fit-pad-v2" };

test("六秒输出接受5和7秒边界及6.583333秒，拒绝略超边界", () => {
  for (const outputPolicy of [identity.outputPolicy, undefined]) {
    const id = { ...identity, outputPolicy };
    for (const duration of [5, 6, 6.583333, 7]) assert.equal(matchesDirectOutput(id, { duration, width: 832, height: 1440 }), true);
    for (const duration of [4.999999, 7.000001, 0, NaN, Infinity]) assert.equal(matchesDirectOutput(id, { duration, width: 832, height: 1440 }), false);
  }
});

test("有效竖屏无需精确尺寸或9:16；横屏、方形和非法尺寸拒收", () => {
  for (const outputPolicy of [identity.outputPolicy, undefined]) {
    const id = { ...identity, outputPolicy };
    for (const [width, height] of [[144, 256], [480, 640], [832, 1440], [1000, 1001], [1080, 1920]])
      assert.equal(matchesDirectOutput(id, { duration: 6, width, height }), true);
    for (const [width, height] of [[1642, 1440], [720, 720], [0, 1280], [720.5, 1280], [8192, 8193], [4000, 5000]])
      assert.equal(matchesDirectOutput(id, { duration: 6, width, height }), false);
  }
});

test("实际收取/持久化回读覆盖两种worker模式与±1边界", async () => {
  for (const outputPolicy of [identity.outputPolicy, undefined]) for (const duration of [5, 6.583333, 7]) {
    const id = { ...identity, outputPolicy }, objects = new Map<string, StoredCandidate>();
    const receipt = await collectDirectOutputs({
      storage: { read: async key => objects.get(key) ?? null, putIfAbsent: async (key, value) => {
        if (objects.has(key)) return "exists"; objects.set(key, value); return "created";
      } },
      transport: { resolveAddresses: async () => ["203.0.113.1"], request: async () => ({ status: 200,
        body: (async function* () { yield Buffer.from("source"); })() }) },
      media: { inspect: async bytes => ({ duration, width: Buffer.from(bytes).toString() === "source" ? 480 : 720,
        height: Buffer.from(bytes).toString() === "source" ? 640 : 1280, rotation: 0, sampleAspectRatio: 1 }) },
      normalize: async () => Buffer.from("normalized"),
      policy: { allowedHosts: ["offline.example"], allowAddress: () => true, maxBytes: 10000, timeoutMs: 1000,
        durationToleranceSeconds: 1 },
    }, id, [{ mediaType: "video", downloadUrl: "https://offline.example/output.mp4", expiresAt: null }], () => {});
    assert.equal(receipt.duration, duration);
    assert.equal(receipt.width, outputPolicy ? 720 : 480);
    assert.equal(receipt.height, outputPolicy ? 1280 : 640);
    assert.equal(objects.size, outputPolicy ? 2 : 1);
  }
});
