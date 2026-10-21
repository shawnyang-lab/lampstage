import type { IncomingMessage } from "node:http";

const UPLOAD_BODY_LIMIT = 5 * 1024 * 1024 + 64 * 1024;

/** 只在 reader pull 时读取一个 Node chunk；取消不销毁仍需写错误响应的 socket。 */
export function createUploadRequestBody(incoming: IncomingMessage, signal: AbortSignal) {
  let controller: ReadableStreamDefaultController<Uint8Array>;
  let finished = false, bytes = 0, tooLarge = false;
  let pending: (() => void) | undefined;
  incoming.pause();
  const finish = (error?: Error) => {
    if (finished) return;
    finished = true;
    incoming.pause();
    incoming.off("data", data); incoming.off("end", end); incoming.off("error", failed);
    signal.removeEventListener("abort", aborted);
    if (error) controller.error(error); else controller.close();
    const release = pending; pending = undefined; release?.();
  };
  const data = (chunk: Buffer) => {
    incoming.pause();
    bytes += chunk.byteLength;
    if (bytes > UPLOAD_BODY_LIMIT) { tooLarge = true; finish(new Error("agent_http_body_too_large")); return; }
    controller.enqueue(new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength));
    const release = pending; pending = undefined; release?.();
  };
  const end = () => finish();
  const failed = () => finish(new Error("agent_http_read_failed"));
  const aborted = () => finish(new Error("agent_http_read_aborted"));
  const body = new ReadableStream<Uint8Array>({
    start(value) { controller = value; },
    pull() {
      if (finished) return;
      return new Promise<void>(resolve => { pending = resolve; incoming.resume(); });
    },
    cancel() {
      // ReadableStream 已自行转为 closed，不能再次 controller.close。
      if (finished) return;
      finished = true; incoming.pause();
      incoming.off("data", data); incoming.off("end", end); incoming.off("error", failed);
      signal.removeEventListener("abort", aborted);
      const release = pending; pending = undefined; release?.();
    },
  }, { highWaterMark: 0 });
  incoming.on("data", data); incoming.once("end", end); incoming.once("error", failed);
  signal.addEventListener("abort", aborted, { once: true });
  if (signal.aborted) aborted();
  return { body, get tooLarge() { return tooLarge; }, get bytesRead() { return bytes; }, dispose() { finish(); } };
}
