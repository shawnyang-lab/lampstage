import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { PrismaClient } from "@prisma/client";
import { createAgentApp, AgentAppError, type AgentAppDependencies } from "../../lib/agent-app/factory";
import { createInFlightTracker } from "../../lib/agent-app/in-flight";
import { createAgentSessionHandlers } from "../../lib/agent-session/http";
import { createAgentReadHandlers } from "../../lib/agent-session/read/http";

const origin = "https://lamp.example";
const request = (path: string, init?: RequestInit) => new Request(`${origin}/api/agent${path}`, init);

function fixture() {
  const calls = { db: 0, store: 0, pricing: 0, planner: 0, model: 0, provider: 0, auth: 0, permissions: 0, hint: 0 };
  const deps: AgentAppDependencies = {
    client: { $transaction: async () => { calls.db++; throw new Error("database must not be called"); } } as unknown as PrismaClient,
    store: {
      read: async () => { calls.store++; throw new Error("store must not be called"); },
      putIfAbsent: async () => { calls.store++; throw new Error("store must not be called"); },
    } as AgentAppDependencies["store"],
    storage: {},
    pricing: { quote: () => { calls.pricing++; throw new Error("pricing must not be called"); } },
    planner: { mode: "offline", propose: async () => { calls.planner++; throw new Error("planner must not be called"); } },
    compilerPolicy: { compilerVersion: "factory-test", imageModel: "image_25", platformStyle: "brand_site", maxModelCalls: 4 },
    model: { complete: async () => { calls.model++; throw new Error("model must not be called"); } } as AgentAppDependencies["model"],
    providers: [{ imageModel: "image_25", providerModel: "gpt-image-2-c", create: () => { calls.provider++; throw new Error("provider must not be called"); } }],
    authenticate: async () => { calls.auth++; return { id: "owner_1" }; },
    permissions: async () => { calls.permissions++; return ["image.generate"]; },
    wakeHint: { enqueue: async () => { calls.hint++; } },
    execution: { workerId: "worker-1", timeoutMs: 5000, coreLeaseMs: 3000, imageLeaseMs: 6000,
      heartbeat: { intervalMs: 1000, timeoutMs: 1000 }, maxModelCallsPerWake: 4, maxOutputsPerWake: 4,
      maxRecoveriesPerWake: 2, providerRequestTimeoutMs: 3000, mediaTimeoutMs: 3000 },
  };
  return { deps, calls };
}

test("导入与构造零外部 IO，工厂只公开显式入口", async () => {
  const { deps, calls } = fixture();
  const app = createAgentApp(deps);
  assert.deepEqual(calls, { db: 0, store: 0, pricing: 0, planner: 0, model: 0, provider: 0, auth: 0, permissions: 0, hint: 0 });
  assert.deepEqual(Object.keys(app).sort(), ["readHandlers", "sessionHandlers", "waitForIdle", "wakeOwnedRun"].sort());
  assert.deepEqual(Object.keys(app.sessionHandlers).sort(), ["approve", "cancel", "createRun", "createThread", "events", "getRun", "getThread"].sort());
  assert.deepEqual(Object.keys(app.readHandlers).sort(), ["artifactContent", "assetContent", "listArtifacts", "listAssets", "listRuns", "listThreads"].sort());
  await app.waitForIdle();
  assert.equal(calls.db, 0);
});

test("缺失或错配注入只暴露固定配置错误且无 IO", () => {
  const { deps, calls } = fixture();
  const bad: AgentAppDependencies[] = [
    { ...deps, client: {} as PrismaClient },
    { ...deps, store: {} as AgentAppDependencies["store"] },
    { ...deps, pricing: {} as AgentAppDependencies["pricing"] },
    { ...deps, planner: { mode: "online", propose: async () => ({}) } as unknown as AgentAppDependencies["planner"] },
    { ...deps, model: {} as AgentAppDependencies["model"] },
    { ...deps, providers: [] },
    { ...deps, providers: [{ ...deps.providers[0], providerModel: "wrong" }] },
    { ...deps, compilerPolicy: { ...deps.compilerPolicy, imageModel: "nano_banana_21" } },
    { ...deps, execution: { ...deps.execution, heartbeat: { intervalMs: 4000, timeoutMs: 3000 } } },
    { ...deps, storage: { publicBase: "private://invalid" } },
  ];
  for (const candidate of bad) {
    assert.throws(() => createAgentApp(candidate), (error: unknown) => error instanceof AgentAppError && error.code === "invalid_agent_app_config");
  }
  assert.deepEqual(calls, { db: 0, store: 0, pricing: 0, planner: 0, model: 0, provider: 0, auth: 0, permissions: 0, hint: 0 });
});

test("GET/SSE 只读请求不会唤醒执行，原 handler 维持 no-store", async () => {
  const { deps, calls } = fixture();
  const app = createAgentApp(deps);
  const responses = [
    await app.readHandlers.listThreads(request("/threads")),
    await app.readHandlers.listAssets(request("/assets")),
    await app.sessionHandlers.getRun(request("/runs/r1"), { params: { id: "r1" } }),
    await app.sessionHandlers.events(request("/runs/r1/events?after=0"), { params: { id: "r1" } }),
  ];
  for (const response of responses) assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.equal(calls.hint, 0);
  assert.equal(calls.model, 0);
  assert.equal(calls.provider, 0);
  await app.waitForIdle();
});

test("未装配 handler 先执行 session/Origin 边界，再返回固定 503", async () => {
  const unauthSession = createAgentSessionHandlers({ authenticate: async () => null, permissions: () => [] });
  const unauthRead = createAgentReadHandlers({ authenticate: async () => null });
  const post = (requestOrigin = origin) => request("/threads", { method: "POST", headers: { origin: requestOrigin, "content-type": "application/json", "x-test-user": "forged" }, body: "{}" });
  const denied = await unauthSession.createThread(post());
  assert.equal(denied.status, 401); assert.deepEqual(await denied.json(), { error: "unauthorized" });
  const readDenied = await unauthRead.listThreads(request("/threads", { headers: { "x-test-user": "forged" } }));
  assert.equal(readDenied.status, 401); assert.deepEqual(await readDenied.json(), { error: "unauthorized" });
  const session = createAgentSessionHandlers({ authenticate: async () => ({ id: "u1" }), permissions: () => [] });
  const cross = await session.createThread(post("https://other.example"));
  assert.equal(cross.status, 403); assert.deepEqual(await cross.json(), { error: "invalid_origin" });
  const unavailable = await session.createThread(post());
  assert.equal(unavailable.status, 503); assert.deepEqual(await unavailable.json(), { error: "agent_unavailable" });
  const read = createAgentReadHandlers({ authenticate: async () => ({ id: "u1" }) });
  const readUnavailable = await read.listThreads(request("/threads"));
  assert.equal(readUnavailable.status, 503); assert.deepEqual(await readUnavailable.json(), { error: "read_unavailable" });
  for (const response of [denied, readDenied, cross, unavailable, readUnavailable])
    assert.equal(response.headers.get("cache-control"), "private, no-store");
});

test("in-flight 跟踪实际迟到 Promise，等待全部结束", async () => {
  const tracker = createInFlightTracker();
  let finish!: () => void;
  const pending = tracker.track(() => new Promise<void>((resolve) => { finish = resolve; }));
  await Promise.resolve();
  let idle = false;
  const waiting = tracker.waitForIdle().then(() => { idle = true; });
  await Promise.resolve();
  assert.equal(idle, false);
  finish();
  await pending; await waiting;
  assert.equal(idle, true);
  await tracker.waitForIdle();
});

test("生产入口和 routes 静态保持关闭装配，没有 demo 或测试身份入口", async () => {
  const files = ["lib/agent-session/production.ts", "lib/agent-session/read/production.ts",
    "app/api/agent/threads/route.ts", "app/api/agent/threads/[id]/route.ts", "app/api/agent/threads/[id]/runs/route.ts",
    "app/api/agent/runs/[id]/route.ts", "app/api/agent/runs/[id]/events/route.ts", "app/api/agent/runs/[id]/approve/route.ts",
    "app/api/agent/runs/[id]/cancel/route.ts", "app/api/agent/runs/[id]/artifacts/route.ts", "app/api/agent/assets/route.ts",
    "app/api/agent/assets/[id]/content/route.ts", "app/api/agent/artifacts/[id]/content/route.ts"];
  for (const file of files) {
    const source = await readFile(path.resolve(file), "utf8");
    assert.doesNotMatch(source, /agent-app|agent-local-demo|x-test-user|x-user-id|test-header|Fake|process\.env/i, file);
  }
  const session = await readFile(path.resolve(files[0]), "utf8");
  const read = await readFile(path.resolve(files[1]), "utf8");
  assert.doesNotMatch(session, /\bservice\s*:/);
  assert.doesNotMatch(read, /\bservice\s*:/);
});
