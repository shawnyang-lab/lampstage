import { test } from "node:test";
import assert from "node:assert/strict";
import { EventPageError, readEventPage } from "../../lib/agent-client/events";

const enc = new TextEncoder();
const frame = (seq: number, type = "run_status", data = { seq, type, runStatus: "running" }) =>
  `id: ${seq}\nevent: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
function response(chunks: string[], end = true): Response {
  return responseBytes(chunks.map(chunk => enc.encode(chunk)), end);
}
function responseBytes(chunks: Uint8Array[], end = true): Response {
  let i = 0;
  return new Response(new ReadableStream<Uint8Array>({ pull(controller) {
    if (i < chunks.length) controller.enqueue(chunks[i++]);
    else if (end) controller.close();
  } }), { headers: { "content-type": "text/event-stream; charset=utf-8" } });
}
async function rejectsCode(promise: Promise<unknown>, code: string, cursor: number) {
  await assert.rejects(promise, error => error instanceof EventPageError && error.code === code && error.cursor === cursor);
}

test("UTF-8、CRLF 分片、注释和 retry 不影响连续序号", async () => {
  const text = ": 心跳\r\nretry: 3000\r\n\r\n" + frame(1).replaceAll("\n", "\r\n") + frame(2, "step_status", { seq: 2, type: "step_status", runStatus: "running", stepNumber: 1, stepStatus: "unknown" } as never).replaceAll("\n", "\r\n");
  const chunks = [...enc.encode(text)].map(byte => new Uint8Array([byte]));
  const seen: number[] = [];
  assert.deepEqual(await readEventPage(responseBytes(chunks), 0, { onEvent: event => seen.push(event.seq) }), { cursor: 2, count: 2 });
  assert.deepEqual(seen, [1, 2]);
});

test("重复事件可忽略；缺号停在已接收位置", async () => {
  const seen: number[] = [];
  await rejectsCode(readEventPage(response([frame(1) + frame(1) + frame(3)]), 0, { onEvent: event => seen.push(event.seq) }), "gap", 1);
  assert.deepEqual(seen, [1]);
  assert.deepEqual(await readEventPage(response([frame(1) + frame(2)]), 1), { cursor: 2, count: 2 });
});

test("无效 id、event/type、JSON 和截断帧均保留已接收游标", async () => {
  await rejectsCode(readEventPage(response([frame(1) + "id: 02\nevent: run_status\ndata: {}\n\n"]), 0), "frame", 1);
  await rejectsCode(readEventPage(response([frame(1) + frame(2, "step_status")]), 0), "event", 1);
  await rejectsCode(readEventPage(response([frame(1) + "id: 2\nevent: run_status\ndata: {bad}\n\n"]), 0), "json", 1);
  await rejectsCode(readEventPage(response([frame(1) + "id: 2\nevent: run_status\ndata: {}"]), 0), "frame", 1);
});

test("帧、页面和事件数量均有上限", async () => {
  await rejectsCode(readEventPage(response([":" + "x".repeat(17_000) + "\n\n"]), 0), "frame_limit", 0);
  await rejectsCode(readEventPage(response(Array(20).fill(":" + "x".repeat(15_000) + "\n\n")), 0), "page_limit", 0);
  await rejectsCode(readEventPage(response([Array.from({ length: 101 }, (_, i) => frame(i + 1)).join("")]), 0), "event_limit", 100);
  assert.deepEqual(await readEventPage(response(["retry: 3000\n\n"]), 0), { cursor: 0, count: 0 });
});

test("HTTP错误只暴露状态，不暴露原始响应", async () => {
  await assert.rejects(readEventPage(new Response("private", { status: 401 }), 3), error => error instanceof EventPageError && error.code === "http" && error.cursor === 3 && error.status === 401 && !error.message.includes("private"));
});
