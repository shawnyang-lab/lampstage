import assert from "node:assert/strict";
import { test } from "node:test";
import { createDeepSeekJsonSampler } from "../../lib/agent-model/sampler";
import type { SamplerOptions, SampleResult, TextMessage } from "../../lib/agent-model/contracts";

const messages: TextMessage[] = [{ role: "system", content: "Return a JSON object." }, { role: "user", content: "Offline fixture" }];
const deferred = <T>() => { let resolve!: (value: T) => void, reject!: (reason: unknown) => void; const promise = new Promise<T>((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const turn = () => new Promise<void>(resolve => setImmediate(resolve));
const completionText = () => JSON.stringify({ id: "offline-001", object: "chat.completion", model: "deepseek-flash", choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: '{"fixture":true}' } }] });
const response = () => new Response(completionText(), { headers: { "Content-Type": "application/json" } });
function config(extra: Partial<SamplerOptions> = {}): SamplerOptions {
  return { endpoint: "https://api.deepseek.com/chat/completions", model: "deepseek-flash", credential: async () => "offline-only-fixture", transport: async () => response(), maxRequestBytes: 8192, maxResponseBytes: 8192, timeoutMs: 1000, cleanupGraceMs: 200, maxTokens: 256, ...extra };
}

test("credential abort等待实际结束；晚回凭据不再发出transport", async () => {
  const stop = new AbortController(), credential = deferred<string>(), started = deferred<void>();
  let calls = 0, settled = false, observedAbort = false;
  const sampler = createDeepSeekJsonSampler(config({ credential: signal => { signal.addEventListener("abort", () => { observedAbort = true; }); started.resolve(); return credential.promise; }, transport: async () => { calls++; return response(); } }));
  const pending = sampler.sample(messages, { signal: stop.signal }).then(result => { settled = true; return result; });
  await started.promise; stop.abort(); await turn();
  assert.equal(observedAbort, true); assert.equal(settled, false); assert.equal(calls, 0);
  credential.resolve("offline-late-fixture"); const result = await pending;
  assert.equal(result.status, "not_submitted"); assert.equal("code" in result && result.code, "aborted"); assert.equal(result.cleanup, "settled"); assert.equal(calls, 0);
});

test("credential已完成但发出前发生abort，transport仍为0", async () => {
  const stop = new AbortController(); let calls = 0;
  const sampler = createDeepSeekJsonSampler(config({ credential: async () => { stop.abort(); return "offline-fixture"; }, transport: async () => { calls++; return response(); } }));
  const result = await sampler.sample(messages, { signal: stop.signal }); assert.equal(result.status, "not_submitted"); assert.equal(calls, 0); assert.equal("code" in result && result.code, "aborted");
});

test("慢header到deadline后等待transport及晚回Response取消；不读取或解析正文", async () => {
  const headers = deferred<Response>(), started = deferred<void>(), cancelled = deferred<void>();
  let settled = false, cancels = 0, reads = 0;
  const late = response();
  const lateBody = late.body!;
  const originalReader = lateBody.getReader.bind(lateBody);
  lateBody.getReader = ((...args: []) => { reads++; return originalReader(...args); }) as typeof lateBody.getReader;
  const originalCancel = lateBody.cancel.bind(lateBody);
  lateBody.cancel = async () => { cancels++; await originalCancel(); await cancelled.promise; };
  const sampler = createDeepSeekJsonSampler(config({ timeoutMs: 20, transport: signalAdapter => { void signalAdapter; started.resolve(); return headers.promise; } }));
  const pending = sampler.sample(messages).then(result => { settled = true; return result; });
  await started.promise; await new Promise(resolve => setTimeout(resolve, 35)); assert.equal(settled, false);
  headers.resolve(late); await turn(); assert.equal(cancels, 1); assert.equal(settled, false); assert.equal(reads, 0);
  cancelled.resolve(); const result = await pending;
  assert.equal(result.status, "response_received"); assert.equal("code" in result && result.code, "deadline_exceeded"); assert.equal(reads, 0);
});

test("transport拒绝晚回仍unknown，清理宽限结束不能伪装已停止", async () => {
  const operation = deferred<Response>(), started = deferred<void>(); let settled = false;
  const sampler = createDeepSeekJsonSampler(config({ timeoutMs: 10, cleanupGraceMs: 10, transport: () => { started.resolve(); return operation.promise; } }));
  const pending = sampler.sample(messages).then(result => { settled = true; return result; });
  await started.promise; await new Promise(resolve => setTimeout(resolve, 35)); assert.equal(settled, false);
  operation.reject(Error("offline-private-error")); const result = await pending;
  assert.equal(result.status, "unknown"); assert.equal("code" in result && result.code, "deadline_exceeded"); assert.equal(result.cleanup, "grace_exceeded");
});

test("body总deadline包含reader.cancel的实际结束，停止后不返回成功", async () => {
  const bodyStarted = deferred<void>(), cancelStarted = deferred<void>(), releaseCancel = deferred<void>(); let settled = false;
  const body = new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(new TextEncoder().encode('{"object":')); bodyStarted.resolve(); }, cancel() { cancelStarted.resolve(); return releaseCancel.promise; } });
  const sampler = createDeepSeekJsonSampler(config({ timeoutMs: 20, transport: async () => new Response(body, { headers: { "Content-Type": "application/json", "Content-Length": "1" } }) }));
  const pending = sampler.sample(messages).then(result => { settled = true; return result; });
  await bodyStarted.promise; await cancelStarted.promise; assert.equal(settled, false); releaseCancel.resolve();
  const result = await pending; assert.equal(result.status, "response_received"); assert.equal("code" in result && result.code, "deadline_exceeded");
});

test("实际chunk超限不信Content-Length并等待取消，不在取消后继续读", async () => {
  for (const declared of [undefined, "1", "99999999"]) {
    let cancellations = 0;
    const body = new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(new Uint8Array(1025)); }, cancel() { cancellations++; } });
    const headers: Record<string, string> = { "Content-Type": "application/json" }; if (declared) headers["Content-Length"] = declared;
    const sampler = createDeepSeekJsonSampler(config({ maxResponseBytes: 1024, transport: async () => new Response(body, { headers }) }));
    const result = await sampler.sample(messages); assert.equal(result.status, "response_received"); assert.equal("code" in result && result.code, "response_too_large"); assert.equal(cancellations, 1);
  }
});

test("body中途外部abort取消并等待；无效credential与坏配置不调用transport", async () => {
  const stop = new AbortController(), readStarted = deferred<void>(), cancel = deferred<void>(); let done = false;
  const body = new ReadableStream<Uint8Array>({ start() { readStarted.resolve(); }, cancel() { return cancel.promise; } });
  const sampler = createDeepSeekJsonSampler(config({ transport: async () => new Response(body, { headers: { "Content-Type": "application/json" } }) }));
  const pending = sampler.sample(messages, { signal: stop.signal }).then(result => { done = true; return result; });
  await readStarted.promise; await turn(); stop.abort(); await turn(); assert.equal(done, false); cancel.resolve();
  const result = await pending; assert.equal(result.status, "response_received"); assert.equal("code" in result && result.code, "aborted");
  let calls = 0;
  for (const key of ["", "has space", "bad\r\nheader", "x".repeat(4097)]) {
    const invalid = createDeepSeekJsonSampler(config({ credential: async () => key, transport: async () => { calls++; return response(); } }));
    const invalidResult = await invalid.sample(messages); assert.equal(invalidResult.status, "not_submitted"); assert.equal("code" in invalidResult && invalidResult.code, "credential_invalid");
  }
  assert.equal(calls, 0);
});

test("错误结果和console不泄漏异常/正文/思维链/认证，返回值没有raw Error", async () => {
  const marker = ["synthetic", "private", "marker", "w5a"].join("_");
  const logs: unknown[][] = [], original = { warn: console.warn, error: console.error, log: console.log };
  console.warn = (...args) => { logs.push(args); }; console.error = (...args) => { logs.push(args); }; console.log = (...args) => { logs.push(args); };
  const results: SampleResult[] = [];
  try {
    results.push(await createDeepSeekJsonSampler(config({ credential: async () => { throw new Error(marker, { cause: marker }); } })).sample(messages));
    results.push(await createDeepSeekJsonSampler(config({ transport: () => { throw new Error(marker); } })).sample(messages));
    results.push(await createDeepSeekJsonSampler(config({ transport: async () => new Response(marker, { status: 401 }) })).sample(messages));
    const outer = JSON.parse(completionText()); outer.reasoning_content = marker; outer.choices[0].message.reasoning_content = marker; outer.private = marker;
    results.push(await createDeepSeekJsonSampler(config({ transport: async () => Response.json(outer) })).sample(messages));
  } finally { Object.assign(console, original); }
  assert.equal(JSON.stringify({ results, logs }).includes(marker), false);
  for (const result of results) assert.equal(result instanceof Error, false);
});

test("请求与响应按实际UTF-8字节校验，恰好上限可通过", async () => {
  const unicodeMessages: TextMessage[] = [{ role: "system", content: "请返回 JSON 对象。" }, { role: "user", content: "离线汉字与🌱" }];
  let requestBytes = 0;
  await createDeepSeekJsonSampler(config({ transport: async (_, request) => { requestBytes = new TextEncoder().encode(request.body).byteLength; return response(); } })).sample(unicodeMessages);
  let credentialCalls = 0;
  const exact = config({ maxRequestBytes: requestBytes, credential: async () => { credentialCalls++; return "offline-only-fixture"; } });
  assert.ok("json" in await createDeepSeekJsonSampler(exact).sample(unicodeMessages));
  const tooLarge = await createDeepSeekJsonSampler({ ...exact, maxRequestBytes: requestBytes - 1 }).sample(unicodeMessages);
  assert.equal("code" in tooLarge && tooLarge.code, "request_too_large"); assert.equal(credentialCalls, 1);
  const bytes = new TextEncoder().encode(completionText());
  assert.ok("json" in await createDeepSeekJsonSampler(config({ maxResponseBytes: bytes.length })).sample(messages));
  const oversized = await createDeepSeekJsonSampler(config({ maxResponseBytes: bytes.length - 1 })).sample(messages);
  assert.equal("code" in oversized && oversized.code, "response_too_large");
});

test("credential超时等待真实晚回；请求快照与构造配置不随调用方修改", async () => {
  const credential = deferred<string>(), began = deferred<void>(); let sent = 0, settled = false;
  const timed = createDeepSeekJsonSampler(config({ timeoutMs: 10, credential: () => { began.resolve(); return credential.promise; }, transport: async () => { sent++; return response(); } }));
  const pending = timed.sample(messages).then(result => { settled = true; return result; });
  await began.promise; await new Promise(resolve => setTimeout(resolve, 25)); assert.equal(settled, false); credential.resolve("offline-late");
  const stopped = await pending; assert.equal("code" in stopped && stopped.code, "deadline_exceeded"); assert.equal(stopped.status, "not_submitted"); assert.equal(sent, 0);
  const release = deferred<string>(), waiting = deferred<void>();
  const mutable = [{ role: "system", content: "Return JSON" }, { role: "user", content: "original" }] as TextMessage[];
  const initial = config({ credential: () => { waiting.resolve(); return release.promise; }, transport: async (_, request) => { assert.equal(JSON.parse(request.body).messages[1].content, "original"); return response(); } });
  const sampler = createDeepSeekJsonSampler(initial), request = sampler.sample(mutable); await waiting.promise;
  mutable[1] = { role: "user", content: "later mutation" }; initial.model = "deepseek-v4-pro"; initial.transport = async () => { throw Error("mutated transport should not run"); };
  release.resolve("offline-late"); assert.ok("json" in await request);
});

test("拒绝流媒体/重定向和坏UTF-8正文，已取得响应始终保留证据", async () => {
  const redirect = Response.redirect("https://untrusted.example/offline", 302);
  const replies = [redirect, new Response("data: {}\n\n", { headers: { "Content-Type": "text/event-stream" } }), new Response(new Uint8Array([0xff]), { headers: { "Content-Type": "application/json" } }), new Response('{"broken":', { headers: { "Content-Type": "application/json" } })];
  for (const reply of replies) {
    let calls = 0; const result = await createDeepSeekJsonSampler(config({ transport: async () => { calls++; return reply; } })).sample(messages);
    assert.equal(result.status, "response_received"); assert.ok("code" in result); assert.equal(calls, 1);
    assert.equal(JSON.stringify(result).includes("untrusted.example"), false);
  }
});

test("停止后的迟到正文不会再进入JSON.parse", async () => {
  const stop = new AbortController(), started = deferred<void>(), release = deferred<void>();
  const body = new ReadableStream<Uint8Array>({ start() { started.resolve(); }, cancel() { return release.promise; } });
  const sampler = createDeepSeekJsonSampler(config({ transport: async () => new Response(body, { headers: { "Content-Type": "application/json" } }) }));
  const originalParse = JSON.parse; let parsed = 0;
  JSON.parse = (...args: Parameters<typeof JSON.parse>) => { parsed++; return originalParse(...args); };
  try {
    const pending = sampler.sample(messages, { signal: stop.signal }); await started.promise; await turn(); stop.abort(); await turn(); release.resolve();
    const result = await pending; assert.equal("code" in result && result.code, "aborted"); assert.equal(parsed, 0);
  } finally { JSON.parse = originalParse; release.resolve(); }
});
