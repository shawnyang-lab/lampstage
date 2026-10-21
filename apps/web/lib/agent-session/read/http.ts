import type { ActorContext } from "../../agent/contracts";
import { AgentReadError, assertReadActive, assertReadActor, assertReadId, type ImageMime } from "./contracts";
import { parseContentQuery, parsePageQuery } from "./pagination";
import { withReadDeadline, type ReadDeadline, type ReadTimers } from "./media";
import type { AgentReadService } from "./service";

export interface AgentReadHttpDependencies {
  authenticate(request: Request): Promise<{ id: string } | null>;
  service?: AgentReadService;
  timeoutMs?: number;
  timers?: ReadTimers;
}
export type AgentReadRouteContext = { params: { id: string } | Promise<{ id: string }> };

const noStore = { "Cache-Control": "private, no-store" };
const statusByCode: Record<AgentReadError["code"], number> = {
  invalid_path: 400, invalid_query: 400, invalid_cursor: 400, invalid_request: 400,
  unauthorized: 401, not_found: 404, request_aborted: 499,
  content_unavailable: 502, content_timeout: 502, read_unavailable: 503,
};
const extensions: Record<ImageMime, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };

function errorResponse(error: unknown, image: boolean, signal: AbortSignal): Response {
  const code = signal.aborted ? "request_aborted" : error instanceof AgentReadError ? error.code : "read_unavailable";
  return Response.json({ error: code }, {
    status: statusByCode[code],
    headers: image ? { ...noStore, "X-Content-Type-Options": "nosniff" } : noStore,
  });
}

async function pathId(context: AgentReadRouteContext, signal: AbortSignal): Promise<string> {
  const id = (await context.params).id;
  assertReadActive(signal);
  assertReadId(id);
  return id;
}

/** 工厂仅注入认证和只读服务；Actor 不接受请求参数或 API key。 */
export function createAgentReadHandlers(deps: AgentReadHttpDependencies) {
  async function handle(
    request: Request,
    image: boolean,
    action: (actor: ActorContext, service: AgentReadService) => Promise<Response>,
  ): Promise<Response> {
    try {
      assertReadActive(request.signal);
      const user = await deps.authenticate(request);
      assertReadActive(request.signal);
      if (!user) throw new AgentReadError("unauthorized");
      const actor: ActorContext = { userId: user.id, source: "session", permissions: [] };
      try { assertReadActor(actor); } catch { throw new AgentReadError("unauthorized"); }
      if (request.method !== "GET") throw new AgentReadError("invalid_request");
      if (!deps.service) throw new AgentReadError("read_unavailable");
      return await action(actor, deps.service);
    } catch (error) { return errorResponse(error, image, request.signal); }
  }

  function contentHeaders(mime: ImageMime, kind: "asset" | "artifact", id: string, download: boolean) {
    if (!Object.hasOwn(extensions, mime)) throw new AgentReadError("content_unavailable");
    const disposition = download ? "attachment" : "inline";
    return {
      ...noStore,
      "Content-Type": mime,
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": `${disposition}; filename="${kind}-${id}.${extensions[mime]}"`,
    };
  }

  async function content(
    request: Request, context: AgentReadRouteContext, kind: "asset" | "artifact",
    actor: ActorContext, service: AgentReadService, deadline: ReadDeadline,
  ): Promise<Response> {
    const id = await deadline.wait(() => pathId(context, deadline.signal));
    deadline.check();
    const { download } = parseContentQuery(request.url);
    if (request.headers.has("range")) throw new AgentReadError("invalid_request");
    deadline.check();
    const media = kind === "asset"
      ? await deadline.wait(() => service.assetContent(actor, id, deadline.signal))
      : await deadline.wait(() => service.artifactContent(actor, id, deadline.signal));
    deadline.check();
    if (media.id !== id || !Buffer.isBuffer(media.bytes)) throw new AgentReadError("content_unavailable");
    const headers = contentHeaders(media.mime, kind, id, download);
    deadline.check();
    return new Response(new Uint8Array(media.bytes), { headers });
  }

  async function handleContent(request: Request, route: AgentReadRouteContext, kind: "asset" | "artifact") {
    try {
      return await withReadDeadline(async (deadline) => {
        const user = await deadline.wait(() => deps.authenticate(request));
        deadline.check();
        if (!user) throw new AgentReadError("unauthorized");
        const actor: ActorContext = { userId: user.id, source: "session", permissions: [] };
        try { assertReadActor(actor); } catch { throw new AgentReadError("unauthorized"); }
        if (request.method !== "GET") throw new AgentReadError("invalid_request");
        if (!deps.service) throw new AgentReadError("read_unavailable");
        return content(request, route, kind, actor, deps.service, deadline);
      }, { signal: request.signal, timeoutMs: deps.timeoutMs, timers: deps.timers });
    } catch (error) { return errorResponse(error, true, request.signal); }
  }

  return {
    listAssets: (request: Request) => handle(request, false, async (actor, service) => {
      const page = parsePageQuery(request.url, "assets");
      assertReadActive(request.signal);
      const result = await service.listAssets(actor, page, request.signal);
      assertReadActive(request.signal);
      return Response.json(result, { headers: noStore });
    }),
    listThreads: (request: Request) => handle(request, false, async (actor, service) => {
      const page = parsePageQuery(request.url, "threads");
      assertReadActive(request.signal);
      const result = await service.listThreads(actor, page, request.signal);
      assertReadActive(request.signal);
      return Response.json(result, { headers: noStore });
    }),
    listRuns: (request: Request, context: AgentReadRouteContext) => handle(request, false, async (actor, service) => {
      const id = await pathId(context, request.signal);
      const page = parsePageQuery(request.url, "runs");
      assertReadActive(request.signal);
      const result = await service.listRuns(actor, id, page, request.signal);
      assertReadActive(request.signal);
      return Response.json(result, { headers: noStore });
    }),
    listArtifacts: (request: Request, context: AgentReadRouteContext) => handle(request, false, async (actor, service) => {
      const id = await pathId(context, request.signal);
      const page = parsePageQuery(request.url, "artifacts");
      assertReadActive(request.signal);
      const result = await service.listArtifacts(actor, id, page, request.signal);
      assertReadActive(request.signal);
      return Response.json(result, { headers: noStore });
    }),
    assetContent: (request: Request, context: AgentReadRouteContext) => handleContent(request, context, "asset"),
    artifactContent: (request: Request, context: AgentReadRouteContext) => handleContent(request, context, "artifact"),
  };
}
