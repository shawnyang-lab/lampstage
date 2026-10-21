import { test } from "node:test";
import assert from "node:assert/strict";
import { createRunObserver, type ObserverApi } from "../../lib/agent-client/observer";
import type { RunSnapshot, Page, Artifact } from "../../lib/agent-client/types";
import { ClientError } from "../../lib/agent-client/types";

const enc = new TextEncoder();
const frame = (seq: number) => `id: ${seq}\nevent: run_status\ndata: ${JSON.stringify({ seq, type: "run_status", runStatus: "running" })}\n\n`;
const stream = (body: string) => new Response(enc.encode(body), { headers: { "content-type": "text/event-stream" } });
const run = (revision: number, status = "running") => ({ id: "run", revision, status }) as RunSnapshot;
const artifacts = { items: [], nextCursor: null } as Page<Artifact>;
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
function clock() {
  let now = 0;
  const queue: { at: number; callback: () => void; cancelled: boolean }[] = [];
  return {
    now: () => now,
    timers: { schedule(callback: () => void, ms: number) {
      const item = { at: now + ms, callback, cancelled: false }; queue.push(item);
      return () => { item.cancelled = true; };
    } },
    advance(ms: number) {
      now += ms;
      for (const item of [...queue]) if (!item.cancelled && item.at <= now) { item.cancelled = true; item.callback(); }
    },
  };
}
const tick = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };

test("满页最多追读三页，然后按 GET 快照调度；重复 refresh 保持单链", async () => {
  const time = clock();
  const afters: number[] = [];
  const seen: number[] = [];
  const api: ObserverApi = {
    async events(_, after) { afters.push(after); return stream(Array.from({ length: 100 }, (_, i) => frame(after + i + 1)).join("")); },
    async getRun() { return run(5); },
    async artifacts() { return artifacts; },
  };
  const observer = createRunObserver({ runId: "run", api, onSnapshot() {}, onEvent(event) { seen.push(event.seq); }, onStop() {}, onError(error) { throw error; }, now: time.now, timers: time.timers });
  const first = observer.refresh();
  assert.equal(observer.refresh(), first);
  await first;
  assert.deepEqual(afters, [0, 100, 200]);
  assert.equal(observer.getCursor(), 300);
  assert.equal(seen.length, 300);
  observer.stop();
});

test("SSE缺号和坏帧保留游标，下一轮从连续位置重连", async () => {
  const time = clock();
  const afters: number[] = [];
  const errors: unknown[] = [];
  let snapshots = 0;
  const api: ObserverApi = {
    async events(_, after) { afters.push(after); return stream(afters.length === 1 ? frame(1) + frame(3) : frame(2)); },
    async getRun() { return run(2); }, async artifacts() { return artifacts; },
  };
  const observer = createRunObserver({ runId: "run", api, onSnapshot() { snapshots++; }, onEvent() {}, onStop() {}, onError(error) { errors.push(error); }, now: time.now, timers: time.timers });
  await observer.refresh();
  assert.equal(observer.getCursor(), 1);
  assert.equal(errors.length, 1);
  assert.equal(snapshots, 1);
  time.advance(3000);
  await tick();
  assert.deepEqual(afters, [0, 1]);
  assert.equal(observer.getCursor(), 2);
  observer.stop();
});

test("隐藏隔离迟到快照；可见后须显式刷新，卸载后不再回调", async () => {
  const pending = deferred<RunSnapshot>();
  let gets = 0, snapshots = 0, events = 0;
  const api: ObserverApi = {
    async events() { events++; return stream(""); },
    async getRun() { gets++; return gets === 1 ? pending.promise : run(2); },
    async artifacts() { return artifacts; },
  };
  const observer = createRunObserver({ runId: "run", api, onSnapshot() { snapshots++; }, onEvent() {}, onStop() {}, onError() {} });
  const old = observer.refresh();
  for (let i = 0; i < 30 && gets === 0; i++) await tick();
  assert.equal(gets, 1);
  observer.setVisible(false);
  observer.setVisible(true);
  await observer.refresh();
  pending.resolve(run(1));
  await old;
  assert.equal(snapshots, 1);
  assert.equal(events, 2);
  observer.stop();
  await observer.refresh();
  assert.equal(events, 2);
});

test("三次失败停为手动刷新，5分钟总时限和非轮询状态停止", async () => {
  const time = clock();
  let reads = 0;
  const reasons: string[] = [];
  const api: ObserverApi = {
    async events() { reads++; throw new Error("secret"); },
    async getRun() { return run(1); }, async artifacts() { return artifacts; },
  };
  const observer = createRunObserver({ runId: "run", api, onSnapshot() {}, onEvent() {}, onStop(reason) { reasons.push(reason); }, onError() {}, now: time.now, timers: time.timers });
  await observer.refresh();
  time.advance(3000); await tick();
  time.advance(3000); await tick();
  assert.equal(reads, 3);
  assert.deepEqual(reasons, ["manual"]);
  const quiet = createRunObserver({ runId: "run", api: { ...api, async events() { return stream(""); }, async getRun() { return run(1, "waiting_approval"); } }, onSnapshot() {}, onEvent() {}, onStop(reason) { reasons.push(reason); }, onError() { throw new Error("unexpected"); }, now: time.now, timers: time.timers });
  await quiet.refresh();
  assert.deepEqual(reasons, ["manual", "settled"]);
});

test("单页超时中止 transport，迟到响应不覆盖后续快照", async () => {
  const time = clock();
  const pending = deferred<Response>();
  const errors: unknown[] = [];
  const observed: number[] = [];
  let aborted = false, calls = 0;
  const api: ObserverApi = {
    events(_, __, signal) { calls++; signal.addEventListener("abort", () => { aborted = true; }); return calls === 1 ? pending.promise : Promise.resolve(stream("")); },
    async getRun() { return run(2); }, async artifacts() { return artifacts; },
  };
  const observer = createRunObserver({ runId: "run", api, onSnapshot(value) { observed.push(value.revision); }, onEvent() {}, onStop() {}, onError(error) { errors.push(error); }, now: time.now, timers: time.timers });
  const first = observer.refresh();
  time.advance(10_000);
  await first;
  assert.equal(aborted, true);
  assert.equal(errors.length, 1);
  time.advance(3000);
  await tick();
  pending.resolve(stream(frame(1)));
  await tick();
  assert.deepEqual(observed, [2, 2]);
  assert.equal(observer.getCursor(), 0);
  observer.stop();
});

test("较旧 revision 不覆盖已展示快照；五分钟后停止下一轮", async () => {
  const time = clock();
  const seen: number[] = [];
  const reasons: string[] = [];
  let index = 0;
  const api: ObserverApi = {
    async events() { return stream(""); },
    async getRun() { return run(index++ === 0 ? 7 : 6); },
    async artifacts() { return artifacts; },
  };
  const observer = createRunObserver({ runId: "run", api, onSnapshot(value) { seen.push(value.revision); }, onEvent() {}, onStop(reason) { reasons.push(reason); }, onError() {}, now: time.now, timers: time.timers });
  await observer.refresh();
  await observer.refresh();
  assert.deepEqual(seen, [7]);
  time.advance(300_000);
  assert.deepEqual(reasons, ["manual"]);
});

test("旧终态不停止新revision的观察；初始GET快照参与状态和revision比较", async () => {
  const time = clock(), reasons: string[] = [], snapshots: number[] = [];
  let reads = 0;
  const observer = createRunObserver({ runId: "run", initialSnapshot: run(7), api: {
    events: async () => stream(""), getRun: async () => ++reads < 3 ? run(6, "completed") : run(8, "completed"), artifacts: async () => artifacts,
  }, onSnapshot: snapshot => snapshots.push(snapshot.revision), onEvent() {}, onStop: reason => reasons.push(reason), onError() {}, now: time.now, timers: time.timers });
  await observer.refresh(); assert.deepEqual(reasons, []); assert.deepEqual(snapshots, []);
  time.advance(3000); await tick(); assert.equal(reads, 2); assert.deepEqual(reasons, []);
  time.advance(3000); await tick(); assert.deepEqual(snapshots, [8]); assert.deepEqual(reasons, ["settled"]);
});

test("API抛401后停止后续读；观察总时限截断临近五分钟的悬挂请求", async () => {
  const time = clock(), reasons: string[] = []; let gets = 0;
  const options = { runId: "run", api: { events: async () => { throw new ClientError("unauthorized", 401); }, getRun: async () => { gets++; return run(1); }, artifacts: async () => artifacts }, onSnapshot() {}, onEvent() {}, onStop: (reason: string) => reasons.push(reason), onError() {}, now: time.now, timers: time.timers };
  const unauthorized = createRunObserver(options); await unauthorized.refresh(); time.advance(3000); await tick(); assert.equal(gets, 0); assert.deepEqual(reasons, ["manual"]);
  let calls = 0, aborted = false;
  const bounded = createRunObserver({ ...options, api: { ...options.api, events: async (_, __, signal) => { calls++; if (calls === 1) return stream(""); signal.addEventListener("abort", () => { aborted = true; }); return new Promise<Response>(() => {}); } } });
  await bounded.refresh(); time.advance(299000); await tick(); assert.equal(calls, 2);
  time.advance(1000); await tick(); assert.equal(aborted, true); assert.deepEqual(reasons, ["manual", "manual"]); assert.equal(gets, 1);
});
