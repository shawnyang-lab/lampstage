import assert from "node:assert/strict";
import test from "node:test";
import { ModelAccessError } from "../../lib/agent-model-access/contracts";
import {
  cleanAuthorizationReceipt, cleanReview, cleanRevocationReceipt, publicAuthorization, publicPolicy,
  safeKey, safeRunId, snapshotActor, snapshotAuthorization, snapshotConfirmation, snapshotLedger,
  snapshotPolicy, snapshotRun,
} from "../../lib/agent-model-access/validation";

const digest = "a".repeat(64);
const actor = { userId: "user-1", source: "session", permissions: ["agent.model.authorize"] } as const;
const policy = { provider: "deepseek", model: "deepseek-flash", policyVersion: "v1", maxRequests: 2,
  maxInputTokens: 100, maxOutputTokens: 200, maxLifetimeMs: 1000 } as const;
const confirmation = { expectedRunRevision: 0, planDigest: digest, policyVersion: "v1", maxRequests: 2,
  maxInputTokens: 100, maxOutputTokens: 200, expiresAt: 1_700_000_000_000 };
const auth = { id: "auth-1", userId: "user-1", runId: "run-1", clientRequestId: "key-1",
  requestDigest: digest, provider: "deepseek", model: "deepseek-flash", ...confirmation,
  revision: 1, createdAt: 1_699_999_999_000, revokedAt: null };
const run = { run: { id: "run-1", userId: "user-1", status: "waiting_review", revision: 0,
  planDigest: digest, privateText: "PRIVATE" } };
const ledger = { authorization: auth, validity: "active", accounting: { requestAttempts: 2,
  inputTokensDecimal: "9007199254740993", outputTokensDecimal: "0", unresolved: false, overage: false },
  attempts: [{ privateText: "PRIVATE" }] };
function code(fn: () => unknown, expected: string) {
  assert.throws(fn, (error: unknown) => error instanceof ModelAccessError && error.code === expected);
}
function getter<T extends object>(value: T): T {
  Object.defineProperty(value, "surprise", { enumerable: true, get() { throw Error("PRIVATE"); } });
  return value;
}

test("configuration, confirmation and actors are copied before caller mutation", () => {
  const p = structuredClone(policy) as Record<string, unknown>;
  const saved = snapshotPolicy(p);
  p.maxRequests = 500;
  assert.equal(saved.maxRequests, 2);
  assert.equal(Object.isFrozen(saved), true);
  const input = structuredClone(confirmation);
  const savedInput = snapshotConfirmation(input);
  input.maxRequests = 500;
  assert.equal(savedInput.maxRequests, 2);
  assert.equal(Object.isFrozen(savedInput), true);
  const a = { userId: actor.userId, source: actor.source, permissions: [...actor.permissions] as string[] };
  const savedActor = snapshotActor(a, true);
  a.permissions.push("other");
  assert.deepEqual(savedActor.permissions, ["agent.model.authorize"]);
  assert.equal(Object.isFrozen(savedActor.permissions), true);
  code(() => snapshotActor({ ...actor, source: "worker" }, false), "unauthorized");
  code(() => snapshotActor({ ...actor, permissions: [] }, true), "forbidden");
  code(() => snapshotPolicy({ ...policy, model: "wrong" }), "invalid_configuration");
  code(() => snapshotConfirmation({ ...confirmation, maxRequests: 1001 }), "invalid_authorization");
  code(() => snapshotConfirmation({ ...confirmation, expiresAt: 8_640_000_000_000_001 }), "invalid_authorization");
});

test("path/key and dependency identity failures have fixed codes", () => {
  assert.equal(safeRunId("run_1"), "run_1");
  assert.equal(safeKey("key:1"), "key:1");
  code(() => safeRunId("../run"), "not_found");
  code(() => safeKey("space key"), "invalid_idempotency_key");
  code(() => snapshotRun({ run: { ...run.run, userId: "other" } }, actor, "run-1"), "not_found");
  code(() => snapshotAuthorization({ ...auth, userId: "other" }, actor, "run-1"), "not_found");
  code(() => snapshotLedger({ ...ledger, authorization: { ...auth, userId: "other" } }, actor, "run-1"), "not_found");
  code(() => snapshotAuthorization({ ...auth, revision: 0 }, actor, "run-1"), "service_unavailable");
});

test("run, authorization and ledger drop private data and reject accessors", () => {
  assert.deepEqual(snapshotRun(run, actor, "run-1"), { id: "run-1", status: "waiting_review", revision: 0, planDigest: digest });
  const savedAuth = snapshotAuthorization({ ...auth, secret: "PRIVATE" }, actor, "run-1");
  assert.equal(savedAuth.expectedRunRevision, 0);
  assert.equal("secret" in savedAuth, false);
  const savedLedger = snapshotLedger(ledger, actor, "run-1");
  assert.equal(savedLedger.accounting.accountedInputTokensDecimal, "9007199254740993");
  assert.equal(JSON.stringify(savedLedger).includes("PRIVATE"), false);
  code(() => snapshotRun({ run: getter({ ...run.run }) }, actor, "run-1"), "service_unavailable");
  code(() => snapshotLedger(getter({ ...ledger }), actor, "run-1"), "service_unavailable");
  code(() => snapshotLedger({ ...ledger, accounting: { ...ledger.accounting, inputTokensDecimal: "01" } }, actor, "run-1"), "service_unavailable");
  code(() => snapshotLedger({ ...ledger, validity: "mystery" }, actor, "run-1"), "service_unavailable");
  code(() => snapshotLedger({ ...ledger, authorization: { ...auth, createdAt: Number.NaN } }, actor, "run-1"), "service_unavailable");
  code(() => snapshotLedger({ ...ledger, accounting: { ...ledger.accounting, requestAttempts: 1001 } }, actor, "run-1"), "service_unavailable");
});

test("public projection and HTTP DTO cleaners are bounded and consistent", () => {
  const publicAuth = publicAuthorization(snapshotAuthorization(auth, actor, "run-1"), "active");
  const publicP = publicPolicy(snapshotPolicy(policy));
  assert.equal(publicP.monetaryBudget, "not_configured");
  assert.equal(publicP.units.inputTokens, "tokens");
  assert.equal(JSON.stringify(publicAuth).includes("clientRequestId"), false);
  const review = { run: snapshotRun(run, actor, "run-1"), policy: publicP, authorization: publicAuth,
    accounting: snapshotLedger(ledger, actor, "run-1").accounting, secret: "PRIVATE" };
  assert.equal(JSON.stringify(cleanReview(review, "run-1")).includes("PRIVATE"), false);
  const receipt = { authorization: publicAuth, created: false, validity: "active", secret: "PRIVATE" };
  assert.equal(JSON.stringify(cleanAuthorizationReceipt(receipt, "run-1")).includes("PRIVATE"), false);
  code(() => cleanAuthorizationReceipt({ ...receipt, validity: "revoked" }, "run-1"), "service_unavailable");
  code(() => cleanRevocationReceipt({ authorization: publicAuth, validity: "revoked" }, "run-1"), "service_unavailable");
  const revoked = { ...publicAuth, revokedAt: 1_700_000_000_001, validity: "revoked" };
  assert.equal(cleanRevocationReceipt({ authorization: revoked, validity: "revoked" }, "run-1").validity, "revoked");
  code(() => cleanReview(getter({ ...review }), "run-1"), "service_unavailable");
  code(() => cleanReview({ ...review, policy: { ...publicP, monetaryBudget: "100" } }, "run-1"), "service_unavailable");
});
