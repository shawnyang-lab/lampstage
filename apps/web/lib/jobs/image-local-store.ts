import { constants, type BigIntStats } from "node:fs";
import { lstat, realpath, mkdir, open, link, unlink } from "node:fs/promises";
import type { FileHandle } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import sharp from "sharp";
import { ImageJobError } from "./image-contracts";
import type { ImmutableImageStore } from "./image-storage-port";

const MAX_BYTES = 32 * 1024 * 1024;
const GENERATED = /^generated\/agent-images\/image-[a-f0-9]{64}\.(png|jpeg|webp)$/;
const DEVICE = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i;
const fail = (code: string): never => { throw new ImageJobError(`image_local_store_${code}`); };
const isCode = (error: unknown, code: string) => (error as NodeJS.ErrnoException)?.code === code;
const normalized = (value: string) => process.platform === "win32" ? value.toLowerCase() : value;
const samePath = (left: string, right: string) => normalized(left) === normalized(right);
// Windows 文件 ID 可能超过安全整数范围；身份比较必须保留原始 64 位精度。
const sameFile = (left: BigIntStats, right: BigIntStats) =>
  left.ino === right.ino && left.dev === right.dev;

export interface LocalImageStoreOptions {
  root: string;
  timeoutMs?: number;
  /** 仅供本地故障测试；生产调用省略，回调不接收路径或文件句柄。 */
  testHooks?: {
    afterTempChunk?: () => Promise<void>;
    beforePublish?: () => Promise<void>;
    afterReadChunk?: () => Promise<void>;
  };
}

/** root 必须由部署方独占控制；Node 路径 API 无法抵御有目录写权限者的并发目录置换。 */
export async function createLocalImageStore(options: LocalImageStoreOptions): Promise<ImmutableImageStore> {
  const timeoutMs = options.timeoutMs ?? 15_000;
  if (typeof options.root !== "string" || !path.isAbsolute(options.root) ||
      !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120_000) fail("invalid_config");
  const root = path.resolve(options.root);
  const safePath = (target: string) => {
    const relative = path.relative(root, target);
    if (path.isAbsolute(relative) || relative === ".." || relative.startsWith(`..${path.sep}`)) fail("invalid_key");
  };
  function keyPath(key: string, writing = false): string {
    if (typeof key !== "string" || !/^[A-Za-z0-9_./-]+$/.test(key) ||
        key.split("/").some(part => !part || part === "." || part === ".." || part.endsWith(".") || DEVICE.test(part)) ||
        !(key.startsWith("uploads/") || GENERATED.test(key)) || (writing && !GENERATED.test(key))) fail("invalid_key");
    const target = path.resolve(root, ...key.split("/"));
    safePath(target);
    return target;
  }
  async function bounded<T>(action: (check: () => void) => Promise<T>): Promise<T> {
    let expired = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = Date.now() + timeoutMs;
    const check = () => { if (expired || Date.now() >= deadline) fail("timeout"); };
    try {
      return await Promise.race([
        action(check),
        new Promise<never>((_, reject) => { timer = setTimeout(() => {
          expired = true;
          reject(new ImageJobError("image_local_store_timeout"));
        }, timeoutMs); }),
      ]);
    } catch (error) {
      if (error instanceof ImageJobError && error.code.startsWith("image_local_store_")) throw error;
      return fail("unavailable");
    } finally { if (timer) clearTimeout(timer); }
  }
  // 从卷根逐级检查，覆盖 root 本身及其祖先中的符号链接、junction 和可解析的 reparse 重定向。
  async function directories(directory: string, create: boolean, check: () => void): Promise<void> {
    const parsed = path.parse(directory);
    let current = parsed.root;
    const parts = directory.slice(parsed.root.length).split(path.sep).filter(Boolean);
    for (let i = -1; i < parts.length; i++) {
      check();
      if (i >= 0) current = path.join(current, parts[i]);
      let info;
      try { info = await lstat(current, { bigint: true }); }
      catch (error) {
        if (!create || !isCode(error, "ENOENT") || samePath(current, root)) throw error;
        safePath(current);
        check();
        try { await mkdir(current, { mode: 0o700 }); } catch (mkdirError) { if (!isCode(mkdirError, "EEXIST")) throw mkdirError; }
        info = await lstat(current, { bigint: true });
      }
      if (!info.isDirectory() || info.isSymbolicLink() || !samePath(await realpath(current), current)) fail("unsafe_path");
      if (samePath(current, root) && rootIdentity && !sameFile(info, rootIdentity)) fail("unsafe_path");
      check();
    }
  }
  let rootIdentity: BigIntStats | undefined;
  await bounded(async check => {
    await directories(root, false, check);
    rootIdentity = await lstat(root, { bigint: true });
    check();
  });
  async function validateImage(bytes: Buffer, claimedMime: string | undefined, check: () => void): Promise<void> {
    check();
    if (!bytes.length || bytes.length > MAX_BYTES) fail("invalid_content");
    try {
      const image = sharp(bytes, { failOn: "warning", limitInputPixels: 40_000_000, animated: false });
      const meta = await image.metadata();
      check();
      const mime = meta.format === "png" ? "image/png" : meta.format === "jpeg" ? "image/jpeg" : meta.format === "webp" ? "image/webp" : "";
      if (!mime || (claimedMime && claimedMime !== mime) || (meta.pages ?? 1) !== 1) fail("invalid_content");
      await image.stats();
      check();
    } catch (error) {
      if (error instanceof ImageJobError) throw error;
      fail("invalid_content");
    }
  }
  async function readObject(key: string, maxBytes: number, check: () => void): Promise<Buffer> {
    const target = keyPath(key);
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > MAX_BYTES) fail("invalid_limit");
    await directories(path.dirname(target), false, check);
    const before = await lstat(target, { bigint: true });
    if (!before.isFile() || before.isSymbolicLink()) fail("unsafe_path");
    check();
    const handle = await open(target, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    try {
      const opened = await handle.stat({ bigint: true });
      if (!opened.isFile() || !sameFile(before, opened)) fail("unsafe_path");
      const chunks: Buffer[] = [];
      let total = 0;
      // 不把 stat.size 当读取上限；增长文件也必须按实际累计长度拒绝。
      for (;;) {
        check();
        const chunk = Buffer.allocUnsafe(Math.min(64 * 1024, maxBytes - total + 1));
        const result = await handle.read(chunk, 0, chunk.length, total);
        check();
        if (!result.bytesRead) break;
        total += result.bytesRead;
        if (total > maxBytes) fail("too_large");
        chunks.push(chunk.subarray(0, result.bytesRead));
        await options.testHooks?.afterReadChunk?.();
      }
      const after = await handle.stat({ bigint: true });
      const current = await lstat(target, { bigint: true });
      if (!sameFile(opened, current) || current.isSymbolicLink() || after.size !== BigInt(total) ||
          opened.size !== after.size || opened.mtimeNs !== after.mtimeNs) fail("content_changed");
      await directories(path.dirname(target), false, check);
      const bytes = Buffer.concat(chunks, total);
      const match = GENERATED.exec(key);
      await validateImage(bytes, match ? `image/${match[1]}` : undefined, check);
      return bytes;
    } finally { await handle.close(); }
  }
  return {
    read: (key, maxBytes) => bounded(check => readObject(key, maxBytes, check)),
    putIfAbsent: (key, input, mime) => bounded(async check => {
      const target = keyPath(key, true);
      const suffix = GENERATED.exec(key)![1];
      if (mime !== `image/${suffix}` || !Buffer.isBuffer(input) || !input.length || input.length > MAX_BYTES) fail("invalid_content");
      const bytes = Buffer.from(input);
      await validateImage(bytes, mime, check);
      const parent = path.dirname(target);
      await directories(parent, true, check);
      const temporary = path.join(parent, `.image-local-${randomUUID()}.tmp`);
      let handle: FileHandle | undefined;
      let identity: BigIntStats | undefined;
      try {
        check();
        handle = await open(temporary, "wx", 0o600);
        identity = await handle.stat({ bigint: true });
        for (let offset = 0; offset < bytes.length;) {
          check();
          const result = await handle.write(bytes, offset, Math.min(64 * 1024, bytes.length - offset), offset);
          if (!result.bytesWritten) fail("unavailable");
          offset += result.bytesWritten;
          await options.testHooks?.afterTempChunk?.();
        }
        check();
        await handle.sync();
        await handle.close();
        handle = undefined;
        await options.testHooks?.beforePublish?.();
        await directories(parent, false, check);
        const staged = await lstat(temporary, { bigint: true });
        if (!staged.isFile() || staged.isSymbolicLink() || !sameFile(staged, identity)) fail("unsafe_path");
        check();
        // 同文件系统硬链接是唯一发布点；EEXIST 只能比对，绝不覆盖或截断既有对象。
        try { await link(temporary, target); } catch (error) { if (!isCode(error, "EEXIST")) throw error; }
        check();
        let stored: Buffer;
        try { stored = await readObject(key, MAX_BYTES, check); }
        catch (error) {
          if (error instanceof ImageJobError && error.code === "image_local_store_timeout") throw error;
          fail("conflict");
        }
        if (!stored!.equals(bytes)) fail("conflict");
      } finally {
        if (handle) await handle.close().catch(() => undefined);
        // 只删除本次创建且身份未变的单个临时文件；不递归清理，也不碰最终对象。
        if (identity) {
          try {
            await directories(parent, false, () => undefined);
            const current = await lstat(temporary, { bigint: true });
            if (current.isFile() && !current.isSymbolicLink() && sameFile(current, identity)) await unlink(temporary);
          } catch { /* 无法安全确认时保留临时文件，不扩大清理范围。 */ }
        }
      }
    }),
  };
}
