import assert from "node:assert/strict";
import test from "node:test";
import { compileModelRequest, MODEL_COMPILER_VERSION, snapshotModelRequest } from "../../lib/agent-model-runtime/compiler";
import { validateMessages } from "../../lib/agent-model/validation";
import type { ModelRequest } from "../../lib/agent/model-client";

const uuid = (digit: string) => `${digit.repeat(8)}-${digit.repeat(4)}-4${digit.repeat(3)}-8${digit.repeat(3)}-${digit.repeat(12)}`;
function request(): ModelRequest {
  return {
    turnId: uuid("1"),
    plan: { revision: 1, pricingVersion: "price-v1", actions: [
      { actionKey: "image", toolName: "image.generate", input: { subject: "chair", style: { b: 2, a: 1 } }, quote: { image_credit: 1 }, requiresApproval: true },
    ] },
    history: [{
      modelTurnId: uuid("2"), assistantText: "Rendered the earlier image.",
      calls: [{ toolCallId: "call-1", actionKey: "old-image", toolName: "image.generate", input: { subject: "old" }, stepKey: "old-image" }],
      results: [{ toolCallId: "call-1", stepKey: "old-image", attemptId: uuid("3"), outcome: { kind: "succeeded", output: { image: { z: 3, a: "asset-1" } }, usage: { image_credit: 1 } } }],
    }],
  };
}

test("编译固定指令及完整、规范化的私有历史", () => {
  const source = request();
  const messages = compileModelRequest(source);
  assert.equal(MODEL_COMPILER_VERSION, "agent-model-compiler-v1");
  assert.equal(messages.length, 2);
  assert.deepEqual(messages.map(m => m.role), ["system", "user"]);
  assert.match(messages[0].content, /ModelReply/);
  assert.match(messages[0].content, /JSON/);
  assert.ok(Object.isFrozen(messages) && messages.every(Object.isFrozen));
  assert.deepEqual(validateMessages(messages), messages);
  const payload = JSON.parse(messages[1].content);
  assert.equal(payload.version, MODEL_COMPILER_VERSION);
  assert.equal(payload.history[0].results[0].outcome.output.image.a, "asset-1");
  source.history[0].results[0].outcome = { kind: "failed", code: "changed", disposition: "charged" };
  assert.equal(JSON.parse(messages[1].content).history[0].results[0].outcome.kind, "succeeded");
});

test("键枚举顺序无影响，数据变化改变消息", () => {
  const first = request();
  const equivalent = request();
  equivalent.plan.actions[0].input = { style: { a: 1, b: 2 }, subject: "chair" };
  equivalent.history[0].results[0].outcome = { kind: "succeeded", usage: { image_credit: 1 }, output: { image: { a: "asset-1", z: 3 } } };
  assert.deepEqual(compileModelRequest(first), compileModelRequest(equivalent));
  equivalent.plan.actions[0].input = { subject: "table", style: { a: 1, b: 2 } };
  assert.notEqual(compileModelRequest(first)[1].content, compileModelRequest(equivalent)[1].content);
});

test("仅接收完整、一一对应的终态历史", () => {
  const missing = request(); missing.history[0].results = [];
  const duplicate = request(); duplicate.history[0].results.push(duplicate.history[0].results[0]);
  const mismatched = request(); mismatched.history[0].results[0].toolCallId = "wrong";
  const unfinished = request(); unfinished.history[0].results[0].outcome = { kind: "pending", jobId: "job", nextCheckAt: 0 };
  for (const candidate of [missing, duplicate, mismatched, unfinished])
    assert.throws(() => compileModelRequest(candidate), /invalid_model_request/);
});

test("拒绝访问器、稀疏数组、继承属性和不安全私有内容", () => {
  const getter = request();
  Object.defineProperty(getter.plan.actions[0].input, "subject", { enumerable: true, get() { throw new Error("getter was called"); } });
  const sparse = request(); sparse.history = new Array(1);
  const unsafe = request(); unsafe.plan.actions[0].input = { token: "private" };
  const inherited = request(); inherited.history[0].results[0].outcome = Object.create({ kind: "succeeded" });
  for (const candidate of [getter, sparse, unsafe, inherited])
    assert.throws(() => compileModelRequest(candidate), /invalid_model_request/);
});

test("超界拒绝且不截断", () => {
  const oversize = request(); oversize.history[0].assistantText = "x".repeat(33_000);
  assert.throws(() => compileModelRequest(oversize), /model_request_too_large/);
});

test("请求快照递归冻结且与源对象之后的变更隔离", () => {
  const source = request();
  const frozen = snapshotModelRequest(source);
  const before = compileModelRequest(frozen);
  assert.ok(Object.isFrozen(frozen));
  assert.ok(Object.isFrozen(frozen.plan.actions[0].input.style));
  assert.ok(Object.isFrozen(frozen.history[0].results[0].outcome));
  source.plan.actions[0].input = { subject: "changed" };
  source.history[0].results[0].outcome = { kind: "failed", code: "changed", disposition: "charged" };
  assert.deepEqual(compileModelRequest(frozen), before);
  assert.notDeepEqual(compileModelRequest(source), before);
});

test("快照拒绝getter但不求值", () => {
  const source = request();
  let invoked = false;
  Object.defineProperty(source.plan.actions[0].input, "subject", { enumerable: true, get() { invoked = true; return "chair"; } });
  assert.throws(() => snapshotModelRequest(source), /invalid_model_request/);
  assert.equal(invoked, false);
});
