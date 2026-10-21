import test from "node:test";
import assert from "node:assert/strict";
import { accountCreditSnapshot } from "../../lib/billing/credit-snapshot";

test("账户额度快照只返回真实余额和计费模式，不投射其他账户资料", () => {
  const source = { credit_balance: 25, credits_unlimited: false, unrelated_private_field: "must-not-project" };
  assert.deepEqual(accountCreditSnapshot(source), { mode: "standard", credit_balance: 25, unit: "platform_credits" });
  assert.equal(accountCreditSnapshot({ ...source, credits_unlimited: true }).mode, "internal_test");
  assert.equal(JSON.stringify(accountCreditSnapshot(source)).includes("must-not-project"), false);
});

test("损坏的账户快照不能用零余额或默认免扣掩盖", () => {
  assert.throws(() => accountCreditSnapshot({ credit_balance: NaN, credits_unlimited: true }), /invalid_credit_snapshot/);
  assert.throws(() => accountCreditSnapshot({ credit_balance: 25, credits_unlimited: null as unknown as boolean }), /invalid_credit_snapshot/);
});
