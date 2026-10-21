import type { PublicEvent } from "../agent/contracts";

export type BrowserEvent = PublicEvent;
export type EventErrorCode = "http" | "content_type" | "aborted" | "stream" | "page_limit" | "frame_limit" | "event_limit" | "frame" | "json" | "event" | "gap";

/** 错误只携带安全代码和已确认的连续游标，不保存原始响应。 */
export class EventPageError extends Error {
  constructor(readonly code: EventErrorCode, readonly cursor: number, readonly status?: number) {
    super(code);
    this.name = "EventPageError";
  }
}

const runStatuses = new Set(["queued", "running", "waiting_approval", "waiting_job", "waiting_review", "attention", "completed", "failed", "cancel_requested", "cancelled"]);
const stepStatuses = new Set(["planned", "submitting", "pending", "unknown", "succeeded", "failed"]);
const MAX_FRAME = 16 * 1024;
const MAX_PAGE = 256 * 1024;
const MAX_EVENTS = 100;
const encoder = new TextEncoder();

function parseEvent(frame: string, cursor: number): BrowserEvent | null {
  let id: string | undefined;
  let event: string | undefined;
  const data: string[] = [];
  for (const line of frame.split("\n")) {
    if (line === "" || line.startsWith(":")) continue;
    const colon = line.indexOf(":");
    const field = colon < 0 ? line : line.slice(0, colon);
    const raw = colon < 0 ? "" : line.slice(colon + 1);
    const value = raw.startsWith(" ") ? raw.slice(1) : raw;
    if (field === "id") {
      if (id !== undefined) throw new EventPageError("frame", cursor);
      id = value;
    } else if (field === "event") {
      if (event !== undefined) throw new EventPageError("frame", cursor);
      event = value;
    } else if (field === "data") data.push(value);
    // 服务端 retry 与注释属于心跳元数据。
  }
  if (id === undefined && event === undefined && data.length === 0) return null;
  if (!id || !/^[1-9]\d*$/.test(id) || !event || data.length === 0) throw new EventPageError("frame", cursor);
  const seq = Number(id);
  if (!Number.isSafeInteger(seq)) throw new EventPageError("event", cursor);
  let parsed: unknown;
  try { parsed = JSON.parse(data.join("\n")); } catch { throw new EventPageError("json", cursor); }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new EventPageError("event", cursor);
  const row = parsed as Record<string, unknown>;
  if (row.seq !== seq || row.type !== event || !["run_status", "step_status"].includes(event)
    || typeof row.runStatus !== "string" || !runStatuses.has(row.runStatus)) throw new EventPageError("event", cursor);
  if (event === "step_status" && (!Number.isSafeInteger(row.stepNumber) || (row.stepNumber as number) < 1
    || typeof row.stepStatus !== "string" || !stepStatuses.has(row.stepStatus))) throw new EventPageError("event", cursor);
  if (event === "run_status" && (row.stepNumber !== undefined || row.stepStatus !== undefined)) throw new EventPageError("event", cursor);
  return event === "step_status"
    ? { seq, type: "step_status", runStatus: row.runStatus as BrowserEvent["runStatus"], stepNumber: row.stepNumber as number, stepStatus: row.stepStatus as NonNullable<BrowserEvent["stepStatus"]> }
    : { seq, type: "run_status", runStatus: row.runStatus as BrowserEvent["runStatus"] };
}

export async function readEventPage(
  response: Response, after: number,
  options: { signal?: AbortSignal; onEvent?: (event: BrowserEvent) => void } = {},
): Promise<{ cursor: number; count: number }> {
  if (!Number.isSafeInteger(after) || after < 0) throw new EventPageError("event", 0);
  let cursor = after;
  if (!response.ok) throw new EventPageError("http", cursor, response.status);
  if (!/^text\/event-stream(?:\s*;|\s*$)/i.test(response.headers.get("content-type") ?? "")) throw new EventPageError("content_type", cursor);
  if (!response.body) throw new EventPageError("stream", cursor);
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0, count = 0, frame = "", pendingCR = false, frameBytes = 0, lineBytes = 0;
  let completed = false;
  let line = "";
  const fail = (code: EventErrorCode): never => { throw new EventPageError(code, cursor); };
  const finishFrame = () => {
    if (!frame) return;
    const event = parseEvent(frame, cursor);
    frame = ""; frameBytes = 0;
    if (!event) return;
    if (++count > MAX_EVENTS) fail("event_limit");
    if (event.seq <= cursor) return;
    if (event.seq !== cursor + 1) fail("gap");
    cursor = event.seq;
    options.onEvent?.(event);
  };
  const finishLine = () => {
    if (line === "") finishFrame();
    else {
      frame += line + "\n";
      frameBytes += lineBytes + 1;
      if (frameBytes > MAX_FRAME) fail("frame_limit");
    }
    line = ""; lineBytes = 0;
  };
  const consume = (part: string) => {
    for (const ch of part) {
      if (pendingCR) { pendingCR = false; if (ch === "\n") continue; }
      if (ch === "\r") { finishLine(); pendingCR = true; }
      else if (ch === "\n") finishLine();
      else { line += ch; lineBytes += encoder.encode(ch).byteLength; if (frameBytes + lineBytes > MAX_FRAME) fail("frame_limit"); }
    }
  };
  const abortRead = () => { void reader.cancel().catch(() => {}); };
  options.signal?.addEventListener("abort", abortRead, { once: true });
  try {
    while (true) {
      if (options.signal?.aborted) fail("aborted");
      const result = await reader.read().catch(() => { throw new EventPageError(options.signal?.aborted ? "aborted" : "stream", cursor); });
      if (options.signal?.aborted) fail("aborted");
      if (result.done) break;
      bytes += result.value.byteLength;
      if (bytes > MAX_PAGE) fail("page_limit");
      try { consume(decoder.decode(result.value, { stream: true })); } catch (error) {
        if (error instanceof EventPageError) throw error;
        fail("stream");
      }
    }
    try { consume(decoder.decode()); } catch (error) {
      if (error instanceof EventPageError) throw error;
      fail("stream");
    }
    if (line || frame) fail("frame");
    completed = true;
    return { cursor, count };
  } finally {
    options.signal?.removeEventListener("abort", abortRead);
    if (!completed) abortRead();
    reader.releaseLock();
  }
}
