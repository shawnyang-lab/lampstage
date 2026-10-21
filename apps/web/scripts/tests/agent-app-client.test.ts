import assert from "node:assert/strict";
import test from "node:test";
import { startAgentLoopbackServer } from "../../lib/agent-app/node-http";
import { createOfflineHttpClient } from "../agent-local-demo/http-client";

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
}

test("离线客户端固定宿主、JSON 请求、身份覆盖和原字节响应", async (t) => {
  const seen: string[] = [];
  const host = await startAgentLoopbackServer({ requestTimeoutMs: 1500, handle: async (request) => {
    assert.equal(request.headers.get("origin"), host.origin);
    seen.push(request.headers.get("x-offline-account")!);
    if (request.method === "POST") assert.deepEqual(await request.json(), { value: "测试" });
    return new Response(new Uint8Array([1, 2, 255]), { status: 201, headers: { "cache-control": "private, no-store" } });
  } });
  const client = createOfflineHttpClient(host.origin, { timeoutMs: 1000 });
  t.after(async () => { await client.close(); await host.close(); });
  const response = await client.request("/api/agent/threads", { method: "POST", body: { value: "测试" } });
  assert.equal(response.status, 201);
  assert.equal(response.headers["cache-control"], "private, no-store");
  assert.deepEqual(response.bytes, Buffer.from([1, 2, 255]));
  assert.equal(response.interrupted, false);
  await client.request("/api/agent/threads", { headers: { "X-Offline-Account": "other" } });
  assert.deepEqual(seen, ["owner", "other"]);
});

test("禁止外部 origin 与非单斜杠路径，且不跟随任何重定向", async (t) => {
  for (const origin of ["https://127.0.0.1:1234", "http://localhost:1234", "http://127.0.0.1", "http://127.0.0.1:1234/", "http://name:password@127.0.0.1:1234", "http://external.invalid:1234"]) {
    assert.throws(() => createOfflineHttpClient(origin, { timeoutMs: 500 }), /^Error: offline_http_invalid_config$/);
  }
  let calls = 0;
  const host = await startAgentLoopbackServer({ requestTimeoutMs: 1000, handle: async () => {
    calls++;
    return new Response(null, { status: 302, headers: { location: "http://external.invalid/private" } });
  } });
  const client = createOfflineHttpClient(host.origin, { timeoutMs: 500 });
  t.after(async () => { await client.close(); await host.close(); });
  for (const path of ["http://external.invalid", "//external.invalid", "/api\\agent", "/api//agent", "/api/../agent", "/api/%2fagent", "/api#fragment", "/api\nprivate"]) {
    await assert.rejects(client.request(path), /^Error: offline_http_invalid_target$/);
  }
  assert.equal(calls, 0);
  const response = await client.request("/redirect");
  assert.equal(response.status, 302);
  assert.equal(calls, 1);
});

test("SSE 跨 chunk 完整 id 事件后主动断开，有限页可以完整读取", async (t) => {
  const cancelled = deferred();
  let secondChunk: ReturnType<typeof setTimeout> | undefined;
  const host = await startAgentLoopbackServer({ requestTimeoutMs: 1000, handle: async (request) => {
    if (request.url.endsWith("/finite")) return new Response("id: 1\ndata: one\n\nid: 2\ndata: two\n\n", { headers: { "content-type": "text/event-stream" } });
    return new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(": hello\n\nid: 3\ndata: first\n"));
        secondChunk = setTimeout(() => controller.enqueue(new TextEncoder().encode("\n")), 20);
      },
      cancel() { clearTimeout(secondChunk); cancelled.resolve(); },
    }), { headers: { "content-type": "text/event-stream; charset=utf-8" } });
  } });
  const client = createOfflineHttpClient(host.origin, { timeoutMs: 500 });
  t.after(async () => { await client.close(); await host.close(); });
  const response = await client.request("/events", { stopAfterFirstEvent: true });
  assert.equal(response.interrupted, true);
  assert.match(response.bytes.toString(), /id: 3\ndata: first\n\n$/);
  await cancelled.promise;
  const finite = await client.request("/finite");
  assert.equal(finite.interrupted, false);
  assert.match(finite.bytes.toString(), /id: 2/);
});

test("超过 8 MiB 响应按实际字节失败并取消连接", async (t) => {
  const host = await startAgentLoopbackServer({ requestTimeoutMs: 2000, handle: async () => new Response(new Uint8Array(8 * 1024 * 1024 + 1)) });
  const client = createOfflineHttpClient(host.origin, { timeoutMs: 1500 });
  t.after(async () => { await client.close(); await host.close(); });
  await assert.rejects(client.request("/large"), /^Error: offline_http_response_too_large$/);
});

test("客户端总时限与外部 abort 返回固定码，close 阻止后续请求", async (t) => {
  const host = await startAgentLoopbackServer({ requestTimeoutMs: 2000, handle: async (request) => {
    await new Promise<void>((resolve) => request.signal.addEventListener("abort", () => resolve(), { once: true }));
    return new Response("done");
  } });
  t.after(() => host.close());
  const timed = createOfflineHttpClient(host.origin, { timeoutMs: 40 });
  await assert.rejects(timed.request("/pending"), /^Error: offline_http_timeout$/);
  await timed.close();
  const aborter = new AbortController();
  const client = createOfflineHttpClient(host.origin, { timeoutMs: 1000, signal: aborter.signal });
  const pending = client.request("/pending");
  aborter.abort();
  await assert.rejects(pending, /^Error: offline_http_aborted$/);
  const closing = client.close();
  assert.equal(client.close(), closing);
  await closing;
  await assert.rejects(client.request("/pending"), /^Error: offline_http_closed$/);
});

test("close 主动关闭多个在途请求并等待真实 socket close", async (t) => {
  let entered = 0;
  const allEntered = deferred();
  let aborted = 0;
  const allAborted = deferred();
  const host = await startAgentLoopbackServer({ requestTimeoutMs: 1500, handle: async (request) => {
    entered++;
    if (entered === 3) allEntered.resolve();
    await new Promise<void>((resolve) => request.signal.addEventListener("abort", () => {
      aborted++;
      if (aborted === 3) allAborted.resolve();
      resolve();
    }, { once: true }));
    return new Response("done");
  } });
  const client = createOfflineHttpClient(host.origin, { timeoutMs: 1000 });
  t.after(async () => { await client.close(); await host.close(); });
  const requests = Array.from({ length: 3 }, () => client.request("/pending").then(() => "unexpected", (error: Error) => error.message));
  await allEntered.promise;
  await client.close();
  assert.deepEqual(await Promise.all(requests), Array(3).fill("offline_http_aborted"));
  await allAborted.promise;
  await host.close();
});

test("非法 header 与已关闭端口只返回固定错误，不泄漏请求内容", async (t) => {
  const host = await startAgentLoopbackServer({ requestTimeoutMs: 1000, handle: async () => new Response("ok") });
  const client = createOfflineHttpClient(host.origin, { timeoutMs: 500 });
  t.after(async () => { await client.close(); await host.close(); });
  await assert.rejects(client.request("/private-path", { headers: { "x-private": "private\nvalue" } }), /^Error: offline_http_invalid_request$/);
  await host.close();
  await assert.rejects(client.request("/private-path"), /^Error: offline_http_request_failed$/);
});
