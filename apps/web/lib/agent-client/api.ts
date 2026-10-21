import { ClientError, type ApprovalReceipt, type Artifact, type Asset, type AssetUploadReceipt, type CreateRunInput, type Page, type PageQuery, type RunItem, type RunReceipt, type RunSnapshot, type ThreadItem, type ThreadReceipt } from "./types";
import { normalizeCreateRun, projectApprovalReceipt, projectArtifact, projectAsset, projectPage, projectRunItem, projectRunReceipt, projectRunSnapshot, projectThread, projectThreadReceipt } from "./schemas";
import { uploadAsset } from "./upload";

export type AgentApi = {
  uploadAsset(file: Blob, signal?: AbortSignal): Promise<AssetUploadReceipt>;
  assets(query?: PageQuery, signal?: AbortSignal): Promise<Page<Asset>>;
  threads(query?: PageQuery, signal?: AbortSignal): Promise<Page<ThreadItem>>;
  runs(threadId: string, query?: PageQuery, signal?: AbortSignal): Promise<Page<RunItem>>;
  artifacts(runId: string, query?: PageQuery, signal?: AbortSignal): Promise<Page<Artifact>>;
  getRun(runId: string, signal?: AbortSignal): Promise<RunSnapshot>;
  createThread(signal?: AbortSignal): Promise<ThreadReceipt>;
  createRun(threadId: string, key: string, input: CreateRunInput, signal?: AbortSignal): Promise<RunReceipt>;
  approve(runId: string, key: string, input: { expectedRevision: number; planDigest: string }, signal?: AbortSignal): Promise<ApprovalReceipt>;
  cancel(runId: string, input: { expectedRevision: number }, signal?: AbortSignal): Promise<RunReceipt>;
  events(runId: string, after: number, signal?: AbortSignal): Promise<Response>;
};

const id = (value: unknown): string => {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(value)) throw new ClientError("invalid_path");
  return encodeURIComponent(value);
};
const key = (value: unknown): string => {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{8,128}$/.test(value)) throw new ClientError("invalid_request");
  return value;
};
const revision = (value: unknown): number => {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) throw new ClientError("invalid_request");
  return value;
};
const digest = (value: unknown): string => {
  if (typeof value !== "string" || !/^[a-f0-9]{64}$/.test(value)) throw new ClientError("invalid_request");
  return value;
};
const cursor = (value: unknown): string => {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{1,512}$/.test(value)) throw new ClientError("invalid_cursor");
  return value;
};
function pagePath(path: string, query?: PageQuery): string {
  if (query === undefined) return path;
  if (!query || typeof query !== "object") throw new ClientError("invalid_query");
  const params = new URLSearchParams();
  if (query.limit !== undefined) {
    if (!Number.isSafeInteger(query.limit) || query.limit < 1 || query.limit > 50) throw new ClientError("invalid_query");
    params.set("limit", String(query.limit));
  }
  if (query.cursor !== undefined && query.cursor !== null) params.set("cursor", cursor(query.cursor));
  const suffix = params.toString();
  return suffix ? `${path}?${suffix}` : path;
}
function body(value: object): string {
  const result = JSON.stringify(value);
  if (new TextEncoder().encode(result).byteLength > 32768) throw new ClientError("body_too_large");
  return result;
}

const serverCodes = new Set(["invalid_path", "invalid_query", "invalid_cursor", "not_found", "body_too_large", "invalid_session_request", "invalid_json", "unknown_fields", "invalid_revision", "invalid_plan_digest", "invalid_idempotency_key", "reference_unavailable", "idempotency_conflict", "revision_conflict", "plan_changed", "session_request_changed", "run_closed", "plan_locked", "invalid_transition", "budget_exhausted", "tool_limit", "agent_unavailable", "read_unavailable", "content_unavailable", "content_timeout", "request_aborted", "human_approval_required", "tool_forbidden", "invalid_origin"]);
function responseError(response: Response, code: string | null, post: boolean): ClientError {
  if (response.status === 401) return new ClientError("unauthorized", 401, false);
  const safe = code && serverCodes.has(code) ? code : response.status >= 500 ? "agent_unavailable" : "invalid_response";
  return new ClientError(safe, response.status, post && response.status >= 500);
}

/** 只允许注入 fetch 和时间限制；路径、凭据和请求头均固定。 */
export function createAgentApi(options: { fetch?: typeof fetch; timeoutMs?: number } = {}): AgentApi {
  const fetcher = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? 15000;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 300000) throw new ClientError("invalid_request");

  async function request<T>(path: string, parse: (value: unknown) => T, method: "GET" | "POST", signal?: AbortSignal, data?: string, requestKey?: string): Promise<T> {
    const post = method === "POST", controller = new AbortController();
    let timedOut = false, aborted = signal?.aborted ?? false;
    let rejectAbort!: (reason: ClientError) => void;
    const abortWait = new Promise<never>((_, reject) => { rejectAbort = reject; });
    const onAbort = () => { aborted = true; controller.abort(); rejectAbort(new ClientError("request_aborted", null, post)); };
    signal?.addEventListener("abort", onAbort, { once: true });
    const headers = new Headers();
    if (data !== undefined) headers.set("Content-Type", "application/json");
    if (requestKey !== undefined) headers.set("Idempotency-Key", requestKey);
    let rejectDeadline!: (reason: ClientError) => void;
    const deadline = new Promise<never>((_, reject) => { rejectDeadline = reject; });
    const timer = setTimeout(() => { timedOut = true; controller.abort(); rejectDeadline(new ClientError("timeout", null, post)); }, timeoutMs);
    try {
      if (aborted) throw new ClientError("request_aborted", null, false);
      const options: RequestInit = { method, credentials: "same-origin", cache: "no-store", redirect: "error", signal: controller.signal, headers };
      if (data !== undefined) options.body = data;
      const response = await Promise.race([fetcher(path, options), deadline, abortWait]);
      if (aborted || timedOut) throw new ClientError(timedOut ? "timeout" : "request_aborted", null, post);
      if (response.redirected || (response.url && typeof location !== "undefined" && new URL(response.url, location.href).origin !== location.origin)) throw new ClientError("invalid_response", response.status, post);
      if (response.status === 401) throw new ClientError("unauthorized", 401);
      let content: unknown;
      try { content = await Promise.race([readLimitedJson(response, controller.signal), deadline, abortWait]); }
      catch (error) {
        if (!response.ok && error instanceof ClientError && error.code === "invalid_response") throw responseError(response, null, post);
        if (post && response.ok && error instanceof ClientError && error.code === "invalid_response") throw new ClientError("invalid_response", response.status, true);
        throw error;
      }
      if (aborted || timedOut) throw new ClientError(timedOut ? "timeout" : "request_aborted", null, post);
      if (!response.ok) {
        const error = content && typeof content === "object" && !Array.isArray(content) ? (content as Record<string, unknown>).error : null;
        throw responseError(response, typeof error === "string" ? error : null, post);
      }
      try { return parse(content); }
      catch (error) { if (error instanceof ClientError) throw new ClientError(error.code, response.status, post); throw new ClientError("invalid_response", response.status, post); }
    } catch (error) {
      if (error instanceof ClientError) throw error;
      throw new ClientError(timedOut ? "timeout" : aborted ? "request_aborted" : "network_error", null, post);
    } finally {
      clearTimeout(timer); signal?.removeEventListener("abort", onAbort); controller.abort();
    }
  }

  async function events(runId: string, after: number, signal?: AbortSignal): Promise<Response> {
    if (!Number.isSafeInteger(after) || after < 0) throw new ClientError("invalid_cursor");
    const path = `/api/agent/runs/${id(runId)}/events?${new URLSearchParams({ after: String(after) })}`;
    const controller = new AbortController();
    let returnedBody = false;
    let timedOut = false, aborted = signal?.aborted ?? false;
    let rejectAbort!: (reason: ClientError) => void;
    const abortWait = new Promise<never>((_, reject) => { rejectAbort = reject; });
    const onAbort = () => { aborted = true; controller.abort(); rejectAbort(new ClientError("request_aborted")); };
    signal?.addEventListener("abort", onAbort, { once: true });
    let rejectDeadline!: (reason: ClientError) => void;
    const deadline = new Promise<never>((_, reject) => { rejectDeadline = reject; });
    const timer = setTimeout(() => { timedOut = true; controller.abort(); rejectDeadline(new ClientError("timeout")); }, timeoutMs);
    try {
      if (aborted) throw new ClientError("request_aborted");
      const response = await Promise.race([fetcher(path, { method: "GET", credentials: "same-origin", cache: "no-store", redirect: "error", signal: controller.signal }), deadline, abortWait]);
      if (aborted || timedOut) throw new ClientError(timedOut ? "timeout" : "request_aborted");
      if (response.redirected || (response.url && typeof location !== "undefined" && new URL(response.url, location.href).origin !== location.origin)) throw new ClientError("invalid_response", response.status);
      if (!response.ok) throw responseError(response, null, false);
      if (!/^text\/event-stream(?:\s*;\s*charset=utf-8)?\s*$/i.test(response.headers.get("content-type") ?? "")) throw new ClientError("invalid_response", response.status);
      if (!response.body) throw new ClientError("invalid_response", response.status);
      const reader = response.body.getReader();
      const cleanup = () => { signal?.removeEventListener("abort", onAbort); };
      const stream = new ReadableStream<Uint8Array>({
        async pull(streamController) {
          try {
            const next = await reader.read();
            if (next.done) { cleanup(); streamController.close(); }
            else streamController.enqueue(next.value);
          } catch (error) { cleanup(); streamController.error(error); }
        },
        cancel(reason) { cleanup(); return reader.cancel(reason); },
      });
      returnedBody = true;
      return new Response(stream, { status: response.status, statusText: response.statusText, headers: response.headers });
    } catch (error) {
      if (error instanceof ClientError) throw error;
      throw new ClientError(timedOut ? "timeout" : aborted ? "request_aborted" : "network_error");
    } finally { clearTimeout(timer); if (!returnedBody) signal?.removeEventListener("abort", onAbort); }
  }

  return {
    uploadAsset: (file, signal) => uploadAsset(fetcher, timeoutMs, file, signal),
    assets: (query, signal) => request(pagePath("/api/agent/assets", query), value => projectPage(value, projectAsset), "GET", signal),
    threads: (query, signal) => request(pagePath("/api/agent/threads", query), value => projectPage(value, projectThread), "GET", signal),
    runs: (threadId, query, signal) => request(pagePath(`/api/agent/threads/${id(threadId)}/runs`, query), value => projectPage(value, projectRunItem), "GET", signal),
    artifacts: (runId, query, signal) => request(pagePath(`/api/agent/runs/${id(runId)}/artifacts`, query), value => projectPage(value, projectArtifact), "GET", signal),
    getRun: (runId, signal) => request(`/api/agent/runs/${id(runId)}`, value => {
      const snapshot = projectRunSnapshot(value);
      if (snapshot.id !== runId) throw new ClientError("invalid_response");
      return snapshot;
    }, "GET", signal),
    createThread: signal => request("/api/agent/threads", projectThreadReceipt, "POST", signal, body({})),
    createRun: (threadId, requestKey, input, signal) => request(`/api/agent/threads/${id(threadId)}/runs`, projectRunReceipt, "POST", signal, body(normalizeCreateRun(input)), key(requestKey)),
    approve: (runId, requestKey, input, signal) => request(`/api/agent/runs/${id(runId)}/approve`, projectApprovalReceipt, "POST", signal, body({ expectedRevision: revision(input.expectedRevision), planDigest: digest(input.planDigest) }), key(requestKey)),
    cancel: (runId, input, signal) => request(`/api/agent/runs/${id(runId)}/cancel`, value => {
      const receipt = projectRunReceipt(value);
      if (receipt.runId !== runId) throw new ClientError("invalid_response");
      return receipt;
    }, "POST", signal, body({ expectedRevision: revision(input.expectedRevision) })),
    events,
  };
}

async function readLimitedJson(response: Response, signal: AbortSignal): Promise<unknown> {
  const reader = response.body?.getReader();
  if (!reader) throw new ClientError("invalid_response", response.status);
  const onAbort = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener("abort", onAbort, { once: true });
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      if (signal.aborted) throw new ClientError("request_aborted");
      const next = await reader.read();
      if (next.done) break;
      size += next.value.byteLength;
      if (size > 262144) throw new ClientError("invalid_response", response.status);
      chunks.push(next.value);
    }
    const bytes = new Uint8Array(size); let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch (error) {
    if (error instanceof ClientError) throw error;
    throw new ClientError("invalid_response", response.status);
  } finally { signal.removeEventListener("abort", onAbort); void reader.cancel().catch(() => {}); reader.releaseLock(); }
}
