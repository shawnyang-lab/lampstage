import assert from "node:assert/strict";
import test from "node:test";
import type { ModelTransport, SamplerOptions, TextMessage } from "../../lib/agent-model/contracts";

const endpoint = "https://api.deepseek.com/chat/completions" as const;
const messages: readonly TextMessage[] = [
  { role: "system", content: "Return JSON only." },
  { role: "user", content: "Give me a small object." },
];
const privateMarker = ["PRIVATE", "FIXTURE", "DO", "NOT", "EXPOSE"].join("_");

function completion(overrides: Record<string, unknown> = {}): Response {
  return new Response(JSON.stringify({
    id: "chatcmpl-123",
    object: "chat.completion",
    model: "deepseek-flash",
    choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: '{"answer":42}' } }],
    usage: {
      prompt_tokens: 10, completion_tokens: 3, total_tokens: 13,
      prompt_cache_hit_tokens: 4, prompt_cache_miss_tokens: 6,
    },
    ...overrides,
  }), { status: 200, headers: { "content-type": "application/json" } });
}

function fixture(transport: ModelTransport = async () => completion()): SamplerOptions {
  return {
    transport,
    credential: async () => "offline-fixture-key",
    endpoint,
    model: "deepseek-flash",
    maxRequestBytes: 4096,
    maxResponseBytes: 4096,
    timeoutMs: 1000,
    cleanupGraceMs: 100,
    maxTokens: 128,
  };
}

async function sampler(options: SamplerOptions) {
  const { createDeepSeekJsonSampler } = await import("../../lib/agent-model/sampler");
  return createDeepSeekJsonSampler(options);
}

test("import and construction perform no I/O; explicit dependencies have no fallback", async () => {
  const originalFetch = globalThis.fetch;
  let fetches = 0;
  globalThis.fetch = (async () => { fetches++; throw Error("unexpected global fetch"); }) as typeof fetch;
  try {
    const local = await sampler(fixture(async () => { throw Error("unexpected transport"); }));
    assert.equal(typeof local.sample, "function");
    assert.equal(fetches, 0);
    const missing = await sampler({ ...fixture(), transport: undefined } as unknown as SamplerOptions);
    assert.deepEqual(await missing.sample(messages), {
      status: "not_submitted", code: "invalid_configuration", cleanup: "settled",
    });
    assert.equal(fetches, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("invalid explicit configuration fails closed before credential or transport", async () => {
  let credentials = 0;
  let submissions = 0;
  const base = fixture(async () => { submissions++; return completion(); });
  base.credential = async () => { credentials++; return "offline-fixture-key"; };
  const variants: Array<Partial<Record<keyof SamplerOptions, unknown>>> = [
    { endpoint: "https://api.deepseek.com/chat/completions?x=1" },
    { endpoint: "https://api.deepseek.com/v1/chat/completions" },
    { endpoint: "https://user@api.deepseek.com/chat/completions" },
    { endpoint: "https://api.deepseek.com/chat/completions#fragment" },
    { endpoint: "http://api.deepseek.com/chat/completions" },
    { endpoint: "https://api.deepseek.com/chat/completions/" },
    { model: "deepseek-chat" }, { credential: undefined },
    { maxRequestBytes: 0 }, { maxRequestBytes: 4 * 1024 * 1024 + 1 },
    { maxResponseBytes: 1.5 }, { maxResponseBytes: Infinity },
    { timeoutMs: 0 }, { timeoutMs: 120001 },
    { cleanupGraceMs: -1 }, { cleanupGraceMs: 30001 },
    { maxTokens: 0 }, { maxTokens: 393217 },
  ];
  for (const variant of variants) {
    const local = await sampler({ ...base, ...variant } as SamplerOptions);
    const result = await local.sample(messages);
    assert.equal(result.status, "not_submitted", JSON.stringify(variant));
    assert.equal("code" in result && result.code, "invalid_configuration", JSON.stringify(variant));
  }
  assert.equal(credentials, 0);
  assert.equal(submissions, 0);
});

test("two explicit model profiles preserve the requested model without fallback", async () => {
  for (const model of ["deepseek-flash", "deepseek-v4-pro"] as const) {
    const config = fixture(async (_url, request) => {
      assert.equal(JSON.parse(request.body).model, model); return completion({ model });
    });
    const result = await (await sampler({ ...config, model })).sample(messages);
    assert.ok("json" in result); assert.equal("model" in result && result.model, model);
  }
});

test("invalid messages and actual UTF-8 request size are rejected before credential", async () => {
  let credentials = 0;
  let submissions = 0;
  const config = fixture(async () => { submissions++; return completion(); });
  config.credential = async () => { credentials++; return "offline-fixture-key"; };
  const local = await sampler(config);
  const invalid: unknown[] = [
    [], [{ role: "user", content: "JSON" }],
    [{ role: "system", content: "Be helpful" }, { role: "user", content: "Hi" }],
    [{ role: "system", content: "Return JSON" }, { role: "tool", content: "x" }],
    [{ role: "system", content: "Return JSON", extra: true }],
    [{ role: "system", content: "Return JSON" }, { role: "user", content: "   " }],
    [{ role: "system", content: "Return JSON" }, { role: "user", content: [{ type: "image_url" }] }],
    [{ role: "system", content: "Return JSON" }, { role: "user", content: "![x](https://example.test/x.png)" }],
    [{ role: "system", content: "Return JSON" }, { role: "user", content: "data:image/png;base64,AA==" }],
    [{ role: "system", content: "Return JSON" }, { role: "user", content: "https://example.test/x.png" }],
    Array.from({ length: 65 }, (_, index) => ({ role: index === 0 ? "system" : "user", content: index === 0 ? "Return JSON" : "x" })),
    [{ role: "system", content: "Return JSON" }, { role: "user", content: "x".repeat(32001) }],
  ];
  const accessor = Object.defineProperty({ role: "user" }, "content", { enumerable: true, get() { throw Error(privateMarker); } });
  invalid.push([{ role: "system", content: "Return JSON" }, accessor]);
  invalid.push([{ role: "system", content: "Return JSON" }, Object.assign(Object.create({ inherited: true }), { role: "user", content: "x" })]);
  for (const input of invalid) {
    const result = await local.sample(input as readonly TextMessage[]);
    assert.equal(result.status, "not_submitted");
    assert.equal("code" in result && result.code, "invalid_messages");
    assert.equal(JSON.stringify(result).includes(privateMarker), false);
  }
  const small = await sampler({ ...config, maxRequestBytes: 120 });
  const tooLarge = await small.sample([{ role: "system", content: "Return JSON" }, { role: "user", content: "汉".repeat(100) }]);
  assert.equal(tooLarge.status, "not_submitted");
  assert.equal("code" in tooLarge && tooLarge.code, "request_too_large");
  assert.equal(credentials, 0);
  assert.equal(submissions, 0);
});

test("pre-aborted signal and credential failure never submit", async () => {
  let credentials = 0;
  let submissions = 0;
  const config = fixture(async () => { submissions++; return completion(); });
  config.credential = async () => { credentials++; throw Error(privateMarker); };
  const local = await sampler(config);
  const controller = new AbortController();
  controller.abort();
  const stopped = await local.sample(messages, { signal: controller.signal });
  assert.equal(stopped.status, "not_submitted");
  assert.equal("code" in stopped && stopped.code, "aborted");
  assert.equal(credentials, 0);
  const failed = await local.sample(messages);
  assert.equal(failed.status, "not_submitted");
  assert.equal("code" in failed && failed.code, "credential_unavailable");
  assert.equal(JSON.stringify(failed).includes(privateMarker), false);
  assert.equal(submissions, 0);
});

test("ordinary URL in prose remains text while upstream extras are never projected", async () => {
  const local = await sampler(fixture(async () => completion({
    reasoning_content: privateMarker,
    arbitrary_upstream_field: privateMarker,
    choices: [{
      index: 0, finish_reason: "stop", hidden_extra: privateMarker,
      message: { role: "assistant", content: '{"answer":42}', reasoning_content: privateMarker },
    }],
  })));
  const result = await local.sample([
    { role: "system", content: "请返回 JSON 对象。" },
    { role: "user", content: "Describe https://example.test/article in one field." },
  ]);
  assert.equal(result.status, "response_received");
  assert.ok("json" in result);
  assert.equal(JSON.stringify(result).includes(privateMarker), false);
});

test("request has fixed DeepSeek JSON shape and transport controls", async () => {
  let calls = 0;
  const local = await sampler(fixture(async (url, request) => {
    calls++;
    assert.equal(url, endpoint);
    assert.equal(request.method, "POST");
    assert.equal(request.redirect, "error");
    assert.equal(request.credentials, "omit");
    assert.equal(request.cache, "no-store");
    assert.ok(request.signal instanceof AbortSignal);
    assert.deepEqual(Object.keys(request.headers).sort(), ["Authorization", "Content-Type"].sort());
    assert.equal(request.headers["Content-Type"], "application/json");
    assert.equal(request.headers.Authorization, "Bearer offline-fixture-key");
    const body = JSON.parse(request.body);
    assert.deepEqual(body, {
      model: "deepseek-flash", messages, stream: false,
      response_format: { type: "json_object" }, thinking: { type: "disabled" }, max_tokens: 128,
    });
    return completion();
  }));
  const result = await local.sample(messages);
  assert.equal(calls, 1);
  assert.equal(result.status, "response_received");
  if ("json" in result) {
    assert.deepEqual(result.json, { answer: 42 });
    assert.equal(result.model, "deepseek-flash");
    assert.equal(result.providerRequestId, "chatcmpl-123");
    assert.deepEqual(result.usage, {
      source: "provider_reported", state: "complete", inputTokens: 10, outputTokens: 3,
      totalTokens: 13, cacheHitTokens: 4, cacheMissTokens: 6,
    });
  } else assert.fail("valid response must succeed");
});

test("received HTTP errors and invalid responses preserve response evidence", async () => {
  const cases: Array<[Response, string]> = [
    [new Response(privateMarker, { status: 429 }), "http_error"],
    [new Response(privateMarker, { status: 503 }), "http_error"],
    [completion({ model: "deepseek-v4-pro" }), "model_mismatch"],
    [completion({ choices: [{ index: 0, finish_reason: "length", message: { role: "assistant", content: "{}" } }] }), "invalid_choice"],
    [completion({ choices: [] }), "invalid_choice"],
    [completion({ choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: "[]" } }] }), "invalid_json"],
    [completion({ choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: "```json\n{}\n```" } }] }), "invalid_json"],
    [new Response("{}", { headers: { "content-type": "text/plain" } }), "invalid_response"],
  ];
  for (const [response, code] of cases) {
    let calls = 0;
    const local = await sampler(fixture(async () => { calls++; return response; }));
    const result = await local.sample(messages);
    assert.equal(calls, 1);
    assert.equal(result.status, "response_received");
    assert.equal("code" in result && result.code, code);
    assert.equal(JSON.stringify(result).includes(privateMarker), false);
  }
});

test("usage missing and inconsistent counters remain distinct from valid content", async () => {
  for (const [usage, state] of [
    [undefined, "missing"],
    [{ prompt_tokens: 10, completion_tokens: 3, total_tokens: 12 }, "invalid"],
    [{ prompt_tokens: 10, completion_tokens: 3, total_tokens: 13, prompt_cache_hit_tokens: 11 }, "invalid"],
  ] as const) {
    const local = await sampler(fixture(async () => completion({ usage })));
    const result = await local.sample(messages);
    assert.equal(result.status, "response_received");
    assert.ok("json" in result);
    assert.equal(result.usage?.state, state);
    if (state === "missing") assert.equal(result.usage?.inputTokens, null);
  }
});

test("one sample is at most one submission, including sync throw; repeat sample is a new call", async () => {
  let calls = 0;
  const local = await sampler(fixture((() => { calls++; throw Error(privateMarker); }) as ModelTransport));
  const first = await local.sample(messages);
  assert.equal(calls, 1);
  assert.equal(first.status, "unknown");
  assert.equal("code" in first && first.code, "transport_failed");
  assert.equal(JSON.stringify(first).includes(privateMarker), false);
  const second = await local.sample(messages);
  assert.equal(calls, 2);
  assert.equal(second.status, "unknown");
});
