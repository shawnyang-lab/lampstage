import assert from "node:assert/strict";
import { request as httpRequest } from "node:http";
import { connect } from "node:net";
import test from "node:test";
import { startAgentLoopbackServer } from "../../lib/agent-app/node-http";

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
function deferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

async function raw(origin: string, content: string): Promise<string> {
  const url = new URL(origin);
  return new Promise((resolve, reject) => {
    const socket = connect(Number(url.port), url.hostname);
    let output = "";
    socket.setTimeout(2000, () => socket.destroy(new Error("test_timeout")));
    socket.on("data", (data) => { output += data.toString(); });
    socket.once("error", reject);
    socket.once("close", () => resolve(output));
    socket.once("connect", () => socket.write(content));
  });
}

async function closedPort(origin: string): Promise<void> {
  const url = new URL(origin);
  await new Promise<void>((resolve, reject) => {
    const socket = connect(Number(url.port), url.hostname);
    socket.once("connect", () => { socket.destroy(); reject(new Error("port_still_open")); });
    socket.once("error", (error: NodeJS.ErrnoException) => { assert.equal(error.code, "ECONNREFUSED"); resolve(); });
  });
}

test("显式启动、固定 loopback origin、传递字节且关闭幂等", async (t) => {
  let calls = 0;
  const host = await startAgentLoopbackServer({ requestTimeoutMs: 1500, handle: async (request) => {
    calls++;
    assert.equal(new URL(request.url).origin, host.origin);
    return new Response(await request.arrayBuffer(), { headers: { "cache-control": "private, no-store" } });
  } });
  t.after(() => host.close());
  assert.match(host.origin, /^http:\/\/127\.0\.0\.1:\d+$/);
  const result = await fetch(host.origin + "/api/agent/threads", { method: "POST", headers: { origin: host.origin }, body: "测试" });
  assert.equal(await result.text(), "测试");
  assert.equal(result.headers.get("cache-control"), "private, no-store");
  assert.equal(calls, 1);
  const firstClose = host.close();
  assert.equal(host.close(), firstClose);
  await firstClose;
  await closedPort(host.origin);
});

test("实际 Host 与 Origin 固定，任意配对及重复头均不能到达 handler", async (t) => {
  let calls = 0;
  const host = await startAgentLoopbackServer({ requestTimeoutMs: 1500, handle: async () => { calls++; return new Response("ok"); } });
  t.after(() => host.close());
  const authority = new URL(host.origin).host;
  for (const [headers, status] of [
    ["Host: attacker.invalid\r\nOrigin: http://attacker.invalid", 400],
    [`Host: ${authority}\r\nOrigin: http://attacker.invalid`, 403],
    [`Host: ${authority}\r\nHost: ${authority}`, 400],
    [`Host: ${authority}\r\nOrigin: ${host.origin}\r\nOrigin: ${host.origin}`, 403],
    ["Origin: http://attacker.invalid", 400],
  ] as const) {
    const response = await raw(host.origin, `POST /api/agent/threads HTTP/1.1\r\n${headers}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`);
    assert.match(response, new RegExp(`^HTTP/1.1 ${status} `));
    assert.ok(!response.includes("attacker.invalid"));
  }
  assert.equal(calls, 0);
});

test("原始路径拒绝 absolute/network/重复分隔/编码斜杠/点段及二次编码", async (t) => {
  let calls = 0;
  const host = await startAgentLoopbackServer({ requestTimeoutMs: 1500, handle: async () => { calls++; return new Response("ok"); } });
  t.after(() => host.close());
  for (const target of ["http://evil.test/api/agent/threads", "//evil.test/api/agent/threads", "/api//agent/threads", "/api\\agent/threads", "/api/agent#fragment", "/api/%2fagent", "/api/%5cagent", "/api/%252fagent", "/api/./agent", "/api/%2e%2e/agent", "/api/%00agent", "/api/%zzagent"]) {
    const response = await raw(host.origin, `GET ${target} HTTP/1.1\r\nHost: ${new URL(host.origin).host}\r\nConnection: close\r\n\r\n`);
    assert.match(response, /^HTTP\/1.1 400 /, target);
  }
  assert.equal(calls, 0);
});

test("chunked 请求按真实字节限制 32 KiB，允许恰好边界", async (t) => {
  let calls = 0;
  const host = await startAgentLoopbackServer({ requestTimeoutMs: 1500, handle: async (request) => {
    calls++;
    return new Response(String((await request.arrayBuffer()).byteLength));
  } });
  t.after(() => host.close());
  const authority = new URL(host.origin).host;
  const large = "a".repeat(16385);
  const chunked = `${large.length.toString(16)}\r\n${large}\r\n${large.length.toString(16)}\r\n${large}\r\n0\r\n\r\n`;
  const response = await raw(host.origin, `POST /api/agent/threads HTTP/1.1\r\nHost: ${authority}\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n${chunked}`);
  assert.match(response, /^HTTP\/1.1 413 /);
  assert.equal(calls, 0);
  const exact = await fetch(host.origin + "/api/agent/threads", { method: "POST", body: "a".repeat(32768) });
  assert.equal(await exact.text(), "32768");
  assert.equal(calls, 1);
});

test("SSE 首块立即流式输出，客户端断开仅 abort 本次订阅并取消输出流", async (t) => {
  const aborted = deferred();
  const cancelled = deferred();
  let executions = 0;
  const host = await startAgentLoopbackServer({ requestTimeoutMs: 1500, handle: async (request) => {
    executions++;
    request.signal.addEventListener("abort", () => aborted.resolve(), { once: true });
    return new Response(new ReadableStream<Uint8Array>({
      start(controller) { controller.enqueue(new TextEncoder().encode("id: 1\ndata: first\n\n")); },
      cancel() { cancelled.resolve(); },
    }), { headers: { "content-type": "text/event-stream", "cache-control": "private, no-store" } });
  } });
  t.after(() => host.close());
  const controller = new AbortController();
  const result = await fetch(host.origin + "/api/agent/runs/r/events", { signal: controller.signal });
  const reader = result.body!.getReader();
  const first = await reader.read();
  assert.equal(new TextDecoder().decode(first.value), "id: 1\ndata: first\n\n");
  controller.abort();
  await Promise.all([aborted.promise, cancelled.promise]);
  assert.equal(executions, 1);
  await host.close();
  await closedPort(host.origin);
});

test("超时发送固定错误但 close 等待真实晚回 handler 和流取消", async (t) => {
  const entered = deferred();
  const releaseHandler = deferred();
  const releaseCancel = deferred();
  const cancelStarted = deferred();
  let signal: AbortSignal | undefined;
  const host = await startAgentLoopbackServer({ requestTimeoutMs: 80, handle: async (request) => {
    signal = request.signal;
    entered.resolve();
    await releaseHandler.promise;
    return new Response(new ReadableStream({ cancel() { cancelStarted.resolve(); return releaseCancel.promise; } }));
  } });
  t.after(async () => { releaseHandler.resolve(); releaseCancel.resolve(); await host.close(); });
  const pending = fetch(host.origin + "/api/agent/threads");
  await entered.promise;
  const response = await pending;
  assert.equal(response.status, 408);
  assert.deepEqual(await response.json(), { error: "agent_http_timeout" });
  assert.equal(signal!.aborted, true);
  let cleaned = false;
  const closing = host.close().then(() => { cleaned = true; });
  await delay(20);
  assert.equal(cleaned, false);
  releaseHandler.resolve();
  await cancelStarted.promise;
  await delay(20);
  assert.equal(cleaned, false);
  releaseCancel.resolve();
  await closing;
  await closedPort(host.origin);
});

test("close 主动断开在途连接并等真实 handler，错误原文不会泄漏", async (t) => {
  const entered = deferred();
  const release = deferred();
  const aborted = deferred();
  const host = await startAgentLoopbackServer({ requestTimeoutMs: 1500, handle: async (request) => {
    if (new URL(request.url).pathname === "/error") throw new Error("private-request-secret");
    request.signal.addEventListener("abort", () => aborted.resolve(), { once: true });
    entered.resolve();
    await release.promise;
    return new Response("done");
  } });
  t.after(async () => { release.resolve(); await host.close(); });
  const error = await fetch(host.origin + "/error");
  assert.equal(error.status, 500);
  assert.deepEqual(await error.json(), { error: "agent_http_failed" });
  const pending = fetch(host.origin + "/pending").catch(() => undefined);
  await entered.promise;
  let done = false;
  const closing = host.close().then(() => { done = true; });
  await aborted.promise;
  await delay(20);
  assert.equal(done, false);
  release.resolve();
  await Promise.all([closing, pending]);
  await closedPort(host.origin);
});

test("读取未完成 body 和无请求头连接均受时限约束", async (t) => {
  let calls = 0;
  const host = await startAgentLoopbackServer({ requestTimeoutMs: 80, handle: async () => { calls++; return new Response("ok"); } });
  t.after(() => host.close());
  const partial = await raw(host.origin, `POST /api/agent/threads HTTP/1.1\r\nHost: ${new URL(host.origin).host}\r\nContent-Length: 20\r\n\r\na`);
  assert.match(partial, /^HTTP\/1.1 408 /);
  const noHeaders = await raw(host.origin, "GET /");
  assert.equal(noHeaders, "");
  assert.equal(calls, 0);
});

test("响应流无后续数据也会超时、取消并关闭端口", async (t) => {
  const cancelled = deferred();
  const host = await startAgentLoopbackServer({ requestTimeoutMs: 80, handle: async () => new Response(new ReadableStream({
    start(controller) { controller.enqueue(new TextEncoder().encode("first")); },
    cancel() { cancelled.resolve(); },
  })) });
  t.after(() => host.close());
  await new Promise<void>((resolve, reject) => {
    const request = httpRequest(host.origin + "/stream", (response) => {
      response.resume();
      response.once("aborted", resolve);
      response.once("end", () => reject(new Error("stream_should_abort")));
    });
    request.once("error", reject);
    request.end();
  });
  await cancelled.promise;
  await host.close();
  await closedPort(host.origin);
});

test("停止读取的客户端触发输出背压，时限取消而非全量缓存", async (t) => {
  const cancelled = deferred();
  const chunk = new Uint8Array(64 * 1024);
  let pulls = 0;
  const host = await startAgentLoopbackServer({ requestTimeoutMs: 100, handle: async () => new Response(new ReadableStream({
    pull(controller) {
      pulls++;
      controller.enqueue(chunk);
      if (pulls === 2048) controller.close();
    },
    cancel() { cancelled.resolve(); },
  })) });
  t.after(() => host.close());
  const response = await new Promise<import("node:http").IncomingMessage>((resolve, reject) => {
    const request = httpRequest(host.origin + "/large", resolve);
    request.once("error", reject);
    request.end();
  });
  response.pause();
  t.after(() => response.destroy());
  await cancelled.promise;
  assert.ok(pulls < 2048, "输出泵必须在全部内容读取前停在背压处");
  await host.close();
  await closedPort(host.origin);
});

test("无效时限和超过上限的配置在监听前拒绝", async () => {
  for (const configuration of [{ requestTimeoutMs: 0 }, { requestTimeoutMs: 300001 }, { requestTimeoutMs: 100, bodyLimitBytes: 32769 }]) {
    await assert.rejects(startAgentLoopbackServer({ ...configuration, handle: async () => new Response("ok") }), /agent_http_invalid_config/);
  }
});
