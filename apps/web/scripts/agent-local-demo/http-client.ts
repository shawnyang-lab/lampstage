import { request as nodeRequest, type IncomingHttpHeaders } from "node:http";

export interface OfflineHttpClientOptions {
  signal?: AbortSignal;
  timeoutMs: number;
}

export interface OfflineHttpRequestOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: unknown;
  stopAfterFirstEvent?: boolean;
}

export interface OfflineHttpResult {
  status: number;
  headers: IncomingHttpHeaders;
  bytes: Buffer;
  interrupted: boolean;
}

const RESPONSE_LIMIT_BYTES = 8 * 1024 * 1024;
const failure = (code: string) => new Error(`offline_http_${code}`);

function validPath(path: string): boolean {
  if (!path.startsWith("/") || path.startsWith("//") || /[\\\x00-\x20\x7f#]/.test(path)) return false;
  const pathname = path.split("?", 1)[0];
  if (pathname.includes("//") || /%(?:2f|5c|25|0[0-9a-f]|1[0-9a-f]|7f)/i.test(pathname) || /%(?![0-9a-f]{2})/i.test(pathname)) return false;
  try { return !decodeURIComponent(pathname).split("/").some((part) => part === "." || part === ".."); }
  catch { return false; }
}

/** 一次性离线演示专用客户端；测试身份仅在这个脚本层构造。 */
export function createOfflineHttpClient(origin: string, options: OfflineHttpClientOptions) {
  let address: URL;
  try { address = new URL(origin); } catch { throw failure("invalid_config"); }
  if (address.protocol !== "http:" || address.hostname !== "127.0.0.1" || !address.port || origin !== address.origin
    || !Number.isSafeInteger(options.timeoutMs) || options.timeoutMs < 1 || options.timeoutMs > 300_000) {
    throw failure("invalid_config");
  }
  const pending = new Set<Promise<OfflineHttpResult>>();
  const controllers = new Set<AbortController>();
  let closed = false;
  let closePromise: Promise<void> | undefined;

  async function perform(path: string, requestOptions: OfflineHttpRequestOptions): Promise<OfflineHttpResult> {
    if (!validPath(path)) throw failure("invalid_target");
    if (options.signal?.aborted) throw failure("aborted");
    const method = requestOptions.method ?? "GET";
    if (!/^[A-Z]+$/.test(method)) throw failure("invalid_request");
    let body: string | undefined;
    const headers: Record<string, string> = { origin, "x-offline-account": "owner" };
    try {
      if (requestOptions.body !== undefined) body = JSON.stringify(requestOptions.body);
      for (const [name, value] of Object.entries(requestOptions.headers ?? {})) headers[name.toLowerCase()] = value;
      if (body !== undefined) {
        headers["content-type"] ??= "application/json";
        headers["content-length"] = String(Buffer.byteLength(body));
      }
      headers.connection = "close";
    } catch { throw failure("invalid_request"); }

    const controller = new AbortController();
    controllers.add(controller);
    let settled = false;
    let resolveOutcome!: (value: OfflineHttpResult) => void;
    let rejectOutcome!: (error: Error) => void;
    const outcome = new Promise<OfflineHttpResult>((resolve, reject) => { resolveOutcome = resolve; rejectOutcome = reject; });
    const reject = (code: string) => {
      if (settled) return;
      settled = true;
      rejectOutcome(failure(code));
    };
    const resolve = (value: OfflineHttpResult) => {
      if (settled) return;
      settled = true;
      resolveOutcome(value);
    };
    let request: ReturnType<typeof nodeRequest>;
    try {
      // hostname/port 来自已验证的固定宿主；不接受目标 URL，也不跟随重定向。
      request = nodeRequest({ hostname: "127.0.0.1", port: address.port, path, method, headers, agent: false });
    } catch {
      controllers.delete(controller);
      throw failure("invalid_request");
    }
    let socketClosed: Promise<void> = Promise.resolve();
    const requestClosed = new Promise<void>((resolveClosed) => {
      request.once("close", () => { reject("request_failed"); resolveClosed(); });
    });
    request.once("socket", (socket) => {
      socketClosed = new Promise<void>((resolveClosed) => socket.once("close", () => resolveClosed()));
    });
    const abort = () => { reject("aborted"); request.destroy(); };
    const externalAbort = () => controller.abort();
    controller.signal.addEventListener("abort", abort, { once: true });
    options.signal?.addEventListener("abort", externalAbort, { once: true });
    const timeout = setTimeout(() => { reject("timeout"); request.destroy(); }, options.timeoutMs);
    request.once("error", () => reject("request_failed"));
    request.once("response", (response) => {
      const chunks: Buffer[] = [];
      let bytes = 0;
      let eventTail = "";
      const result = (interrupted: boolean): OfflineHttpResult => ({
        status: response.statusCode ?? 0,
        headers: response.headers,
        bytes: Buffer.concat(chunks, bytes),
        interrupted,
      });
      response.on("data", (chunk: Buffer) => {
        if (settled) return;
        bytes += chunk.byteLength;
        if (bytes > RESPONSE_LIMIT_BYTES) { reject("response_too_large"); request.destroy(); return; }
        chunks.push(chunk);
        if (requestOptions.stopAfterFirstEvent && /^text\/event-stream(?:;|$)/i.test(response.headers["content-type"] ?? "")) {
          eventTail += chunk.toString("utf8");
          let delimiter: RegExpExecArray | null;
          while ((delimiter = /\r?\n\r?\n/.exec(eventTail))) {
            const event = eventTail.slice(0, delimiter.index);
            eventTail = eventTail.slice(delimiter.index + delimiter[0].length);
            if (/^id:[ \t]*[^\s\r\n]+[ \t]*\r?$/m.test(event)) {
              resolve(result(true));
              request.destroy();
              return;
            }
          }
        }
      });
      response.once("end", () => resolve(result(false)));
      response.once("aborted", () => reject("request_failed"));
      response.once("error", () => reject("request_failed"));
    });
    try {
      if (options.signal?.aborted) controller.abort();
      if (!controller.signal.aborted) request.end(body);
      return await outcome;
    } catch (error) {
      // 这里只重抛本模块产生的固定码；Node 原始异常从不跨出边界。
      if (error instanceof Error && /^offline_http_(?:aborted|timeout|request_failed|response_too_large)$/.test(error.message)) throw error;
      throw failure("request_failed");
    } finally {
      clearTimeout(timeout);
      options.signal?.removeEventListener("abort", externalAbort);
      controller.signal.removeEventListener("abort", abort);
      request.destroy();
      // resolve/abort 本身不能代表资源关闭，调用方收到结果前等到两个真实 close。
      await requestClosed;
      await socketClosed;
      controllers.delete(controller);
    }
  }

  return Object.freeze({
    request(path: string, requestOptions: OfflineHttpRequestOptions = {}): Promise<OfflineHttpResult> {
      if (closed) return Promise.reject(failure("closed"));
      const task = perform(path, requestOptions);
      pending.add(task);
      void task.then(() => pending.delete(task), () => pending.delete(task));
      return task;
    },
    close(): Promise<void> {
      if (!closePromise) {
        closed = true;
        for (const controller of controllers) controller.abort();
        closePromise = (async () => { while (pending.size) await Promise.allSettled([...pending]); })();
      }
      return closePromise;
    },
  });
}
