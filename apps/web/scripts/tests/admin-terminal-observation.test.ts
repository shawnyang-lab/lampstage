import assert from "node:assert/strict";
import test from "node:test";
import { adminAttempts, adminDiagnosis } from "../../lib/video/admin-operations";

const taskId = "2117461910722150401";
const attemptId = "vc_example:0:0";
const intentAt = "2026-11-03T01:00:00.000Z";
const observedAt = "2026-11-03T01:05:00.000Z";

function failedJob(bindingOverrides: Record<string, unknown> = {}, dataOverrides: Record<string, unknown> = {}) {
  return {
    singleCall: { provider_task_id: taskId },
    directBinding: {
      taskId, attemptId, intentAt, state: "failed", failedObservedAt: observedAt,
      failedObservedReason: "provider_task_failed", ...bindingOverrides,
    },
    ...dataOverrides,
  };
}

test("current direct attempt reports a matched terminal provider failure", () => {
  const data = failedJob({ failedObservedReason: "model_timeout" });
  const current = adminAttempts(data).find(attempt => attempt.current && attempt.source === "direct");
  assert.equal(current?.provider_observation, "failed_observed");
  assert.equal(current?.observed_at, observedAt);
  const diagnosis = adminDiagnosis(data, "failed");
  assert.equal(diagnosis.code, "provider_failed");
  assert.equal(diagnosis.provider_failed_observed, true);
  assert.equal(diagnosis.provider_completed_observed, false);
  assert.match(diagnosis.label, /模型.*超时/);
});

test("invalid identity, timestamp, or reason cannot imply provider failure", () => {
  const invalid = [
    { taskId: "bad task id" },
    { attemptId: "bad attempt id" },
    { failedObservedAt: "invalid" },
    { failedObservedAt: "2026-11-03T00:59:59.000Z" },
    { failedObservedReason: "arbitrary_provider_message" },
    { state: "unknown" },
  ];
  for (const overrides of invalid) {
    const data = failedJob(overrides);
    assert.equal(adminDiagnosis(data, "failed").code, "needs_evidence");
    assert.equal(adminAttempts(data).find(attempt => attempt.current)?.provider_observation, "unverified");
  }
  const mismatchedCall = failedJob({}, { singleCall: { provider_task_id: "other-task" } });
  assert.equal(adminDiagnosis(mismatchedCall, "failed").code, "needs_evidence");
  assert.equal(adminAttempts(mismatchedCall)[0].provider_observation, "unverified");
  for (const providerTaskId of [undefined, "invalid task id"]) {
    const missingOrInvalidCall = failedJob({}, { singleCall: { provider_task_id: providerTaskId } });
    assert.equal(adminDiagnosis(missingOrInvalidCall, "failed").code, "needs_evidence");
    assert.equal(adminAttempts(missingOrInvalidCall)[0].provider_observation, "unverified");
  }
});

test("quality rejection keeps priority over a recorded terminal failure", () => {
  const data = failedJob({}, { directOutputRejection: { taskId, observedAt, reason: "no_matching_output" } });
  assert.equal(adminDiagnosis(data, "failed").code, "output_contract_rejected");
});

test("historical failed attempts do not gain a terminal observation from state alone", () => {
  const data = failedJob({ failedObservedAt: undefined, failedObservedReason: undefined }, {
    directAttempts: { failures: [{ binding: { taskId: "12345", attemptId: "vc_example:0:old", state: "failed" }, failure: {} }] },
  });
  const attempts = adminAttempts(data);
  assert.equal(attempts[0].provider_observation, "unverified");
  assert.equal(attempts[1].provider_observation, "unverified");
  const diagnosis = adminDiagnosis(data, "failed");
  assert.equal(diagnosis.code, "needs_evidence");
  assert.match(diagnosis.label, /平台已记录失败.*供应商终态.*未留存/);
});

test("a mismatched historical task does not display its timestamp as observation", () => {
  const data = failedJob({ failedObservedAt: undefined, failedObservedReason: undefined }, {
    directAttempts: { failures: [{ binding: { taskId: "12345", state: "failed" },
      failure: { taskId: "67890", observedAt } }] },
  });
  assert.equal(adminAttempts(data)[0].provider_observation, "unverified");
  assert.equal(adminAttempts(data)[0].observed_at, null);
});

test("completed output remains complete without inventing a provider observation", () => {
  const data = { singleCall: { provider_task_id: taskId, output: { key: "private-output" } },
    directBinding: { taskId, attemptId, intentAt, state: "completed" } };
  assert.equal(adminAttempts(data)[0].provider_observation, "unverified");
  assert.equal(adminAttempts(data)[0].observed_at, null);
  assert.equal(adminDiagnosis(data, "completed").code, "platform_completed");
});

test("terminal failure projection never returns provider messages or URLs", () => {
  const data = failedJob({}, { providerMessage: "SECRET_PROVIDER_MESSAGE", providerUrl: "https://private.example.invalid/output" });
  const projection = JSON.stringify({ attempts: adminAttempts(data), diagnosis: adminDiagnosis(data, "failed") });
  assert.doesNotMatch(projection, /SECRET_PROVIDER_MESSAGE|private\.example\.invalid/);
});
