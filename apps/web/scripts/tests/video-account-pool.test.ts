import test from "node:test";
import assert from "node:assert/strict";
import { cooldownMs, planCapacity, selectPoolAccount, skipReason, type VideoPoolAccount } from "../../lib/video/account-pool";

const NOW = new Date("2026-10-22T00:00:00Z");

function account(overrides: Partial<VideoPoolAccount> = {}): VideoPoolAccount {
  return {
    id: "runninghub.account01",
    provider: "runninghub",
    label: "账号 01",
    credentialRef: "RUNNINGHUB_API_KEY_01",
    enabled: true,
    health: "ok",
    cooldownUntil: null,
    maxConcurrency: 5,
    weight: 100,
    capabilities: ["single_call", "sixref"],
    activePermits: 0,
    unknownPermits: 0,
    lastErrorAt: null,
    ...overrides,
  };
}

test("未启用、未配密钥、能力不匹配、健康异常的账号都被跳过", () => {
  assert.equal(skipReason(account({ enabled: false }), "single_call", NOW), "disabled");
  assert.equal(skipReason(account({ credentialRef: null }), "single_call", NOW), "credential_missing");
  assert.equal(skipReason(account({ capabilities: [] }), "single_call", NOW), "capability_missing");
  assert.equal(skipReason(account({ health: "auth_failed" }), "single_call", NOW), "health_not_ok");
  assert.equal(skipReason(account({ cooldownUntil: new Date(NOW.getTime() + 60_000) }), "single_call", NOW), "cooling");
  assert.equal(skipReason(account(), "single_call", NOW), null);
});

test("有未核清名额的账号不会被选中", () => {
  const selection = selectPoolAccount([account({ unknownPermits: 1 })], "single_call", NOW);
  assert.equal(selection, null);
  assert.equal(skipReason(account({ unknownPermits: 1 }), "single_call", NOW), "unresolved_permit");
});

test("并发已满的账号不会被选中", () => {
  const selection = selectPoolAccount([account({ activePermits: 5 })], "single_call", NOW);
  assert.equal(selection, null);
  assert.equal(skipReason(account({ activePermits: 5 }), "single_call", NOW), "no_free_slot");
});

test("优先选空闲比例高的账号", () => {
  const busy = account({ id: "a", activePermits: 4, maxConcurrency: 5 });
  const idle = account({ id: "b", activePermits: 0, maxConcurrency: 5 });
  const selection = selectPoolAccount([busy, idle], "single_call", NOW);
  assert.equal(selection?.account.id, "b");
});

test("空闲比例相同时按权重选，权重高的优先", () => {
  const light = account({ id: "a", weight: 50 });
  const heavy = account({ id: "b", weight: 200 });
  const selection = selectPoolAccount([light, heavy], "single_call", NOW);
  assert.equal(selection?.account.id, "b");
});

test("轮转序号让账号依次被选中，避免固定偏向一个", () => {
  const a = account({ id: "a" });
  const b = account({ id: "b" });
  const first = selectPoolAccount([a, b], "single_call", NOW, new Set(), 0);
  const second = selectPoolAccount([a, b], "single_call", NOW, new Set(), 1);
  assert.equal(first?.account.id, "a");
  assert.equal(second?.account.id, "b");
});

test("被排除的账号不会被选中", () => {
  const selection = selectPoolAccount([account({ id: "a" }), account({ id: "b" })], "single_call", NOW, new Set(["a"]));
  assert.equal(selection?.account.id, "b");
  assert.ok(selection?.skipped.some(s => s.id === "a" && s.reason === "excluded"));
});

test("全部候选都不可用时返回 null 而不是抛错", () => {
  const selection = selectPoolAccount([
    account({ id: "a", enabled: false }),
    account({ id: "b", health: "quarantined" }),
  ], "single_call", NOW);
  assert.equal(selection, null);
});

test("冷却退避指数增长并封顶 2 小时", () => {
  assert.equal(cooldownMs(1), 5 * 60_000);
  assert.equal(cooldownMs(2), 10 * 60_000);
  assert.equal(cooldownMs(3), 20 * 60_000);
  assert.equal(cooldownMs(99), 2 * 60 * 60_000);
});

test("容量规划只作提示，不参与选号", () => {
  const plan = planCapacity([
    account({ id: "a", activePermits: 2 }),
    account({ id: "b", enabled: false, activePermits: 0 }),
  ], NOW);
  assert.equal(plan.find(p => p.id === "a")?.free, 3);
  assert.equal(plan.find(p => "a")?.usable, true);
  assert.equal(plan.find(p => p.id === "b")?.usable, false);
});
