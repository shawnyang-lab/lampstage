import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { AgentError } from "../../lib/agent/contracts";
import { MemoryAgentRepository } from "../../lib/agent/memory-repository";
import { createSessionCompiler } from "../../lib/agent-session/compiler";
import { createAgentSessionService } from "../../lib/agent-session/service";
import { createAgentSessionHandlers } from "../../lib/agent-session/http";

const origin = "https://lamp.example";
const body = { brief: "私有请求", reference_assets: [{ asset_id: "asset-1", role: "product", label: "商品" }], image_count: 1 };
const context = (id: string) => ({ params: { id } });
function post(value: unknown, headers: Record<string, string> = {}) {
  return new Request(`${origin}/api/agent/threads`, { method: "POST", headers: { origin, "content-type": "application/json", ...headers }, body: JSON.stringify(value) });
}
async function fixture() {
  const repository = new MemoryAgentRepository({ now: () => 1000 });
  let wakes = 0, plannerCalls = 0, actorReads = 0;
  const compiler = createSessionCompiler({ policy: { compilerVersion: "test-1", imageModel: "image_25", platformStyle: "brand_site", maxModelCalls: 4 },
    assets: { resolve: async (_actor, refs) => refs.map(ref => ({ ...ref, sha256: "a".repeat(64) })) },
    planner: { mode: "offline", propose: async input => { plannerCalls++; return { prompts: Array(input.imageCount).fill("private-final-prompt") }; } },
    pricing: { quote: input => ({ pricingVersion: "p1", outputCredits: input.prompts.map(() => 2) }) } });
  const service = createAgentSessionService({ repository, compiler, now: () => 1000, wake: { enqueue: async () => { wakes++; } } });
  const deps = { authenticate: async () => { actorReads++; return { id: "session-user" }; }, permissions: () => ["image.generate"], service };
  const handlers = createAgentSessionHandlers(deps);
  const threadResponse = await handlers.createThread(post({})), thread = await threadResponse.json() as { id: string };
  return { repository, service, deps, handlers, thread, counters: () => ({ wakes, plannerCalls, actorReads }) };
}
async function checked(response: Response, status: number, code?: string) {
  assert.equal(response.status, status); assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.equal(response.headers.get("access-control-allow-origin"), null);
  const value = await response.json();
  if (code) assert.deepEqual(value, { error: code });
  return value;
}
test("session-only 和同源写保护；缺依赖在认证/Origin 后固定503", async () => {
  const f = await fixture();
  const unauth = createAgentSessionHandlers({ ...f.deps, authenticate: async () => null });
  await checked(await unauth.createThread(post({}, { authorization: "Bearer fake-not-a-credential" })), 401, "unauthorized");
  for (const supplied of [undefined, "null", "https://other.example", `${origin}/`, `${origin}, https://other.example`]) {
    const req = post({}); if (supplied === undefined) req.headers.delete("origin"); else req.headers.set("origin", supplied);
    await checked(await f.handlers.createThread(req), 403, "invalid_origin");
  }
  const forwarded = post({}, { origin: "https://evil.example", "x-forwarded-host": "evil.example", host: "evil.example" });
  await checked(await f.handlers.createThread(forwarded), 403, "invalid_origin");
  const closed = createAgentSessionHandlers({ authenticate: f.deps.authenticate, permissions: f.deps.permissions });
  await checked(await closed.createThread(post({})), 503, "agent_unavailable");
  await checked(await closed.getRun(new Request(`${origin}/api/agent/runs/a`), context("a")), 503, "agent_unavailable");
});
test("body 白名单拒绝身份/计划/预算/审批/URL/别名；所有响应no-store", async () => {
  const f = await fixture();
  for (const [key, value] of [["userId", "evil"], ["actor", {}], ["plan", {}], ["budget", {}], ["approved", true], ["idempotencyKey", "alias"], ["sessionRequest", {}]]) {
    await checked(await f.handlers.createRun(post({ ...body, [String(key)]: value }, { "idempotency-key": "key" }), context(f.thread.id)), 400);
  }
  for (const reference of [{ ...body.reference_assets[0], sha256: "a".repeat(64) }, { ...body.reference_assets[0], url: "https://private.example" },
    { ...body.reference_assets[0], asset_id: "https://private.example/image" }, { ...body.reference_assets[0], owner: "evil" }]) {
    await checked(await f.handlers.createRun(post({ ...body, reference_assets: [reference] }, { "idempotency-key": "key" }), context(f.thread.id)), 400);
  }
  for (const value of [null, [], "text", 10, { nested: { unexpected: true } }]) await checked(await f.handlers.createThread(post(value)), 400);
  await checked(await f.handlers.createThread(new Request(`${origin}/api/agent/threads`, { method: "POST", headers: { origin, "content-type": "text/plain" }, body: "{}" })), 415, "json_required");
  assert.equal(f.counters().plannerCalls, 0);
});
test("流式body在无Content-Length时仍限制32KiB；非法UTF8与超深JSON拒绝", async () => {
  const f = await fixture();
  let cancelled = false;
  const stream = new ReadableStream<Uint8Array>({ pull(controller) { controller.enqueue(new Uint8Array(8192).fill(32)); }, cancel() { cancelled = true; } });
  const request = new Request(`${origin}/api/agent/threads`, { method: "POST", headers: { origin, "content-type": "application/json" }, body: stream, duplex: "half" } as RequestInit);
  assert.equal(request.headers.get("content-length"), null);
  await checked(await f.handlers.createThread(request), 413, "body_too_large"); assert.equal(cancelled, true);
  const invalid = new Request(`${origin}/api/agent/threads`, { method: "POST", headers: { origin, "content-type": "application/json" }, body: new Uint8Array([123,34,120,34,58,34,0xc3,0x28,34,125]) });
  await checked(await f.handlers.createThread(invalid), 400, "invalid_json");
  let deep: unknown = {};
  for (let i = 0; i < 40; i++) deep = { nested: deep };
  await checked(await f.handlers.createThread(post(deep)), 400);
});
test("key/path/revision/cursor严格校验，跨用户资源固定404，不泄漏异常", async () => {
  const f = await fixture();
  for (const key of ["", "bad key", "x".repeat(129), "a,b"]) await checked(await f.handlers.createRun(post(body, { "idempotency-key": key }), context(f.thread.id)), 400, "invalid_idempotency_key");
  await checked(await f.handlers.createRun(post(body), context(f.thread.id)), 400, "invalid_idempotency_key");
  for (const id of ["../a", "a/b", "x".repeat(129)]) await checked(await f.handlers.getRun(new Request(`${origin}/api/agent/runs/a`), context(id)), 400, "invalid_path");
  const created = await checked(await f.handlers.createRun(post(body, { "idempotency-key": "valid" }), context(f.thread.id)), 202);
  const foreign = createAgentSessionHandlers({ ...f.deps, authenticate: async () => ({ id: "other-user" }) });
  await checked(await foreign.getThread(new Request(`${origin}/x`), context(f.thread.id)), 404, "not_found");
  await checked(await foreign.getRun(new Request(`${origin}/x`), context(created.runId)), 404, "not_found");
  await checked(await foreign.events(new Request(`${origin}/x`), context(created.runId)), 404, "not_found");
  const dto = await checked(await f.handlers.getRun(new Request(`${origin}/x`), context(created.runId)), 200);
  await checked(await foreign.approve(post({ expectedRevision: 0, planDigest: dto.planDigest }, { "idempotency-key": "ok" }), context(created.runId)), 404, "not_found");
  await checked(await foreign.cancel(post({ expectedRevision: 0 }), context(created.runId)), 404, "not_found");
  for (const revision of [-1, 1.5, "0", Number.MAX_SAFE_INTEGER + 1]) await checked(await f.handlers.cancel(post({ expectedRevision: revision }), context(created.runId)), 400, "invalid_revision");
  for (const query of ["?after=-1", "?after=NaN", "?after=9007199254740992", "?after=1&after=2", "?token=forged"]) {
    await checked(await f.handlers.events(new Request(`${origin}/events${query}`), context(created.runId)), 400);
  }
  const broken = createAgentSessionHandlers({ ...f.deps, service: { ...f.service, getRun: async () => { throw new Error("postgresql://secret.invalid private-sql-prompt"); } } });
  await checked(await broken.getRun(new Request(`${origin}/x`), context(created.runId)), 503, "agent_unavailable");
});
test("SSE 有界安全分页；Last-Event-ID优先，读取/取消stream不调模型或工具", async () => {
  const f = await fixture(), created = await checked(await f.handlers.createRun(post(body, { "idempotency-key": "sse" }), context(f.thread.id)), 202);
  const actor = { userId: "session-user", source: "session" as const, permissions: ["image.generate"] };
  const token = (await f.repository.claimLease(actor, created.runId, "event-worker", 1000))!;
  for (let i = 0; i < 120; i++) { await f.repository.setStatus(token, "waiting_approval"); await f.repository.setStatus(token, "running"); }
  await f.repository.releaseLease(token);
  const before = f.counters();
  const response = await f.handlers.events(new Request(`${origin}/events?after=0`, { headers: { "last-event-id": "2" } }), context(created.runId));
  assert.equal(response.status, 200); assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.match(response.headers.get("content-type")!, /text\/event-stream/);
  const text = await response.text(), ids = [...text.matchAll(/^id: (\d+)$/gm)].map(m => Number(m[1]));
  assert.equal(ids.length, 100); assert.equal(ids[0], 3); assert.equal(ids.at(-1), 102);
  assert.match(text, /retry: 3000/); assert.doesNotMatch(text, /private-|私有请求|sessionRequest|prompt|url|error/i);
  const next = await f.handlers.events(new Request(`${origin}/events?after=0`, { headers: { "last-event-id": "102" } }), context(created.runId));
  assert.match(await next.text(), /^retry: 3000\n\nid: 103/m);
  assert.equal(f.counters().plannerCalls, before.plannerCalls); assert.equal(f.counters().wakes, before.wakes);
  let pageReads = 0;
  const original = f.repository.publicEventPage.bind(f.repository);
  f.repository.publicEventPage = async (...args) => { pageReads++; return original(...args); };
  const controller = new AbortController(); controller.abort();
  await checked(await f.handlers.events(new Request(`${origin}/events`, { signal: controller.signal }), context(created.runId)), 499, "request_aborted");
  assert.equal(pageReads, 0);
  const connected = new AbortController();
  const finite = await f.handlers.events(new Request(`${origin}/events`, { signal: connected.signal }), context(created.runId));
  const reader = finite.body!.getReader(); await reader.read(); connected.abort();
  await reader.cancel(); assert.equal(pageReads, 1);
});
test("薄 Next 路由只绑定生产关闭装配，没有测试开关或fake依赖", async () => {
  const files = ["threads/route.ts", "threads/[id]/route.ts", "threads/[id]/runs/route.ts", "runs/[id]/route.ts", "runs/[id]/events/route.ts", "runs/[id]/approve/route.ts", "runs/[id]/cancel/route.ts"];
  for (const file of files) {
    const source = await readFile(path.resolve("app/api/agent", file), "utf8");
    assert.match(source, /productionAgentHandlers/); assert.doesNotMatch(source, /Fake|NODE_ENV|process\.env|runner|PrismaClient|generate/);
  }
  const production = await readFile(path.resolve("lib/agent-session/production.ts"), "utf8");
  assert.match(production, /getCurrentUser/); assert.doesNotMatch(production, /NODE_ENV|process\.env|FakeModel|fake|service\s*:/);
});
