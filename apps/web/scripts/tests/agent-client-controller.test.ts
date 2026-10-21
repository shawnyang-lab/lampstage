import assert from "node:assert/strict";
import { test } from "node:test";
import type { AgentApi } from "../../lib/agent-client/api";
import { ClientError, type CreateRunInput, type RunSnapshot } from "../../lib/agent-client/types";
import { createStudioController } from "../../lib/agent-client/controller";
import type { ObserverOptions } from "../../lib/agent-client/observer";
import type { Artifact } from "../../lib/agent-client/types";

const empty = async () => ({ items: [], nextCursor: null });
const deferred = <T>() => { let resolve!: (value: T) => void; let reject!: (reason: unknown) => void; const promise = new Promise<T>((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const tick = async () => { await new Promise(resolve => setImmediate(resolve)); };
function snapshot(id = "run_1", revision = 1): RunSnapshot {
  return { id, revision, status: "waiting_approval", planDigest: "a".repeat(64), plan: { revision: 1, actionCount: 1, outputCount: 1, toolCategories: ["image"], image: { modelId: "image_25", aspectRatio: "1_1", platformStyle: "brand_site", references: [{ asset_id: "asset_1", role: "product", label: "商品" }], outputCount: 1 } }, capabilities: { imageAspectRatios: ["1_1"], visualReview: "not_performed" }, budget: { basis: "authorization_upper_bound", units: ["usd_micros", "image_credit", "video_second"].map(unit => ({ unit: unit as "image_credit", authorizedUpperBound: 1, held: 0, confirmedSettled: 0, confirmedReleased: 0, unresolved: 0 })) }, approval: { validity: "none", expiresAt: null }, actions: { approve: true, cancel: true }, waitingReason: "approval_required" };
}
function api(overrides: Partial<AgentApi> = {}): AgentApi {
  return { assets: empty, threads: empty, runs: empty, artifacts: empty, getRun: async id => snapshot(id), createThread: async () => ({ id: "thread_1", createdAt: 1 }), createRun: async () => ({ runId: "run_1", status: "queued" }), approve: async () => ({ created: true, scope: "full_plan", planDigest: "a".repeat(64), expiresAt: 999, validity: "active" }), cancel: async () => ({ runId: "run_1", status: "cancel_requested" }), uploadAsset: async () => { throw new ClientError("agent_unavailable", 503); }, events: async () => new Response("", { headers: { "content-type": "text/event-stream" } }), ...overrides };
}
const input = (): CreateRunInput => ({ brief: "private brief", reference_assets: [{ asset_id: "asset_1", role: "product", label: "商品" }], image_count: 1 });
const silentObserver = () => ({ start() {}, stop() {}, setVisible() {}, getCursor: () => 0, refresh: async () => {} });
const controller = (client: AgentApi, extra: object = {}) => createStudioController({ api: client, sessionEpoch: "A", onSessionExpired() {}, randomKey: () => "intent-key-001", observerFactory: silentObserver, ...extra });

test("同步写互斥、未知结果保留同key和不可变请求，成功后读取失败不重发", async () => {
  const pending = deferred<{ runId: string; status: "queued" }>();
  const calls: unknown[] = [];
  const c = controller(api({ createRun: async (thread, key, body) => { calls.push([thread, key, structuredClone(body)]); if (calls.length === 1) return pending.promise; return { runId: "run_1", status: "queued" }; }, getRun: async () => { throw new ClientError("read_unavailable", 503); } }));
  await c.actions.selectThread("thread_1");
  const draft = input(), first = c.actions.createRun(draft);
  await c.actions.createRun(draft); await c.actions.selectThread("other");
  assert.equal(calls.length, 1); assert.equal(c.getState().threadId, "thread_1");
  draft.brief = "edited"; draft.reference_assets[0].label = "changed";
  pending.reject(new ClientError("network_error", null, true)); await first;
  assert.equal(c.getState().pending?.status, "unknown"); assert.equal(c.getState().writeLocked, false);
  await c.actions.retryPending();
  assert.deepEqual(calls[1], calls[0]); assert.equal(c.getState().pending, null);
  await c.actions.retryPending(); assert.equal(calls.length, 2);
  c.dispose();
});

test("未知createThread无重试协议，明确放弃才允许另建；未完成POST不允许放弃", async () => {
  let count = 0; const d = deferred<{ id: string; createdAt: number }>();
  const c = controller(api({ createThread: async () => { count++; return d.promise; } }));
  const first = c.actions.createThread(); c.actions.abandonPending(); await c.actions.createThread();
  assert.equal(count, 1); assert.equal(c.getState().writeLocked, true);
  d.reject(new ClientError("timeout", null, true)); await first;
  await c.actions.retryPending(); assert.equal(count, 1); assert.equal(c.getState().pending?.canRetry, false);
  c.actions.abandonPending(); assert.equal(c.getState().pending, null); assert.match(c.getState().notice!, /不代表/);
  c.dispose();
});

test("审批冻结展示的revision/digest；CAS冲突仅刷新，历史200不称开始", async () => {
  let posts = 0, gets = 0; const seen: unknown[] = [];
  const c = controller(api({ getRun: async () => snapshot("run_1", ++gets), approve: async (_id, key, body) => { posts++; seen.push([key, body]); if (posts === 1) throw new ClientError("revision_conflict", 409); return { created: false, scope: "full_plan", planDigest: "a".repeat(64), expiresAt: 1, validity: "expired" }; } }));
  await c.actions.selectThread("thread_1"); await c.actions.selectRun("run_1");
  const shown = c.getState().run!.revision; await c.actions.approve();
  assert.equal(posts, 1); assert.deepEqual(seen[0], ["intent-key-001", { expectedRevision: shown, planDigest: "a".repeat(64) }]);
  assert.ok(c.getState().run!.revision > shown); assert.match(c.getState().notice!, /重新审阅/);
  await c.actions.approve(); assert.equal(posts, 2); assert.match(c.getState().notice!, /过期/); assert.doesNotMatch(c.getState().notice!, /已开始/);
  c.dispose();
});

test("身份变化隔离忽略abort的迟到POST/GET，401清空并只通知一次", async () => {
  const write = deferred<{ runId: string; status: "queued" }>(), read = deferred<RunSnapshot>();
  let notified = 0;
  const c = controller(api({ createRun: async () => write.promise, getRun: async () => read.promise }), { onSessionExpired: () => { notified++; } });
  await c.actions.selectThread("thread_1"); const post = c.actions.createRun(input());
  c.setSessionEpoch("B"); write.resolve({ runId: "private_old", status: "queued" }); await post;
  assert.equal(c.getState().runId, null); assert.equal(c.getState().pending, null);
  await c.actions.selectThread("thread_new"); const get = c.actions.selectRun("old_run"); c.setSessionEpoch("C"); read.resolve(snapshot("old_run")); await get;
  assert.equal(c.getState().run, null);
  c.dispose();
  const expired = controller(api({ assets: async () => { throw new ClientError("unauthorized", 401); }, threads: async () => { throw new ClientError("unauthorized", 401); } }), { onSessionExpired: () => { notified++; } });
  await expired.start(); await tick(); assert.equal(expired.getState().sessionExpired, true); assert.equal(notified, 1); assert.equal(expired.getState().assets.items.length, 0); expired.dispose();
});

test("空素材页有cursor每次只读一页；切run/隐藏/卸载后迟到数据不进入UI", async () => {
  const cursors: unknown[] = []; const old = deferred<RunSnapshot>();
  const c = controller(api({ assets: async query => { cursors.push(query?.cursor); return { items: [], nextCursor: cursors.length === 1 ? "next_page" : null }; }, getRun: async id => id === "old" ? old.promise : snapshot(id) }));
  await c.actions.refreshAssets(); assert.equal(cursors.length, 1); await c.actions.loadMoreAssets(); assert.deepEqual(cursors, [undefined, "next_page"]);
  await c.actions.selectThread("thread_1"); const slow = c.actions.selectRun("old"); await c.actions.selectRun("new"); old.resolve(snapshot("old", 99)); await slow;
  assert.equal(c.getState().run?.id, "new");
  c.setVisible(false); assert.equal(c.getState().observation, "paused"); c.setVisible(true); assert.equal(c.getState().observation, "manual");
  c.dispose(); const before = c.getState(); await c.actions.refreshAssets(); assert.equal(c.getState(), before);
});

test("idempotency_conflict停止重试；cancel CAS冲突不自动重放", async () => {
  let writes = 0;
  const c = controller(api({ createRun: async () => { writes++; throw new ClientError("idempotency_conflict", 409); }, cancel: async () => { writes++; throw new ClientError("revision_conflict", 409); } }));
  await c.actions.selectThread("thread_1"); await c.actions.createRun(input()); await c.actions.retryPending(); assert.equal(writes, 1); assert.equal(c.getState().pending?.status, "conflict");
  c.actions.abandonPending(); await c.actions.selectRun("run_1"); await c.actions.cancel(); assert.equal(writes, 2); assert.equal(c.getState().pending, null); c.dispose();
});

test("冲突刷新未完成或失败时禁止旧范围审批，成功新快照后新点击才发送", async () => {
  let posts = 0, gets = 0; const refresh = deferred<RunSnapshot>();
  const c = controller(api({ getRun: async () => ++gets === 1 ? snapshot() : gets === 2 ? refresh.promise : snapshot("run_1", 3), approve: async () => { posts++; throw new ClientError("revision_conflict", 409); } }));
  await c.actions.selectThread("thread_1"); await c.actions.selectRun("run_1");
  const first = c.actions.approve(); await tick(); await c.actions.approve(); assert.equal(posts, 1);
  refresh.reject(new ClientError("read_unavailable", 503)); await first; await c.actions.approve(); assert.equal(posts, 1);
  await c.actions.refreshCurrent(); assert.equal(c.getState().stale, false); await c.actions.approve(); assert.equal(posts, 2); c.dispose();
});

test("自动观察保留已展开作品与分页在途锁，旧快照不能覆盖较新revision", async () => {
  let observe!: ObserverOptions, reads = 0;
  const page = deferred<{ items: Artifact[]; nextCursor: string | null }>();
  const artifact = (id: string): Artifact => ({ id, kind: "image", planDigest: "a".repeat(64), stepNumber: 1, position: 1, mime: "image/png", sizeBytes: 1, createdAt: "2026-10-17T00:00:00.000Z", contentPath: `/api/agent/artifacts/${id}/content`, downloadPath: `/api/agent/artifacts/${id}/content?download=1`, visualReview: "not_performed" });
  const c = controller(api({ artifacts: async () => { reads++; return page.promise; } }), { observerFactory: (options: ObserverOptions) => { observe = options; return silentObserver(); } });
  await c.actions.selectThread("thread_1"); await c.actions.selectRun("run_1");
  observe.onSnapshot(snapshot("run_1", 4), { items: [artifact("one")], nextCursor: "next" });
  const more = c.actions.loadMoreArtifacts();
  observe.onSnapshot(snapshot("run_1", 5), { items: [artifact("one")], nextCursor: "next" });
  assert.equal(c.getState().artifacts.loading, true); await c.actions.loadMoreArtifacts(); assert.equal(reads, 1);
  page.resolve({ items: [artifact("two")], nextCursor: null }); await more;
  observe.onSnapshot(snapshot("run_1", 6), { items: [artifact("one")], nextCursor: "next" });
  assert.deepEqual(c.getState().artifacts.items.map(a => a.id), ["one", "two"]); assert.equal(c.getState().artifacts.nextCursor, null);
  observe.onSnapshot(snapshot("run_1", 2), { items: [], nextCursor: null }); assert.equal(c.getState().run?.revision, 6); assert.equal(c.getState().artifacts.items.length, 2); c.dispose();
});

test("当前快照同步目录状态而不重排；卸载隔离迟到POST回执", async () => {
  let observe!: ObserverOptions; const late = deferred<{ runId: string; status: "queued" }>();
  const c = controller(api({ runs: async () => ({ items: [{ id: "other", status: "completed", revision: 2 }, { id: "run_1", status: "queued", revision: 0 }], nextCursor: null }), createRun: async () => late.promise }), { observerFactory: (options: ObserverOptions) => { observe = options; return silentObserver(); } });
  await c.actions.selectThread("thread_1"); await c.actions.selectRun("run_1");
  observe.onSnapshot({ ...snapshot("run_1", 5), status: "completed" }, { items: [], nextCursor: null });
  assert.deepEqual(c.getState().runs.items.map(item => [item.id, item.status]), [["other", "completed"], ["run_1", "completed"]]);
  const post = c.actions.createRun(input()); c.dispose(); const last = c.getState(); late.resolve({ runId: "late", status: "queued" }); await post; assert.equal(c.getState(), last);
});
