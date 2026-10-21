import assert from "node:assert/strict";
import test from "node:test";
import type { ActorContext } from "../../lib/agent/contracts";
import type { AgentAssetUploadService, UploadControl } from "../../lib/agent-assets/contracts";
import { createAgentAssetUploadHandler, readAgentUploadFile } from "../../lib/agent-assets/http";

const origin = "https://trusted.example";
const actor: ActorContext = { userId: "owner", source: "session", permissions: ["agent.assets.upload"] };
const asset = { id: "asset_1", mime: "image/png" as const, width: 1, height: 2, createdAt: "2026-10-17T00:00:00.000Z", contentPath: "/wrong", secret: "hidden" };
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}
async function waitFor(promise: Promise<void>) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try { await Promise.race([promise, new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("fixture_barrier_timeout")), 2_000);
  })]); } finally { clearTimeout(timer); }
}
function slowBody(failCancel = false) {
  const pullStarted = deferred(), finishPull = deferred(), cancelStarted = deferred(), releaseCancel = deferred();
  const state = { pullSettled: false, cancelSettled: false };
  const work = finishPull.promise.then(() => { state.pullSettled = true; });
  const body = new ReadableStream<Uint8Array>({
    pull() { pullStarted.resolve(); return work; },
    async cancel() {
      cancelStarted.resolve(); await releaseCancel.promise; finishPull.resolve(); await work;
      state.cancelSettled = true;
      if (failCancel) throw new Error("private cancel failure");
    },
  }, { highWaterMark: 0 });
  return { body, pullStarted, cancelStarted, releaseCancel, state, release() { releaseCancel.resolve(); finishPull.resolve(); } };
}
function fixture(options: { authenticate?: () => Promise<ActorContext | null>; service?: AgentAssetUploadService; timeoutMs?: number } = {}) {
  const uploads: Array<{ actor: ActorContext; bytes: Buffer; mime: string; control: UploadControl }> = [];
  const service = options.service ?? { async upload(who, input, control) { uploads.push({ actor: who, ...input, control }); return { asset, reused: false }; } } satisfies AgentAssetUploadService;
  return { uploads, handler: createAgentAssetUploadHandler({ authenticate: options.authenticate ?? (async () => actor), origin, service, timeoutMs: options.timeoutMs }) };
}
function formRequest(entries: Array<[string, Blob | string, string?]>, headers: Record<string, string> = {}) {
  const form = new FormData();
  for (const [name, value, filename] of entries) {
    if (typeof value === "string") form.append(name, value);
    else if (filename === undefined) form.append(name, value);
    else form.append(name, value, filename);
  }
  return new Request(`${origin}/api/agent/assets`, { method: "POST", headers: { origin, ...headers }, body: form });
}
function rawRequest(body: ReadableStream<Uint8Array>, headers: Record<string, string> = {}, url = `${origin}/api/agent/assets`) {
  return new Request(url, { method: "POST", headers: { origin, "content-type": "multipart/form-data; boundary=x", ...headers }, body, duplex: "half" } as RequestInit);
}
function stream(chunks: Uint8Array[], onCancel?: () => Promise<void> | void, onPull?: () => void) {
  return new ReadableStream<Uint8Array>({
    pull(controller) { onPull?.(); if (chunks.length) controller.enqueue(chunks.shift()!); else controller.close(); },
    cancel: onCancel,
  }, { highWaterMark: 0 });
}
async function error(response: Response, status: number, code: string) {
  assert.equal(response.status, status);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await response.json(), { error: code });
}

test("multipart parsing accepts standard boundary variants and returns only public DTO", async () => {
  const { handler, uploads } = fixture();
  const filename = "PRIVATE-FILENAME-secret.png";
  const request = formRequest([["file", new Blob([new Uint8Array([1, 2, 3])], { type: "image/jpg" }), filename]]);
  const raw = await request.clone().arrayBuffer();
  const response = await handler(request);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  const text = await response.text();
  assert.equal(text.includes(filename), false);
  assert.equal(text.includes("secret"), false);
  assert.deepEqual(JSON.parse(text), { asset: { id: "asset_1", mime: "image/png", width: 1, height: 2, createdAt: asset.createdAt, contentPath: "/api/agent/assets/asset_1/content" }, reused: false });
  assert.deepEqual(uploads.map(x => [x.bytes, x.mime]), [[Buffer.from([1, 2, 3]), "image/jpeg"]]);
  const quoted = new Request(request.url, { method: "POST", headers: { origin, "content-type": request.headers.get("content-type")!.replace(/boundary=([^;]+)/, 'boundary="$1"') }, body: raw });
  assert.equal((await handler(quoted)).status, 200);
});

test("rejects duplicate, unknown, string file and malformed multipart", async () => {
  const { handler, uploads } = fixture();
  const image = new Blob(["abc"], { type: "image/png" });
  await error(await handler(formRequest([["file", image, "a.png"], ["file", image, "b.png"]])), 400, "invalid_multipart");
  await error(await handler(formRequest([["file", image, "a.png"], ["extra", "value"]])), 400, "invalid_multipart");
  await error(await handler(formRequest([["file", "text"]])), 400, "invalid_multipart");
  await error(await handler(new Request(`${origin}/api/agent/assets`, { method: "POST", headers: { origin, "content-type": "multipart/form-data; boundary=wrong" }, body: "broken" })), 400, "invalid_multipart");
  await error(await handler(new Request(`${origin}/api/agent/assets`, { method: "POST", headers: { origin, "content-type": "multipart/form-data" }, body: "broken" })), 400, "invalid_multipart");
  await error(await handler(formRequest([["file", new Blob([], { type: "image/png" }), "empty.png"]])), 400, "invalid_multipart");
  await error(await handler(formRequest([["file", new Blob(["x"], { type: "text/plain" }), "a.txt"]])), 415, "unsupported_media_type");
  assert.equal(uploads.length, 0);
});

test("authorization, origin, method, query and missing service stop before reading", async () => {
  const scenarios: Array<[number, string, () => Promise<ActorContext | null>, Record<string, string>, string]> = [
    [401, "unauthorized", async () => null, { origin }, `${origin}/api/agent/assets`],
    [401, "unauthorized", async () => ({ ...actor, source: "api_key" }), { origin }, `${origin}/api/agent/assets`],
    [403, "forbidden", async () => actor, { origin: "https://other.example" }, `${origin}/api/agent/assets`],
    [403, "forbidden", async () => actor, { origin: "" }, `${origin}/api/agent/assets`],
    [403, "forbidden", async () => ({ ...actor, permissions: [] }), { origin }, `${origin}/api/agent/assets`],
    [400, "invalid_request", async () => actor, { origin }, `${origin}/api/agent/assets?owner=other`],
  ];
  for (const [status, code, authenticate, headers, url] of scenarios) {
    let pulls = 0;
    const request = rawRequest(stream([], undefined, () => pulls++), headers, url);
    await error(await createAgentAssetUploadHandler({ authenticate, origin, service: { upload: async () => { throw Error("should not run"); } } })(request), status, code);
    assert.equal(pulls, 0);
  }
  let pulls = 0;
  await error(await createAgentAssetUploadHandler({ authenticate: async () => actor, origin })(rawRequest(stream([], undefined, () => pulls++))), 503, "upload_unavailable");
  assert.equal(pulls, 0);
  const get = await fixture().handler(new Request(`${origin}/api/agent/assets`, { method: "GET", headers: { origin } }));
  await error(get, 405, "method_not_allowed");
  assert.equal(get.headers.get("allow"), "POST");
  for (const bad of ["https://trusted.example/", "https://trusted.example/path", "https://u:p@trusted.example", "https://trusted.example?x=1", "ftp://trusted.example"]) {
    assert.throws(() => createAgentAssetUploadHandler({ authenticate: async () => actor, origin: bad }));
  }
});

test("counts actual body without Content-Length and rejects declared oversize before pull", async () => {
  const { handler } = fixture();
  let pulls = 0;
  await error(await handler(rawRequest(stream([new Uint8Array(5 * 1024 * 1024 + 64 * 1024 + 1)], undefined, () => pulls++))), 413, "file_too_large");
  assert.ok(pulls > 0);
  pulls = 0;
  await error(await handler(rawRequest(stream([], undefined, () => pulls++), { "content-length": String(5 * 1024 * 1024 + 64 * 1024 + 1) })), 413, "file_too_large");
  assert.equal(pulls, 0);
  const tooLargeFile = new Blob([new Uint8Array(5 * 1024 * 1024 + 1)], { type: "image/png" });
  await error(await handler(formRequest([["file", tooLargeFile, "large.png"]])), 413, "file_too_large");
});

test("deadline and abort await actual pending read and delayed cancel", async () => {
  for (const mode of ["deadline", "abort"] as const) {
    const fixture = slowBody();
    const controller = new AbortController();
    const request = rawRequest(fixture.body);
    const operation = readAgentUploadFile(request, { signal: controller.signal, deadline: Date.now() + (mode === "deadline" ? 20 : 1000) });
    void operation.catch(() => undefined);
    let settled = false;
    operation.finally(() => { settled = true; }).catch(() => {});
    try {
      await waitFor(fixture.pullStarted.promise);
      if (mode === "abort") controller.abort();
      await waitFor(fixture.cancelStarted.promise);
      await Promise.resolve(); assert.equal(settled, false);
      fixture.releaseCancel.resolve();
      await assert.rejects(operation, (e: any) => e.code === (mode === "deadline" ? "upload_timeout" : "request_aborted"));
      assert.equal(fixture.state.pullSettled, true); assert.equal(fixture.state.cancelSettled, true);
    } finally { controller.abort(); fixture.release(); await Promise.allSettled([operation]); }
  }
});

test("service exceptions are fixed errors and never echo messages", async () => {
  const handler = fixture({ service: { async upload() { throw new Error("private DB details"); } } }).handler;
  await error(await handler(formRequest([["file", new Blob(["x"], { type: "image/png" }), "private.png"]])), 503, "upload_unavailable");
});

test("factory captures trusted origin and injected dependencies", async () => {
  let firstAuth = 0;
  let firstUpload = 0;
  const service: AgentAssetUploadService = { async upload() { firstUpload++; return { asset, reused: false }; } };
  const config: { origin: string; authenticate: () => Promise<ActorContext | null>; service: AgentAssetUploadService } = {
    origin, authenticate: async () => { firstAuth++; return actor; }, service,
  };
  const handler = createAgentAssetUploadHandler(config);
  config.origin = "https://attacker.example";
  config.authenticate = async () => null;
  config.service = { async upload() { throw Error("replacement"); } };
  service.upload = async () => { throw Error("mutated method"); };
  assert.equal((await handler(formRequest([["file", new Blob(["x"], { type: "image/png" }), "a.png"]]))).status, 200);
  assert.equal(firstAuth, 1);
  assert.equal(firstUpload, 1);
});

test("pre-abort skips authenticate and late authenticate cannot reach upload", async () => {
  let calls = 0;
  let pulls = 0;
  const preabort = new AbortController();
  preabort.abort();
  const request = new Request(`${origin}/api/agent/assets`, { method: "POST", headers: { origin, "content-type": "multipart/form-data; boundary=x" }, body: stream([], undefined, () => pulls++), signal: preabort.signal, duplex: "half" } as RequestInit);
  await error(await createAgentAssetUploadHandler({ authenticate: async () => { calls++; return actor; }, origin, service: { async upload() { throw Error("upload"); } } })(request), 499, "request_aborted");
  assert.equal(calls, 0);
  assert.equal(pulls, 0);
  const release = deferred();
  const lateHandler = createAgentAssetUploadHandler({ authenticate: async () => { calls++; await release.promise; return actor; }, origin, timeoutMs: 15, service: { async upload() { throw Error("upload"); } } });
  const operation = lateHandler(rawRequest(stream([], undefined, () => pulls++)));
  await new Promise(resolve => setTimeout(resolve, 25));
  release.resolve();
  await error(await operation, 504, "upload_timeout");
  assert.equal(calls, 1);
  assert.equal(pulls, 0);
});

test("boundary grammar rejects tspecial unquoted and trailing quoted space", async () => {
  const { handler } = fixture();
  for (const boundary of ["a(b", "a/b", "a=b", "a,b"]) {
    await error(await handler(rawRequest(stream([]), { "content-type": `multipart/form-data; boundary=${boundary}` })), 400, "invalid_multipart");
  }
  await error(await handler(rawRequest(stream([]), { "content-type": 'multipart/form-data; boundary="a "' })), 400, "invalid_multipart");
});

test("non-byte chunks and invalid public DTO fail with fixed errors", async () => {
  const { handler } = fixture();
  const badStream = new ReadableStream<Uint8Array>({ pull(controller) { controller.enqueue("private chunk" as unknown as Uint8Array); } }, { highWaterMark: 0 });
  await error(await handler(rawRequest(badStream)), 400, "invalid_request");
  const invalid = { ...asset, width: 10000, height: 10000 };
  const invalidHandler = fixture({ service: { async upload() { return { asset: invalid, reused: false }; } } }).handler;
  await error(await invalidHandler(formRequest([["file", new Blob(["x"], { type: "image/png" }), "a.png"]])), 503, "upload_unavailable");
});

test("cancel rejection is awaited and becomes fixed unavailable error", async () => {
  const fixture = slowBody(true), controller = new AbortController();
  const operation = readAgentUploadFile(rawRequest(fixture.body), { signal: controller.signal, deadline: Date.now() + 20 });
  void operation.catch(() => undefined);
  let settled = false;
  operation.finally(() => { settled = true; }).catch(() => {});
  try {
    await waitFor(fixture.cancelStarted.promise); await Promise.resolve(); assert.equal(settled, false);
    fixture.releaseCancel.resolve();
    await assert.rejects(operation, (e: any) => e.code === "upload_unavailable" && !String(e).includes("private"));
    assert.equal(fixture.state.pullSettled, true); assert.equal(fixture.state.cancelSettled, true);
  } finally { controller.abort(); fixture.release(); await Promise.allSettled([operation]); }
});

test("multipart stays correct when the actual body arrives one byte per chunk", async () => {
  const source = formRequest([["file", new Blob([new Uint8Array([11, 22, 33])], { type: "image/png" }), "many-chunks.png"]]);
  const contentType = source.headers.get("content-type")!;
  const raw = new Uint8Array(await source.arrayBuffer());
  const chunks = [...raw].map(byte => Uint8Array.of(byte));
  const { handler, uploads } = fixture();
  const response = await handler(rawRequest(stream(chunks), { "content-type": contentType }));
  assert.equal(response.status, 200);
  assert.equal(uploads.length, 1);
  assert.deepEqual(uploads[0].bytes, Buffer.from([11, 22, 33]));
});
