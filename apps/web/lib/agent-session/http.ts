import { AgentError, type ActorContext, type PublicEvent } from "../agent/contracts";
import { assertRevision, assertSessionKey, validatePrivateJson } from "../agent/policy";
import type { AgentSessionService } from "./service";

export interface SessionHttpDependencies {
  authenticate(request: Request): Promise<{ id: string } | null>;
  permissions(user: { id: string }): readonly string[] | Promise<readonly string[]>;
  service?: AgentSessionService;
}
export type AgentRouteContext = { params: { id: string } | Promise<{ id: string }> };
const headers = { "Cache-Control": "private, no-store" };
const json = (value: unknown, status = 200) => Response.json(value, { status, headers });
const errors: Record<string, number> = {
  unauthorized: 401, invalid_origin: 403, human_approval_required: 403, tool_forbidden: 403,
  not_found: 404, reference_unavailable: 404, invalid_path: 400, invalid_query: 400, invalid_cursor: 400,
  invalid_idempotency_key: 400, invalid_revision: 400, invalid_plan_digest: 400, invalid_session_request: 400,
  invalid_json: 400, unsafe_private_data: 400, unknown_fields: 400, json_required: 415, body_too_large: 413,
  revision_conflict: 409, plan_changed: 409, session_request_changed: 409, idempotency_conflict: 409,
  run_closed: 409, plan_locked: 409, invalid_transition: 409, budget_exhausted: 409, tool_limit: 409,
  request_aborted: 499, agent_unavailable: 503,
};
function checkAbort(signal: AbortSignal): void { if (signal.aborted) throw new AgentError("request_aborted"); }
function failResponse(error: unknown) {
  const code = error instanceof AgentError && Object.hasOwn(errors, error.code) ? error.code : "agent_unavailable";
  return json({ error: code }, errors[code]);
}
async function objectBody(request: Request): Promise<Record<string, unknown>> {
  if (!/^application\/json(?:\s*;\s*charset=utf-8)?\s*$/i.test(request.headers.get("content-type") ?? "")) throw new AgentError("json_required");
  checkAbort(request.signal);
  if (!request.body) throw new AgentError("invalid_json");
  const reader = request.body.getReader(), chunks: Uint8Array[] = [];
  let size = 0;
  const stop = () => { void reader.cancel().catch(() => {}); };
  request.signal.addEventListener("abort", stop, { once: true });
  try {
    while (true) {
      checkAbort(request.signal);
      const next = await reader.read();
      checkAbort(request.signal);
      if (next.done) break;
      size += next.value.byteLength;
      if (size > 32768) { await reader.cancel(); throw new AgentError("body_too_large"); }
      chunks.push(next.value);
    }
  } catch (error) {
    if (error instanceof AgentError) throw error;
    throw new AgentError("invalid_json");
  } finally { request.signal.removeEventListener("abort", stop); reader.releaseLock(); }
  const bytes = new Uint8Array(size);
  let cursor = 0;
  for (const chunk of chunks) { bytes.set(chunk, cursor); cursor += chunk.byteLength; }
  let parsed: unknown;
  try { parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); }
  catch { throw new AgentError("invalid_json"); }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new AgentError("invalid_json");
  validatePrivateJson(parsed);
  return parsed as Record<string, unknown>;
}
function exactFields(body: Record<string, unknown>, allowed: readonly string[]) {
  if (Object.keys(body).some(key => !allowed.includes(key))) throw new AgentError("unknown_fields");
}
function pathId(id: unknown): asserts id is string {
  if (typeof id !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(id)) throw new AgentError("invalid_path");
}
function cursorValue(raw: string | null): number {
  if (raw === null) return 0;
  if (!/^(?:0|[1-9]\d{0,15})$/.test(raw)) throw new AgentError("invalid_cursor");
  const value = Number(raw);
  if (!Number.isSafeInteger(value)) throw new AgentError("invalid_cursor");
  return value;
}
function eventCursor(request: Request): number {
  const params = new URL(request.url).searchParams;
  if ([...params.keys()].some(key => key !== "after") || params.getAll("after").length > 1) throw new AgentError("invalid_query");
  const after = cursorValue(params.get("after")), last = request.headers.get("last-event-id");
  return last === null ? after : cursorValue(last);
}
function rejectQuery(request: Request): void { if ([...new URL(request.url).searchParams.keys()].length) throw new AgentError("invalid_query"); }
function publicEvents(events: PublicEvent[], after: number): PublicEvent[] {
  if (!Array.isArray(events) || events.length > 100) throw new AgentError("repository_failure");
  let previous = after;
  const runStatuses = ["queued", "running", "waiting_approval", "waiting_job", "waiting_review", "attention", "completed", "failed", "cancel_requested", "cancelled"];
  const stepStatuses = ["planned", "submitting", "pending", "unknown", "succeeded", "failed"];
  return events.map(e => {
    if (!Number.isSafeInteger(e.seq) || e.seq <= previous || !["run_status", "step_status"].includes(e.type) || !runStatuses.includes(e.runStatus)
      || (e.type === "step_status" && (!Number.isSafeInteger(e.stepNumber) || e.stepNumber! < 1 || !stepStatuses.includes(e.stepStatus!)))) throw new AgentError("repository_failure");
    previous = e.seq;
    return { seq: e.seq, type: e.type, runStatus: e.runStatus,
      ...(e.type === "step_status" ? { stepNumber: e.stepNumber, stepStatus: e.stepStatus } : {}) };
  });
}
function eventStream(events: PublicEvent[], signal: AbortSignal): Response {
  const frames = ["retry: 3000\n\n", ...events.map(e => `id: ${e.seq}\nevent: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`)];
  const encoder = new TextEncoder();
  let index = 0, closed = false, stop = () => {};
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      stop = () => { if (!closed) { closed = true; controller.close(); } signal.removeEventListener("abort", stop); };
      signal.addEventListener("abort", stop, { once: true });
      if (signal.aborted) stop();
    },
    pull(controller) {
      if (closed) return;
      if (signal.aborted) { stop(); return; }
      controller.enqueue(encoder.encode(frames[index++]));
      if (index === frames.length) stop();
    },
    cancel() { closed = true; signal.removeEventListener("abort", stop); },
  });
  return new Response(stream, { headers: { ...headers, "Content-Type": "text/event-stream; charset=utf-8", "X-Accel-Buffering": "no" } });
}

/** 所有依赖只能通过工厂参数注入；公网薄路由没有测试开关或可变全局。 */
export function createAgentSessionHandlers(deps: SessionHttpDependencies) {
  async function handle(request: Request, write: boolean, action: (actor: ActorContext, service: AgentSessionService) => Promise<Response>) {
    try {
      checkAbort(request.signal);
      const user = await deps.authenticate(request);
      checkAbort(request.signal);
      if (!user || typeof user.id !== "string" || !user.id) throw new AgentError("unauthorized");
      if (write && request.headers.get("origin") !== new URL(request.url).origin) throw new AgentError("invalid_origin");
      if (!deps.service) throw new AgentError("agent_unavailable");
      const permissions = await deps.permissions({ id: user.id });
      if (!Array.isArray(permissions) || permissions.some(p => typeof p !== "string")) throw new AgentError("agent_unavailable");
      checkAbort(request.signal);
      const actor: ActorContext = { userId: user.id, source: "session", permissions: [...permissions] };
      return await action(actor, deps.service);
    } catch (error) { return failResponse(error); }
  }
  async function idOf(context: AgentRouteContext) { const id = (await context.params).id; pathId(id); return id; }
  function keyOf(request: Request) { const key = request.headers.get("idempotency-key"); assertSessionKey(key); return key; }
  return {
    createThread: (request: Request) => handle(request, true, async (actor, service) => {
      rejectQuery(request); const body = await objectBody(request); exactFields(body, []); checkAbort(request.signal);
      return json(await service.createThread(actor), 201);
    }),
    getThread: (request: Request, context: AgentRouteContext) => handle(request, false, async (actor, service) => {
      rejectQuery(request); return json(await service.getThread(actor, await idOf(context)));
    }),
    createRun: (request: Request, context: AgentRouteContext) => handle(request, true, async (actor, service) => {
      rejectQuery(request); const id = await idOf(context), key = keyOf(request), body = await objectBody(request);
      exactFields(body, ["brief", "reference_assets", "image_count"]); checkAbort(request.signal);
      return json(await service.createRun(actor, id, key, body), 202);
    }),
    getRun: (request: Request, context: AgentRouteContext) => handle(request, false, async (actor, service) => {
      rejectQuery(request); return json(await service.getRun(actor, await idOf(context)));
    }),
    events: (request: Request, context: AgentRouteContext) => handle(request, false, async (actor, service) => {
      const id = await idOf(context), after = eventCursor(request); checkAbort(request.signal);
      const events = publicEvents(await service.events(actor, id, after, request.signal), after); checkAbort(request.signal);
      return eventStream(events, request.signal);
    }),
    approve: (request: Request, context: AgentRouteContext) => handle(request, true, async (actor, service) => {
      rejectQuery(request); const id = await idOf(context), key = keyOf(request), body = await objectBody(request);
      exactFields(body, ["expectedRevision", "planDigest"]); assertRevision(body.expectedRevision);
      if (typeof body.planDigest !== "string" || !/^[a-f0-9]{64}$/.test(body.planDigest)) throw new AgentError("invalid_plan_digest");
      checkAbort(request.signal);
      return json(await service.approve(actor, id, key, { expectedRevision: body.expectedRevision, planDigest: body.planDigest }));
    }),
    cancel: (request: Request, context: AgentRouteContext) => handle(request, true, async (actor, service) => {
      rejectQuery(request); const id = await idOf(context), body = await objectBody(request);
      exactFields(body, ["expectedRevision"]); assertRevision(body.expectedRevision); checkAbort(request.signal);
      return json(await service.cancel(actor, id, { expectedRevision: body.expectedRevision }));
    }),
  };
}
