import assert from "node:assert/strict";
import { test } from "node:test";
import { digest } from "../../lib/agent/policy";
import { MAX_TOKEN_LIMIT, ModelLedgerError } from "../../lib/agent-model-ledger/contracts";
import { accounting } from "../../lib/agent-model-ledger/rows";
import { PrismaModelLedger } from "../../lib/agent-model-ledger/repository";
import type { PrismaClient } from "@prisma/client";
import {
  assertActor, assertIdentifier, assertRunningSignal, freezeActions,
  normalizeAuthorization, normalizeEvidence, normalizeHandle, normalizePrepare,
} from "../../lib/agent-model-ledger/validation";

const sha = "a".repeat(64);
const auth = {
  runId: "run:1", clientRequestId: "key.1", expectedRunRevision: 0,
  planDigest: sha, provider: "deepseek", model: "deepseek-flash",
  policyVersion: "v1", maxRequests: 1, maxInputTokens: 100,
  maxOutputTokens: 200, expiresAt: 1_800_000_000_000,
};
const prepare = {
  turnId: "turn:1", authorizationId: "auth:1", authorizationRevision: 1,
  requestDigest: sha, requestVersion: "v1", provider: "deepseek",
  model: "deepseek-flash", policyVersion: "v1",
  reservedInputTokens: 0, reservedOutputTokens: 100,
};
const handle = {
  version: 1, userId: "user:1", runId: "run:1", attemptId: "attempt:1",
  turnId: "turn:1", authorizationId: "auth:1", requestDigest: sha,
  identityDigest: sha, submissionId: "submission:1", submissionWorkerId: "worker:1",
  submissionFence: 1,
};
function rejects(code: string, work: () => unknown) {
  assert.throws(work, (error: unknown) => error instanceof ModelLedgerError && error.code === code);
}

test("authorization, prepare and handle accept only bounded exact records", () => {
  assert.deepEqual(normalizeAuthorization(auth), auth);
  assert.deepEqual(normalizePrepare(prepare), prepare);
  assert.deepEqual(normalizeHandle(handle), handle);
  rejects("invalid_authorization", () => normalizeAuthorization({ ...auth, maxRequests: 1001 }));
  rejects("invalid_authorization", () => normalizeAuthorization({ ...auth, expectedRunRevision: 2_147_483_648 }));
  rejects("invalid_authorization", () => normalizeAuthorization({ ...auth, extra: "x" }));
  rejects("invalid_authorization", () => normalizeAuthorization(Object.create({ ...auth })));
  rejects("invalid_authorization", () => normalizeAuthorization({ ...auth, get runId() { throw Error("secret"); } }));
  rejects("invalid_attempt", () => normalizePrepare({ ...prepare, reservedInputTokens: -1 }));
  rejects("invalid_attempt", () => normalizePrepare({ ...prepare, authorizationRevision: 2_147_483_648 }));
  rejects("invalid_attempt", () => normalizePrepare({ ...prepare, requestDigest: sha.toUpperCase() }));
  rejects("invalid_handle", () => normalizeHandle({ ...handle, submissionFence: 0 }));
  rejects("invalid_handle", () => normalizeHandle({ ...handle, submissionFence: 2_147_483_648 }));
  rejects("invalid_handle", () => normalizeHandle({ ...handle, url: "https://invalid.test" }));
});

test("actor, identifier and stop signal produce only fixed ledger errors", () => {
  assertActor({ userId: "u1", source: "session", permissions: ["agent.model.authorize"] }, "authorize");
  assertActor({ userId: "u1", source: "worker", permissions: ["agent.model.execute"] }, "execute");
  assertActor({ userId: "u1", source: "api_key", permissions: [] }, "read");
  rejects("forbidden", () => assertActor({ userId: "u1", source: "worker", permissions: ["agent.model.authorize"] }, "authorize"));
  rejects("not_found", () => assertActor({ userId: "", source: "session", permissions: [] }, "read"));
  assertIdentifier("safe:1");
  rejects("not_found", () => assertIdentifier("/unsafe"));
  assertRunningSignal();
  rejects("request_aborted", () => assertRunningSignal(AbortSignal.abort()));
});

test("frozen action contains identity digests only", () => {
  const plan = { revision: 1, pricingVersion: "v1", actions: [
    { actionKey: "a1", toolName: "image.generate", input: { prompt: "private" }, quote: {}, requiresApproval: false },
  ] };
  assert.deepEqual(freezeActions(plan), [{ actionKey: "a1", toolName: "image.generate", inputDigest: digest({ prompt: "private" }) }]);
  rejects("invalid_attempt", () => freezeActions({ ...plan, actions: Array(41).fill(plan.actions[0]) }));
});

test("evidence strips bad completion while preserving reported usage", () => {
  const actions = [{ actionKey: "a1", toolName: "image.generate", inputDigest: digest({ size: 1 }) }];
  const usage = { source: "provider_reported", state: "complete", inputTokens: 5, outputTokens: 2,
    totalTokens: 7, cacheHitTokens: 0, cacheMissTokens: 5 };
  const valid = { requestDigest: sha, kind: "response_received", providerRequestId: "resp_1", usage,
    outcome: { kind: "completion", reply: { assistantText: "done", toolCalls: [
      { toolCallId: "c1", actionKey: "a1", toolName: "image.generate", input: { size: 1 } },
    ] } } };
  assert.deepEqual(normalizeEvidence(valid, actions), valid);
  const polluted = { ...valid, outcome: { kind: "completion", reply: { assistantText: "Bearer credential", toolCalls: [] } } };
  assert.deepEqual(normalizeEvidence(polluted, actions), { ...valid, outcome: { kind: "failure", code: "invalid_completion" } });
  rejects("invalid_evidence", () => normalizeEvidence({ requestDigest: sha, kind: "unknown", code: "transport_failed", rawBody: "x" }, actions));
  rejects("invalid_evidence", () => normalizeEvidence({ requestDigest: sha, kind: "not_submitted", source: "connector_preflight", code: "transport_failed", usage }, actions));
  assert.deepEqual(normalizeEvidence({ requestDigest: sha, kind: "not_submitted", source: "connector_preflight", code: "credential_unavailable" }, actions),
    { requestDigest: sha, kind: "not_submitted", source: "connector_preflight", code: "credential_unavailable" });
});

test("usage contradictions become invalid; missing and over-reservation facts remain distinct", () => {
  const actions: [] = [];
  const base = { requestDigest: sha, kind: "response_received", providerRequestId: null,
    outcome: { kind: "failure", code: "http_error" } };
  const invalid = normalizeEvidence({ ...base, usage: { source: "provider_reported", state: "complete",
    inputTokens: 5, outputTokens: 2, totalTokens: 8, cacheHitTokens: 0, cacheMissTokens: 5 } }, actions);
  assert.equal(invalid.kind, "response_received");
  if (invalid.kind === "response_received") assert.deepEqual(invalid.usage, { source: "provider_reported", state: "invalid",
    inputTokens: null, outputTokens: null, totalTokens: null, cacheHitTokens: null, cacheMissTokens: null });
  const over = normalizeEvidence({ ...base, usage: { source: "provider_reported", state: "complete",
    inputTokens: 1000000, outputTokens: 0, totalTokens: 1000000, cacheHitTokens: 0, cacheMissTokens: 1000000 } }, actions);
  if (over.kind === "response_received") assert.equal(over.usage?.inputTokens, 1000000);
  const bad = normalizeEvidence({ ...base, usage: { source: "provider_reported", state: "complete",
    inputTokens: -1, outputTokens: 0, totalTokens: 0, cacheHitTokens: 0, cacheMissTokens: 0 } }, actions);
  if (bad.kind === "response_received") assert.equal(bad.usage?.state, "invalid");
  const partial = { source: "provider_reported", state: "missing", inputTokens: 10, outputTokens: null,
    totalTokens: null, cacheHitTokens: 3, cacheMissTokens: null };
  const partialCompletion = normalizeEvidence({ ...base, outcome: { kind: "completion", reply: { assistantText: "done", toolCalls: [], finish: "completed" } }, usage: partial }, actions);
  if (partialCompletion.kind === "response_received") {
    assert.deepEqual(partialCompletion.usage, partial);
    assert.equal(partialCompletion.outcome.kind, "completion");
  }
  const contradictoryPartial = normalizeEvidence({ ...base, usage: { ...partial, cacheHitTokens: 11 } }, actions);
  if (contradictoryPartial.kind === "response_received") {
    assert.equal(contradictoryPartial.usage?.state, "invalid");
    assert.equal(contradictoryPartial.usage?.inputTokens, null);
  }
  const falseMissing = normalizeEvidence({ ...base, usage: { source: "provider_reported", state: "missing",
    inputTokens: 2, outputTokens: 3, totalTokens: 5, cacheHitTokens: 0, cacheMissTokens: 2 } }, actions);
  if (falseMissing.kind === "response_received") assert.equal(falseMissing.usage?.state, "invalid");
});

test("constructor performs no client, environment or transport operation", () => {
  let clientAccesses = 0;
  const client = new Proxy({}, { get() { clientAccesses++; throw Error("client_io_forbidden"); } });
  const ledger = new PrismaModelLedger(client as PrismaClient);
  assert.ok(ledger);
  assert.equal(clientAccesses, 0);
});

test("permissions and completion reject sparse arrays and nested accessors before evaluating them", () => {
  let getters = 0;
  const permissions = Array(1);
  Object.setPrototypeOf(permissions, Object.create(Array.prototype, { 0: { get() { getters++; return "agent.model.authorize"; } } }));
  rejects("not_found", () => assertActor({ userId: "u1", source: "session", permissions }, "authorize"));
  assert.equal(getters, 0);
  const actions = [{ actionKey: "a1", toolName: "catalog.read", inputDigest: digest({ items: [] }) }];
  const base = { requestDigest: sha, kind: "response_received", providerRequestId: null, usage: null,
    outcome: { kind: "completion", reply: { assistantText: "done", toolCalls: [
      { toolCallId: "c1", actionKey: "a1", toolName: "catalog.read", input: { items: Array(1) } },
    ] } } };
  const sparse = normalizeEvidence(base, actions);
  if (sparse.kind === "response_received") assert.deepEqual(sparse.outcome, { kind: "failure", code: "invalid_completion" });
  const dynamic = { get payload() { getters++; return "dynamic"; } };
  const getterEvidence = normalizeEvidence({ ...base, outcome: { ...base.outcome,
    reply: { ...base.outcome.reply, toolCalls: [{ ...base.outcome.reply.toolCalls[0], input: dynamic }] } } }, null);
  if (getterEvidence.kind === "response_received") assert.equal(getterEvidence.outcome.kind, "failure");
  assert.equal(getters, 0);
});

test("token caps and provider maximum safe integer remain exact without aggregate truncation", () => {
  assert.equal(normalizeAuthorization({ ...auth, maxInputTokens: MAX_TOKEN_LIMIT }).maxInputTokens, MAX_TOKEN_LIMIT);
  rejects("invalid_authorization", () => normalizeAuthorization({ ...auth, maxInputTokens: MAX_TOKEN_LIMIT + 1 }));
  rejects("invalid_authorization", () => normalizeAuthorization({ ...auth, maxOutputTokens: 1.5 }));
  assert.equal(normalizePrepare({ ...prepare, reservedOutputTokens: MAX_TOKEN_LIMIT }).reservedOutputTokens, MAX_TOKEN_LIMIT);
  rejects("invalid_attempt", () => normalizePrepare({ ...prepare, reservedOutputTokens: MAX_TOKEN_LIMIT + 1 }));
  const input = Number.MAX_SAFE_INTEGER;
  const evidence = { requestDigest: sha, kind: "response_received", providerRequestId: null,
    outcome: { kind: "failure", code: "http_error" }, usage: { source: "provider_reported", state: "complete",
      inputTokens: input, outputTokens: 0, totalTokens: input, cacheHitTokens: 0, cacheMissTokens: input } };
  const normalized = normalizeEvidence(evidence, []);
  if (normalized.kind === "response_received") assert.deepEqual(normalized.usage, evidence.usage);
  const overflow = normalizeEvidence({ ...evidence, usage: { ...evidence.usage, outputTokens: 1 } }, []);
  if (overflow.kind === "response_received") assert.equal(overflow.usage?.state, "invalid");
  const rows = Array.from({ length: 2 }, () => ({ accounted_input_tokens: BigInt(input), accounted_output_tokens: 0n,
    state: "response_received", usage_state: "complete", overage: true }));
  assert.deepEqual(accounting(rows), { requestAttempts: 2, inputTokensDecimal: "18014398509481982",
    outputTokensDecimal: "0", unresolved: false, overage: true });
});
