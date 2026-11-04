import assert from "node:assert/strict";
import test from "node:test";
import { adminAttempts, adminRetryAlert } from "../../lib/video/admin-operations";

const detail = { version: 1, code: "model_at_capacity", jobId: "vc_123", attemptId: "vc_123:0:7", taskId: "123456",
  policy: "bounded_retry@2", attempts: 8, reason: "model_capacity", severity: "urgent", observedAt: "2026-11-02T09:00:00.000Z" };

test("紧急告警仅接受完整匹配的持久审计并输出白名单字段", () => {
  const row = { id: "retry_exhausted:vc_123", action: "alert:retry_exhausted", created_at: new Date("2026-11-02T09:01:00.000Z"),
    detail: JSON.stringify({ ...detail, secret: "must-not-leak" }) };
  assert.deepEqual(adminRetryAlert(row), { id: row.id, job_id: "vc_123", attempt_id: "vc_123:0:7", task_id: "123456",
    code: "model_at_capacity", attempts: 8, reason: "model_capacity", severity: "urgent", observed_at: detail.observedAt });
  assert.equal(adminRetryAlert({ ...row, id: "retry_exhausted:other" }), null);
  assert.equal(adminRetryAlert({ ...row, detail: JSON.stringify({ ...detail, attempts: 3 }) }), null);
  assert.equal(adminRetryAlert({ ...row, detail: JSON.stringify({ ...detail, code: "arbitrary" }) }), null);
  assert.equal(adminRetryAlert({ ...row, detail: "not-json" }), null);
});

test("历史尝试只投影允许的终态原因", () => {
  const data = { directAttempts: { failures: [{ binding: { attemptId: "vc_123:0:0", taskId: "123456" },
    failure: { taskId: "123456", reason: "execution_timeout", observedAt: detail.observedAt, raw: "must-not-leak" } },
    { binding: { attemptId: "vc_123:0:1", taskId: "654321" }, failure: { taskId: "wrong", reason: "model_timeout", observedAt: detail.observedAt } }] },
    directAdminDiagnostic: { version: 1, taskId: "123456", attemptId: "vc_123:0:0", stage: "collection", raw: "must-not-leak" } };
  const attempts = adminAttempts(data);
  assert.equal(attempts[0].failure_reason, "execution_timeout");
  assert.equal(attempts[1].failure_reason, null);
  assert.equal(JSON.stringify(attempts).includes("must-not-leak"), false);
});
