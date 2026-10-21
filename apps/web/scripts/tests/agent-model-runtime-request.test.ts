import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { createDeepSeekJsonSampler } from "../../lib/agent-model/sampler";
import type { PreparedTextRequest, SamplerOptions, TextMessage } from "../../lib/agent-model/contracts";

const messages: TextMessage[] = [
  { role: "system", content: "Return JSON only." },
  { role: "user", content: "离线🌱" },
];
const response = () => Response.json({
  id: "offline-request", object: "chat.completion", model: "deepseek-flash",
  choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: '{"ok":true}' } }],
  usage: { prompt_tokens: 4, completion_tokens: 2, total_tokens: 6 },
});
function options(extra: Partial<SamplerOptions> = {}): SamplerOptions {
  return {
    endpoint: "https://api.deepseek.com/chat/completions", model: "deepseek-flash",
    credential: async () => "offline-request-fixture", transport: async () => response(),
    maxRequestBytes: 4096, maxResponseBytes: 4096, timeoutMs: 1000,
    cleanupGraceMs: 100, maxTokens: 128, ...extra,
  };
}

test("prepare seals the exact UTF-8 body submitted by samplePrepared", async () => {
  let credentials = 0, submissions = 0;
  const sampler = createDeepSeekJsonSampler(options({
    credential: async () => { credentials++; return "offline-request-fixture"; },
    transport: async (_endpoint, request) => {
      submissions++;
      const bytes = new TextEncoder().encode(request.body);
      assert.equal(bytes.byteLength, prepared.byteLength);
      assert.equal(createHash("sha256").update(bytes).digest("hex"), prepared.requestDigest);
      assert.equal(JSON.parse(request.body).messages[1].content, "离线🌱");
      return response();
    },
  }));
  const prepared = sampler.prepare(messages);
  assert.equal(prepared.provider, "deepseek");
  assert.equal(prepared.model, "deepseek-flash");
  assert.equal(prepared.maxTokens, 128);
  assert.equal(prepared.requestVersion, "deepseek-json-v1");
  assert.match(prepared.requestDigest, /^[0-9a-f]{64}$/);
  assert.equal(Object.isFrozen(prepared), true);
  assert.deepEqual(Object.keys(prepared).sort(), ["byteLength", "maxTokens", "model", "provider", "requestDigest", "requestVersion"].sort());
  assert.equal(credentials, 0);
  assert.equal(submissions, 0);
  messages[1] = { role: "user", content: "changed" };
  assert.equal((await sampler.samplePrepared(prepared)).status, "response_received");
  assert.equal(credentials, 1);
  assert.equal(submissions, 1);
});

test("prepared object identity is bound to one sampler and cannot be cloned or forged", async () => {
  let credentials = 0, submissions = 0;
  const source = options({ credential: async () => { credentials++; return "offline-request-fixture"; }, transport: async () => { submissions++; return response(); } });
  const first = createDeepSeekJsonSampler(source);
  const prepared = first.prepare([{ role: "system", content: "Return JSON only." }, { role: "user", content: "original" }]);
  source.model = "deepseek-v4-pro";
  source.maxTokens = 999;
  source.transport = async () => { throw Error("mutated transport"); };
  const second = createDeepSeekJsonSampler(options());
  for (const [sampler, candidate] of [
    [first, { ...prepared }],
    [first, Object.freeze({ ...prepared, requestDigest: "0".repeat(64) })],
    [second, prepared],
  ] as const) {
    const result = await sampler.samplePrepared(candidate as PreparedTextRequest);
    assert.deepEqual(result, { status: "not_submitted", code: "invalid_messages", cleanup: "settled" });
  }
  assert.equal(credentials, 0);
  assert.equal(submissions, 0);
  assert.equal((await first.samplePrepared(prepared)).status, "response_received");
  assert.equal(credentials, 1);
  assert.equal(submissions, 1);
});

test("prepare rejects invalid configuration, accessors, and oversize before I/O with fixed codes", () => {
  let credentials = 0, submissions = 0;
  const base = options({ credential: async () => { credentials++; return "offline-request-fixture"; }, transport: async () => { submissions++; return response(); } });
  const invalid = createDeepSeekJsonSampler({ ...base, maxTokens: 0 });
  assert.throws(() => invalid.prepare(messages), { name: "ProtocolFailure", code: "invalid_configuration" });
  const sampler = createDeepSeekJsonSampler(base);
  const accessor = Object.defineProperty({ role: "user" }, "content", { enumerable: true, get() { throw Error("private-marker"); } });
  assert.throws(() => sampler.prepare([{ role: "system", content: "Return JSON only." }, accessor] as TextMessage[]), { name: "ProtocolFailure", code: "invalid_messages" });
  const small = createDeepSeekJsonSampler({ ...base, maxRequestBytes: 120 });
  assert.throws(() => small.prepare([{ role: "system", content: "Return JSON only." }, { role: "user", content: "汉".repeat(100) }]), { name: "ProtocolFailure", code: "request_too_large" });
  assert.equal(credentials, 0);
  assert.equal(submissions, 0);
});

test("sample uses the same request compiler as explicit prepare", async () => {
  const bodies: string[] = [];
  const sampler = createDeepSeekJsonSampler(options({ transport: async (_endpoint, request) => { bodies.push(request.body); return response(); } }));
  const input = [{ role: "system", content: "Return JSON only." }, { role: "user", content: "same" }] as TextMessage[];
  const prepared = sampler.prepare(input);
  assert.equal((await sampler.sample(input)).status, "response_received");
  assert.equal((await sampler.samplePrepared(prepared)).status, "response_received");
  assert.equal(bodies.length, 2);
  assert.equal(bodies[0], bodies[1]);
  assert.equal(createHash("sha256").update(new TextEncoder().encode(bodies[0])).digest("hex"), prepared.requestDigest);
});
