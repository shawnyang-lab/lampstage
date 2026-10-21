import { constants, type BigIntStats } from "node:fs";
import { link, lstat, mkdir, open, realpath, unlink, type FileHandle } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { MAX_UPLOAD_BYTES, type AgentUploadStore, type ImageMime, type UploadControl } from "./contracts";
import { assertUploadActive } from "./control";
import { AgentAssetUploadError, safeUploadError } from "./errors";
import { inspectAgentUploadImage } from "./image";
import { parseUploadKey } from "./paths";

const sameIdentity = (left: BigIntStats, right: BigIntStats) =>
  left.dev === right.dev && left.ino === right.ino && left.birthtimeNs === right.birthtimeNs;
const code = (error: unknown) => (error as NodeJS.ErrnoException)?.code;
const conflict = () => new AgentAssetUploadError("content_conflict");
interface DirectoryGuard { directory: string; verify(): Promise<void> }

/**
 * root由部署方独占且预先创建。Node路径API不能隔离有root写权限者并发目录替换；
 * 所有检查仍验证realpath/非链接/BigInt身份，最终发布使用hard-link的不可覆盖语义。
 */
export function createLocalAgentUploadStore({ root }: { root: string }): AgentUploadStore {
  if (typeof root !== "string" || !path.isAbsolute(root) || path.resolve(root) === path.parse(root).root)
    throw new AgentAssetUploadError("upload_unavailable");
  root = path.resolve(root);
  let rootIdentity: BigIntStats | undefined;

  async function directoryIdentity(directory: string): Promise<BigIntStats> {
    const stat = await lstat(directory, { bigint: true });
    if (!stat.isDirectory() || stat.isSymbolicLink() || await realpath(directory) !== directory) throw conflict();
    return stat;
  }
  async function verifyRoot() {
    const current = await directoryIdentity(root);
    if (rootIdentity && !sameIdentity(rootIdentity, current)) throw conflict();
    rootIdentity ??= current;
  }
  async function ownedDirectory(owner: string, create: boolean, control: UploadControl): Promise<DirectoryGuard> {
    assertUploadActive(control); await verifyRoot(); assertUploadActive(control);
    const identities: Array<{ directory: string; stat: BigIntStats }> = [];
    for (const directory of [path.join(root, "uploads"), path.join(root, "uploads", owner)]) {
      if (create) {
        assertUploadActive(control);
        try { await mkdir(directory); } catch (error) { if (code(error) !== "EEXIST") throw error; }
        assertUploadActive(control);
      }
      identities.push({ directory, stat: await directoryIdentity(directory) });
      assertUploadActive(control);
    }
    const verify = async () => {
      await verifyRoot();
      for (const expected of identities) if (!sameIdentity(expected.stat, await directoryIdentity(expected.directory))) throw conflict();
    };
    await verify(); assertUploadActive(control);
    return { directory: identities[1].directory, verify };
  }

  async function readBytes(target: string, limit: number, guard: DirectoryGuard, control: UploadControl): Promise<Buffer> {
    let handle: FileHandle | undefined;
    try {
      assertUploadActive(control); await guard.verify(); assertUploadActive(control);
      const before = await lstat(target, { bigint: true });
      if (!before.isFile() || before.isSymbolicLink()) throw conflict();
      if (before.size > BigInt(limit)) throw new AgentAssetUploadError("file_too_large");
      assertUploadActive(control);
      handle = await open(target, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
      assertUploadActive(control);
      const opened = await handle.stat({ bigint: true });
      if (!opened.isFile() || !sameIdentity(before, opened)) throw conflict();
      const chunks: Buffer[] = []; let total = 0;
      for (;;) {
        assertUploadActive(control);
        const chunk = Buffer.allocUnsafe(Math.min(64 * 1024, limit - total + 1));
        const { bytesRead } = await handle.read(chunk, 0, chunk.length, null);
        assertUploadActive(control);
        if (!bytesRead) break;
        total += bytesRead;
        if (total > limit) throw new AgentAssetUploadError("file_too_large");
        chunks.push(chunk.subarray(0, bytesRead));
      }
      const after = await handle.stat({ bigint: true }); assertUploadActive(control);
      const current = await lstat(target, { bigint: true }); assertUploadActive(control);
      if (!current.isFile() || current.isSymbolicLink() || !sameIdentity(before, after) || !sameIdentity(after, current) ||
          before.size !== BigInt(total) || after.size !== BigInt(total) || current.size !== after.size ||
          before.mtimeNs !== after.mtimeNs || after.mtimeNs !== current.mtimeNs) throw conflict();
      await guard.verify(); assertUploadActive(control);
      return Buffer.concat(chunks, total);
    } finally {
      if (handle) { try { await handle.close(); } catch { throw new AgentAssetUploadError("upload_unavailable"); } }
    }
  }

  async function read(key: string, maxBytes: number, control: UploadControl) {
    assertUploadActive(control);
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > MAX_UPLOAD_BYTES) throw new AgentAssetUploadError("upload_unavailable");
    try {
      const parsed = parseUploadKey(key), guard = await ownedDirectory(parsed.owner, false, control);
      const bytes = await readBytes(path.join(guard.directory, parsed.name), maxBytes, guard, control);
      let actual;
      try { actual = await inspectAgentUploadImage(bytes, parsed.mime, control); }
      catch { assertUploadActive(control); throw conflict(); }
      assertUploadActive(control);
      return { bytes, mime: actual.mime };
    } catch (error) {
      if (error instanceof AgentAssetUploadError && error.code === "upload_unavailable") throw error;
      assertUploadActive(control);
      if (code(error) === "ENOENT") throw conflict();
      throw safeUploadError(error);
    }
  }

  async function putIfAbsent(key: string, input: Buffer, mime: ImageMime, control: UploadControl): Promise<void> {
    assertUploadActive(control);
    const parsed = parseUploadKey(key, true);
    if (!Buffer.isBuffer(input) || input.length < 1 || input.length > MAX_UPLOAD_BYTES) throw new AgentAssetUploadError("file_too_large");
    const bytes = Buffer.from(input);
    const inspected = await inspectAgentUploadImage(bytes, mime, control);
    if (parsed.mime !== mime || parsed.name !== `${inspected.sha256}.${inspected.ext}`) throw conflict();
    const guard = await ownedDirectory(parsed.owner, true, control), target = path.join(guard.directory, parsed.name);
    let temporary: string | undefined, identity: BigIntStats | undefined, handle: FileHandle | undefined;
    try {
      await guard.verify(); assertUploadActive(control);
      const temporaryPath = path.join(guard.directory, `.upload-${randomUUID()}.tmp`);
      handle = await open(temporaryPath, "wx", 0o600); temporary = temporaryPath;
      identity = await handle.stat({ bigint: true });
      let written = 0;
      while (written < bytes.length) {
        assertUploadActive(control);
        const result = await handle.write(bytes, written, Math.min(64 * 1024, bytes.length - written), written);
        if (result.bytesWritten < 1) throw new AgentAssetUploadError("upload_unavailable");
        written += result.bytesWritten; assertUploadActive(control);
      }
      await handle.sync(); assertUploadActive(control);
      await handle.close(); handle = undefined;
      await guard.verify(); assertUploadActive(control);
      const ready = await lstat(temporaryPath, { bigint: true });
      if (!ready.isFile() || ready.isSymbolicLink() || !sameIdentity(identity, ready) || ready.size !== BigInt(bytes.length)) throw conflict();
      assertUploadActive(control);
      try {
        await link(temporaryPath, target);
        assertUploadActive(control);
        const published = await lstat(target, { bigint: true });
        if (!published.isFile() || published.isSymbolicLink() || !sameIdentity(identity, published)) throw conflict();
      } catch (error) { if (code(error) !== "EEXIST") throw error; }
      // 停止发生在原子发布之后允许保留完整未绑定对象；不删除canonical文件。
      assertUploadActive(control);
      const published = await read(key, MAX_UPLOAD_BYTES, control);
      if (published.mime !== mime || !published.bytes.equals(bytes)) throw conflict();
      await guard.verify(); assertUploadActive(control);
    } catch (error) {
      if (error instanceof AgentAssetUploadError && error.code === "upload_unavailable") throw error;
      assertUploadActive(control); throw safeUploadError(error);
    } finally {
      let cleanupFailed = false;
      if (handle) { try { await handle.close(); } catch { cleanupFailed = true; } }
      if (temporary && identity) {
        try {
          await guard.verify();
          const current = await lstat(temporary, { bigint: true });
          if (!current.isFile() || current.isSymbolicLink() || !sameIdentity(identity, current)) throw conflict();
          await unlink(temporary);
        } catch (error) { if (code(error) !== "ENOENT") cleanupFailed = true; }
      }
      if (temporary && !identity) cleanupFailed = true;
      if (cleanupFailed) throw new AgentAssetUploadError("upload_unavailable");
    }
  }
  return { read, putIfAbsent };
}
