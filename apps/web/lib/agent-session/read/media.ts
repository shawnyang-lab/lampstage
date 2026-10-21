import { createHash } from "node:crypto";
import sharp from "sharp";
import type { ImmutableImageStore } from "../../jobs/image-storage-port";
import { AgentReadError, type ImageMime, type VerifiedMedia } from "./contracts";

export type ReadOnlyImageStore = Pick<ImmutableImageStore, "read">;
export interface ReadDeadline {
  signal: AbortSignal;
  check(): void;
  wait<T>(start: () => Promise<T>): Promise<T>;
}
export interface ReadTimers {
  now(): number;
  schedule(callback: () => void, delayMs: number): () => void;
}

const defaultTimers: ReadTimers = {
  now: () => Date.now(),
  schedule: (callback, delayMs) => {
    const handle = setTimeout(callback, delayMs);
    return () => clearTimeout(handle);
  },
};

/** 一个请求共享同一时限；底层无 signal 的操作只隔离迟到结果。 */
export async function withReadDeadline<T>(
  operation: (context: ReadDeadline) => Promise<T>,
  options: { signal?: AbortSignal; timeoutMs?: number; timers?: ReadTimers } = {},
): Promise<T> {
  const timeoutMs = options.timeoutMs ?? 10_000;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30_000)
    throw new AgentReadError("invalid_request");
  if (options.signal?.aborted) throw new AgentReadError("request_aborted");

  const timers = options.timers ?? defaultTimers;
  const expiresAt = timers.now() + timeoutMs;
  const controller = new AbortController();
  let rejectStopped!: (error: AgentReadError) => void;
  let stoppedError: AgentReadError | undefined;
  const stopped = new Promise<never>((_resolve, reject) => { rejectStopped = reject; });
  // check() 也可能在 Promise.race 安装前触发时限；先消除未处理拒绝。
  void stopped.catch(() => undefined);
  const stop = (code: "request_aborted" | "content_timeout") => {
    if (stoppedError) return;
    stoppedError = new AgentReadError(code);
    controller.abort();
    rejectStopped(stoppedError);
  };
  const check = () => {
    if (stoppedError) throw stoppedError;
    if (options.signal?.aborted) { stop("request_aborted"); throw stoppedError; }
    if (timers.now() >= expiresAt) { stop("content_timeout"); throw stoppedError; }
  };
  const onAbort = () => stop("request_aborted");
  options.signal?.addEventListener("abort", onAbort, { once: true });
  const cancel = timers.schedule(() => stop("content_timeout"), timeoutMs);
  const context: ReadDeadline = {
    signal: controller.signal,
    check,
    async wait<T>(start: () => Promise<T>): Promise<T> {
      check();
      const result = await Promise.race([Promise.resolve().then(() => { check(); return start(); }), stopped]);
      check();
      return result;
    },
  };
  try {
    check();
    const result = await Promise.race([Promise.resolve().then(() => { check(); return operation(context); }), stopped]);
    check();
    return result;
  } finally {
    cancel();
    options.signal?.removeEventListener("abort", onAbort);
  }
}

const validKey = (key: string) => /^[A-Za-z0-9_./-]+$/.test(key) && !key.startsWith("/") &&
  key.split("/").every(part => part && part !== "." && part !== "..");
const validSize = (value: number, max: number) => Number.isSafeInteger(value) && value >= 1 && value <= max;

/** Repository 已确认归属后调用；所有内容异常统一为固定错误。 */
export async function readVerifiedMedia(
  media: VerifiedMedia,
  store: ReadOnlyImageStore,
  context: ReadDeadline,
): Promise<{ bytes: Buffer; mime: ImageMime; id: string }> {
  try {
    context.check();
    const maxBytes = media.kind === "asset" ? 5 * 1024 * 1024 : media.kind === "artifact" ? 32 * 1024 * 1024 : 0;
    if (!maxBytes || typeof media.id !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(media.id) ||
      typeof media.key !== "string" || !validKey(media.key) ||
      !["image/png", "image/jpeg", "image/webp"].includes(media.mime) ||
      !/^[a-f0-9]{64}$/.test(media.sha256) || !validSize(media.sizeBytes, maxBytes) ||
      (media.kind === "asset" && (!Number.isSafeInteger(media.width) || !Number.isSafeInteger(media.height) ||
        !media.width || !media.height || media.width < 1 || media.height < 1 || media.width * media.height > 40_000_000)))
      throw new AgentReadError("content_unavailable");

    const raw = await context.wait(() => store.read(media.key, maxBytes));
    if (!Buffer.isBuffer(raw) || !validSize(raw.length, maxBytes) || raw.length !== media.sizeBytes)
      throw new AgentReadError("content_unavailable");
    // store 可能复用可变 Buffer；后续解码与最终响应必须基于同一份独立字节。
    const bytes = Buffer.from(raw);
    const decoder = sharp(bytes, { limitInputPixels: 40_000_000, animated: false });
    const metadata = await context.wait(() => decoder.metadata());
    const actualMime: ImageMime | null = metadata.format === "png" ? "image/png" :
      metadata.format === "jpeg" ? "image/jpeg" : metadata.format === "webp" ? "image/webp" : null;
    if (!actualMime || actualMime !== media.mime || !metadata.width || !metadata.height ||
      metadata.width * metadata.height > 40_000_000 || (metadata.pages ?? 1) !== 1 ||
      (media.kind === "asset" && (metadata.width !== media.width || metadata.height !== media.height)))
      throw new AgentReadError("content_unavailable");
    // metadata 不足以证明字节完整；stats 完整解码必须单独受时限约束。
    await context.wait(() => decoder.stats());
    context.check();
    if (createHash("sha256").update(bytes).digest("hex") !== media.sha256)
      throw new AgentReadError("content_unavailable");
    context.check();
    return { bytes, mime: actualMime, id: media.id };
  } catch (error) {
    if (error instanceof AgentReadError && (error.code === "request_aborted" || error.code === "content_timeout")) throw error;
    throw new AgentReadError("content_unavailable");
  }
}
