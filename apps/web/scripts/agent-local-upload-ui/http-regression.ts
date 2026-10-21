import { request as httpRequest } from "node:http";
import type { OfflineHost } from "../agent-local-demo/offline-host";
import { UI_COOKIE_NAME } from "../agent-local-ui/ui-server";

const uploadPath = "/api/agent/assets";
const maxFileBytes = 5 * 1024 * 1024;
const maxMultipartBytes = maxFileBytes + 64 * 1024;

type UploadServer = {
  origin: string;
  control: { permissionDenied: boolean };
  counters: { storeWrites: number };
};

export interface UploadHttpDriver {
  host: OfflineHost;
  server: UploadServer;
  signal: AbortSignal;
  evidence: Record<string, unknown>;
}

type Snapshot = {
  assets: number; contents: number; jobs: number; runs: number;
  storeWrites: number; hostStoreWrites: number; providers: number; models: number; posts: number;
};

function check(value: unknown, code: string): asserts value {
  if (!value) throw new Error(`upload_http_assertion_${code}`);
}

function fileForm(parts: Array<{ name: string; bytes: Buffer; mime: string }>, extra?: boolean): FormData {
  const form = new FormData();
  for (const part of parts) form.append(part.name, new File([new Uint8Array(part.bytes)], "fixture.png", { type: part.mime }));
  if (extra) form.append("note", "extra");
  return form;
}

async function chunkedBodyAboveLimit(origin: string, cookie: string, signal: AbortSignal) {
  const request = httpRequest(origin + uploadPath, { method: "POST", agent: false,
    headers: { origin, cookie, "content-type": "multipart/form-data; boundary=fixture", "transfer-encoding": "chunked" } });
  let closed = false, responseStarted = false;
  const socketClosed = new Promise<void>(resolve => request.once("close", () => { closed = true; resolve(); }));
  const response = new Promise<{ status: number; body: string }>((resolve, reject) => {
    request.once("response", incoming => {
      responseStarted = true;
      const chunks: Buffer[] = [];
      let completed = false;
      incoming.on("data", (chunk: Buffer) => chunks.push(chunk));
      incoming.once("error", () => reject(new Error("upload_http_limit_response_failed")));
      incoming.once("aborted", () => reject(new Error("upload_http_limit_response_aborted")));
      incoming.once("end", () => { completed = true; resolve({ status: incoming.statusCode ?? 0, body: Buffer.concat(chunks).toString("utf8") }); });
      incoming.once("close", () => { if (!completed) reject(new Error("upload_http_limit_response_closed")); });
    });
    request.once("close", () => { if (!responseStarted) reject(new Error("upload_http_limit_no_response")); });
  });
  void response.catch(() => undefined);
  // 提前拒绝后 ClientRequest 可能另发 error；完整 response 才是本案判据。
  request.on("error", () => undefined);
  const stop = () => request.destroy(new Error("upload_http_aborted"));
  signal.addEventListener("abort", stop, { once: true });
  let bodyBytesSent = 0;
  try {
    if (signal.aborted) stop();
    request.setTimeout(3000, () => request.destroy(new Error("upload_http_limit_timeout")));
    const piece = Buffer.alloc(64 * 1024);
    while (bodyBytesSent <= maxMultipartBytes) {
      request.write(piece);
      bodyBytesSent += piece.byteLength;
    }
    request.end();
    const result = await response;
    const tcpBytesWritten = request.socket?.bytesWritten ?? 0;
    check(bodyBytesSent > maxMultipartBytes && tcpBytesWritten > maxMultipartBytes,
      "multipart_limit_real_chunked_bytes");
    check(JSON.parse(result.body).error === "agent_http_body_too_large", "multipart_limit_fixed_error_body");
    return { status: result.status, tcpBytesWritten, bodyBytesSent };
  } finally {
    signal.removeEventListener("abort", stop);
    request.destroy();
    await socketClosed;
    check(closed, "multipart_limit_socket_closed");
  }
}

/** 仅验证离线宿主的 HTTP 拒绝路径；状态与计数入证据，不保留请求体、cookie 或异常原文。 */
export async function runUploadHttpRegression({ host, server, signal, evidence }: UploadHttpDriver): Promise<void> {
  const statuses: Record<string, number> = {};
  const checks: string[] = [];
  evidence.http = { statuses, checks, stage: "starting", earlyAuth: null, unchanged: false };
  const report = evidence.http as { stage: string; earlyAuth: null | { status: number; tcpBytesWritten: number; bodyPrefixBytes: number; writableEnded: boolean; socketClosed: boolean }; unchanged: boolean };
  const active = () => { if (signal.aborted) throw new Error("upload_http_aborted"); };
  const snapshot = async (): Promise<Snapshot> => ({
    assets: await host.db.uploadedAsset.count(), contents: await host.db.imageContent.count(),
    jobs: await host.db.agentImageJob.count(), runs: await host.db.agentRun.count(),
    storeWrites: server.counters.storeWrites, hostStoreWrites: host.counters.storeWrites,
    providers: host.counters.providerCalls, models: host.counters.modelCalls, posts: host.counters.posts,
  });
  const baseline = await snapshot();
  const unchanged = async (code: string) => {
    check(JSON.stringify(await snapshot()) === JSON.stringify(baseline), code);
    checks.push(code);
  };
  const post = async (body: BodyInit, headers: Record<string, string> = {}) => {
    active();
    const response = await fetch(server.origin + uploadPath, { method: "POST", headers, body, signal });
    await response.arrayBuffer();
    active();
    return response.status;
  };
  const reject = async (name: string, expected: number, action: () => Promise<number>) => {
    active(); report.stage = name;
    const status = await action();
    statuses[name] = status;
    check(status === expected, `${name}_status`);
    await unchanged(`${name}_no_registration_or_generation`);
  };
  const ownerHeaders = { origin: server.origin, cookie: `${UI_COOKIE_NAME}=owner` };
  const png = host.output;
  const valid = () => fileForm([{ name: "file", bytes: png, mime: "image/png" }]);

  await reject("missing_origin", 403, () => post(valid(), { cookie: ownerHeaders.cookie }));
  await reject("wrong_origin", 403, () => post(valid(), { ...ownerHeaders, origin: "http://invalid.example" }));
  await reject("anonymous", 401, () => post(valid(), { origin: server.origin }));
  await reject("unknown_cookie", 401, () => post(valid(), { origin: server.origin, cookie: `${UI_COOKIE_NAME}=unknown` }));
  await reject("repeated_cookie", 401, () => post(valid(), { origin: server.origin, cookie: `${UI_COOKIE_NAME}=owner; ${UI_COOKIE_NAME}=owner` }));
  await reject("bare_cookie", 401, () => post(valid(), { origin: server.origin, cookie: UI_COOKIE_NAME }));
  await reject("forged_account_header", 401, () => post(valid(), { origin: server.origin, "x-offline-account": "owner" }));
  server.control.permissionDenied = true;
  try { await reject("permission_denied", 403, () => post(valid(), ownerHeaders)); }
  finally { server.control.permissionDenied = false; }

  await reject("extra_field", 400, () => post(fileForm([{ name: "file", bytes: png, mime: "image/png" }], true), ownerHeaders));
  await reject("duplicate_file_field", 400, () => post(fileForm([
    { name: "file", bytes: png, mime: "image/png" }, { name: "file", bytes: png, mime: "image/png" },
  ]), ownerHeaders));
  await reject("multiple_files", 400, () => post(fileForm([
    { name: "file", bytes: png, mime: "image/png" }, { name: "second", bytes: png, mime: "image/png" },
  ]), ownerHeaders));
  await reject("bad_mime", 415, () => post(fileForm([{ name: "file", bytes: png, mime: "text/plain" }]), ownerHeaders));
  await reject("bad_image", 400, () => post(fileForm([{ name: "file", bytes: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), mime: "image/png" }]), ownerHeaders));
  await reject("file_above_5mib", 413, () => post(fileForm([{ name: "file", bytes: Buffer.alloc(maxFileBytes + 1), mime: "image/png" }]), ownerHeaders));
  await reject("multipart_above_total_limit", 413, async () => {
    const result = await chunkedBodyAboveLimit(server.origin, ownerHeaders.cookie, signal);
    (evidence.http as Record<string, unknown>).multipartLimit = {
      tcpBytesWritten: result.tcpBytesWritten, bodyBytesSent: result.bodyBytesSent, socketClosed: true,
    };
    return result.status;
  });

  report.stage = "ordinary_body_limit";
  const ordinary = await fetch(server.origin + "/api/agent/threads", {
    method: "POST", headers: ownerHeaders, body: Buffer.alloc(32 * 1024 + 1), signal,
  });
  await ordinary.arrayBuffer();
  statuses.ordinary_body_limit = ordinary.status;
  check(ordinary.status === 413, "ordinary_body_limit_status");
  await unchanged("ordinary_body_limit_no_registration_or_generation");

  report.stage = "anonymous_slow_upload";
  active();
  const request = httpRequest(server.origin + uploadPath, {
    method: "POST", agent: false,
    headers: { origin: server.origin, "content-type": "multipart/form-data; boundary=fixture", "content-length": 4096 },
  });
  let closed = false;
  const socketClosed = new Promise<void>((resolve) => request.once("close", () => { closed = true; resolve(); }));
  const response = new Promise<{ status: number; body: string }>((resolve, reject) => {
    request.once("response", incoming => {
      const chunks: Buffer[] = [];
      incoming.on("data", (chunk: Buffer) => chunks.push(chunk));
      incoming.once("error", reject);
      incoming.once("aborted", () => reject(new Error("upload_http_response_aborted")));
      incoming.once("end", () => resolve({ status: incoming.statusCode ?? 0, body: Buffer.concat(chunks).toString("utf8") }));
    });
    request.once("error", reject);
  });
  void response.catch(() => undefined);
  const stop = () => request.destroy(new Error("upload_http_aborted"));
  signal.addEventListener("abort", stop, { once: true });
  try {
    request.setTimeout(3000, () => request.destroy(new Error("upload_http_timeout")));
    request.flushHeaders();
    const prefix = Buffer.from("--fixture\r\n");
    request.write(prefix);
    const result = await response;
    const tcpBytesWritten = request.socket?.bytesWritten ?? 0;
    report.earlyAuth = { status: result.status, tcpBytesWritten, bodyPrefixBytes: prefix.byteLength,
      writableEnded: request.writableEnded, socketClosed: false };
    statuses.anonymous_slow_upload = result.status;
    check(result.status === 401, "anonymous_slow_status");
    check(JSON.parse(result.body).error === "unauthorized", "anonymous_slow_complete_error_body");
    check(tcpBytesWritten > prefix.byteLength && request.writableEnded === false, "anonymous_slow_before_body_end");
    await unchanged("anonymous_slow_no_registration_or_generation");
  } finally {
    signal.removeEventListener("abort", stop);
    request.destroy();
    await socketClosed;
    if (report.earlyAuth) report.earlyAuth.socketClosed = closed;
  }
  check(closed, "anonymous_slow_socket_closed");
  report.unchanged = true;
  report.stage = "verified";
}
