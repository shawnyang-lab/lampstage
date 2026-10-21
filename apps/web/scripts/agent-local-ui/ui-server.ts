import { createAgentAppDispatcher } from "../../lib/agent-app/http-dispatcher";
import { createInFlightTracker } from "../../lib/agent-app/in-flight";
import { startAgentLoopbackServer } from "../../lib/agent-app/node-http";
import type { OfflineHost } from "../agent-local-demo/offline-host";

export interface UiBundle { html: string; js: Buffer; css: Buffer }

export const UI_COOKIE_NAME = "lamp_offline_ui";

/** 仅识别本批固定测试标签；重复、编码或未知值一律视为未认证。 */
export function parseUiIdentity(header: string | null): "owner" | "other" | null {
  if (header === null) return null;
  let identity: "owner" | "other" | null = null;
  let found = false;
  for (const part of header.split(";")) {
    const cookie = part.trim();
    const equal = cookie.indexOf("=");
    if (cookie === UI_COOKIE_NAME) return null;
    if (equal < 0 || cookie.slice(0, equal) !== UI_COOKIE_NAME) continue;
    if (found) return null;
    found = true;
    const value = cookie.slice(equal + 1);
    if (value !== "owner" && value !== "other") return null;
    identity = value;
  }
  return identity;
}

export interface UiServerControl {
  loseNextCreate: boolean;
  holdRun: null | { runId: string; entered: () => void; wait: Promise<void> };
}

export interface UiServerEvidence {
  requests: number;
  createAttempts: Array<{ key: string | null; snapshot: string; runId: string | null; status: number; realStatus: number }>;
  approvedRuns: Set<string>;
  sseRequests: Array<{ runId: string; after: number; account: string | null }>;
  downloads: Array<{ status: number; accountPresent: boolean; attachment: boolean; size: number | null }>;
}

const noStore = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };

function failure(status: number, error: "not_found" | "method_not_allowed" | "agent_unavailable" | "request_aborted", allow?: string): Response {
  return Response.json({ error }, { status, headers: { ...noStore, ...(allow ? { Allow: allow } : {}) } });
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)
      .map(([key, entry]) => [key, canonical(entry)]));
  }
  return value;
}

function staticResponse(body: string | Buffer, contentType: string): Response {
  return new Response(typeof body === "string" ? body : new Uint8Array(body), { headers: {
    ...noStore,
    "Content-Type": contentType,
    "Content-Security-Policy": "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  } });
}

/** 本地浏览器入口只包装已冻结的业务 dispatcher，故障状态和比较值仅保存在进程内。 */
export async function startOfflineUiServer({ host, bundle, signal }: {
  host: Pick<OfflineHost, "app">;
  bundle: UiBundle;
  signal: AbortSignal;
}): Promise<{
  origin: string;
  close(): Promise<void>;
  waitForIdle(): Promise<void>;
  control: UiServerControl;
  evidence: UiServerEvidence;
}> {
  if (signal.aborted) throw new Error("offline_ui_aborted");
  const work = createInFlightTracker();
  const control: UiServerControl = { loseNextCreate: false, holdRun: null };
  const evidence: UiServerEvidence = { requests: 0, createAttempts: [], approvedRuns: new Set(), sseRequests: [], downloads: [] };
  let dispatch: ReturnType<typeof createAgentAppDispatcher> | undefined;
  let closing = false;
  const server = await startAgentLoopbackServer({ requestTimeoutMs: 15_000, handle: request => work.track(async () => {
    evidence.requests++;
    if (closing || signal.aborted || request.signal.aborted) return failure(499, "request_aborted");
    if (!dispatch) return failure(503, "agent_unavailable");
    const url = new URL(request.url);
    const path = url.pathname;
    if (path === "/" || path === "/bundle.js" || path === "/bundle.css") {
      if (request.url.includes("?")) return failure(404, "not_found");
      if (request.method !== "GET") return failure(405, "method_not_allowed", "GET");
      if (path === "/") return staticResponse(bundle.html, "text/html; charset=utf-8");
      if (path === "/bundle.js") return staticResponse(bundle.js, "text/javascript; charset=utf-8");
      return staticResponse(bundle.css, "text/css; charset=utf-8");
    }
    if (!path.startsWith("/api/agent")) return failure(404, "not_found");

    const headers = new Headers(request.headers);
    headers.delete("x-offline-account");
    const identity = parseUiIdentity(headers.get("cookie"));
    headers.delete("cookie");
    if (identity !== null) headers.set("x-offline-account", identity);
    request = new Request(request, { headers });

    const create = request.method === "POST" && /^\/api\/agent\/threads\/[^/%]+\/runs$/.test(path);
    const approve = request.method === "POST" && /^\/api\/agent\/runs\/([^/%]+)\/approve$/.exec(path);
    const events = request.method === "GET" && /^\/api\/agent\/runs\/([^/%]+)\/events$/.exec(path);
    const run = request.method === "GET" && /^\/api\/agent\/runs\/([^/%]+)$/.exec(path);
    const download = request.method === "GET" && /^\/api\/agent\/artifacts\/[^/%]+\/content$/.test(path)
      && url.search === "?download=1";
    let key: string | null = null;
    let snapshot = "";
    if (create) {
      key = request.headers.get("idempotency-key");
      try { snapshot = JSON.stringify(canonical(await request.clone().json())) ?? "<invalid-json>"; }
      catch { snapshot = "<invalid-json>"; }
    }
    if (events) {
      const after = url.searchParams.get("after");
      evidence.sseRequests.push({ runId: events[1], after: after !== null && /^\d+$/.test(after) ? Number(after) : -1,
        account: request.headers.get("x-offline-account") });
    }
    if (signal.aborted || request.signal.aborted) return failure(499, "request_aborted");
    const response = await dispatch(request);
    if (download) {
      const length = response.headers.get("content-length");
      const size = length !== null && /^\d+$/.test(length) ? Number(length) : NaN;
      const account = request.headers.get("x-offline-account");
      evidence.downloads.push({ status: response.status, accountPresent: account === "owner" || account === "other",
        attachment: response.headers.get("content-disposition")?.toLowerCase().startsWith("attachment") ?? false,
        size: Number.isSafeInteger(size) ? size : null });
    }
    if (signal.aborted || request.signal.aborted) return failure(499, "request_aborted");

    if (create) {
      let runId: string | null = null;
      if (response.status === 202) {
        try {
          const dto: unknown = await response.clone().json();
          if (dto && typeof dto === "object" && "runId" in dto && typeof dto.runId === "string") runId = dto.runId;
        } catch { /* 非预期 DTO 交回原响应。 */ }
      }
      const lost = response.status === 202 && control.loseNextCreate;
      if (lost) control.loseNextCreate = false;
      evidence.createAttempts.push({ key, snapshot, runId, status: lost ? 503 : response.status, realStatus: response.status });
      return lost ? failure(503, "agent_unavailable") : response;
    }
    if (approve && response.status === 200) {
      try {
        const dto: unknown = await response.clone().json();
        if (dto && typeof dto === "object" && "created" in dto && dto.created === true) evidence.approvedRuns.add(approve[1]);
      } catch { /* 非预期 DTO 交回原响应。 */ }
    }
    if (run && response.status === 200 && control.holdRun?.runId === run[1]) {
      const hold = control.holdRun;
      control.holdRun = null;
      hold.entered();
      await hold.wait;
      if (signal.aborted || request.signal.aborted) return failure(499, "request_aborted");
    }
    return response;
  }) });
  // 实际 origin 只能由已绑定的 loopback server 决定，绝不取自请求头。
  dispatch = createAgentAppDispatcher({ origin: server.origin,
    sessionHandlers: host.app.sessionHandlers, readHandlers: host.app.readHandlers });
  return {
    origin: server.origin,
    control, evidence,
    async close() { closing = true; await server.close(); await work.waitForIdle(); },
    waitForIdle: () => work.waitForIdle(),
  };
}
