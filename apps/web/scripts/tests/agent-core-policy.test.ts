import assert from "node:assert/strict";
import test from "node:test";
import { transitionRun, isTerminal } from "../../lib/agent/state-machine";
import { digest, validatePrivateJson, validateBudget } from "../../lib/agent/policy";

test("状态机允许等待恢复，拒绝非法边与终态重开", () => {
  assert.equal(transitionRun("queued", "running"), "running");
  assert.equal(transitionRun("running", "waiting_job"), "waiting_job");
  assert.equal(transitionRun("waiting_job", "running"), "running");
  assert.throws(() => transitionRun("queued", "completed"), /invalid_transition/);
  for (const status of ["completed", "failed", "cancelled"] as const) {
    assert.equal(isTerminal(status), true);
    assert.throws(() => transitionRun(status, "running"), /invalid_transition/);
    assert.throws(() => transitionRun(status, status), /invalid_transition/);
  }
  assert.throws(() => transitionRun("cancel_requested", "running"), /invalid_transition/);
});

test("计划摘要与对象键顺序无关，但绑定全部输入和报价", () => {
  assert.equal(digest({ b: 2, a: 1 }), digest({ a: 1, b: 2 }));
  assert.notEqual(digest({ input: "a", quote: 1 }), digest({ input: "b", quote: 1 }));
  assert.notEqual(digest({ input: "a", quote: 1 }), digest({ input: "a", quote: 2 }));
});

test("身份、审批与凭据字段不能混入模型参数或恢复记录", () => {
  for (const input of [
    { user_id: "other" }, { nested: { userId: "other" } }, { approved: true },
    { endpoint: "https://evil.example" }, { token: "fake-secret" }, { accessToken: "fake-secret" }, { cookie: "fake-cookie" },
    { reference: "https://example.test/x?X-Amz-Signature=fake" },
    { reference: "https://example.test/x?X-Goog-Signature=fake" },
  ]) assert.throws(() => validatePrivateJson(input), /unsafe_private_data/);
  validatePrivateJson({ assetRef: "asset-1", instruction: "private prompt" });
});

test("预算只接受已定义单位的非负安全整数", () => {
  validateBudget({ usd_micros: 1, image_credit: 2 });
  for (const budget of [{ image_credit: -1 }, { usd_micros: 0.1 }, { image_credit: Infinity }, { usd: 5 }]) {
    assert.throws(() => validateBudget(budget), /invalid_budget/);
  }
});
