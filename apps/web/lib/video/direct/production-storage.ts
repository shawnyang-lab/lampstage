import { createHash, randomUUID } from "node:crypto";
import { constants, linkSync } from "node:fs";
import { lstat, mkdir, open, realpath, unlink } from "node:fs/promises";
import type { FileHandle } from "node:fs/promises";
import path from "node:path";
import { GetObjectCommand, PutObjectCommand, type S3Client } from "@aws-sdk/client-s3";
import type { CandidateReceipt, CandidateStorage, StoredCandidate } from "../backend-runtime/collector";
import { validatePrivateKey } from "../storage";

const MAX_BYTES = 150 * 1024 * 1024;
const KEY = /^video-candidates\/v1\/([a-f0-9]{64})\.mp4$/;
const fail = (reason: string): never => { throw new Error(`direct_candidate_storage_${reason}`); };
const code = (error: unknown) => (error as NodeJS.ErrnoException)?.code;
const equalPath = (a: string, b: string) => process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b;

/** 逻辑 key 与现有私有媒体命名空间共用一份原始 MP4。 */
export function privateCandidateKey(logicalKey: string): string {
  const match = typeof logicalKey === "string" ? KEY.exec(logicalKey) : null;
  if (!match) return fail("invalid_key");
  return validatePrivateKey(`videos/direct-candidates/${match[1]}.mp4`);
}

function checkedReceipt(key: string, object: StoredCandidate): Buffer {
  const { bytes, receipt } = object ?? {} as StoredCandidate;
  if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.length > MAX_BYTES || !receipt ||
      receipt.key !== key || !/^[a-f0-9]{64}$/.test(receipt.sha256) ||
      receipt.sha256 !== createHash("sha256").update(bytes).digest("hex") || receipt.sizeBytes !== bytes.length ||
      !/^[a-f0-9]{64}$/.test(receipt.identityDigest) || !Number.isFinite(receipt.duration) || receipt.duration <= 0 ||
      !Number.isSafeInteger(receipt.width) || receipt.width <= 0 ||
      !Number.isSafeInteger(receipt.height) || receipt.height <= 0) return fail("invalid_object");
  return Buffer.from(bytes);
}

function parsedReceipt(raw: string, key: string): CandidateReceipt {
  let receipt: CandidateReceipt;
  try { receipt = JSON.parse(raw) as CandidateReceipt; } catch { return fail("invalid_receipt"); }
  if (!receipt || receipt.key !== key || !/^[a-f0-9]{64}$/.test(receipt.sha256) ||
      !/^[a-f0-9]{64}$/.test(receipt.identityDigest) || !Number.isSafeInteger(receipt.sizeBytes) ||
      receipt.sizeBytes < 1 || receipt.sizeBytes > MAX_BYTES || !Number.isFinite(receipt.duration) || receipt.duration <= 0 ||
      !Number.isSafeInteger(receipt.width) || receipt.width <= 0 || !Number.isSafeInteger(receipt.height) || receipt.height <= 0)
    return fail("invalid_receipt");
  return receipt;
}

function sameReceipt(a: CandidateReceipt, b: CandidateReceipt): boolean {
  return a.key === b.key && a.sha256 === b.sha256 && a.sizeBytes === b.sizeBytes &&
    a.identityDigest === b.identityDigest && a.duration === b.duration && a.width === b.width && a.height === b.height &&
    JSON.stringify(a.source ?? null) === JSON.stringify(b.source ?? null) && a.pixelInterpretation === b.pixelInterpretation;
}

function errorKind(error: unknown): "missing" | "precondition" | "other" {
  const value = error as { name?: string; Code?: string; $metadata?: { httpStatusCode?: number } } | null;
  if (value?.$metadata?.httpStatusCode === 404 || value?.name === "NoSuchKey" || value?.Code === "NoSuchKey") return "missing";
  if (value?.$metadata?.httpStatusCode === 412 || value?.name === "PreconditionFailed" || value?.Code === "PreconditionFailed") return "precondition";
  return "other";
}

/** 每次调用都有独立截止时间；超时或外部中止后不再开始下一步。 */
function deadline(timeoutMs: number, outer?: AbortSignal) {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let abortListener: (() => void) | undefined;
  let stopped = false;
  const stop = () => { stopped = true; controller.abort(); };
  const stoppedPromise = new Promise<never>((_, reject) => {
    abortListener = () => { stop(); reject(new Error("direct_candidate_storage_aborted")); };
    outer?.addEventListener("abort", abortListener, { once: true });
    timer = setTimeout(() => { stop(); reject(new Error("direct_candidate_storage_timeout")); }, timeoutMs);
  });
  const check = () => { if (stopped || outer?.aborted) fail("aborted"); };
  const run = async <T>(work: () => Promise<T>, onLate?: (value: T) => void): Promise<T> => {
    check();
    const pending = work();
    // Promise.race 持续观察失败；迟到的文件句柄额外关闭。
    if (onLate) void pending.then(value => { if (stopped) onLate(value); }, () => undefined);
    const result = await Promise.race([pending, stoppedPromise]);
    check();
    return result;
  };
  const close = () => { if (timer) clearTimeout(timer); if (abortListener) outer?.removeEventListener("abort", abortListener); controller.abort(); };
  if (outer?.aborted) stop();
  return { signal: controller.signal, run, check, close };
}

async function collect(body: unknown, run: <T>(work: () => Promise<T>) => Promise<T>, check: () => void): Promise<Buffer> {
  if (!body || typeof body !== "object" || !(Symbol.asyncIterator in body)) return fail("invalid_body");
  const stream = body as AsyncIterable<Uint8Array> & { destroy?: () => void };
  const iterator = stream[Symbol.asyncIterator]();
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    for (let count = 0; count < 65536; count++) {
      check();
      if (count && count % 64 === 0) await run(() => new Promise<void>(resolve => setImmediate(resolve)));
      const step = await run(() => iterator.next());
      if (step.done) return Buffer.concat(chunks, size);
      if (!(step.value instanceof Uint8Array)) return fail("invalid_body");
      size += step.value.length;
      if (size > MAX_BYTES) return fail("too_large");
      chunks.push(Buffer.from(step.value));
    }
    return fail("invalid_body");
  } catch (error) { try { stream.destroy?.(); } catch { /* 清理失败不替代原始错误。 */ } throw error; }
}

export async function createDirectCandidateStorage(options: {
  localRoot?: string;
  s3?: { client: Pick<S3Client, "send">; bucket: string };
  signal?: AbortSignal;
  timeoutMs?: number;
}): Promise<CandidateStorage> {
  const timeoutMs = options.timeoutMs ?? 120_000;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 300_000 ||
      Boolean(options.localRoot) === Boolean(options.s3)) return fail("invalid_config");

  if (options.s3) {
    const { client, bucket } = options.s3;
    if (!client || typeof client.send !== "function" || !bucket) return fail("invalid_config");
    const read = async (key: string): Promise<StoredCandidate | null> => {
      const physical = privateCandidateKey(key);
      const d = deadline(timeoutMs, options.signal);
      let body: unknown;
      try {
        let response;
        try { response = await d.run(() => client.send(new GetObjectCommand({ Bucket: bucket, Key: physical }), { abortSignal: d.signal }),
          late => { try { (late.Body as { destroy?: () => void } | undefined)?.destroy?.(); } catch { /* 释放迟到流。 */ } }); }
        catch (error) { if (errorKind(error) === "missing") return null; throw error; }
        body = response.Body;
        if (typeof response.ContentLength === "number" && response.ContentLength > MAX_BYTES) return fail("too_large");
        const encoded = response.Metadata?.receipt;
        if (typeof encoded !== "string" || encoded.length > 2048) return fail("invalid_receipt");
        const receipt = parsedReceipt(encoded, key);
        const bytes = await collect(body, d.run, d.check);
        checkedReceipt(key, { bytes, receipt });
        return { bytes, receipt };
      } finally { try { (body as { destroy?: () => void } | undefined)?.destroy?.(); } catch { /* 释放未读流。 */ } d.close(); }
    };
    return {
      read,
      async putIfAbsent(key, object) {
        const physical = privateCandidateKey(key);
        const bytes = checkedReceipt(key, object);
        const d = deadline(timeoutMs, options.signal);
        let precondition = false;
        try {
          try {
            await d.run(() => client.send(new PutObjectCommand({ Bucket: bucket, Key: physical, Body: bytes,
              ContentLength: bytes.length, ContentType: "video/mp4", CacheControl: "private, no-store",
              IfNoneMatch: "*", Metadata: { receipt: JSON.stringify(object.receipt) } }), { abortSignal: d.signal }));
          } catch (error) { if (errorKind(error) !== "precondition") throw error; precondition = true; }
        } finally { d.close(); }
        if (!precondition) return "created";
        const existing = await read(key);
        if (!existing || !sameReceipt(existing.receipt, object.receipt) || !Buffer.from(existing.bytes).equals(bytes)) return fail("conflict");
        return "exists";
      },
    };
  }

  const root = options.localRoot!;
  if (!path.isAbsolute(root)) return fail("invalid_config");
  const resolved = path.resolve(root);
  const inside = (target: string) => {
    const relative = path.relative(resolved, target);
    if (!relative || relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) return fail("unsafe_path");
  };
  async function directories(directory: string, create: boolean, d: ReturnType<typeof deadline>) {
    const parsed = path.parse(directory);
    let current = parsed.root;
    for (const part of directory.slice(parsed.root.length).split(path.sep).filter(Boolean)) {
      current = path.join(current, part);
      d.check();
      let stat;
      try { stat = await d.run(() => lstat(current)); }
      catch (error) {
        if (code(error) !== "ENOENT" || !create || equalPath(current, resolved)) throw error;
        inside(current);
        try { await d.run(() => mkdir(current, { mode: 0o700 })); }
        catch (makeError) { if (code(makeError) !== "EEXIST") throw makeError; }
        stat = await d.run(() => lstat(current));
      }
      if (!stat.isDirectory() || stat.isSymbolicLink() || !equalPath(await d.run(() => realpath(current)), current)) return fail("unsafe_path");
    }
  }
  {
    const d = deadline(timeoutMs, options.signal);
    try { await directories(resolved, false, d); } finally { d.close(); }
  }
  const targetFor = (key: string) => {
    const target = path.resolve(resolved, ...privateCandidateKey(key).split("/"));
    inside(target);
    return target;
  };
  async function readFile(target: string, limit: number, d: ReturnType<typeof deadline>): Promise<Buffer | null> {
    await directories(path.dirname(target), false, d);
    let stat;
    try { stat = await d.run(() => lstat(target)); } catch (error) { if (code(error) === "ENOENT") return null; throw error; }
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > limit) return fail("unsafe_file");
    const handle = await d.run(() => open(target, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0)),
      late => { void late.close().catch(() => undefined); });
    try {
      const opened = await d.run(() => handle.stat());
      if (!opened.isFile() || opened.ino !== stat.ino || opened.dev !== stat.dev) return fail("unsafe_file");
      const chunks: Buffer[] = [];
      let total = 0;
      while (true) {
        d.check();
        const chunk = Buffer.allocUnsafe(Math.min(64 * 1024, limit - total + 1));
        const { bytesRead } = await d.run(() => handle.read(chunk, 0, chunk.length, total));
        if (!bytesRead) break;
        total += bytesRead;
        if (total > limit) return fail("too_large");
        chunks.push(chunk.subarray(0, bytesRead));
      }
      const after = await d.run(() => handle.stat());
      const current = await d.run(() => lstat(target));
      if (current.isSymbolicLink() || current.ino !== opened.ino || current.dev !== opened.dev ||
          after.size !== total || opened.size !== after.size || opened.mtimeMs !== after.mtimeMs) return fail("changed_file");
      await directories(path.dirname(target), false, d);
      return Buffer.concat(chunks, total);
    } finally { void handle.close().catch(() => undefined); }
  }
  const read = async (key: string): Promise<StoredCandidate | null> => {
    const target = targetFor(key);
    const d = deadline(timeoutMs, options.signal);
    try {
      let receiptBytes: Buffer | null;
      try { receiptBytes = await readFile(`${target}.receipt.json`, 2048, d); }
      catch (error) { if (code(error) === "ENOENT") receiptBytes = null; else throw error; }
      if (!receiptBytes) {
        let video: Buffer | null;
        try { video = await readFile(target, MAX_BYTES, d); }
        catch (error) { if (code(error) === "ENOENT") return null; throw error; }
        if (video) return fail("orphan_video");
        return null;
      }
      const receipt = parsedReceipt(receiptBytes.toString("utf8"), key);
      let bytes: Buffer | null;
      try { bytes = await readFile(target, MAX_BYTES, d); }
      catch (error) { if (code(error) === "ENOENT") return null; throw error; }
      if (!bytes) return null;
      checkedReceipt(key, { bytes, receipt });
      return { bytes, receipt };
    } finally { d.close(); }
  };
  async function cleanupTemp(temp: string, identity: { ino: number; dev: number } | undefined, handle?: FileHandle) {
    try { await handle?.close(); } catch { /* 句柄可能已在关闭。 */ }
    if (!identity) return;
    const cleanupDeadline = deadline(timeoutMs);
    try {
      await directories(path.dirname(temp), false, cleanupDeadline);
      const current = await cleanupDeadline.run(() => lstat(temp));
      if (current.isFile() && !current.isSymbolicLink() && current.ino === identity.ino && current.dev === identity.dev)
        await cleanupDeadline.run(() => unlink(temp));
    } catch { /* 无法安全确认时保留临时文件。 */ }
    finally { cleanupDeadline.close(); }
  }
  async function publish(target: string, bytes: Buffer, d: ReturnType<typeof deadline>): Promise<boolean> {
    const parent = path.dirname(target);
    await directories(parent, true, d);
    const temp = path.join(parent, `.candidate-${randomUUID()}.tmp`);
    let handle: FileHandle | undefined;
    let stagedIdentity: { ino: number; dev: number } | undefined;
    try {
      handle = await d.run(() => open(temp, "wx", 0o600), late => {
        void late.stat().then(identity => cleanupTemp(temp, identity, late), () => late.close()).catch(() => undefined);
      });
      stagedIdentity = await d.run(() => handle!.stat());
      for (let offset = 0; offset < bytes.length;) {
        d.check();
        const { bytesWritten } = await d.run(() => handle!.write(bytes, offset, Math.min(64 * 1024, bytes.length - offset), offset));
        if (!bytesWritten) return fail("write_failed");
        offset += bytesWritten;
      }
      await d.run(() => handle!.sync());
      await d.run(() => handle!.close()); handle = undefined;
      await directories(parent, false, d);
      d.check();
      // 发布点是同步硬链接；截止后不会留下仍在队列中的链接操作。
      try { d.check(); linkSync(temp, target); return true; }
      catch (error) { if (code(error) === "EEXIST") return false; throw error; }
    } finally {
      // 超时返回不等待文件系统清理；待未取消的单次 IO 完成后只删本次临时文件。
      void cleanupTemp(temp, stagedIdentity, handle);
    }
  }
  return {
    read,
    async putIfAbsent(key, object) {
      const target = targetFor(key);
      const bytes = checkedReceipt(key, object);
      // 发布前先识别孤儿视频，避免为已有裸视频补写元数据。
      const prior = await read(key);
      if (prior) {
        if (!sameReceipt(prior.receipt, object.receipt) || !Buffer.from(prior.bytes).equals(bytes)) return fail("conflict");
        return "exists";
      }
      const d = deadline(timeoutMs, options.signal);
      try {
        const receiptTarget = `${target}.receipt.json`;
        await publish(receiptTarget, Buffer.from(JSON.stringify(object.receipt)), d);
        const receiptBytes = await readFile(receiptTarget, 2048, d);
        if (!receiptBytes || !sameReceipt(parsedReceipt(receiptBytes.toString("utf8"), key), object.receipt)) return fail("conflict");
        const newVideo = await publish(target, bytes, d);
        const existing = await readFile(target, MAX_BYTES, d);
        if (!existing || !existing.equals(bytes)) return fail("conflict");
        return newVideo ? "created" : "exists";
      } finally { d.close(); }
    },
  };
}
