import assert from "node:assert/strict";
import { test } from "node:test";
import type { AgentApi } from "../../lib/agent-client/api";
import { createStudioController } from "../../lib/agent-client/controller";
import { ClientError, type Asset, type AssetUploadReceipt, type CreateRunInput, type Page, type RunSnapshot } from "../../lib/agent-client/types";

const empty = async () => ({ items: [], nextCursor: null });
const tick = async () => { await new Promise<void>(resolve => setImmediate(resolve)); };
const deferred = <T>() => { let resolve!: (value: T) => void; let reject!: (error: unknown) => void; const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const asset = (id: string): Asset => ({ id, mime: "image/png", width: 2, height: 3, createdAt: "2026-10-17T00:00:00.000Z", contentPath: `/api/agent/assets/${id}/content` });
const receipt = (id = "uploaded", reused = false): AssetUploadReceipt => ({ asset: asset(id), reused });
const file = (bytes = [1, 2, 3]): Blob => new Blob([new Uint8Array(bytes)], { type: "image/png" });
const snapshot = (): RunSnapshot => ({ id: "run", status: "waiting_approval", revision: 1, planDigest: "a".repeat(64), plan: { revision: 1, actionCount: 1, outputCount: 1, toolCategories: ["image"], image: { modelId: "image_25", aspectRatio: "1_1", platformStyle: "brand_site", references: [{ asset_id: "base", role: "product", label: "主体" }], outputCount: 1 } }, capabilities: { imageAspectRatios: ["1_1"], visualReview: "not_performed" }, budget: { basis: "authorization_upper_bound", units: [] }, approval: { validity: "none", expiresAt: null }, actions: { approve: true, cancel: true }, waitingReason: "approval_required" });
const input = (): CreateRunInput => ({ brief: "测试需求", reference_assets: [{ asset_id: "base", role: "product", label: "主体" }], image_count: 1 });
function api(overrides: Partial<AgentApi> = {}): AgentApi {
  return { assets: empty, threads: empty, runs: empty, artifacts: empty, getRun: async () => snapshot(), createThread: async () => ({ id: "thread", createdAt: 1 }), createRun: async () => ({ runId: "run", status: "queued" }), approve: async () => ({ created: true, scope: "full_plan", planDigest: "a".repeat(64), expiresAt: 1000, validity: "active" }), cancel: async () => ({ runId: "run", status: "cancel_requested" }), events: async () => new Response("", { headers: { "content-type": "text/event-stream" } }), uploadAsset: async () => receipt(), ...overrides };
}
function controller(client: AgentApi, uploadsEnabled = true, onSessionExpired = () => {}) {
  return createStudioController({ api: client, uploadsEnabled, sessionEpoch: "A", onSessionExpired, randomKey: () => "fixed-intent-key", observerFactory: () => ({ start() {}, stop() {}, setVisible() {}, getCursor: () => 0, refresh: async () => {} }) });
}

test("能力默认关闭、预检零发送、公共快照没有文件或bytes", async () => {
  let posts = 0;
  const client = api({ uploadAsset: async () => { posts++; return receipt(); } });
  const disabled = createStudioController({ api: client, sessionEpoch: "A", onSessionExpired() {} });
  const c = controller(client);
  try {
    disabled.actions.selectUpload([file()]); await disabled.actions.upload();
    assert.equal(disabled.getState().uploadsEnabled, false); assert.equal(disabled.getState().upload.status, "idle");
    for (const invalid of [[], [file(), file()], [new Blob()], [new Blob(["x"], { type: "text/plain" })], [new Blob([new Uint8Array(5 * 1024 * 1024 + 1)], { type: "image/png" })]]) {
      c.actions.selectUpload(invalid); await c.actions.upload(); assert.equal(c.getState().upload.status, "failed");
    }
    assert.equal(posts, 0);
    c.actions.selectUpload([file()]);
    assert.equal(c.getState().upload.status, "ready");
    assert.deepEqual(Object.keys(c.getState().upload).sort(), ["error", "mime", "reused", "sizeBytes", "status"]);
    assert.equal(c.getState().upload.sizeBytes, 3); assert.equal(c.getState().upload.mime, "image/png");
    assert.equal(JSON.stringify(c.getState()).includes("Blob"), false);
  } finally { disabled.dispose(); c.dispose(); }
});

test("同步单飞、unknown显式重试保持同一原bytes且不自动选择或修改run", async () => {
  const gate = deferred<AssetUploadReceipt>(); const seen: Blob[] = [];
  const c = controller(api({ uploadAsset: async original => { seen.push(original); return seen.length === 1 ? gate.promise : receipt("uploaded", true); }, assets: async () => ({ items: [asset("base")], nextCursor: null }) }));
  let first: Promise<void> | undefined;
  try {
    await c.actions.selectThread("thread"); await c.actions.selectRun("run");
    const runBefore = c.getState().run;
    const bytes = new Uint8Array([8, 7, 6]); const original = new Blob([bytes], { type: "image/png" });
    c.actions.selectUpload([original]); bytes.fill(0);
    first = c.actions.upload(); await c.actions.upload(); c.actions.selectUpload([file([99])]);
    assert.equal(seen.length, 1); assert.equal(c.getState().upload.status, "sending");
    assert.equal(c.getState().pending, null); assert.equal(c.getState().writeLocked, false);
    gate.reject(new ClientError("request_aborted", 499, true)); await first;
    assert.equal(c.getState().upload.status, "unknown"); assert.equal(seen.length, 1);
    c.actions.selectUpload([file([99])]); await c.actions.retryUpload();
    assert.equal(seen.length, 2); assert.equal(seen[0], seen[1]);
    assert.deepEqual([...new Uint8Array(await seen[1].arrayBuffer())], [8, 7, 6]);
    assert.equal(c.getState().upload.status, "success"); assert.equal(c.getState().upload.reused, true);
    assert.equal(c.getState().run, runBefore); assert.equal(c.getState().runId, "run");
    assert.equal(c.getState().pending, null); assert.equal(c.getState().assets.items.filter(x => x.id === "uploaded").length, 1);
    await c.actions.retryUpload(); assert.equal(seen.length, 2);
  } finally { gate.resolve(receipt()); await first; c.dispose(); }
});

test("取消等待后保留unknown，重试/放弃使旧success和旧401都失效", async () => {
  const late = deferred<AssetUploadReceipt>(); const second = deferred<AssetUploadReceipt>(); let calls = 0, expired = 0;
  const c = controller(api({ uploadAsset: async () => ++calls === 1 ? late.promise : second.promise }), true, () => { expired++; });
  let old: Promise<void> | undefined, retry: Promise<void> | undefined;
  try {
    c.actions.selectUpload([file()]); old = c.actions.upload(); c.actions.cancelUpload();
    assert.equal(c.getState().upload.status, "unknown");
    retry = c.actions.retryUpload(); assert.equal(calls, 2);
    late.reject(new ClientError("unauthorized", 401)); await old;
    assert.equal(expired, 0); assert.equal(c.getState().upload.status, "sending");
    c.actions.cancelUpload(); c.actions.abandonUpload();
    c.actions.selectUpload([new Blob(["x"], { type: "text/plain" })]);
    const failed = c.getState().upload;
    second.resolve(receipt("late_private")); await retry;
    assert.equal(c.getState().upload, failed); assert.deepEqual(c.getState().assets.items, []);
    assert.equal(c.getState().sessionExpired, false);
  } finally { late.resolve(receipt()); second.resolve(receipt()); await Promise.allSettled([old, retry]); c.dispose(); }
});

test("epoch、当前401及dispose清本地意图，旧401不使新账户失效", async () => {
  const late = deferred<AssetUploadReceipt>(); let expired = 0, posts = 0;
  const c = controller(api({ uploadAsset: async () => { posts++; return late.promise; } }), true, () => { expired++; });
  let old: Promise<void> | undefined;
  try {
    c.actions.selectUpload([file()]); old = c.actions.upload(); c.setSessionEpoch("B");
    assert.equal(c.getState().upload.status, "idle");
    late.reject(new ClientError("unauthorized", 401)); await old;
    assert.equal(expired, 0); assert.equal(c.getState().sessionExpired, false);
    await c.actions.retryUpload(); assert.equal(posts, 1);
    c.actions.selectUpload([file()]); c.dispose(); const state = c.getState();
    await c.actions.upload(); assert.equal(posts, 1); assert.equal(c.getState(), state);
  } finally { late.resolve(receipt()); await old; c.dispose(); }
  const current = controller(api({ uploadAsset: async () => { throw new ClientError("unauthorized", 401); } }), true, () => { expired++; });
  try {
    current.actions.selectUpload([file()]); await current.actions.upload(); await current.actions.upload();
    assert.equal(expired, 1); assert.equal(current.getState().sessionExpired, true);
    assert.equal(current.getState().upload.status, "idle"); assert.deepEqual(current.getState().assets.items, []);
  } finally { current.dispose(); }
});

test("上传锁只阻止新建与审批，run取消与其JSON unknown独立保留", async () => {
  const gate = deferred<AssetUploadReceipt>(); let uploads = 0, creates = 0, approves = 0, cancels = 0;
  const c = controller(api({ uploadAsset: async () => { uploads++; return gate.promise; }, createThread: async () => { creates++; return { id: "other", createdAt: 2 }; }, createRun: async () => { creates++; return { runId: "other", status: "queued" }; }, approve: async () => { approves++; return { created: false, scope: "full_plan", planDigest: "a".repeat(64), expiresAt: 1, validity: "expired" }; }, cancel: async () => { cancels++; throw new ClientError("network_error", null, true); } }));
  let upload: Promise<void> | undefined;
  try {
    await c.actions.selectThread("thread"); await c.actions.selectRun("run");
    c.actions.selectUpload([file()]); upload = c.actions.upload();
    await c.actions.createThread(); await c.actions.createRun(input()); await c.actions.approve();
    assert.equal(creates, 0); assert.equal(approves, 0);
    await c.actions.cancel(); assert.equal(cancels, 1); assert.equal(c.getState().pending?.kind, "cancel");
    assert.equal(c.getState().upload.status, "sending");
    const jsonError = c.getState().error; c.actions.cancelUpload();
    assert.equal(c.getState().upload.status, "unknown"); assert.equal(c.getState().error, jsonError);
    await c.actions.retryUpload(); assert.equal(uploads, 1);
    await c.actions.retryPending(); assert.equal(cancels, 2); assert.equal(c.getState().upload.status, "unknown");
    c.actions.abandonPending(); assert.equal(c.getState().upload.status, "unknown");
    c.actions.abandonUpload(); assert.equal(c.getState().upload.status, "idle");
  } finally { gate.resolve(receipt()); await upload; c.dispose(); }
});

test("任何已有JSON pending都不启动或覆盖上传意图和错误", async () => {
  const gate = deferred<{ id: string; createdAt: number }>(); let uploads = 0;
  const c = controller(api({ createThread: async () => gate.promise, uploadAsset: async () => { uploads++; return receipt(); } }));
  let write: Promise<void> | undefined;
  try {
    c.actions.selectUpload([file()]); write = c.actions.createThread();
    await c.actions.upload(); assert.equal(uploads, 0); assert.equal(c.getState().upload.status, "ready");
    gate.reject(new ClientError("network_error", null, true)); await write;
    const pending = c.getState().pending, error = c.getState().error;
    c.actions.selectUpload([new Blob()]); await c.actions.upload();
    assert.equal(uploads, 0); assert.equal(c.getState().upload.status, "ready");
    assert.equal(c.getState().pending, pending); assert.equal(c.getState().error, error);
    c.actions.abandonPending(); await c.actions.upload(); assert.equal(uploads, 1);
  } finally { gate.resolve({ id: "thread", createdAt: 1 }); await write; c.dispose(); }
});

test("成功作废旧首页和append含401，清cursor并保留旧reused回执供手选", async () => {
  for (const isAppend of [false, true]) {
    const late = deferred<Page<Asset>>(); let reads = 0, expired = 0;
    const queries: (string | null | undefined)[] = [];
    const c = controller(api({ assets: async query => {
      queries.push(query?.cursor); reads++;
      if (isAppend && reads === 1) return { items: [asset("base")], nextCursor: "old_cursor" };
      if (reads === (isAppend ? 2 : 1)) return late.promise;
      if (reads === (isAppend ? 3 : 2)) return { items: [asset("fresh")], nextCursor: "fresh_cursor" };
      return { items: [asset("old_reused"), asset("page_two")], nextCursor: null };
    }, uploadAsset: async () => receipt("old_reused", true) }), true, () => { expired++; });
    let old: Promise<void> | undefined;
    try {
      if (isAppend) await c.actions.refreshAssets();
      old = isAppend ? c.actions.loadMoreAssets() : c.actions.refreshAssets();
      c.actions.selectUpload([file()]); await c.actions.upload();
      assert.equal(c.getState().assets.loading, false); assert.equal(c.getState().assets.nextCursor, "fresh_cursor");
      assert.deepEqual(new Set(c.getState().assets.items.map(x => x.id)), new Set(["fresh", "old_reused"]));
      if (isAppend) late.reject(new ClientError("unauthorized", 401)); else late.resolve({ items: [asset("late_private")], nextCursor: "stale_cursor" });
      await old; assert.equal(expired, 0); assert.equal(c.getState().assets.nextCursor, "fresh_cursor");
      assert.equal(c.getState().assets.items.some(x => x.id === "late_private"), false);
      await c.actions.loadMoreAssets(); assert.equal(queries.at(-1), "fresh_cursor");
      assert.equal(c.getState().assets.items.filter(x => x.id === "old_reused").length, 1);
      assert.equal(c.getState().assets.nextCursor, null);
    } finally { late.resolve({ items: [], nextCursor: null }); await old; c.dispose(); }
  }
});

test("后台成功保留唯一pin和失效分页，刷新失败不丢回执，下一成功替换pin", async () => {
  const gate = deferred<AssetUploadReceipt>(); let reads = 0, uploads = 0;
  const c = controller(api({ assets: async () => {
    reads++; if (reads === 1) return { items: [asset("base")], nextCursor: "old_cursor" };
    if (reads === 2) throw new ClientError("read_unavailable", 503);
    return { items: [asset("fresh")], nextCursor: "fresh_cursor" };
  }, uploadAsset: async () => ++uploads === 1 ? gate.promise : receipt("new_pin") }));
  let upload: Promise<void> | undefined;
  try {
    await c.actions.refreshAssets(); c.actions.selectUpload([file()]); upload = c.actions.upload();
    c.setVisible(false); gate.resolve(receipt("old_pin", true)); await upload;
    assert.equal(reads, 1); assert.equal(c.getState().assets.nextCursor, null); assert.equal(c.getState().assets.loading, false);
    assert.equal(c.getState().assets.items.some(x => x.id === "old_pin"), true);
    c.setVisible(true); await c.actions.refreshAssets();
    assert.equal(c.getState().assets.items.some(x => x.id === "old_pin"), true); assert.ok(c.getState().assets.error);
    await c.actions.refreshAssets(); assert.deepEqual(new Set(c.getState().assets.items.map(x => x.id)), new Set(["fresh", "old_pin"]));
    c.actions.selectUpload([file([9])]); await c.actions.upload();
    assert.deepEqual(new Set(c.getState().assets.items.map(x => x.id)), new Set(["fresh", "new_pin"]));
  } finally { gate.resolve(receipt()); await upload; c.dispose(); }
});

test("能力动态关闭清上传并隔离旧401，保留identity、run和JSON pending", async () => {
  const gate = deferred<AssetUploadReceipt>(); let expired = 0, uploads = 0;
  const c = controller(api({ uploadAsset: async () => { uploads++; return gate.promise; }, cancel: async () => { throw new ClientError("network_error", null, true); } }), true, () => { expired++; });
  let upload: Promise<void> | undefined;
  try {
    await c.actions.selectThread("thread"); await c.actions.selectRun("run");
    c.actions.selectUpload([file()]); upload = c.actions.upload(); await c.actions.cancel();
    const before = c.getState(); c.setUploadsEnabled(false);
    assert.equal(c.getState().upload.status, "idle"); assert.equal(c.getState().uploadsEnabled, false);
    assert.equal(c.getState().identityVersion, before.identityVersion); assert.equal(c.getState().run, before.run);
    assert.equal(c.getState().pending, before.pending); assert.equal(c.getState().error, before.error);
    gate.reject(new ClientError("unauthorized", 401)); await upload; assert.equal(expired, 0);
    c.setUploadsEnabled(true); await c.actions.retryUpload(); assert.equal(uploads, 1); assert.equal(c.getState().upload.status, "idle");
  } finally { gate.resolve(receipt()); await upload; c.dispose(); }
});

test("cancel、disable、epoch、dispose实际abort在途signal且迟到success或401都无效", async () => {
  for (const transition of ["cancel", "disable", "epoch", "dispose"] as const) for (const unauthorized of [false, true]) {
    const gate = deferred<AssetUploadReceipt>(); let signal: AbortSignal | undefined, expired = 0;
    const c = controller(api({ uploadAsset: async (_file, receivedSignal) => { signal = receivedSignal; return gate.promise; } }), true, () => { expired++; });
    let upload: Promise<void> | undefined;
    try {
      c.actions.selectUpload([file()]); upload = c.actions.upload(); assert.equal(signal?.aborted, false);
      if (transition === "cancel") c.actions.cancelUpload();
      else if (transition === "disable") c.setUploadsEnabled(false);
      else if (transition === "epoch") c.setSessionEpoch("B");
      else c.dispose();
      assert.equal(signal?.aborted, true);
      const uploadState = c.getState().upload;
      if (unauthorized) gate.reject(new ClientError("unauthorized", 401)); else gate.resolve(receipt("private_late"));
      await upload;
      assert.equal(c.getState().upload, uploadState); assert.equal(expired, 0);
      assert.equal(c.getState().assets.items.some(item => item.id === "private_late"), false);
    } finally { gate.resolve(receipt()); await upload; c.dispose(); }
  }
});

test("成功刷新第一页在途期间旧cursor立即失效，旧read结束不能解开新read锁", async () => {
  const old = deferred<Page<Asset>>(), fresh = deferred<Page<Asset>>(); let reads = 0;
  const c = controller(api({ assets: async () => ++reads === 1 ? { items: [asset("base")], nextCursor: "old_cursor" } : reads === 2 ? old.promise : fresh.promise }));
  let append: Promise<void> | undefined, upload: Promise<void> | undefined;
  try {
    await c.actions.refreshAssets(); append = c.actions.loadMoreAssets();
    c.actions.selectUpload([file()]); upload = c.actions.upload(); await tick();
    assert.equal(c.getState().upload.status, "success"); assert.equal(c.getState().assets.nextCursor, null);
    assert.equal(c.getState().assets.loading, true); assert.equal(c.getState().assets.loaded, false);
    assert.equal(c.getState().assets.items.some(item => item.id === "uploaded"), true);
    old.resolve({ items: [asset("stale")], nextCursor: "stale_cursor" }); await append;
    assert.equal(c.getState().assets.loading, true); assert.equal(c.getState().assets.nextCursor, null);
    await c.actions.loadMoreAssets(); assert.equal(reads, 3);
    fresh.resolve({ items: [asset("fresh")], nextCursor: "fresh_cursor" }); await upload;
    assert.equal(c.getState().assets.loading, false); assert.equal(c.getState().assets.nextCursor, "fresh_cursor");
    assert.equal(c.getState().assets.items.some(item => item.id === "stale"), false);
  } finally { old.resolve({ items: [], nextCursor: null }); fresh.resolve({ items: [], nextCursor: null }); await Promise.allSettled([append, upload]); c.dispose(); }
});
