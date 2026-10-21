import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import sharp from "sharp";
import { AgentReadError, type ImageMime, type VerifiedMedia } from "../../lib/agent-session/read/contracts";
import { readVerifiedMedia, withReadDeadline, type ReadDeadline, type ReadTimers } from "../../lib/agent-session/read/media";

class FakeTimers implements ReadTimers {
  time = 0;
  scheduled = new Set<() => void>();
  cancelled = 0;
  now() { return this.time; }
  schedule(callback: () => void, _delayMs: number) {
    this.scheduled.add(callback);
    return () => { if (this.scheduled.delete(callback)) this.cancelled += 1; };
  }
  fire() { for (const callback of [...this.scheduled]) callback(); }
}

const deferred = <T>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
};
const code = (expected: string) => (error: unknown) => error instanceof AgentReadError && error.code === expected;
const media = (bytes: Buffer, mime: ImageMime, kind: VerifiedMedia["kind"] = "asset"): VerifiedMedia => ({
  kind, id: "media_1", key: "uploads/user_1/media_1", sha256: createHash("sha256").update(bytes).digest("hex"),
  mime, sizeBytes: bytes.length, width: 3, height: 2,
});
const image = (format: "png" | "jpeg" | "webp") => sharp({ create: { width: 3, height: 2, channels: 3, background: "red" } })
  .toFormat(format).toBuffer();

test("真实 png/jpeg/webp 保留原始 bytes，素材校验尺寸", async () => {
  for (const format of ["png", "jpeg", "webp"] as const) {
    const bytes = await image(format), mime = `image/${format}` as ImageMime;
    let calls = 0;
    const result = await withReadDeadline(context => readVerifiedMedia(media(bytes, mime), {
      read: async (key, maxBytes) => { calls += 1; assert.equal(key, "uploads/user_1/media_1"); assert.equal(maxBytes, 5 * 1024 * 1024); return bytes; },
    }, context));
    assert.equal(calls, 1);
    assert.deepEqual(result.bytes, bytes);
    assert.notStrictEqual(result.bytes, bytes);
    assert.equal(result.mime, mime);
    assert.equal(result.id, "media_1");
  }
});

test("已中止和已过时限均不开始操作，成功时清理 timer", async () => {
  const controller = new AbortController(); controller.abort();
  const timers = new FakeTimers();
  let calls = 0;
  await assert.rejects(withReadDeadline(async context => { calls += 1; await context.wait(async () => 1); return 1; },
    { signal: controller.signal, timers }), code("request_aborted"));
  assert.equal(calls, 0);
  assert.equal(timers.scheduled.size, 0);

  await withReadDeadline(async context => { context.check(); return 1; }, { timers });
  assert.equal(timers.scheduled.size, 0);
  assert.equal(timers.cancelled, 1);
  await assert.rejects(withReadDeadline(async context => { timers.time = 10; context.check(); return 1; },
    { timers, timeoutMs: 10 }), code("content_timeout"));
  assert.equal(timers.scheduled.size, 0);
});

test("中止/超时隔离迟到 IO，后续步骤不运行", async () => {
  for (const cause of ["abort", "timeout"] as const) {
    const timers = new FakeTimers(), controller = new AbortController(), io = deferred<number>();
    let continued = 0;
    const pending = withReadDeadline(async context => {
      await context.wait(() => io.promise);
      continued += 1;
    }, { signal: controller.signal, timers, timeoutMs: 10 });
    if (cause === "abort") controller.abort(); else { timers.time = 10; timers.fire(); }
    await assert.rejects(pending, code(cause === "abort" ? "request_aborted" : "content_timeout"));
    io.resolve(1); await Promise.resolve(); await Promise.resolve();
    assert.equal(continued, 0);
    assert.equal(timers.scheduled.size, 0);
  }
});

test("底层 read 迟到的图片不会返回或触发重试", async () => {
  const bytes = await image("png"), timers = new FakeTimers(), io = deferred<Buffer>(), started = deferred<void>();
  let calls = 0;
  const pending = withReadDeadline(context => readVerifiedMedia(media(bytes, "image/png"), {
    read: async () => { calls += 1; started.resolve(); return io.promise; },
  }, context), { timers, timeoutMs: 10 });
  await started.promise;
  timers.time = 10; timers.fire();
  await assert.rejects(pending, code("content_timeout"));
  io.resolve(bytes); await Promise.resolve();
  assert.equal(calls, 1);
});

test("损坏、伪 MIME、截断、SHA/大小/尺寸不符统一 content_unavailable", async () => {
  const bytes = await image("png"), valid = media(bytes, "image/png");
  const bad: Array<{ expected: VerifiedMedia; actual: Buffer }> = [
    { expected: valid, actual: Buffer.from("<svg></svg>") },
    { expected: valid, actual: Buffer.from("<html>bad</html>") },
    { expected: valid, actual: bytes.subarray(0, 12) },
    { expected: { ...valid, mime: "image/jpeg" }, actual: bytes },
    { expected: { ...valid, sha256: "0".repeat(64) }, actual: bytes },
    { expected: { ...valid, sizeBytes: bytes.length + 1 }, actual: bytes },
    { expected: { ...valid, width: 4 }, actual: bytes },
    { expected: { ...valid, height: 3 }, actual: bytes },
    { expected: valid, actual: Buffer.alloc(5 * 1024 * 1024 + 1) },
    { expected: { ...valid, sizeBytes: 5 * 1024 * 1024 + 1 }, actual: bytes },
    { expected: { ...valid, kind: "artifact", sizeBytes: 32 * 1024 * 1024 + 1 }, actual: bytes },
  ];
  for (const item of bad) await assert.rejects(withReadDeadline(context => readVerifiedMedia(item.expected, {
    read: async () => item.actual,
  }, context)), code("content_unavailable"));
  await assert.rejects(withReadDeadline(context => readVerifiedMedia(valid, {
    read: async () => { throw new Error("private-storage-error"); },
  }, context)), code("content_unavailable"));
});

test("作品采用 32 MiB 上限，不要求素材宽高", async () => {
  const bytes = await image("webp");
  const result = await withReadDeadline(context => readVerifiedMedia({ ...media(bytes, "image/webp", "artifact"), width: undefined, height: undefined }, {
    read: async (_key, maxBytes) => { assert.equal(maxBytes, 32 * 1024 * 1024); return bytes; },
  }, context));
  assert.deepEqual(result.bytes, bytes);
  assert.notStrictEqual(result.bytes, bytes);
});

test("metadata 迟到后，中止与超时均不启动 stats", async () => {
  const bytes = await image("png"), realMetadata = await sharp(bytes).metadata();
  const originalMetadata = sharp.prototype.metadata, originalStats = sharp.prototype.stats;
  try {
    for (const cause of ["abort", "timeout"] as const) {
      const started = deferred<void>(), metadata = deferred<typeof realMetadata>();
      const timers = new FakeTimers(), controller = new AbortController();
      let statsCalls = 0;
      sharp.prototype.metadata = function () { started.resolve(); return metadata.promise; };
      sharp.prototype.stats = function () { statsCalls += 1; return originalStats.call(this); };
      const pending = withReadDeadline(context => readVerifiedMedia(media(bytes, "image/png", "artifact"), {
        read: async () => bytes,
      }, context), { signal: controller.signal, timers, timeoutMs: 10 });
      await started.promise;
      if (cause === "abort") controller.abort(); else { timers.time = 10; timers.fire(); }
      await assert.rejects(pending, code(cause === "abort" ? "request_aborted" : "content_timeout"));
      metadata.resolve(realMetadata);
      await new Promise<void>(resolve => setImmediate(resolve));
      assert.equal(statsCalls, 0, `${cause} 后不得启动新解码`);
    }
  } finally {
    sharp.prototype.metadata = originalMetadata;
    sharp.prototype.stats = originalStats;
  }
});

test("校验完成后 store 改写原 Buffer 不会改变返回的作品字节", async () => {
  const expected = await image("png"), raw = Buffer.from(expected);
  let waits = 0;
  const context: ReadDeadline = {
    signal: new AbortController().signal,
    check: () => undefined,
    async wait<T>(start: () => Promise<T>): Promise<T> {
      waits += 1;
      const result = await start();
      if (waits === 3) raw.fill(0);
      return result;
    },
  };
  const result = await readVerifiedMedia({ ...media(expected, "image/png", "artifact"), width: undefined, height: undefined }, {
    read: async () => raw,
  }, context);
  assert.equal(waits, 3);
  assert.deepEqual(result.bytes, expected);
});
