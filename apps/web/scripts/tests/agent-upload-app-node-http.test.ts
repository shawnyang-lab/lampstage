import assert from "node:assert/strict";
import { request as httpRequest, type IncomingMessage } from "node:http";
import { PassThrough } from "node:stream";
import test from "node:test";
import { startAgentLoopbackServer } from "../../lib/agent-app/node-http";
import { createUploadRequestBody } from "../../lib/agent-app/upload-stream";
import { createAgentAssetUploadHandler } from "../../lib/agent-assets/http";

const KIB = 1024;
const UPLOAD_LIMIT = 5 * 1024 * KIB + 64 * KIB;

function gate() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => { release = resolve; });
  return { promise, release };
}

async function within<T>(promise: Promise<T>, label: string, ms = 1200): Promise<T> {
  let timer!: ReturnType<typeof setTimeout>;
  try {
    return await Promise.race([promise, new Promise<T>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`test_deadline:${label}`)), ms);
    })]);
  } finally {
    clearTimeout(timer);
  }
}

function received(response: IncomingMessage): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    response.on("data", (chunk: Buffer) => chunks.push(chunk));
    response.once("error", reject);
    response.once("aborted", () => reject(new Error("response_aborted")));
    response.once("end", () => resolve({ status: response.statusCode ?? 0, body: Buffer.concat(chunks).toString("utf8") }));
  });
}

function partialPost(origin: string, path: string, contentLength: number, contentType = "application/octet-stream") {
  const request = httpRequest(origin + path, {
    method: "POST", agent: false,
    headers: { origin, "content-type": contentType, "content-length": contentLength },
  });
  const response = new Promise<{ status: number; body: string }>((resolve, reject) => {
    request.once("response", (incoming) => { void received(incoming).then(resolve, reject); });
    request.once("error", reject);
  });
  // 响应 Promise 即使 cleanup 先行也必须有 rejection consumer。
  void response.catch(() => undefined);
  request.flushHeaders();
  return { request, response };
}

test("流桥在无人读取时不 resume 或消费前缀，dispose 释放监听器", async () => {
  const incoming = new PassThrough();
  const resume = incoming.resume.bind(incoming);
  let resumeCalls = 0;
  incoming.resume = () => { resumeCalls++; return resume(); };
  const controller = new AbortController();
  const bridge = createUploadRequestBody(incoming as unknown as IncomingMessage, controller.signal);
  try {
    const prefix = Buffer.from("unconsumed-prefix");
    incoming.write(prefix);
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.equal(resumeCalls, 0);
    assert.equal(bridge.bytesRead, 0);
    assert.equal(incoming.readableLength, prefix.length);
    bridge.dispose();
    assert.equal(incoming.listenerCount("data"), 0);
    assert.equal(incoming.listenerCount("end"), 0);
    assert.equal(incoming.listenerCount("error"), 0);
    const reader = bridge.body.getReader();
    try { assert.equal((await reader.read()).done, true); }
    finally { reader.releaseLock(); }
  } finally {
    bridge.dispose();
    incoming.destroy();
  }
});

test("上传能力配置必须是布尔值，普通 bodyLimit 最大仍为 32 KiB", async () => {
  for (const options of [
    { assetUploadsEnabled: "true" },
    { assetUploadsEnabled: 1 },
    { assetUploadsEnabled: null },
    { assetUploadsEnabled: true, bodyLimitBytes: 32769 },
  ]) {
    let created: Awaited<ReturnType<typeof startAgentLoopbackServer>> | undefined;
    try {
      created = await startAgentLoopbackServer({
        requestTimeoutMs: 800, handle: async () => new Response("ok"), ...options,
      } as Parameters<typeof startAgentLoopbackServer>[0]);
    } catch (error) {
      assert.match(String(error), /agent_http_invalid_config/);
      continue;
    } finally {
      await created?.close();
    }
    assert.fail(`invalid configuration was accepted: ${JSON.stringify(options)}`);
  }
});

test("默认关闭时上传路径真实 32 KiB 超限返回 413，handler 未调用", async () => {
  let called = 0;
  const host = await startAgentLoopbackServer({ requestTimeoutMs: 1000, handle: async () => {
    called++;
    return new Response("unexpected");
  } });
  try {
    const response = await fetch(host.origin + "/api/agent/assets", {
      method: "POST", headers: { origin: host.origin }, body: Buffer.alloc(32 * KIB + 1, 0x61),
    });
    assert.equal(response.status, 413);
    assert.deepEqual(await response.json(), { error: "agent_http_body_too_large" });
    assert.equal(called, 0);
  } finally { await host.close(); }
});

test("显式上传只放宽精确 raw POST，实际原 bytes 可跨 32 KiB", async () => {
  const bytes = Buffer.alloc(32 * KIB + 17);
  for (let i = 0; i < bytes.length; i++) bytes[i] = i % 251;
  let called = 0;
  const host = await startAgentLoopbackServer({ assetUploadsEnabled: true, requestTimeoutMs: 1500, handle: async (request) => {
    called++;
    assert.deepEqual(Buffer.from(await request.arrayBuffer()), bytes);
    return new Response("accepted");
  } });
  try {
    const response = await fetch(host.origin + "/api/agent/assets", { method: "POST", headers: { origin: host.origin }, body: bytes });
    assert.equal(response.status, 200);
    assert.equal(await response.text(), "accepted");
    assert.equal(called, 1);
  } finally { await host.close(); }
});

test("query、尾斜线、编码别名和其他路径的大 body 仍走 32 KiB", async () => {
  let called = 0;
  const host = await startAgentLoopbackServer({ assetUploadsEnabled: true, requestTimeoutMs: 1500, handle: async () => {
    called++;
    return new Response("unexpected");
  } });
  try {
    for (const path of ["/api/agent/assets?x=1", "/api/agent/assets/", "/api/agent/%61ssets", "/api/agent/threads"]) {
      const response = await fetch(host.origin + path, { method: "POST", headers: { origin: host.origin }, body: Buffer.alloc(32 * KIB + 1) });
      assert.equal(response.status, 413, path);
      assert.deepEqual(await response.json(), { error: "agent_http_body_too_large" }, path);
    }
    assert.equal(called, 0);
  } finally { await host.close(); }
});

test("未认证慢上传在 body 未结束时进入 handler，客户端收到完整 401", async () => {
  const entered = gate();
  let calls = 0;
  const host = await startAgentLoopbackServer({ assetUploadsEnabled: true, requestTimeoutMs: 1800, handle: async () => {
    calls++;
    entered.release();
    return Response.json({ error: "unauthorized" }, { status: 401 });
  } });
  const client = partialPost(host.origin, "/api/agent/assets", UPLOAD_LIMIT);
  let sentBodyBytes = 0;
  try {
    client.request.write(Buffer.from("prefix"));
    sentBodyBytes += 6;
    await within(entered.promise, "early_handler");
    const wireBytes = client.request.socket?.bytesWritten ?? 0;
    const response = await within(client.response, "early_401");
    assert.equal(response.status, 401);
    assert.deepEqual(JSON.parse(response.body), { error: "unauthorized" });
    assert.equal(calls, 1);
    assert.equal(sentBodyBytes, 6);
    assert.ok(wireBytes > sentBodyBytes, "实际 TCP bytesWritten 包含请求头和前缀 body");
    assert.ok(sentBodyBytes < UPLOAD_LIMIT);
    assert.equal(client.request.writableEnded, false);
  } finally {
    client.request.destroy();
    await host.close();
  }
});

test("仅发 headers 和少量 body 时 reader.cancel 后仍可写完整 415", async () => {
  const entered = gate();
  let calls = 0;
  const host = await startAgentLoopbackServer({ assetUploadsEnabled: true, requestTimeoutMs: 1800, handle: async (request) => {
    calls++;
    entered.release();
    await request.body!.cancel();
    return Response.json({ error: "unsupported_media_type" }, { status: 415 });
  } });
  const client = partialPost(host.origin, "/api/agent/assets", UPLOAD_LIMIT);
  let sentBodyBytes = 0;
  try {
    client.request.write(Buffer.from("x"));
    sentBodyBytes++;
    await within(entered.promise, "reader_entered");
    const wireBytes = client.request.socket?.bytesWritten ?? 0;
    const response = await within(client.response, "reader_cancel_415");
    assert.equal(response.status, 415);
    assert.deepEqual(JSON.parse(response.body), { error: "unsupported_media_type" });
    assert.equal(calls, 1);
    assert.equal(sentBodyBytes, 1);
    assert.ok(wireBytes > sentBodyBytes);
    assert.equal(client.request.writableEnded, false);
  } finally {
    client.request.destroy();
    await host.close();
  }
});

test("真实 W5C handler 在不完整 multipart 等待读取时自行超时，返回完整 504 并释放输入", async () => {
  let serviceCalls = 0;
  let handler!: ReturnType<typeof createAgentAssetUploadHandler>;
  const host = await startAgentLoopbackServer({ assetUploadsEnabled: true, requestTimeoutMs: 1500,
    handle: request => handler(request) });
  handler = createAgentAssetUploadHandler({ origin: host.origin, timeoutMs: 80,
    authenticate: async () => ({ userId: "owner", source: "session", permissions: ["agent.assets.upload"] }),
    service: { async upload() { serviceCalls++; throw new Error("unexpected_upload"); } },
  });
  const client = partialPost(host.origin, "/api/agent/assets", 4096, "multipart/form-data; boundary=fixture");
  const closed = new Promise<void>(resolve => client.request.once("close", resolve));
  try {
    const prefix = Buffer.from("--fixture\r\nContent-Disposition: form-data; name=\"file\"; filename=\"x.png\"\r\nContent-Type: image/png\r\n\r\n");
    client.request.write(prefix);
    const result = await within(client.response, "w5c_upload_timeout", 1200);
    assert.equal(result.status, 504);
    assert.deepEqual(JSON.parse(result.body), { error: "upload_timeout" });
    assert.ok((client.request.socket?.bytesWritten ?? 0) > prefix.length);
    assert.equal(client.request.writableEnded, false);
    assert.equal(serviceCalls, 0);
  } finally {
    client.request.destroy();
    await closed;
    await host.close();
  }
});

test("chunked 实际累计超 5 MiB + 64 KiB 返回固定 413，后续存储未调用", async () => {
  let stored = 0;
  let handlerCalls = 0;
  const host = await startAgentLoopbackServer({ assetUploadsEnabled: true, requestTimeoutMs: 3500, handle: async (request) => {
    handlerCalls++;
    await request.arrayBuffer();
    stored++;
    return new Response("stored");
  } });
  try {
    const request = httpRequest(host.origin + "/api/agent/assets", {
      method: "POST", agent: false, headers: { origin: host.origin, "transfer-encoding": "chunked" },
    });
    const response = new Promise<{ status: number; body: string }>((resolve, reject) => {
      request.once("response", (incoming) => { void received(incoming).then(resolve, reject); });
    });
    request.on("error", () => undefined);
    void response.catch(() => undefined);
    try {
      // Node 的 chunked 编码会产生多个真实 TCP 分片；长度判定只应看 body bytes。
      const piece = Buffer.alloc(64 * KIB, 0x61);
      let sentBodyBytes = 0;
      while (sentBodyBytes <= UPLOAD_LIMIT) {
        request.write(piece);
        sentBodyBytes += piece.byteLength;
      }
      request.end();
      const result = await within(response, "chunked_limit", 3000);
      assert.equal(result.status, 413);
      assert.deepEqual(JSON.parse(result.body), { error: "agent_http_body_too_large" });
      assert.ok(sentBodyBytes > UPLOAD_LIMIT);
      assert.equal(stored, 0);
      assert.ok(handlerCalls <= 1);
    } finally { request.destroy(); }
  } finally { await host.close(); }
});

test("chunked 恰好 5 MiB + 64 KiB 的真实 body bytes 可完整送达", async () => {
  let receivedBytes = -1;
  const host = await startAgentLoopbackServer({ assetUploadsEnabled: true, requestTimeoutMs: 3500, handle: async (request) => {
    receivedBytes = (await request.arrayBuffer()).byteLength;
    return new Response(String(receivedBytes));
  } });
  try {
    const request = httpRequest(host.origin + "/api/agent/assets", {
      method: "POST", agent: false, headers: { origin: host.origin, "transfer-encoding": "chunked" },
    });
    const response = new Promise<{ status: number; body: string }>((resolve, reject) => {
      request.once("response", (incoming) => { void received(incoming).then(resolve, reject); });
    });
    request.on("error", () => undefined);
    void response.catch(() => undefined);
    try {
      const piece = Buffer.alloc(64 * KIB, 0x61);
      let sentBodyBytes = 0;
      while (sentBodyBytes < UPLOAD_LIMIT) {
        request.write(piece);
        sentBodyBytes += piece.byteLength;
      }
      request.end();
      const result = await within(response, "chunked_exact_limit", 3000);
      assert.equal(result.status, 200);
      assert.equal(result.body, String(UPLOAD_LIMIT));
      assert.equal(sentBodyBytes, UPLOAD_LIMIT);
      assert.equal(receivedBytes, UPLOAD_LIMIT);
    } finally { request.destroy(); }
  } finally { await host.close(); }
});

test("客户端 abort 停止输入并中止 handler；close 等实际晚回", async () => {
  const entered = gate();
  const aborted = gate();
  const releaseHandler = gate();
  let settled = false;
  const host = await startAgentLoopbackServer({ assetUploadsEnabled: true, requestTimeoutMs: 2200, handle: async (request) => {
    request.signal.addEventListener("abort", () => aborted.release(), { once: true });
    entered.release();
    await releaseHandler.promise;
    settled = true;
    return new Response("late");
  } });
  const client = partialPost(host.origin, "/api/agent/assets", UPLOAD_LIMIT);
  let closing: Promise<void> | undefined;
  let closingSettled = false;
  try {
    client.request.write("x");
    await within(entered.promise, "abort_handler_entered");
    client.request.destroy();
    await within(aborted.promise, "client_abort_signal");
    closing = host.close().then(() => { closingSettled = true; });
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.equal(closingSettled, false);
    assert.equal(settled, false);
  } finally {
    client.request.destroy();
    releaseHandler.release();
    await (closing ?? host.close());
  }
  assert.equal(closingSettled, true);
  assert.equal(settled, true);
});

test("慢上传超时停止输入，发出完整 408 且 close 等晚回 handler", async () => {
  const entered = gate();
  const aborted = gate();
  const releaseHandler = gate();
  let settled = false;
  const host = await startAgentLoopbackServer({ assetUploadsEnabled: true, requestTimeoutMs: 250, handle: async (request) => {
    request.signal.addEventListener("abort", () => aborted.release(), { once: true });
    entered.release();
    await releaseHandler.promise;
    settled = true;
    return new Response("late");
  } });
  const client = partialPost(host.origin, "/api/agent/assets", UPLOAD_LIMIT);
  let closing: Promise<void> | undefined;
  let closingSettled = false;
  try {
    client.request.write("x");
    await within(entered.promise, "timeout_handler_entered", 180);
    const response = await within(client.response, "timeout_408", 1000);
    assert.equal(response.status, 408);
    assert.deepEqual(JSON.parse(response.body), { error: "agent_http_timeout" });
    await within(aborted.promise, "timeout_abort_signal");
    closing = host.close().then(() => { closingSettled = true; });
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.equal(closingSettled, false);
    assert.equal(settled, false);
  } finally {
    client.request.destroy();
    releaseHandler.release();
    await (closing ?? host.close());
  }
  assert.equal(closingSettled, true);
  assert.equal(settled, true);
});

test("server.close 停止没有 reader 的未消费上传，并等真实晚回", async () => {
  const entered = gate();
  const aborted = gate();
  const releaseHandler = gate();
  let settled = false;
  const host = await startAgentLoopbackServer({ assetUploadsEnabled: true, requestTimeoutMs: 2200, handle: async (request) => {
    request.signal.addEventListener("abort", () => aborted.release(), { once: true });
    entered.release();
    await releaseHandler.promise;
    settled = true;
    return new Response("late");
  } });
  const client = partialPost(host.origin, "/api/agent/assets", UPLOAD_LIMIT);
  let closing: Promise<void> | undefined;
  let closingSettled = false;
  try {
    client.request.write("x");
    await within(entered.promise, "close_handler_entered");
    closing = host.close().then(() => { closingSettled = true; });
    await within(aborted.promise, "close_abort_signal");
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.equal(closingSettled, false);
    assert.equal(settled, false);
  } finally {
    client.request.destroy();
    releaseHandler.release();
    await (closing ?? host.close());
  }
  assert.equal(closingSettled, true);
  assert.equal(settled, true);
});
