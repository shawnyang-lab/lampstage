import { createInFlightTracker } from "../../lib/agent-app/in-flight";
import { createAgentAppDispatcher } from "../../lib/agent-app/http-dispatcher";
import { startAgentLoopbackServer } from "../../lib/agent-app/node-http";
import { createAgentAssetUploadHandler } from "../../lib/agent-assets/http";
import { createAgentAssetUploadService } from "../../lib/agent-assets/service";
import { createLocalAgentUploadStore } from "../../lib/agent-assets/local-store";
import type { AgentUploadStore } from "../../lib/agent-assets/contracts";
import type { OfflineHost } from "../agent-local-demo/offline-host";
import { parseUiIdentity } from "../agent-local-ui/ui-server";
import type { UiBundle } from "./build";

export interface UploadGate { entered(): void; wait: Promise<void>; release(): void }
export interface UploadUiControl {
  loseNextUploadAfter200: boolean; permissionDenied: boolean;
  holdUploadAfter200: UploadGate | null; holdNextStore: UploadGate | null;
}
const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
const failure = (status: number, error: string) => Response.json({ error }, { status, headers });
function staticResponse(body: string | Buffer, type: string) {
  return new Response(typeof body === "string" ? body : new Uint8Array(body), { headers: { ...headers,
    "Content-Type": type,
    "Content-Security-Policy": "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  } });
}

/** 离线固定身份装配。真实 handler/store 独立追踪；不复制或提前拉取上传 Request body。 */
export async function startUploadUiServer({ host, bundle, root, signal }: {
  host: OfflineHost; bundle: UiBundle; root: string; signal: AbortSignal;
}) {
  if (signal.aborted) throw new Error("upload_ui_aborted");
  const work = createInFlightTracker(), stores = createInFlightTracker();
  const activeGates = new Set<UploadGate>();
  const control: UploadUiControl = { loseNextUploadAfter200: false, permissionDenied: false, holdUploadAfter200: null, holdNextStore: null };
  const counters = { requests: 0, uploadRequests: 0, uploadSuccesses: 0, lostReceipts: 0, storeWrites: 0, storeReads: 0 };
  const realStore = await createLocalAgentUploadStore({ root });
  const store: AgentUploadStore = {
    read: (...args) => stores.track(async () => { counters.storeReads++; return realStore.read(...args); }),
    putIfAbsent: (...args) => stores.track(async () => {
      counters.storeWrites++;
      const hold = control.holdNextStore; control.holdNextStore = null;
      if (hold) { activeGates.add(hold); hold.entered(); try { await hold.wait; } finally { activeGates.delete(hold); } }
      return realStore.putIfAbsent(...args);
    }),
  };
  const service = createAgentAssetUploadService({ client: host.db, store, storage: {} });
  let dispatch: ReturnType<typeof createAgentAppDispatcher> | undefined;
  let closing = false, closePromise: Promise<void> | undefined;
  const server = await startAgentLoopbackServer({ assetUploadsEnabled: true, requestTimeoutMs: 15_000,
    handle: request => work.track(async () => {
      counters.requests++;
      if (closing || signal.aborted || request.signal.aborted) return failure(499, "request_aborted");
      if (!dispatch) return failure(503, "agent_unavailable");
      const url = new URL(request.url), path = url.pathname;
      if (["/", "/bundle.js", "/bundle.css"].includes(path)) {
        if (url.search) return failure(404, "not_found");
        if (request.method !== "GET") return new Response(null, { status: 405, headers: { ...headers, Allow: "GET" } });
        return path === "/" ? staticResponse(bundle.html, "text/html; charset=utf-8") : path === "/bundle.js"
          ? staticResponse(bundle.js, "text/javascript; charset=utf-8") : staticResponse(bundle.css, "text/css; charset=utf-8");
      }
      const identity = parseUiIdentity(request.headers.get("cookie"));
      request.headers.delete("cookie"); request.headers.delete("x-offline-account");
      if (identity) request.headers.set("x-offline-account", identity);
      const upload = request.method === "POST" && path === "/api/agent/assets";
      if (upload) {
        counters.uploadRequests++;
      }
      const response = await dispatch(request);
      if (!upload || response.status !== 200) return response;
      const result: unknown = await response.clone().json();
      if (!result || typeof result !== "object" || !("asset" in result) || !result.asset || typeof result.asset !== "object" ||
        !("id" in result.asset) || typeof result.asset.id !== "string" || !("reused" in result) || typeof result.reused !== "boolean") return response;
      counters.uploadSuccesses++;
      const hold = control.holdUploadAfter200; control.holdUploadAfter200 = null;
      if (hold) { activeGates.add(hold); hold.entered(); try { await hold.wait; } finally { activeGates.delete(hold); } }
      if (control.loseNextUploadAfter200) {
        control.loseNextUploadAfter200 = false; counters.lostReceipts++;
        await response.body?.cancel(); return failure(503, "upload_unavailable");
      }
      return response;
    }),
  });
  const uploadHandler = createAgentAssetUploadHandler({ origin: server.origin, service, timeoutMs: 10_000,
    authenticate: async request => {
      const selected = request.headers.get("x-offline-account");
      const actor = selected === "owner" ? host.owner : selected === "other" ? host.other : null;
      return actor ? { ...actor, permissions: control.permissionDenied ? [] : [...actor.permissions, "agent.assets.upload"] } : null;
    },
  });
  dispatch = createAgentAppDispatcher({ origin: server.origin, sessionHandlers: host.app.sessionHandlers,
    readHandlers: host.app.readHandlers, uploadHandler });
  const close = () => {
    if (!closePromise) {
      closing = true;
      // stop入口/abort与释放gate在第一个await之前执行。
      const failures: unknown[] = [];
      let stopped: Promise<void>;
      try { stopped = server.close(); } catch (error) { failures.push(error); stopped = Promise.resolve(); }
      for (const hold of new Set([control.holdNextStore, control.holdUploadAfter200, ...activeGates])) {
        try { hold?.release(); } catch (error) { failures.push(error); }
      }
      closePromise = (async () => {
        const results = await Promise.allSettled([stopped]);
        await work.waitForIdle(); await stores.waitForIdle();
        signal.removeEventListener("abort", stop);
        if (failures.length || results.some(result => result.status === "rejected")) throw new Error("upload_ui_server_close_failed");
      })();
    }
    return closePromise;
  };
  const stop = () => { void close().catch(() => undefined); };
  signal.addEventListener("abort", stop, { once: true });
  if (signal.aborted) stop();
  return { origin: server.origin, control, counters, close, async waitForIdle() { await work.waitForIdle(); await stores.waitForIdle(); } };
}
export type UploadUiServer = Awaited<ReturnType<typeof startUploadUiServer>>;
