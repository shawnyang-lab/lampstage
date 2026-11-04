import test from "node:test";
import assert from "node:assert/strict";
import { parseCallInput } from "../../lib/video-calls/contract";
import { parseOriginalCallInput } from "../../lib/video-calls/original-contract";
import { publicSingleCallText } from "../../lib/video-calls/public-status";

const input = { motion_asset_id: "motion", reference_assets: [{ asset_id: "ref" }], prompt: "test", duration: 6 };
test("新策略显式接受，旧策略和默认单次身份不变", () => {
  assert.equal(parseCallInput({ ...input, delivery_policy: "bounded_retry@2" }, true).delivery_policy, "bounded_retry@2");
  assert.equal(parseCallInput({ ...input, delivery_policy: "bounded_retry@1" }, true).delivery_policy, "bounded_retry@1");
  assert.equal(parseCallInput(input, true).delivery_policy, undefined);
  assert.throws(() => parseCallInput({ ...input, delivery_policy: "bounded_retry@3" }, true));
});
test("原创模式接受显式8次策略", () => {
  assert.equal(parseOriginalCallInput({ input_contract: "video-call-input@2", mode: "original_images", prompt: "test", duration: 6,
    reference_assets: [{ asset_id: "a" }, { asset_id: "b" }, { asset_id: "c" }], delivery_policy: "bounded_retry@2" }, true).delivery_policy, "bounded_retry@2");
});
test("容量耗尽只展示安全客户文案", () => {
  assert.equal(publicSingleCallText("model_at_capacity", "error"), "model_at_capacity");
  assert.equal(publicSingleCallText("模型处于使用高峰期，请耐心等候", "stage"), "模型处于使用高峰期，请耐心等候");
});
