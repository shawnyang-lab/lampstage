import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createAgentReadHandlers } from "../../lib/agent-session/read/http";
import type { AgentReadService } from "../../lib/agent-session/read/service";
import { AgentReadError } from "../../lib/agent-session/read/contracts";

const base = "https://example.test/api/agent";
const context = (id: string) => ({ params: Promise.resolve({ id }) });
const request = (path: string, init?: RequestInit) => new Request(base + path, init);

function fixture() {
  const calls: string[] = [];
  const service = {
    listAssets: async (actor: unknown, page: unknown) => { calls.push(`assets:${JSON.stringify({ actor, page })}`); return { items: [], nextCursor: null }; },
    listThreads: async () => { calls.push("threads"); return { items: [], nextCursor: null }; },
    listRuns: async (_actor: unknown, id: string) => { calls.push(`runs:${id}`); return { items: [], nextCursor: null }; },
    listArtifacts: async (_actor: unknown, id: string) => { calls.push(`artifacts:${id}`); return { items: [], nextCursor: null }; },
    assetContent: async (_actor: unknown, id: string) => { calls.push(`assetContent:${id}`); return { id, bytes: Buffer.from([0x89, 0x50, 0x4e, 0x47]), mime: "image/png" }; },
    artifactContent: async (_actor: unknown, id: string) => { calls.push(`artifactContent:${id}`); return { id, bytes: Buffer.from([0xff, 0xd8]), mime: "image/jpeg" }; },
  } as AgentReadService;
  return { calls, service };
}

test("只接受 session 用户；API key 不充当身份且未装配时先认证再 503", async () => {
  const { calls, service } = fixture();
  const denied = createAgentReadHandlers({ authenticate: async () => null, service });
  const response = await denied.listAssets(request("/assets", { headers: { authorization: "Bearer hidden-key" } }));
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "unauthorized" });
  assert.deepEqual(calls, []);
  const absent = createAgentReadHandlers({ authenticate: async () => ({ id: "u1" }) });
  assert.equal((await absent.listAssets(request("/assets"))).status, 503);
  assert.equal((await absent.listAssets(request("/assets"))).headers.get("cache-control"), "private, no-store");
});

test("列表验证 query、path；每次 service 收到服务端 session actor", async () => {
  const { calls, service } = fixture();
  const handlers = createAgentReadHandlers({ authenticate: async () => ({ id: "owner_1" }), service });
  const good = await handlers.listAssets(request("/assets?limit=7"));
  assert.equal(good.status, 200);
  assert.deepEqual(await good.json(), { items: [], nextCursor: null });
  assert.match(calls[0], /"userId":"owner_1","source":"session","permissions":\[\]/);
  assert.match(calls[0], /"limit":7,"cursor":null/);
  for (const [path, code] of [["/assets?offset=1", "invalid_query"], ["/assets?cursor=", "invalid_cursor"]]) {
    const response = await handlers.listAssets(request(path));
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error: code });
  }
  assert.equal((await handlers.listRuns(request("/threads/x/runs"), context("../x"))).status, 400);
  assert.equal((await handlers.listArtifacts(request("/runs/r/artifacts"), context("r"))).status, 200);
  assert.deepEqual(calls.slice(1), ["artifacts:r"]);
});

test("图片返回原字节、安全文件名、no-store/nosniff；download 只改变 disposition", async () => {
  const { calls, service } = fixture();
  const handlers = createAgentReadHandlers({ authenticate: async () => ({ id: "u1" }), service });
  const inline = await handlers.assetContent(request("/assets/abc/content"), context("abc"));
  assert.equal(inline.status, 200);
  assert.equal(inline.headers.get("content-type"), "image/png");
  assert.equal(inline.headers.get("cache-control"), "private, no-store");
  assert.equal(inline.headers.get("x-content-type-options"), "nosniff");
  assert.match(inline.headers.get("content-disposition")!, /^inline; filename="asset-abc\.png"$/);
  assert.deepEqual(Buffer.from(await inline.arrayBuffer()), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  const download = await handlers.artifactContent(request("/artifacts/x/content?download=1"), context("x"));
  assert.match(download.headers.get("content-disposition")!, /^attachment; filename="artifact-x\.jpg"$/);
  assert.deepEqual(Buffer.from(await download.arrayBuffer()), Buffer.from([0xff, 0xd8]));
  for (const init of [{ headers: { Range: "bytes=0-1" } }, undefined]) {
    const path = init ? "/assets/abc/content" : "/assets/abc/content?download=0";
    const response = await handlers.assetContent(request(path, init), context("abc"));
    assert.equal(response.status, 400);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  }
  assert.deepEqual(calls, ["assetContent:abc", "artifactContent:x"]);
});

test("错误映射固定且不泄漏异常文字，abort 后不启动 service", async () => {
  const { calls, service } = fixture();
  const handlers = createAgentReadHandlers({ authenticate: async () => ({ id: "u1" }), service });
  const controller = new AbortController(); controller.abort();
  const aborted = await handlers.listThreads(request("/threads", { signal: controller.signal }));
  assert.equal(aborted.status, 499);
  assert.deepEqual(calls, []);
  const errors = [
    ["not_found", 404], ["content_unavailable", 502], ["content_timeout", 502], ["read_unavailable", 503],
  ] as const;
  for (const [code, status] of errors) {
    const failing = createAgentReadHandlers({ authenticate: async () => ({ id: "u1" }), service: { ...service, listThreads: async () => { throw new AgentReadError(code); } } as AgentReadService });
    const response = await failing.listThreads(request("/threads"));
    assert.equal(response.status, status);
    assert.deepEqual(await response.json(), { error: code });
  }
  const unknown = createAgentReadHandlers({ authenticate: async () => ({ id: "u1" }), service: { ...service, listThreads: async () => { throw new Error("SECRET provider URL"); } } as AgentReadService });
  const response = await unknown.listThreads(request("/threads"));
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "read_unavailable" });
});

test("内容请求时限覆盖认证；迟到认证不得启动 service", async () => {
  const { calls, service } = fixture();
  let resolveAuth!: (user: { id: string }) => void;
  let fireTimeout!: () => void;
  let now = 0;
  const handlers = createAgentReadHandlers({
    authenticate: async () => new Promise<{ id: string }>((resolve) => { resolveAuth = resolve; }),
    service,
    timeoutMs: 100,
    timers: { now: () => now, schedule: (callback) => { fireTimeout = callback; return () => {}; } },
  });
  const pending = handlers.assetContent(request("/assets/x/content"), context("x"));
  await Promise.resolve(); await Promise.resolve();
  now = 100; fireTimeout();
  const response = await pending;
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), { error: "content_timeout" });
  resolveAuth({ id: "u1" });
  await Promise.resolve(); await Promise.resolve();
  assert.deepEqual(calls, []);
});

test("路由只追加 GET，旧 POST 导出保持原样", () => {
  const root = process.cwd();
  const read = (path: string) => readFileSync(`${root}/${path}`, "utf8");
  assert.match(read("app/api/agent/threads/route.ts"), /export const POST = productionAgentHandlers\.createThread/);
  assert.match(read("app/api/agent/threads/route.ts"), /export const GET = productionAgentReadHandlers\.listThreads/);
  assert.match(read("app/api/agent/threads/[id]/runs/route.ts"), /export const POST = productionAgentHandlers\.createRun/);
  assert.match(read("app/api/agent/threads/[id]/runs/route.ts"), /export const GET = productionAgentReadHandlers\.listRuns/);
  for (const [path, name] of [["assets/route.ts", "listAssets"], ["assets/[id]/content/route.ts", "assetContent"], ["runs/[id]/artifacts/route.ts", "listArtifacts"], ["artifacts/[id]/content/route.ts", "artifactContent"]]) {
    assert.match(read(`app/api/agent/${path}`), new RegExp(`export const GET = productionAgentReadHandlers\\.${name}`));
  }
});
