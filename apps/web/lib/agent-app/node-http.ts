import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { Socket } from "node:net";
import { createUploadRequestBody } from "./upload-stream";

export interface AgentLoopbackServerOptions {
  handle: (request: Request) => Promise<Response>;
  requestTimeoutMs: number;
  bodyLimitBytes?: number;
  assetUploadsEnabled?: boolean;
}

export interface AgentLoopbackServer {
  readonly origin: string;
  close(): Promise<void>;
}

const MAX_BODY_BYTES = 32 * 1024;

function safeTarget(target: string): boolean {
  if (!target.startsWith("/") || target.startsWith("//") || /[\\\x00-\x20\x7f#]/.test(target)) return false;
  const path = target.split("?", 1)[0];
  if (path.includes("//") || /%(?:2f|5c|25|0[0-9a-f]|1[0-9a-f]|7f)/i.test(path)) return false;
  if (/%(?![0-9a-f]{2})/i.test(path)) return false;
  try {
    return !decodeURIComponent(path).split("/").some((part) => part === "." || part === "..");
  } catch {
    return false;
  }
}

function rawHeaderValues(request: IncomingMessage, name: string): string[] {
  const values: string[] = [];
  for (let index = 0; index < request.rawHeaders.length; index += 2) {
    if (request.rawHeaders[index].toLowerCase() === name) values.push(request.rawHeaders[index + 1]);
  }
  return values;
}

function fixedError(response: ServerResponse, status: number, code: string): void {
  if (response.destroyed || response.writableEnded) return;
  if (response.headersSent) {
    response.destroy();
    return;
  }
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "private, no-store",
    connection: "close",
  });
  response.end(JSON.stringify({ error: code }));
}

function readBody(request: IncomingMessage, signal: AbortSignal, limit: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    const cleanup = () => {
      request.off("data", data);
      request.off("end", end);
      request.off("error", error);
      signal.removeEventListener("abort", abort);
    };
    const error = () => { cleanup(); reject(new Error("agent_http_read_failed")); };
    const abort = () => { request.pause(); error(); };
    const end = () => { cleanup(); resolve(Buffer.concat(chunks, size)); };
    const data = (chunk: Buffer) => {
      size += chunk.byteLength;
      if (size > limit) {
        request.pause();
        cleanup();
        reject(new Error("agent_http_body_too_large"));
      } else chunks.push(chunk);
    };
    if (signal.aborted) { error(); return; }
    request.on("data", data);
    request.once("end", end);
    request.once("error", error);
    signal.addEventListener("abort", abort, { once: true });
  });
}

function waitForOutput(response: ServerResponse, signal: AbortSignal, event: "drain" | "finish"): Promise<void> {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      response.off(event, drain);
      response.off("close", fail);
      response.off("error", fail);
      signal.removeEventListener("abort", fail);
    };
    const drain = () => { cleanup(); resolve(); };
    const fail = () => { cleanup(); reject(new Error("agent_http_output_closed")); };
    if (signal.aborted || response.destroyed) { fail(); return; }
    response.once(event, drain);
    response.once("close", fail);
    response.once("error", fail);
    signal.addEventListener("abort", fail, { once: true });
  });
}

async function writeResponse(value: Response, response: ServerResponse, signal: AbortSignal): Promise<void> {
  const reader = value.body?.getReader();
  let cancellation: Promise<void> | undefined;
  const cancel = () => {
    // 取消仅作用于本次 HTTP 订阅；不调用业务取消或后台执行。
    if (reader && !cancellation) cancellation = reader.cancel().catch(() => undefined);
  };
  signal.addEventListener("abort", cancel, { once: true });
  try {
    if (signal.aborted) { cancel(); return; }
    response.statusCode = value.status;
    value.headers.forEach((headerValue, name) => {
      if (!["connection", "transfer-encoding", "keep-alive", "upgrade", "trailer"].includes(name)) {
        response.setHeader(name, headerValue);
      }
    });
    response.setHeader("connection", "close");
    response.flushHeaders();
    if (reader) {
      while (!signal.aborted) {
        const chunk = await reader.read();
        if (chunk.done || signal.aborted) break;
        if (!response.write(chunk.value)) await waitForOutput(response, signal, "drain");
      }
    }
    if (!signal.aborted) {
      const finished = waitForOutput(response, signal, "finish");
      response.end();
      await finished;
    }
  } finally {
    signal.removeEventListener("abort", cancel);
    cancel();
    await cancellation;
    reader?.releaseLock();
  }
}

/** 显式启动本地宿主；handle 及其返回流必须在取消后有界结束，宿主等待真实 Promise 后才完成清理。 */
export async function startAgentLoopbackServer(options: AgentLoopbackServerOptions): Promise<AgentLoopbackServer> {
  const { handle, requestTimeoutMs, bodyLimitBytes = MAX_BODY_BYTES, assetUploadsEnabled = false } = options;
  if (typeof handle !== "function" || !Number.isSafeInteger(requestTimeoutMs) || requestTimeoutMs < 1 || requestTimeoutMs > 300_000
    || !Number.isSafeInteger(bodyLimitBytes) || bodyLimitBytes < 1 || bodyLimitBytes > MAX_BODY_BYTES
    || typeof assetUploadsEnabled !== "boolean") {
    throw new Error("agent_http_invalid_config");
  }
  const sockets = new Set<Socket>();
  const headerTimers = new Map<Socket, ReturnType<typeof setTimeout>>();
  const controllers = new Set<AbortController>();
  const work = new Set<Promise<void>>();
  let origin = "";
  let authority = "";
  let closing = false;
  let closePromise: Promise<void> | undefined;
  const server = createServer((incoming, outgoing) => {
    clearTimeout(headerTimers.get(incoming.socket));
    headerTimers.delete(incoming.socket);
    if (closing) { incoming.socket.destroy(); return; }
    const controller = new AbortController();
    let upload: ReturnType<typeof createUploadRequestBody> | undefined;
    const outputFinished = new Promise<void>(resolve => {
      outgoing.once("finish", resolve); outgoing.once("close", resolve);
    });
    controllers.add(controller);
    const abort = () => controller.abort();
    incoming.once("aborted", abort);
    outgoing.on("error", abort);
    const onClose = () => { if (!outgoing.writableFinished) abort(); };
    outgoing.once("close", onClose);
    const timeout = setTimeout(() => {
      fixedError(outgoing, 408, "agent_http_timeout");
      abort();
    }, requestTimeoutMs);
    const run = async () => {
      try {
        const hosts = rawHeaderValues(incoming, "host");
        const origins = rawHeaderValues(incoming, "origin");
        if (hosts.length !== 1 || hosts[0] !== authority) { fixedError(outgoing, 400, "agent_http_invalid_host"); return; }
        if (origins.length > 1 || (origins.length === 1 && origins[0] !== origin)) { fixedError(outgoing, 403, "agent_http_invalid_origin"); return; }
        if (!safeTarget(incoming.url ?? "")) { fixedError(outgoing, 400, "agent_http_invalid_target"); return; }
        const method = incoming.method ?? "GET";
        const headers = new Headers();
        for (let index = 0; index < incoming.rawHeaders.length; index += 2) headers.append(incoming.rawHeaders[index], incoming.rawHeaders[index + 1]);
        let requestBody: BodyInit | undefined;
        if (assetUploadsEnabled && method === "POST" && incoming.url === "/api/agent/assets") {
          upload = createUploadRequestBody(incoming, controller.signal);
          requestBody = upload.body;
        } else {
          const body = await readBody(incoming, controller.signal, bodyLimitBytes);
          if (controller.signal.aborted) return;
          if ((method === "GET" || method === "HEAD") && body.length) { fixedError(outgoing, 400, "agent_http_invalid_body"); return; }
          if (body.length) requestBody = new Uint8Array(body);
        }
        const init: RequestInit & { duplex?: "half" } = {
          method, headers, signal: controller.signal,
          ...(requestBody ? { body: requestBody } : {}), ...(upload ? { duplex: "half" as const } : {}),
        };
        const request = new Request(origin + incoming.url, init);
        // 超时/断开不丢弃实际 handler：晚返回的结果仍进入清理路径。
        const value = await handle(request);
        upload?.dispose();
        if (upload?.tooLarge && !controller.signal.aborted) {
          await value.body?.cancel().catch(() => undefined);
          fixedError(outgoing, 413, "agent_http_body_too_large");
          return;
        }
        await writeResponse(value, outgoing, controller.signal);
      } catch (error) {
        if (!controller.signal.aborted) {
          const tooLarge = upload?.tooLarge || (error instanceof Error && error.message === "agent_http_body_too_large");
          fixedError(outgoing, tooLarge ? 413 : 500, tooLarge ? "agent_http_body_too_large" : "agent_http_failed");
          abort();
        }
      } finally {
        upload?.dispose();
        if (outgoing.writableEnded && !outgoing.writableFinished && !outgoing.destroyed) await outputFinished;
        // Connection: close 让 Node 在响应写完后结束连接；此处 destroy 会在未读入站数据存在时发 RST 截断错误响应。
        if (upload && !incoming.complete && outgoing.writableFinished) incoming.socket.end();
        clearTimeout(timeout);
        controllers.delete(controller);
        incoming.off("aborted", abort);
        outgoing.off("close", onClose);
        // 错误监听保留到响应 socket 释放，避免未处理的异步错误。
      }
    };
    const task = run();
    work.add(task);
    void task.finally(() => work.delete(task));
  });
  server.maxRequestsPerSocket = 1;
  server.headersTimeout = requestTimeoutMs;
  server.requestTimeout = requestTimeoutMs;
  server.keepAliveTimeout = 1;
  server.on("connection", (socket) => {
    sockets.add(socket);
    const timer = setTimeout(() => socket.destroy(), requestTimeoutMs);
    headerTimers.set(socket, timer);
    socket.once("close", () => {
      clearTimeout(headerTimers.get(socket));
      headerTimers.delete(socket);
      sockets.delete(socket);
    });
  });
  server.on("clientError", (_error, socket) => socket.destroy());
  server.on("connect", (_request, socket) => socket.destroy());
  server.on("upgrade", (_request, socket) => socket.destroy());
  await new Promise<void>((resolve, reject) => {
    const failed = () => reject(new Error("agent_http_start_failed"));
    server.once("error", failed);
    server.listen(0, "127.0.0.1", () => { server.off("error", failed); resolve(); });
  });
  const address = server.address();
  if (!address || typeof address === "string") { server.close(); throw new Error("agent_http_start_failed"); }
  authority = `127.0.0.1:${address.port}`;
  origin = `http://${authority}`;
  return Object.freeze({
    origin,
    close() {
      if (!closePromise) {
        closing = true;
        closePromise = (async () => {
          const stopped = new Promise<void>((resolve) => server.close(() => resolve()));
          for (const controller of controllers) controller.abort();
          for (const socket of sockets) socket.destroy();
          for (const timer of headerTimers.values()) clearTimeout(timer);
          headerTimers.clear();
          await stopped;
          // close/abort 不是工作结束证明；真实 handler 与输出取消均完成后才返回。
          while (work.size) await Promise.allSettled([...work]);
        })();
      }
      return closePromise;
    },
  });
}
