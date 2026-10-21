import assert from "node:assert/strict";
import test from "node:test";
import { createAgentAppDispatcher } from "../../lib/agent-app/http-dispatcher";

type Handler = (request: Request, context?: { params: { id: string } | Promise<{ id: string }> }) => Promise<Response>;
type Call = { name: string; request: Request; id?: string };

function fixture(response: Response = new Response("untouched")) {
  const calls: Call[] = [];
  const handler = (name: string): Handler => async (request, context) => {
    calls.push({ name, request, id: (await context?.params)?.id });
    return response;
  };
  const sessionHandlers = {
    createThread: handler("createThread"), getThread: handler("getThread"),
    createRun: handler("createRun"), getRun: handler("getRun"),
    events: handler("events"), approve: handler("approve"), cancel: handler("cancel"),
  };
  const readHandlers = {
    listThreads: handler("listThreads"), listRuns: handler("listRuns"),
    listArtifacts: handler("listArtifacts"), listAssets: handler("listAssets"),
    assetContent: handler("assetContent"), artifactContent: handler("artifactContent"),
  };
  return { calls, dispatch: createAgentAppDispatcher({ origin: "http://127.0.0.1", sessionHandlers, readHandlers }) };
}

test("准确映射现有路径、方法并原样传递 Request、ID 和 Response", async () => {
  const response = new Response("original", { status: 206, headers: { "X-Original": "yes" } });
  const { calls, dispatch } = fixture(response);
  const cases: Array<[string, string, string, string | undefined]> = [
    ["GET", "/api/agent/threads?limit=3", "listThreads", undefined],
    ["POST", "/api/agent/threads", "createThread", undefined],
    ["GET", "/api/agent/threads/t_1", "getThread", "t_1"],
    ["GET", "/api/agent/threads/t_1/runs?cursor=a", "listRuns", "t_1"],
    ["POST", "/api/agent/threads/t_1/runs", "createRun", "t_1"],
    ["GET", "/api/agent/runs/r-1", "getRun", "r-1"],
    ["GET", "/api/agent/runs/r-1/events?after=5", "events", "r-1"],
    ["POST", "/api/agent/runs/r-1/approve", "approve", "r-1"],
    ["POST", "/api/agent/runs/r-1/cancel", "cancel", "r-1"],
    ["GET", "/api/agent/runs/r-1/artifacts", "listArtifacts", "r-1"],
    ["GET", "/api/agent/assets", "listAssets", undefined],
    ["GET", "/api/agent/assets/a_1/content?download=1", "assetContent", "a_1"],
    ["GET", "/api/agent/artifacts/z_1/content", "artifactContent", "z_1"],
  ];
  for (const [method, path, name, id] of cases) {
    const request = new Request(`http://127.0.0.1${path}`, { method });
    assert.strictEqual(await dispatch(request), response);
    assert.deepEqual(calls.at(-1), { name, request, id });
  }
  assert.equal(calls.length, cases.length);
});

test("SSE 保持同一流，abort signal 原样到达 handler", async () => {
  const controller = new AbortController();
  let streamController: ReadableStreamDefaultController<Uint8Array> | undefined;
  const body = new ReadableStream<Uint8Array>({ start(value) { streamController = value; } });
  const response = new Response(body, { headers: { "Content-Type": "text/event-stream" } });
  const { calls, dispatch } = fixture(response);
  const request = new Request("http://127.0.0.1/api/agent/runs/run_1/events?after=7", { signal: controller.signal });
  const result = await dispatch(request);
  assert.strictEqual(result, response);
  assert.strictEqual(result.body, body);
  assert.strictEqual(calls[0].request.signal, request.signal);
  const reader = result.body!.getReader();
  streamController!.enqueue(new TextEncoder().encode("id: 8\n\n"));
  assert.equal(new TextDecoder().decode((await reader.read()).value), "id: 8\n\n");
  controller.abort();
  assert.equal(calls[0].request.signal.aborted, true);
  await reader.cancel();
});

test("未知或编码路径固定 404，已知路径错误方法固定 405 与 Allow", async () => {
  const { calls, dispatch } = fixture();
  for (const path of [
    "/api/agent/runs/r1/wake", "/api/agent/runs/r1/events/extra",
    "/api/agent/threads/t1/runs/extra", "/prefix/api/agent/assets",
    "/api/agent/assets/a1/content/", "/api/agent/runs/r%2F1/events",
    "/api/agent/runs/r%252F1/events", "/api/agent/runs/%2E%2E/events",
  ]) {
    const response = await dispatch(new Request(`http://127.0.0.1${path}`));
    assert.equal(response.status, 404, path);
    assert.deepEqual(await response.json(), { error: "not_found" });
    assert.equal(response.headers.get("cache-control"), "private, no-store");
  }
  for (const [method, path, allow] of [
    ["PATCH", "/api/agent/threads", "GET, POST"],
    ["DELETE", "/api/agent/runs/r1", "GET"],
    ["GET", "/api/agent/runs/r1/approve", "POST"],
    ["POST", "/api/agent/assets", "GET"],
  ]) {
    const response = await dispatch(new Request(`http://127.0.0.1${path}`, { method }));
    assert.equal(response.status, 405);
    assert.equal(response.headers.get("allow"), allow);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.deepEqual(await response.json(), { error: "method_not_allowed" });
  }
  assert.equal(calls.length, 0);
});

test("handler 异常不泄漏内容，也不会创建 wake 入口", async () => {
  const { calls, dispatch } = fixture();
  const response = await dispatch(new Request("http://127.0.0.1/api/agent/runs/r1/wake", { method: "POST" }));
  assert.equal(response.status, 404);
  assert.equal(calls.length, 0);
  const failing = createAgentAppDispatcher({
    origin: "http://127.0.0.1",
    sessionHandlers: { createThread: async () => { throw new Error("private endpoint and prompt"); } } as never,
    readHandlers: {} as never,
  });
  const failure = await failing(new Request("http://127.0.0.1/api/agent/threads", { method: "POST" }));
  assert.equal(failure.status, 503);
  assert.equal(failure.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await failure.json(), { error: "agent_unavailable" });
});

test("仅接受服务端可信 origin，跨源请求不调用 handler", async () => {
  const { calls, dispatch } = fixture();
  for (const url of ["https://example.invalid/api/agent/assets", "http://127.0.0.1:1234/api/agent/assets"] ) {
    const response = await dispatch(new Request(url));
    assert.equal(response.status, 404);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.deepEqual(await response.json(), { error: "not_found" });
  }
  assert.equal(calls.length, 0);
  for (const origin of ["", "https://example.invalid/", "https://user@example.invalid", "https://example.invalid/a", "https://example.invalid?x=1", "ftp://example.invalid"]) {
    assert.throws(() => createAgentAppDispatcher({ origin, sessionHandlers: {} as never, readHandlers: {} as never }),
      { message: "invalid_agent_app_origin" });
  }
});
