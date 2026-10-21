import type { Artifact, Page, RunSnapshot } from "./types";
import { EventPageError, readEventPage, type BrowserEvent } from "./events";

export type ObserverStopReason = "manual" | "paused" | "settled" | "stopped";
export interface ObserverApi {
  events(id: string, after: number, signal: AbortSignal): Promise<Response>;
  getRun(id: string, signal: AbortSignal): Promise<RunSnapshot>;
  artifacts(id: string, query: { limit?: number; cursor?: string | null }, signal: AbortSignal): Promise<Page<Artifact>>;
}
export interface ObserverOptions {
  runId: string;
  api: ObserverApi;
  onSnapshot(run: RunSnapshot, artifactsPage: Page<Artifact>): void;
  onEvent(event: BrowserEvent): void;
  onStop(reason: ObserverStopReason): void;
  onError(error: unknown): void;
  now?: () => number;
  timers?: { schedule(callback: () => void, ms: number): () => void };
  initialCursor?: number;
  initialSnapshot?: RunSnapshot;
  timeoutMs?: number;
}

const defaultTimers = { schedule(callback: () => void, ms: number) { const id = setTimeout(callback, ms); return () => clearTimeout(id); } };
const polling = new Set(["queued", "running", "waiting_job", "cancel_requested"]);

/** 单链读取。epoch 隔离未遵守 AbortSignal 的迟到 transport。 */
export function createRunObserver(options: ObserverOptions) {
  const now = options.now ?? Date.now;
  const timers = options.timers ?? defaultTimers;
  const timeoutMs = Math.max(1, Math.min(options.timeoutMs ?? 10_000, 10_000));
  let cursor = Number.isSafeInteger(options.initialCursor) && (options.initialCursor ?? 0) >= 0 ? options.initialCursor! : 0;
  let generation = 0;
  let visible = true;
  let stopped = false;
  let started = false;
  let startedAt = 0;
  let failures = 0;
  let highestRevision = options.initialSnapshot?.revision ?? -1;
  let latestStatus = options.initialSnapshot?.status;
  let inFlight: Promise<void> | null = null;
  let abort: AbortController | null = null;
  let cancelTimer: (() => void) | null = null;

  const active = (epoch: number) => !stopped && visible && generation === epoch;
  const clearTimer = () => { cancelTimer?.(); cancelTimer = null; };
  const invalidate = () => { generation++; clearTimer(); abort?.abort(); abort = null; inFlight = null; };
  const finish = (reason: ObserverStopReason) => {
    if (stopped) return;
    stopped = true;
    invalidate();
    options.onStop(reason);
  };
  const expired = () => now() - startedAt >= 300_000;
  const schedule = () => {
    clearTimer();
    if (stopped || !visible) return;
    if (expired()) { finish("manual"); return; }
    cancelTimer = timers.schedule(() => { cancelTimer = null; void refresh(); }, 3000);
  };
  async function bounded<T>(epoch: number, operation: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const controller = new AbortController();
    abort = controller;
    let cancelDeadline: () => void = () => {};
    let removeAbort: () => void = () => {};
    try {
      const timeout = new Promise<never>((_, reject) => {
        cancelDeadline = timers.schedule(() => {
          controller.abort();
          reject(new EventPageError("stream", cursor));
        }, Math.min(timeoutMs, Math.max(1, 300_000 - (now() - startedAt))));
      });
      const aborted = new Promise<never>((_, reject) => {
        const onAbort = () => reject(new EventPageError("aborted", cursor));
        controller.signal.addEventListener("abort", onAbort, { once: true });
        removeAbort = () => controller.signal.removeEventListener("abort", onAbort);
      });
      const result = await Promise.race([operation(controller.signal), timeout, aborted]);
      if (!active(epoch)) throw new EventPageError("aborted", cursor);
      return result;
    } finally {
      cancelDeadline();
      removeAbort();
      if (abort === controller) abort = null;
    }
  }
  async function round(epoch: number) {
    if (expired()) { finish("manual"); return; }
    try {
      let pageError: unknown = null;
      try {
        for (let page = 0; page < 3 && active(epoch); page++) {
          const before = cursor;
          await bounded(epoch, async (signal) => {
            const response = await options.api.events(options.runId, before, signal);
            if (!active(epoch)) throw new EventPageError("aborted", cursor);
            return readEventPage(response, before, { signal, onEvent(event) {
              if (!active(epoch)) return;
              cursor = event.seq;
              options.onEvent(event);
            } });
          }).then(result => { if (active(epoch)) cursor = result.cursor; });
          if (cursor - before < 100) break;
        }
      } catch (error) { pageError = error; }
      if (!active(epoch)) return;
      if (pageError) {
        if (pageError instanceof EventPageError && pageError.cursor > cursor) cursor = pageError.cursor;
        options.onError(pageError);
        if (!active(epoch)) return;
        if (hasUnauthorizedStatus(pageError) || expired()) { finish("manual"); return; }
      }
      const run = await bounded(epoch, signal => options.api.getRun(options.runId, signal));
      if (!active(epoch)) return;
      const artifacts = await bounded(epoch, signal => options.api.artifacts(options.runId, { limit: 24 }, signal));
      if (!active(epoch)) return;
      if (run.revision >= highestRevision) {
        highestRevision = run.revision;
        latestStatus = run.status;
        options.onSnapshot(run, artifacts);
      }
      failures = pageError ? failures + 1 : 0;
      if (latestStatus && !polling.has(latestStatus)) finish("settled");
      else if (failures >= 3) finish("manual");
      else schedule();
    } catch (error) {
      if (!active(epoch)) return;
      if (error instanceof EventPageError && error.cursor > cursor) cursor = error.cursor;
      options.onError(error);
      if (++failures >= 3 || expired() || hasUnauthorizedStatus(error)) finish("manual");
      else schedule();
    }
  }
  function refresh(): Promise<void> {
    if (stopped || !visible) return Promise.resolve();
    if (!started) { started = true; startedAt = now(); }
    if (inFlight) return inFlight;
    clearTimer();
    const epoch = generation;
    const task = round(epoch);
    inFlight = task;
    void task.finally(() => { if (inFlight === task) inFlight = null; });
    return task;
  }
  return {
    start() { if (!started && !stopped && visible) void refresh(); },
    refresh,
    setVisible(value: boolean) {
      if (stopped || value === visible) return;
      visible = value;
      if (!value) { invalidate(); options.onStop("paused"); }
      // 恢复可见后由宿主明确调用 refresh，不自动恢复。
    },
    stop() { finish("stopped"); },
    getCursor() { return cursor; },
  };
}

function hasUnauthorizedStatus(error: unknown): boolean {
  return !!error && typeof error === "object" && "status" in error && error.status === 401;
}
