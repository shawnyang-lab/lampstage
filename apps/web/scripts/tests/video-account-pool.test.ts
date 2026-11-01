import test from "node:test";
import assert from "node:assert/strict";
import { cooldownExpired, cooldownMs, planCapacity, selectPoolAccount, skipReason, type VideoPoolAccount } from "../../lib/video/account-pool";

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

test("冷却中的账号被跳过，冷却到期后自动恢复可用", () => {
  const future = new Date(NOW.getTime() + 60_000);
  const past = new Date(NOW.getTime() - 60_000);
  // 冷却未到期：跳过。
  const cooling = account({ health: "cooling", cooldownUntil: future });
  assert.equal(cooldownExpired(cooling, NOW), false);
  assert.notEqual(skipReason(cooling, "single_call", NOW), null);
  assert.equal(selectPoolAccount([cooling], "single_call", NOW), null);
  // 冷却已到期：health 仍写着 cooling，但视为可用。
  const recovered = account({ health: "cooling", cooldownUntil: past });
  assert.equal(cooldownExpired(recovered, NOW), true);
  assert.equal(skipReason(recovered, "single_call", NOW), null);
  assert.equal(selectPoolAccount([recovered], "single_call", NOW)?.account.id, recovered.id);
});

test("只有冷却会自动恢复，人工隔离、余额不足、密钥失效都不会", () => {
  const past = new Date(NOW.getTime() - 60_000);
  for (const health of ["quarantined", "insufficient_funds", "auth_failed"] as const) {
    const stuck = account({ health, cooldownUntil: past });
    assert.equal(cooldownExpired(stuck, NOW), false, `${health} 不该被当作冷却到期`);
    assert.equal(skipReason(stuck, "single_call", NOW), "health_not_ok", `${health} 不该自动恢复`);
  }
});

test("不同能力的账号互不混用", () => {
  const sixrefOnly = account({ id: "sixref-only", capabilities: ["sixref"] });
  const singleOnly = account({ id: "single-only", capabilities: ["single_call"] });
  assert.equal(selectPoolAccount([sixrefOnly, singleOnly], "single_call", NOW)?.account.id, "single-only");
  assert.equal(selectPoolAccount([sixrefOnly, singleOnly], "sixref", NOW)?.account.id, "sixref-only");
  assert.equal(selectPoolAccount([sixrefOnly], "single_call", NOW), null);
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
