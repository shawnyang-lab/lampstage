import type { createAgentSessionHandlers } from "../agent-session/http";
import type { createAgentReadHandlers } from "../agent-session/read/http";

type SessionHandlers = ReturnType<typeof createAgentSessionHandlers>;
type ReadHandlers = ReturnType<typeof createAgentReadHandlers>;

export interface AgentAppDispatcherDependencies {
  origin: string;
  sessionHandlers: SessionHandlers;
  readHandlers: ReadHandlers;
  uploadHandler?: (request: Request) => Promise<Response>;
}

type Route = {
  allow: readonly string[];
  dispatch(request: Request, id?: string): Promise<Response>;
};

const noStore = { "Cache-Control": "private, no-store" };

function errorResponse(code: "not_found" | "method_not_allowed" | "agent_unavailable", status: number, allow?: readonly string[]): Response {
  return Response.json({ error: code }, {
    status,
    headers: { ...noStore, ...(allow ? { Allow: allow.join(", ") } : {}) },
  });
}

/** 只负责精确分发；所有业务校验及 SSE 生命周期仍由原 handler 负责。 */
export function createAgentAppDispatcher({ origin, sessionHandlers, readHandlers, uploadHandler }: AgentAppDispatcherDependencies): (request: Request) => Promise<Response> {
  if (uploadHandler !== undefined && typeof uploadHandler !== "function") throw new Error("invalid_agent_app_upload_handler");
  // 宿主必须显式提供已校验的可信源；不能从请求 Host 或 Origin 推断。
  let trustedOrigin: string;
  try {
    const parsed = new URL(origin);
    if (!/^https?:$/.test(parsed.protocol) || parsed.origin !== origin || parsed.username || parsed.password
      || parsed.pathname !== "/" || parsed.search || parsed.hash) throw new Error();
    trustedOrigin = parsed.origin;
  } catch { throw new Error("invalid_agent_app_origin"); }
  const routes: Array<{ pattern: RegExp; route: Route }> = [
    { pattern: /^\/api\/agent\/threads$/, route: {
      allow: ["GET", "POST"],
      dispatch: (request) => request.method === "GET" ? readHandlers.listThreads(request) : sessionHandlers.createThread(request),
    } },
    { pattern: /^\/api\/agent\/threads\/([^/]+)$/, route: {
      allow: ["GET"], dispatch: (request, id) => sessionHandlers.getThread(request, { params: { id: id! } }),
    } },
    { pattern: /^\/api\/agent\/threads\/([^/]+)\/runs$/, route: {
      allow: ["GET", "POST"],
      dispatch: (request, id) => request.method === "GET"
        ? readHandlers.listRuns(request, { params: { id: id! } })
        : sessionHandlers.createRun(request, { params: { id: id! } }),
    } },
    { pattern: /^\/api\/agent\/runs\/([^/]+)$/, route: {
      allow: ["GET"], dispatch: (request, id) => sessionHandlers.getRun(request, { params: { id: id! } }),
    } },
    { pattern: /^\/api\/agent\/runs\/([^/]+)\/events$/, route: {
      allow: ["GET"], dispatch: (request, id) => sessionHandlers.events(request, { params: { id: id! } }),
    } },
    { pattern: /^\/api\/agent\/runs\/([^/]+)\/approve$/, route: {
      allow: ["POST"], dispatch: (request, id) => sessionHandlers.approve(request, { params: { id: id! } }),
    } },
    { pattern: /^\/api\/agent\/runs\/([^/]+)\/cancel$/, route: {
      allow: ["POST"], dispatch: (request, id) => sessionHandlers.cancel(request, { params: { id: id! } }),
    } },
    { pattern: /^\/api\/agent\/runs\/([^/]+)\/artifacts$/, route: {
      allow: ["GET"], dispatch: (request, id) => readHandlers.listArtifacts(request, { params: { id: id! } }),
    } },
    { pattern: /^\/api\/agent\/assets$/, route: {
      allow: uploadHandler ? ["GET", "POST"] : ["GET"],
      dispatch: (request) => request.method === "POST" && uploadHandler ? uploadHandler(request) : readHandlers.listAssets(request),
    } },
    { pattern: /^\/api\/agent\/assets\/([^/]+)\/content$/, route: {
      allow: ["GET"], dispatch: (request, id) => readHandlers.assetContent(request, { params: { id: id! } }),
    } },
    { pattern: /^\/api\/agent\/artifacts\/([^/]+)\/content$/, route: {
      allow: ["GET"], dispatch: (request, id) => readHandlers.artifactContent(request, { params: { id: id! } }),
    } },
  ];

  return async (request) => {
    try {
      const url = new URL(request.url);
      if (url.origin !== trustedOrigin) return errorResponse("not_found", 404);
      const path = url.pathname;
      // 编码路径不进入动态路由，避免斜杠和点段在不同层被重复解码。
      if (path.includes("%")) return errorResponse("not_found", 404);
      for (const { pattern, route } of routes) {
        const match = pattern.exec(path);
        if (!match) continue;
        if (!route.allow.includes(request.method)) return errorResponse("method_not_allowed", 405, route.allow);
        return await route.dispatch(request, match[1]);
      }
      return errorResponse("not_found", 404);
    } catch {
      return errorResponse("agent_unavailable", 503);
    }
  };
}
