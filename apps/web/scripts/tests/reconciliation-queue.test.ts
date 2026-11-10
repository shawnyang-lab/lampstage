import assert from "node:assert/strict";
import test from "node:test";
import { buildReconciliationItem, buildReconciliationQueue, RECONCILIATION_ALERT_AFTER_SECONDS } from "../../lib/video/reconciliation-queue";

const base = {
  attempt_id: "job:0:0", job_id: "job", segment_index: 0, status: "unknown" as const,
  unknown_at: "2026-11-10T00:00:00.000Z", created_at: "2026-11-10T00:00:00.000Z", backend_id: null,
  account_id: "account", provider: "runninghub", account_health: "quarantined", account_enabled: true,
  account_last_error: "submission_unknown", job_status: "attention", job_phase: "render",
  job_stage: "生成状态待核对，不会自动重投", job_updated_at: "2026-11-10T00:00:01.000Z",
};

test("unknown permit进入独立reconciliation队列，不改变任务或处置动作", () => {
  const item = buildReconciliationItem(base, Date.parse("2026-11-10T00:05:00.000Z"));
  assert.equal(item.queue, "reconciliation");
  assert.equal(item.state, "awaiting_manual_reconciliation");
  assert.equal(item.severity, "warning");
  assert.equal(item.job_status, "attention");
  assert.equal(item.action, "read_provider_status_then_resolve_manually");
});

test("超过告警阈值只升级告警，不自动释放或重试", () => {
  const now = Date.parse("2026-11-10T00:00:00.000Z") + (RECONCILIATION_ALERT_AFTER_SECONDS + 1) * 1000;
  const item = buildReconciliationItem(base, now);
  assert.equal(item.state, "alert_due");
  assert.equal(item.severity, "urgent");
  assert.equal(item.action, "read_provider_status_then_resolve_manually");
});

test("队列按最早unknown时间排序", () => {
  const later = { ...base, attempt_id: "later:0:0", unknown_at: "2026-11-10T00:02:00.000Z" };
  assert.deepEqual(buildReconciliationQueue([later, base]).map(item => item.attempt_id), [base.attempt_id, later.attempt_id]);
});
