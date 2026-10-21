import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import sharp from "sharp";
import type { ActorContext } from "../../lib/agent/contracts";
import { AgentReadError, type AgentReadRepository, type PageRequest, type VerifiedMedia } from "../../lib/agent-session/read/contracts";
import { createAgentReadHandlers } from "../../lib/agent-session/read/http";
import type { ReadTimers } from "../../lib/agent-session/read/media";
import { createAgentReadService } from "../../lib/agent-session/read/service";

const actor: ActorContext = { userId: "reader_1", source: "session", permissions: [] };
const page: PageRequest = { limit: 20, cursor: null };
const code = (value: string) => (error: unknown) => error instanceof AgentReadError && error.code === value;
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}
class Timers implements ReadTimers {
  time = 0;
  callbacks = new Set<() => void>();
  now() { return this.time; }
  schedule(callback: () => void) { this.callbacks.add(callback); return () => { this.callbacks.delete(callback); }; }
  expire() { this.time = 100; for (const callback of [...this.callbacks]) callback(); }
}
async function fixture() {
  const bytes = await sharp({ create: { width: 4, height: 3, channels: 3, background: "blue" } }).png().toBuffer();
  const calls: string[] = [];
  const metadata = (kind: "asset" | "artifact", id: string): VerifiedMedia => ({
    kind, id, key: `uploads/reader_1/${id}`, sha256: createHash("sha256").update(bytes).digest("hex"),
    mime: "image/png", sizeBytes: bytes.length, ...(kind === "asset" ? { width: 4, height: 3 } : {}),
  });
  const repository: AgentReadRepository = {
    listAssets: async () => { calls.push("assets"); return { items: [], nextCursor: null }; },
    listThreads: async () => { calls.push("threads"); return { items: [], nextCursor: null }; },
    listRuns: async () => { calls.push("runs"); return { items: [], nextCursor: null }; },
    listArtifacts: async () => { calls.push("artifacts"); return { items: [], nextCursor: null }; },
    assetContent: async (_actor, id) => { calls.push("asset-owner"); return metadata("asset", id); },
    artifactContent: async (_actor, id) => { calls.push("artifact-owner"); return metadata("artifact", id); },
  };
  const store = { read: async (key: string) => { calls.push(`read:${key}`); return bytes; } };
  return { bytes, calls, metadata, repository, store };
}

test("service 的六条读取均拒绝 API key 和已中止请求，非法参数不触发依赖", async () => {
  const f = await fixture(), service = createAgentReadService(f);
  const controller = new AbortController(); controller.abort();
  const methods = [
    (who: ActorContext, signal?: AbortSignal) => service.listAssets(who, page, signal),
    (who: ActorContext, signal?: AbortSignal) => service.listThreads(who, page, signal),
    (who: ActorContext, signal?: AbortSignal) => service.listRuns(who, "t1", page, signal),
    (who: ActorContext, signal?: AbortSignal) => service.listArtifacts(who, "r1", page, signal),
    (who: ActorContext, signal?: AbortSignal) => service.assetContent(who, "a1", signal),
    (who: ActorContext, signal?: AbortSignal) => service.artifactContent(who, "o1", signal),
  ];
  for (const method of methods) {
    await assert.rejects(method({ ...actor, source: "api_key" }), code("unauthorized"));
    await assert.rejects(method(actor, controller.signal), code("request_aborted"));
  }
  await assert.rejects(service.listAssets(actor, { limit: 51, cursor: null }), code("invalid_query"));
  await assert.rejects(service.listRuns(actor, "../t1", page), code("invalid_path"));
  await assert.rejects(service.assetContent(actor, "bad\r\nname"), code("invalid_path"));
  await assert.rejects(service.listArtifacts(actor, "r1", { limit: 1, cursor: { v: 1, kind: "runs", id: "x" } }), code("invalid_cursor"));
  assert.deepEqual(f.calls, []);
});

test("列表不读对象；归属缺失、绑定损坏和 descriptor 身份不符均零对象读取", async () => {
  const f = await fixture(), service = createAgentReadService(f);
  await service.listAssets(actor, page); await service.listThreads(actor, page);
  await service.listRuns(actor, "t1", page); await service.listArtifacts(actor, "r1", page);
  assert.deepEqual(f.calls, ["assets", "threads", "runs", "artifacts"]);
  f.calls.length = 0;
  for (const kind of ["asset", "artifact"] as const) {
    const method = kind === "asset" ? "assetContent" : "artifactContent";
    for (const failure of ["not_found", "content_unavailable"] as const) {
      const denied = createAgentReadService({ ...f, repository: { ...f.repository, [method]: async () => { throw new AgentReadError(failure); } } });
      await assert.rejects(denied[method](actor, "x"), code(failure));
    }
    for (const bad of [{ ...f.metadata(kind, "x"), id: "different" }, f.metadata(kind === "asset" ? "artifact" : "asset", "x")]) {
      const denied = createAgentReadService({ ...f, repository: { ...f.repository, [method]: async () => bad } });
      await assert.rejects(denied[method](actor, "x"), code("content_unavailable"));
    }
  }
  assert.deepEqual(f.calls, []);
});

test("DB 归属查询等待期间 abort/deadline 返回固定错误，迟到 metadata 不启动对象读取", async () => {
  for (const kind of ["asset", "artifact"] as const) for (const cause of ["abort", "deadline"] as const) {
    const f = await fixture(), timers = new Timers(), controller = new AbortController();
    const pendingRow = deferred<VerifiedMedia>(), started = deferred<void>();
    const method = kind === "asset" ? "assetContent" : "artifactContent";
    let dbSignal: AbortSignal | undefined;
    const service = createAgentReadService({ ...f, timeoutMs: 100, timers, repository: { ...f.repository,
      [method]: async (_who: ActorContext, _id: string, signal?: AbortSignal) => { dbSignal = signal; started.resolve(); return pendingRow.promise; },
    } });
    const result = service[method](actor, "x", controller.signal);
    await started.promise;
    if (cause === "abort") controller.abort(); else timers.expire();
    await assert.rejects(result, code(cause === "abort" ? "request_aborted" : "content_timeout"));
    assert.equal(dbSignal?.aborted, true);
    pendingRow.resolve(f.metadata(kind, "x"));
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(f.calls, []);
    assert.equal(timers.callbacks.size, 0);
  }
});

test("同一媒体时限包含 DB 与对象读取，迟到 bytes 不返回、不重试", async () => {
  const f = await fixture(), timers = new Timers(), pendingBytes = deferred<Buffer>(), started = deferred<void>();
  let stores = 0;
  const service = createAgentReadService({ repository: { ...f.repository,
    assetContent: async () => { timers.time = 90; return f.metadata("asset", "x"); },
  }, store: { read: async () => { stores += 1; started.resolve(); return pendingBytes.promise; } }, timers, timeoutMs: 100 });
  const result = service.assetContent(actor, "x");
  await started.promise; timers.expire();
  await assert.rejects(result, code("content_timeout"));
  pendingBytes.resolve(f.bytes); await new Promise(resolve => setImmediate(resolve));
  assert.equal(stores, 1);
  assert.equal(timers.callbacks.size, 0);
});

test("真实图片贯穿 handler/service/decode；重复 inline/download 只读且错误不泄漏", async () => {
  const f = await fixture();
  let writes = 0;
  const unexpectedWrite = () => { writes += 1; throw new Error("unexpected mutation"); };
  const deps = { repository: { ...f.repository, update: unexpectedWrite, create: unexpectedWrite },
    store: { ...f.store, writeOnce: unexpectedWrite } };
  const service = createAgentReadService(deps);
  const handlers = createAgentReadHandlers({ authenticate: async () => ({ id: actor.userId }), service });
  for (const kind of ["asset", "artifact"] as const) for (const suffix of ["", "?download=1", ""]) {
    const method = kind === "asset" ? "assetContent" : "artifactContent";
    const response = await handlers[method](new Request(`https://example.test/api/agent/${kind}s/x/content${suffix}`), { params: { id: "x" } });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "image/png");
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.equal(response.headers.get("content-disposition"), `${suffix ? "attachment" : "inline"}; filename="${kind}-x.png"`);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), f.bytes);
  }
  assert.deepEqual(f.calls, ["asset", "asset", "asset", "artifact", "artifact", "artifact"].flatMap(kind => [`${kind}-owner`, "read:uploads/reader_1/x"]));
  const privateText = "private-prompt https://provider.invalid/task?token=SECRET_SAMPLE";
  const failing = createAgentReadHandlers({ authenticate: async () => ({ id: actor.userId }), service: createAgentReadService({ ...deps,
    repository: { ...deps.repository, listAssets: async () => { throw new Error(privateText); } },
  }) });
  const warnings: unknown[][] = [], originalWarn = console.warn;
  console.warn = (...args: unknown[]) => { warnings.push(args); };
  try {
    const response = await failing.listAssets(new Request("https://example.test/api/agent/assets"));
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: "read_unavailable" });
    assert.equal(JSON.stringify(warnings).includes(privateText), false);
  } finally { console.warn = originalWarn; }
  assert.equal(writes, 0);
});
