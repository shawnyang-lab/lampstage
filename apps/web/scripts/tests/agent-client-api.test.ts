import assert from "node:assert/strict";
import { test } from "node:test";
import { createAgentApi } from "../../lib/agent-client/api";
import { ClientError, errorMessage } from "../../lib/agent-client/types";

const asset = { id: "asset_1", mime: "image/png", width: 32, height: 24, createdAt: "2026-10-17T00:00:00.000Z", contentPath: "/api/agent/assets/asset_1/content" };
const json = (value: unknown, status = 200) => Response.json(value, { status });

test("固定同源路径、请求选项与列表字段投影", async () => {
  const calls: Array<[RequestInfo | URL, RequestInit | undefined]> = [];
  const api = createAgentApi({ fetch: async (url, init) => { calls.push([url, init]); return json({ items: [{ ...asset, internalKey: "secret" }], nextCursor: null, private: "secret" }); } });
  assert.deepEqual(await api.assets({ limit: 2 }), { items: [asset], nextCursor: null });
  assert.equal(calls[0][0], "/api/agent/assets?limit=2");
  assert.equal(calls[0][1]?.credentials, "same-origin");
  assert.equal(calls[0][1]?.cache, "no-store");
  assert.equal(calls[0][1]?.redirect, "error");
  assert.throws(() => api.runs("bad/id"), (error: ClientError) => error.code === "invalid_path");
  assert.equal(calls.length, 1);
});

test("拒绝外部及伪造媒体路径、坏日期和毫秒回执混淆", async () => {
  for (const bad of ["https://evil.test/x", "//evil.test/x", "/api/agent/assets/other/content", "/api/agent/assets/asset_1/content?download=1", "data:image/png,a"]) {
    const api = createAgentApi({ fetch: async () => json({ items: [{ ...asset, contentPath: bad }], nextCursor: null }) });
    await assert.rejects(api.assets(), (error: ClientError) => error.code === "invalid_response");
  }
  const api = createAgentApi({ fetch: async () => json({ id: "thread_1", createdAt: "2026-10-17T00:00:00.000Z" }, 201) });
  await assert.rejects(api.createThread(), (error: ClientError) => error.code === "invalid_response" && error.unknownOutcome);
});

test("只发送白名单快照，验证长度上限与32KiB以内编码", async () => {
  const calls: RequestInit[] = [];
  const api = createAgentApi({ fetch: async (_url, init) => { calls.push(init!); return json({ runId: "run_1", status: "queued" }, 202); } });
  const input = { brief: "绘制产品", reference_assets: [{ asset_id: "asset_1", role: "product" as const, label: "商品", hidden: "x" }], image_count: 1, hidden: "x" };
  assert.deepEqual(await api.createRun("thread_1", "request-key-123", input), { runId: "run_1", status: "queued" });
  assert.deepEqual(JSON.parse(calls[0].body as string), { brief: "绘制产品", reference_assets: [{ asset_id: "asset_1", role: "product", label: "商品" }], image_count: 1 });
  assert.equal(input.reference_assets[0].hidden, "x");
  assert.ok(new TextEncoder().encode(calls[0].body as string).byteLength <= 32768);
  assert.throws(() => api.createRun("thread_1", "request-key-124", { ...input, brief: "中".repeat(4001) }), (error: ClientError) => error.code === "invalid_request");
});

test("HTTP错误固定映射，POST未知结果与有限中文文案", async () => {
  const unauthorized = createAgentApi({ fetch: async () => new Response("not-json", { status: 401 }) });
  await assert.rejects(unauthorized.assets(), (error: ClientError) => error.code === "unauthorized" && error.status === 401);
  const conflict = createAgentApi({ fetch: async () => json({ error: "idempotency_conflict" }, 409) });
  await assert.rejects(conflict.createRun("thread_1", "request-key-123", { brief: "x", reference_assets: [{ asset_id: "asset_1", role: "product", label: "x" }], image_count: 1 }), (error: ClientError) => error.code === "idempotency_conflict" && !error.unknownOutcome);
  const unavailable = createAgentApi({ fetch: async () => json({ error: "raw provider secret" }, 503) });
  await assert.rejects(unavailable.createThread(), (error: ClientError) => error.unknownOutcome && !errorMessage(error).includes("provider"));
});

test("POST已发出后2xx坏JSON或超限响应为结果未知，发送前校验仍确定", async () => {
  for (const response of [
    new Response("{broken", { status: 201 }),
    new Response("x".repeat(262145), { status: 201 }),
  ]) {
    const api = createAgentApi({ fetch: async () => response });
    await assert.rejects(api.createThread(), (error: ClientError) => error.code === "invalid_response" && error.unknownOutcome);
  }
  let sent = false;
  const api = createAgentApi({ fetch: async () => { sent = true; return json({ runId: "run_1", status: "queued" }, 202); } });
  assert.throws(() => api.createRun("thread_1", "request-key-123", { brief: "", reference_assets: [], image_count: 1 }), (error: ClientError) => !error.unknownOutcome);
  assert.equal(sent, false);
  const preAborted = new AbortController();
  preAborted.abort();
  await assert.rejects(api.createThread(preAborted.signal), (error: ClientError) => error.code === "request_aborted" && !error.unknownOutcome);
  assert.equal(sent, false);
});

test("run快照与取消回执必须归属请求ID", async () => {
  const snapshot = {
    id: "run_other", status: "queued", revision: 0, planDigest: "a".repeat(64),
    plan: { revision: 0, actionCount: 0, outputCount: 0, toolCategories: [], image: null },
    capabilities: { imageAspectRatios: ["1_1"], visualReview: "not_performed" },
    budget: { basis: "authorization_upper_bound", units: ["usd_micros", "image_credit", "video_second"].map(unit => ({ unit, authorizedUpperBound: 0, held: 0, confirmedSettled: 0, confirmedReleased: 0, unresolved: 0 })) },
    approval: { validity: "none", expiresAt: null }, actions: { approve: false, cancel: true }, waitingReason: "queued",
  };
  const read = createAgentApi({ fetch: async () => json(snapshot) });
  await assert.rejects(read.getRun("run_1"), (error: ClientError) => error.code === "invalid_response" && !error.unknownOutcome);
  const write = createAgentApi({ fetch: async () => json({ runId: "run_other", status: "cancel_requested" }) });
  await assert.rejects(write.cancel("run_1", { expectedRevision: 1 }), (error: ClientError) => error.code === "invalid_response" && error.unknownOutcome);
});

test("createThread毫秒时间必须可由Date表示", async () => {
  const invalid = createAgentApi({ fetch: async () => json({ id: "thread_1", createdAt: 8640000000000001 }, 201) });
  await assert.rejects(invalid.createThread(), (error: ClientError) => error.code === "invalid_response" && error.unknownOutcome);
  const valid = createAgentApi({ fetch: async () => json({ id: "thread_1", createdAt: 8640000000000000 }, 201) });
  assert.equal((await valid.createThread()).createdAt, 8640000000000000);
});

test("响应256KiB上限、SSE请求固定路径和头部", async () => {
  const large = createAgentApi({ fetch: async () => new Response("x".repeat(262145), { headers: { "content-type": "application/json" } }) });
  await assert.rejects(large.assets(), (error: ClientError) => error.code === "invalid_response");
  let seen = "", fetchSignal: AbortSignal | undefined;
  const api = createAgentApi({ fetch: async (url, init) => {
    seen = String(url);
    fetchSignal = init?.signal ?? undefined;
    assert.equal(init?.credentials, "same-origin");
    assert.equal(init?.redirect, "error");
    return new Response("retry: 3000\n\n", { headers: { "content-type": "text/event-stream; charset=utf-8" } });
  } });
  const abort = new AbortController();
  assert.equal((await api.events("run_1", 4, abort.signal)).status, 200);
  assert.equal(seen, "/api/agent/runs/run_1/events?after=4");
  abort.abort();
  assert.equal(fetchSignal?.aborted, true);
  await assert.rejects(api.events("run_1", -1), (error: ClientError) => error.code === "invalid_cursor");
});

test("fetch忽略AbortSignal时仍在总时限内结束", async () => {
  const api = createAgentApi({ timeoutMs: 20, fetch: async () => new Promise<Response>(() => {}) });
  await assert.rejects(api.createThread(), (error: ClientError) => error.code === "timeout" && error.unknownOutcome);
  const body = createAgentApi({ timeoutMs: 20, fetch: async () => new Response(new ReadableStream({ start() {} }), { headers: { "content-type": "application/json" } }) });
  await assert.rejects(body.assets(), (error: ClientError) => error.code === "timeout");
});

test("外部AbortSignal在fetch不理会时也及时结束，SSE读取完成移除转发", async () => {
  const abort = new AbortController();
  const api = createAgentApi({ timeoutMs: 1000, fetch: async () => new Promise<Response>(() => {}) });
  const pending = api.createThread(abort.signal);
  abort.abort();
  await assert.rejects(pending, (error: ClientError) => error.code === "request_aborted" && error.unknownOutcome);

  let fetchSignal: AbortSignal | undefined;
  const sse = createAgentApi({ fetch: async (_url, init) => {
    fetchSignal = init?.signal ?? undefined;
    return new Response("retry: 3000\n\n", { headers: { "content-type": "text/event-stream" } });
  } });
  const lateAbort = new AbortController();
  const response = await sse.events("run_1", 0, lateAbort.signal);
  assert.equal(await response.text(), "retry: 3000\n\n");
  lateAbort.abort();
  assert.equal(fetchSignal?.aborted, false);
});
