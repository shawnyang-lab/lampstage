import assert from "node:assert/strict";
import test from "node:test";
import { parseUiIdentity, startOfflineUiServer, UI_COOKIE_NAME } from "../agent-local-ui/ui-server";

type Handler = (request: Request) => Promise<Response>;

function fixture(overrides: Partial<Record<string, Handler>> = {}) {
  const calls: string[] = [];
  const response = (name: string): Handler => async request => {
    calls.push(name);
    if (overrides[name]) return overrides[name]!(request);
    return Response.json({ name });
  };
  const app = {
    sessionHandlers: {
      createThread: response("createThread"), getThread: response("getThread"),
      createRun: response("createRun"), getRun: response("getRun"),
      events: response("events"), approve: response("approve"), cancel: response("cancel"),
    },
    readHandlers: {
      listThreads: response("listThreads"), listRuns: response("listRuns"),
      listArtifacts: response("listArtifacts"), listAssets: response("listAssets"),
      assetContent: response("assetContent"), artifactContent: response("artifactContent"),
    },
  };
  return { host: { app } as never, calls };
}

const bundle = { html: "<html>fixture</html>", js: Buffer.from("window.fixture=1"), css: Buffer.from("body{color:red}") };

test("静态路由只提供内存三项；未知路径和方法关闭", async () => {
  const { host, calls } = fixture();
  const shutdown = new AbortController();
  const ui = await startOfflineUiServer({ host, bundle, signal: shutdown.signal });
  try {
    for (const [path, expected, mime] of [
      ["/", bundle.html, "text/html"], ["/bundle.js", bundle.js.toString(), "text/javascript"],
      ["/bundle.css", bundle.css.toString(), "text/css"],
    ]) {
      const result = await fetch(ui.origin + path);
      assert.equal(result.status, 200);
      assert.equal(await result.text(), expected);
      assert.match(result.headers.get("content-type") ?? "", new RegExp(mime));
      assert.equal(result.headers.get("cache-control"), "private, no-store");
      assert.equal(result.headers.get("x-content-type-options"), "nosniff");
    }
    const method = await fetch(ui.origin + "/bundle.js", { method: "POST" });
    assert.equal(method.status, 405);
    assert.equal(method.headers.get("allow"), "GET");
    for (const path of ["/?x=1", "/bundle.js?x=1", "/bundle.css?x=1", "/index.html", "/bundle.js/", "/scripts/agent-local-ui/build.ts", "/api/agent/runs/r1/wake"]) {
      assert.equal((await fetch(ui.origin + path)).status, 404, path);
    }
    assert.equal((await fetch(ui.origin + "/api/agent/threads")).status, 200);
    assert.deepEqual(calls, ["listThreads"]);
    const foreign = await fetch(ui.origin + "/api/agent/threads", { headers: { Origin: "https://example.invalid" } });
    assert.equal(foreign.status, 403);
    assert.deepEqual(calls, ["listThreads"]);
  } finally { shutdown.abort(); await ui.close(); }
});

test("真实 create 202 后仅丢失一次回执，重试仍用相同 key 和规范化 body", async () => {
  const { host, calls } = fixture({
    createRun: async () => Response.json({ runId: "run_1", status: "waiting_approval" }, { status: 202 }),
    approve: async () => Response.json({ created: true }, { status: 200 }),
  });
  const shutdown = new AbortController();
  const ui = await startOfflineUiServer({ host, bundle, signal: shutdown.signal });
  try {
    ui.control.loseNextCreate = true;
    const endpoint = ui.origin + "/api/agent/threads/thread_1/runs";
    const first = await fetch(endpoint, { method: "POST", headers: { "Idempotency-Key": "same-key", "Content-Type": "application/json" }, body: '{"z":1,"a":{"y":2,"x":3}}' });
    const retry = await fetch(endpoint, { method: "POST", headers: { "Idempotency-Key": "same-key", "Content-Type": "application/json" }, body: '{"a":{"x":3,"y":2},"z":1}' });
    assert.equal(first.status, 503);
    assert.deepEqual(await first.json(), { error: "agent_unavailable" });
    assert.equal(retry.status, 202);
    assert.deepEqual(ui.evidence.createAttempts, [
      { key: "same-key", snapshot: '{"a":{"x":3,"y":2},"z":1}', runId: "run_1", status: 503, realStatus: 202 },
      { key: "same-key", snapshot: '{"a":{"x":3,"y":2},"z":1}', runId: "run_1", status: 202, realStatus: 202 },
    ]);
    assert.equal(ui.control.loseNextCreate, false);
    assert.equal((await fetch(ui.origin + "/api/agent/runs/run_1/approve", { method: "POST" })).status, 200);
    assert.deepEqual([...ui.evidence.approvedRuns], ["run_1"]);
    assert.deepEqual(calls, ["createRun", "createRun", "approve"]);
  } finally { shutdown.abort(); await ui.close(); }
});

test("SSE 保留流式首块和 after/account；GET hold 只延迟一次并真实 drain", async () => {
  let eventController: ReadableStreamDefaultController<Uint8Array> | undefined;
  const { host } = fixture({
    events: async () => new Response(new ReadableStream<Uint8Array>({ start(controller) { eventController = controller; } }),
      { headers: { "Content-Type": "text/event-stream" } }),
    getRun: async () => Response.json({ id: "run_1" }),
  });
  const shutdown = new AbortController();
  const ui = await startOfflineUiServer({ host, bundle, signal: shutdown.signal });
  try {
    const stream = await fetch(ui.origin + "/api/agent/runs/run_1/events?after=7", { headers: { Cookie: `${UI_COOKIE_NAME}=owner` } });
    const reader = stream.body!.getReader();
    eventController!.enqueue(new TextEncoder().encode("id: 8\n\n"));
    assert.equal(new TextDecoder().decode((await reader.read()).value), "id: 8\n\n");
    await reader.cancel();
    assert.deepEqual(ui.evidence.sseRequests, [{ runId: "run_1", after: 7, account: "owner" }]);

    let entered!: () => void;
    let release!: () => void;
    const enteredPromise = new Promise<void>(resolve => { entered = resolve; });
    const gate = new Promise<void>(resolve => { release = resolve; });
    ui.control.holdRun = { runId: "run_1", entered, wait: gate };
    const pending = fetch(ui.origin + "/api/agent/runs/run_1");
    try {
      await enteredPromise;
      assert.equal(ui.control.holdRun, null);
      const immediate = await fetch(ui.origin + "/api/agent/runs/run_1");
      assert.equal(immediate.status, 200);
    } finally { release(); }
    assert.equal((await pending).status, 200);
    await ui.waitForIdle();
  } finally { shutdown.abort(); await ui.close(); }
});

test("下载证据只观察真实响应状态与安全头标志", async () => {
  const { host } = fixture({ artifactContent: async () => new Response(new Uint8Array([1, 2, 3]), {
    status: 200, headers: { "Content-Disposition": "attachment; filename=fixture.png", "Content-Length": "3" },
  }) });
  const shutdown = new AbortController();
  const ui = await startOfflineUiServer({ host, bundle, signal: shutdown.signal });
  try {
    const response = await fetch(ui.origin + "/api/agent/artifacts/private-id/content?download=1",
      { headers: { Cookie: `${UI_COOKIE_NAME}=owner` } });
    assert.equal(response.status, 200);
    assert.deepEqual([...new Uint8Array(await response.arrayBuffer())], [1, 2, 3]);
    assert.deepEqual(ui.evidence.downloads, [{ status: 200, accountPresent: true, attachment: true, size: 3 }]);
    assert.equal((await fetch(ui.origin + "/api/agent/artifacts/private-id/content")).status, 200);
    assert.equal(ui.evidence.downloads.length, 1);
  } finally { shutdown.abort(); await ui.close(); }
});

test("固定测试 cookie 才能形成 API 身份，伪造 header 与重复 cookie 均无效", async () => {
  assert.equal(parseUiIdentity(null), null);
  assert.equal(parseUiIdentity(`unrelated=1; ${UI_COOKIE_NAME}=owner`), "owner");
  assert.equal(parseUiIdentity(`${UI_COOKIE_NAME}=other; unrelated=1`), "other");
  for (const cookie of [
    `${UI_COOKIE_NAME}=owner; ${UI_COOKIE_NAME}=other`, `${UI_COOKIE_NAME}=owner; ${UI_COOKIE_NAME}=owner`,
    `${UI_COOKIE_NAME}=OWNer`, `${UI_COOKIE_NAME}=own%65r`, `${UI_COOKIE_NAME}=%6fwner`,
    `${UI_COOKIE_NAME}=unknown`, `${UI_COOKIE_NAME}="owner"`,
    `${UI_COOKIE_NAME}=owner; ${UI_COOKIE_NAME}`, `${UI_COOKIE_NAME}; ${UI_COOKIE_NAME}=other`,
  ]) assert.equal(parseUiIdentity(cookie), null, cookie);

  const received: Array<{ account: string | null; cookie: string | null; origin: string | null; body: string }> = [];
  const { host } = fixture({ createThread: async request => {
    received.push({ account: request.headers.get("x-offline-account"), cookie: request.headers.get("cookie"),
      origin: request.headers.get("origin"), body: await request.text() });
    return Response.json({ accepted: true });
  } });
  const shutdown = new AbortController();
  const ui = await startOfflineUiServer({ host, bundle, signal: shutdown.signal });
  try {
    for (const cookie of [undefined, `${UI_COOKIE_NAME}=owner`, `${UI_COOKIE_NAME}=other`,
      `${UI_COOKIE_NAME}=owner; ${UI_COOKIE_NAME}=other`, `${UI_COOKIE_NAME}=own%65r`]) {
      const result = await fetch(ui.origin + "/api/agent/threads", { method: "POST",
        headers: { "x-offline-account": "owner", Origin: ui.origin, ...(cookie ? { Cookie: cookie } : {}) },
        body: "opaque-body" });
      assert.equal(result.status, 200);
    }
    assert.deepEqual(received.map(row => row.account), [null, "owner", "other", null, null]);
    assert.ok(received.every(row => row.cookie === null && row.origin === ui.origin && row.body === "opaque-body"));
  } finally { shutdown.abort(); await ui.close(); }
});

test("转换后的请求 signal 仍随浏览器断连中止", async () => {
  let entered!: () => void;
  let aborted!: () => void;
  const enteredPromise = new Promise<void>(resolve => { entered = resolve; });
  const abortedPromise = new Promise<void>(resolve => { aborted = resolve; });
  const { host } = fixture({ getRun: request => new Promise<Response>(resolve => {
    assert.equal(request.headers.get("x-offline-account"), "owner");
    entered();
    const done = () => { aborted(); resolve(Response.json({ id: "run_1" })); };
    if (request.signal.aborted) done();
    else request.signal.addEventListener("abort", done, { once: true });
  }) });
  const shutdown = new AbortController();
  const ui = await startOfflineUiServer({ host, bundle, signal: shutdown.signal });
  try {
    const client = new AbortController();
    const pending = fetch(ui.origin + "/api/agent/runs/run_1", {
      headers: { Cookie: `${UI_COOKIE_NAME}=owner` }, signal: client.signal,
    }).then(() => false, () => true);
    await enteredPromise;
    client.abort();
    await abortedPromise;
    assert.equal(await pending, true);
  } finally { shutdown.abort(); await ui.close(); }
});
