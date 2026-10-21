import assert from "node:assert/strict";
import { test } from "node:test";
import { createAgentApi } from "../../lib/agent-client/api";
import { snapshotUploadFile } from "../../lib/agent-client/upload";
import { ClientError, errorMessage } from "../../lib/agent-client/types";

const asset = { id: "asset_1", mime: "image/png", width: 2, height: 3, createdAt: "2026-10-17T00:00:00.000Z", contentPath: "/api/agent/assets/asset_1/content" };
const bytes = new Uint8Array([1, 2, 3, 4]);
const file = () => new Blob([bytes], { type: "image/png" });
const receipt = () => Response.json({ asset, reused: false });
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}
function cancellableResponse() {
  const cancelled = deferred<void>();
  const readStarted = deferred<void>();
  let wasCancelled = false;
  const response = new Response(new ReadableStream({ pull() { readStarted.resolve(); }, cancel() { wasCancelled = true; cancelled.resolve(); } }, { highWaterMark: 0 }));
  return { response, cancelled: cancelled.promise, readStarted: readStarted.promise, get wasCancelled() { return wasCancelled; } };
}
async function assertCancelled(body: ReturnType<typeof cancellableResponse>) {
  let timer!: ReturnType<typeof setTimeout>;
  try {
    await Promise.race([body.cancelled, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("响应体未取消")), 500); })]);
    assert.equal(body.wasCancelled, true);
  } finally { clearTimeout(timer); }
}

test("上传仅发送固定同源单file multipart和原bytes", async () => {
  let calls = 0;
  const api = createAgentApi({ fetch: async (url, init) => {
    calls++;
    assert.equal(url, "/api/agent/assets");
    assert.equal(init?.method, "POST");
    assert.equal(init?.credentials, "same-origin");
    assert.equal(init?.cache, "no-store");
    assert.equal(init?.redirect, "error");
    assert.equal(new Headers(init?.headers).has("Content-Type"), false);
    assert.equal(new Headers(init?.headers).has("Idempotency-Key"), false);
    const form = init?.body as FormData;
    assert.deepEqual([...form.keys()], ["file"]);
    const part = form.get("file") as File;
    assert.deepEqual([...new Uint8Array(await part.arrayBuffer())], [...bytes]);
    assert.equal(part.type, "image/png");
    assert.equal(part.name, "upload.png");
    return receipt();
  } });
  assert.deepEqual(await api.uploadAsset(file()), { asset, reused: false });
  assert.equal(calls, 1);
});

test("上传快照校验输入、大小、MIME且发送前零请求", async () => {
  let calls = 0;
  const api = createAgentApi({ fetch: async () => { calls++; return receipt(); } });
  for (const [bad, code] of [
    [[], "upload_invalid_file"], [[file(), file()], "upload_invalid_file"], [null, "upload_invalid_file"],
    [new Blob([], { type: "image/png" }), "upload_empty"],
    [new Blob([new Uint8Array(5 * 1024 * 1024 + 1)], { type: "image/png" }), "upload_too_large"],
    [new Blob([bytes], { type: "text/plain" }), "upload_type"],
  ] as const) {
    await assert.rejects(api.uploadAsset(bad as Blob), (error: ClientError) => error.code === code && !error.unknownOutcome);
  }
  assert.equal(calls, 0);
  const jpg = snapshotUploadFile(new Blob([bytes], { type: "image/jpg" }));
  assert.equal(jpg.type, "image/jpeg");
  assert.deepEqual([...new Uint8Array(await jpg.arrayBuffer())], [...bytes]);
  assert.ok(snapshotUploadFile(file()) instanceof Blob);
  const disguised = file();
  Object.defineProperties(disguised, {
    size: { value: 0 }, type: { value: "text/plain" },
    slice: { value: () => new Blob(["changed"], { type: "image/png" }) },
  });
  const safe = snapshotUploadFile(disguised);
  assert.equal(safe.type, "image/png");
  assert.deepEqual([...new Uint8Array(await safe.arrayBuffer())], [...bytes]);
});

test("严格回执投影不泄漏额外字段或外部路径，污染200为结果未知", async () => {
  for (const bad of [
    { asset: { ...asset, privateKey: "x" }, reused: false },
    { asset, reused: false, privateKey: "x" },
    { asset: { ...asset, contentPath: "https://example.test/x" }, reused: false },
    { asset, reused: "false" },
  ]) {
    const api = createAgentApi({ fetch: async () => Response.json(bad) });
    await assert.rejects(api.uploadAsset(file()), (error: ClientError) => error.code === "invalid_response" && error.unknownOutcome);
  }
  const api = createAgentApi({ fetch: async () => Response.json({ asset, reused: true }) });
  assert.deepEqual(await api.uploadAsset(file()), { asset, reused: true });
});

test("状态分类、有限错误文案及无自动POST重试", async () => {
  for (const status of [400, 403, 404, 405, 409, 413, 415]) {
    let calls = 0;
    const api = createAgentApi({ fetch: async () => { calls++; return Response.json({ error: "raw secret" }, { status }); } });
    await assert.rejects(api.uploadAsset(file()), (error: ClientError) => error.status === status && !error.unknownOutcome && !errorMessage(error).includes("raw"));
    assert.equal(calls, 1);
  }
  for (const status of [408, 499, 500, 503, 504]) {
    let calls = 0;
    const api = createAgentApi({ fetch: async () => { calls++; return Response.json({ error: "request_aborted" }, { status }); } });
    await assert.rejects(api.uploadAsset(file()), (error: ClientError) => error.status === status && error.unknownOutcome);
    assert.equal(calls, 1);
  }
  const unauthorized = createAgentApi({ fetch: async () => new Response("bad", { status: 401 }) });
  await assert.rejects(unauthorized.uploadAsset(file()), (error: ClientError) => error.code === "unauthorized" && error.status === 401 && !error.unknownOutcome);
  const network = createAgentApi({ fetch: async () => { throw new Error("secret"); } });
  await assert.rejects(network.uploadAsset(file()), (error: ClientError) => error.code === "network_error" && error.unknownOutcome);
});

test("发送前取消为明确未发送，发送后取消和超时未知", async () => {
  let calls = 0;
  const pre = new AbortController(); pre.abort();
  const api = createAgentApi({ fetch: async () => { calls++; return receipt(); } });
  await assert.rejects(api.uploadAsset(file(), pre.signal), (error: ClientError) => error.code === "request_aborted" && !error.unknownOutcome);
  assert.equal(calls, 0);
  const abort = new AbortController();
  const abortGate = deferred<Response>();
  const abortBody = cancellableResponse();
  const waiting = createAgentApi({ fetch: async () => { calls++; return abortGate.promise; } });
  const pending = waiting.uploadAsset(file(), abort.signal); abort.abort();
  try { await assert.rejects(pending, (error: ClientError) => error.code === "request_aborted" && error.unknownOutcome); }
  finally { abortGate.resolve(abortBody.response); }
  await assertCancelled(abortBody);
  assert.equal(calls, 1);
  const timeoutGate = deferred<Response>();
  const timeoutBody = cancellableResponse();
  const timeout = createAgentApi({ timeoutMs: 10, fetch: async () => timeoutGate.promise });
  try { await assert.rejects(timeout.uploadAsset(file()), (error: ClientError) => error.code === "timeout" && error.unknownOutcome); }
  finally { timeoutGate.resolve(timeoutBody.response); }
  await assertCancelled(timeoutBody);
});

test("超限及坏JSON响应未知；晚回响应体会取消", async () => {
  const oversizedChunks = new Response(new ReadableStream({ start(controller) {
    controller.enqueue(new Uint8Array(128 * 1024));
    controller.enqueue(new Uint8Array(128 * 1024 + 1));
    controller.close();
  } }));
  for (const response of [new Response("{broken"), new Response("x".repeat(262145)), oversizedChunks, new Response(new Uint8Array([0xff])), new Response(null, { status: 200 })]) {
    const api = createAgentApi({ fetch: async () => response });
    await assert.rejects(api.uploadAsset(file()), (error: ClientError) => error.code === "invalid_response" && error.unknownOutcome);
  }
  const late = deferred<Response>();
  const body = cancellableResponse();
  const abort = new AbortController();
  const api = createAgentApi({ fetch: async () => late.promise });
  const pending = api.uploadAsset(file(), abort.signal); abort.abort();
  try { await assert.rejects(pending, (error: ClientError) => error.unknownOutcome); }
  finally { late.resolve(body.response); }
  await assertCancelled(body);
});

test("响应体读取中取消和超时会关闭reader", async () => {
  for (const mode of ["abort", "timeout"] as const) {
    const body = cancellableResponse();
    const abort = new AbortController();
    const api = createAgentApi({ timeoutMs: mode === "timeout" ? 100 : 1000, fetch: async () => body.response });
    const pending = api.uploadAsset(file(), abort.signal);
    await Promise.race([body.readStarted, pending.then(() => { throw new Error("请求在读取前意外成功"); }, () => { throw new Error("请求在读取响应体前已结束"); })]);
    if (mode === "abort") abort.abort();
    await assert.rejects(pending, (error: ClientError) => error.code === (mode === "abort" ? "request_aborted" : "timeout") && error.unknownOutcome);
    await assertCancelled(body);
  }
});

test("非200成功码与重定向回执均是未知结果", async () => {
  for (const status of [201, 204, 429]) {
    const api = createAgentApi({ fetch: async () => new Response(null, { status }) });
    await assert.rejects(api.uploadAsset(file()), (error: ClientError) => error.status === status && error.unknownOutcome);
  }
  const redirected = receipt();
  Object.defineProperty(redirected, "redirected", { value: true });
  const api = createAgentApi({ fetch: async () => redirected });
  await assert.rejects(api.uploadAsset(file()), (error: ClientError) => error.code === "invalid_response" && error.unknownOutcome);
});
