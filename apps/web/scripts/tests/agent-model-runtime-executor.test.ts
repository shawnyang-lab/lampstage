import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { MemoryAgentRepository } from "../../lib/agent/memory-repository";
import { buildModelRequest } from "../../lib/agent/model-client";
import { digest } from "../../lib/agent/policy";
import { createDeepSeekJsonSampler } from "../../lib/agent-model/sampler";
import type { ModelLedger } from "../../lib/agent-model-ledger/contracts";
import { createPersistentModelExecutor, reserveModelTokens, sampleEvidence } from "../../lib/agent-model-runtime/executor";

const sha = digest("request");
const usage = { source: "provider_reported" as const, state: "complete" as const, inputTokens: 8,
  outputTokens: 2, totalTokens: 10, cacheHitTokens: 0, cacheMissTokens: 8 };
const policy = { policyVersion: "runtime-policy-v1", inputTokensPerByte: 1, fixedInputTokens: 4096,
  maxBodyBytes: 65536, cleanupTimeoutMs: 30000 };

test("三类采样证据保持事实，非法reply降级而用量独立保留", () => {
  assert.deepEqual(sampleEvidence({ status: "unknown", code: "transport_failed", cleanup: "settled" }, sha, []),
    { kind: "unknown", requestDigest: sha, code: "transport_failed" });
  assert.deepEqual(sampleEvidence({ status: "not_submitted", code: "credential_unavailable", cleanup: "settled" }, sha, []),
    { kind: "not_submitted", requestDigest: sha, source: "connector_preflight", code: "credential_unavailable" });
  const response = sampleEvidence({ status: "response_received", json: { assistantText: "done", toolCalls: [], finish: "completed" },
    usage, providerRequestId: "offline", model: "deepseek-flash", cleanup: "settled" }, sha, []);
  assert.equal(response.kind, "response_received");
  if (response.kind === "response_received") { assert.equal(response.outcome.kind, "completion"); assert.deepEqual(response.usage, usage); }
  const unsafe = sampleEvidence({ status: "response_received", json: { assistantText: "Bearer private-fixture", toolCalls: [] },
    usage, providerRequestId: "offline", model: "deepseek-flash", cleanup: "settled" }, sha, []);
  if (unsafe.kind === "response_received") assert.deepEqual(unsafe.outcome, { kind: "failure", code: "invalid_completion" });
});

test("预留与实际body bytes和max_tokens明确绑定，拒绝溢出和超界", () => {
  assert.deepEqual(reserveModelTokens({ byteLength: 200, maxTokens: 128 }, policy), { reservedInputTokens: 4296, reservedOutputTokens: 128 });
  assert.throws(() => reserveModelTokens({ byteLength: 65537, maxTokens: 128 }, policy), /model_request_too_large/);
  assert.throws(() => reserveModelTokens({ byteLength: Number.MAX_SAFE_INTEGER, maxTokens: 128 }, policy), /model_request_too_large/);
  assert.throws(() => reserveModelTokens({ byteLength: 200, maxTokens: 128 }, { ...policy, inputTokensPerByte: 0 }), /invalid_model_runtime_config/);
});

test("无独立模型授权时零凭据零transport；不能从旧审批推导授权", async () => {
  let calls = 0;
  const actor = { userId: randomUUID(), source: "session" as const, permissions: ["agent.model.execute", "catalog.read"] };
  const repository = new MemoryAgentRepository();
  const thread = await repository.createThread(actor);
  const run = await repository.createRun(actor, { threadId: thread.id, clientRequestId: "runtime", plan: {
    revision: 1, pricingVersion: "v1", actions: [{ actionKey: "read", toolName: "catalog.read", input: {}, quote: {}, requiresApproval: false }],
  }, limits: { maxModelCalls: 1, maxToolCalls: 1, budget: {} } });
  const token = (await repository.claimLease(actor, run.id, "offline", 60000))!;
  const turn = await repository.getOrBeginModelTurn(token);
  const sampler = createDeepSeekJsonSampler({ endpoint: "https://api.deepseek.com/chat/completions", model: "deepseek-flash",
    transport: async () => { calls++; throw Error("must_not_submit"); }, credential: async () => { calls++; return "offline-runtime-fixture"; },
    maxTokens: 128, maxRequestBytes: 65536, maxResponseBytes: 65536, timeoutMs: 1000, cleanupGraceMs: 100 });
  const ledger = { readSnapshot: async () => ({ authorization: null, validity: null,
    accounting: { requestAttempts: 0, inputTokensDecimal: "0", outputTokensDecimal: "0", unresolved: false, overage: false }, attempts: [] }) } as unknown as ModelLedger;
  const runtime = createPersistentModelExecutor({ repository, ledger, sampler, policy });
  assert.equal(calls, 0);
  const result = await runtime.execute(token, turn.id, buildModelRequest(await repository.load(actor, run.id), turn.id));
  assert.deepEqual(result, { kind: "blocked", reason: "authorization_required" });
  assert.equal(calls, 0);
  const denied = await runtime.execute({ ...token, actor: { ...actor, permissions: [] } }, turn.id,
    buildModelRequest(await repository.load(actor, run.id), turn.id));
  assert.deepEqual(denied, { kind: "blocked", reason: "model_execution_forbidden" });
  assert.equal(calls, 0);
});
