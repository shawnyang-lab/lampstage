import assert from "node:assert/strict";
import test, { mock } from "node:test";
import { createHash, randomBytes } from "node:crypto";
import { readdirSync, statSync } from "node:fs";
import fsPromises from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { lstat, mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { createLocalAgentUploadStore } from "../../lib/agent-assets/local-store";
import { withUploadDeadline } from "../../lib/agent-assets/control";
import { AgentAssetUploadError } from "../../lib/agent-assets/errors";

const hash = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const png = (color = "#124466") => sharp({ create: { width: 3, height: 2, channels: 3, background: color } }).png().toBuffer();
async function ownedRoot(run: (root: string) => Promise<void>) {
  const parent = await realpath(os.tmpdir());
  const root = await mkdtemp(path.join(parent, "lamp-agent-assets-"));
  const identity = await lstat(root, { bigint: true });
  try { await run(root); }
  finally {
    const current = await lstat(root, { bigint: true });
    assert.equal(path.dirname(root), parent); assert.ok(path.basename(root).startsWith("lamp-agent-assets-"));
    assert.equal(await realpath(root), root); assert.equal(current.isSymbolicLink(), false);
    assert.equal(current.dev, identity.dev); assert.equal(current.ino, identity.ino);
    await rm(root, { recursive: true, force: true });
  }
}
const conflict = (error: unknown) => error instanceof AgentAssetUploadError && error.code === "content_conflict";

test("构造无IO且root必须明确绝对路径", async () => {
  assert.throws(() => createLocalAgentUploadStore({ root: "relative" }));
  await ownedRoot(async root => {
    const missing = path.join(root, "not-created"); createLocalAgentUploadStore({ root: missing });
    await assert.rejects(lstat(missing), { code: "ENOENT" });
  });
});

test("真实同bytes并发不可覆盖发布，MIME/sha核验且无临时文件", async () => ownedRoot(async root => {
  const bytes = await png(), key = `uploads/owner/${hash(bytes)}.png`;
  const store = createLocalAgentUploadStore({ root });
  const published = await Promise.allSettled(Array.from({ length: 5 }, () => withUploadDeadline(control => store.putIfAbsent(key, bytes, "image/png", control))));
  assert.ok(published.every(result => result.status === "fulfilled"), "all_uploads_settled_before_owned_root_cleanup");
  const result = await withUploadDeadline(control => store.read(key, 5 * 1024 * 1024, control));
  assert.deepEqual(result, { bytes, mime: "image/png" });
  assert.deepEqual(await readFile(path.join(root, ...key.split("/"))), bytes);
  assert.deepEqual(await readdir(path.join(root, "uploads", "owner")), [`${hash(bytes)}.png`]);
}));

test("既有污染对象不覆盖，不同bytes/key或MIME冲突", async () => ownedRoot(async root => {
  const bytes = await png(), other = await png("#992244"), key = `uploads/owner/${hash(bytes)}.png`;
  const directory = path.join(root, "uploads", "owner"); await mkdir(directory, { recursive: true });
  const target = path.join(directory, `${hash(bytes)}.png`); await writeFile(target, other);
  const store = createLocalAgentUploadStore({ root });
  await assert.rejects(withUploadDeadline(control => store.putIfAbsent(key, bytes, "image/png", control)), conflict);
  assert.deepEqual(await readFile(target), other);
  await assert.rejects(withUploadDeadline(control => store.putIfAbsent(key, other, "image/png", control)), conflict);
  await assert.rejects(withUploadDeadline(control => store.putIfAbsent(key, bytes, "image/jpeg", control)));
  assert.deepEqual(await readdir(directory), [`${hash(bytes)}.png`]);
}));

test("合法历史原图只读复用，拒绝路径与文件累计上限", async () => ownedRoot(async root => {
  const bytes = await png(), directory = path.join(root, "uploads", "owner"); await mkdir(directory, { recursive: true });
  await writeFile(path.join(directory, "legacy-asset.png"), bytes);
  const store = createLocalAgentUploadStore({ root });
  assert.deepEqual((await withUploadDeadline(control => store.read("uploads/owner/legacy-asset.png", 1024, control))).bytes, bytes);
  await assert.rejects(withUploadDeadline(control => store.read("uploads/owner/legacy-asset.png", bytes.length - 1, control)),
    (error: unknown) => error instanceof AgentAssetUploadError && error.code === "file_too_large");
  for (const key of ["../outside.png", "uploads/owner/../outside.png", "uploads/owner/a%2epng", "uploads\\owner\\a.png",
    "uploads/owner/NUL.png", "uploads/CON/a.png", "uploads/owner/nested/a.png", "generated/agent-images/a.png"]) {
    await assert.rejects(withUploadDeadline(control => store.read(key, 1024, control)));
  }
  assert.deepEqual(await readdir(directory), ["legacy-asset.png"]);
}));

test("junction与对象链接失败关闭，不读取链接外内容", async () => ownedRoot(async root => {
  const bytes = await png(), outside = path.join(root, "outside"); await mkdir(outside);
  await writeFile(path.join(outside, "legacy.png"), bytes); await mkdir(path.join(root, "uploads"));
  await symlink(outside, path.join(root, "uploads", "owner"), "junction");
  const store = createLocalAgentUploadStore({ root });
  await assert.rejects(withUploadDeadline(control => store.read("uploads/owner/legacy.png", 1024, control)));
  await assert.rejects(withUploadDeadline(control => store.putIfAbsent(`uploads/owner/${hash(bytes)}.png`, bytes, "image/png", control)));
  assert.deepEqual(await readdir(outside), ["legacy.png"]);
}));

test("中止/过期不发布且返回前所有操作结束，可实际移除独占目录", async () => ownedRoot(async root => {
  const store = createLocalAgentUploadStore({ root }), bytes = await png(), key = `uploads/owner/${hash(bytes)}.png`;
  const stopped = new AbortController(); stopped.abort();
  await assert.rejects(withUploadDeadline(control => store.putIfAbsent(key, bytes, "image/png", control), { signal: stopped.signal }),
    (error: unknown) => error instanceof AgentAssetUploadError && error.code === "request_aborted");
  await assert.rejects(store.putIfAbsent(key, bytes, "image/png", { signal: new AbortController().signal, deadline: Date.now() - 1 }),
    (error: unknown) => error instanceof AgentAssetUploadError && error.code === "upload_timeout");
  assert.deepEqual(await readdir(root), []);
}));

test("真实部分写入后中止，等待句柄close并清理自己的临时文件", async () => ownedRoot(async root => {
  const bytes = await sharp(randomBytes(256 * 256 * 3), { raw: { width: 256, height: 256, channels: 3 } }).png().toBuffer();
  const key = `uploads/owner/${hash(bytes)}.png`, directory = path.join(root, "uploads", "owner");
  const store = createLocalAgentUploadStore({ root }), stop = new AbortController();
  const nativeAborted = Object.getOwnPropertyDescriptor(AbortSignal.prototype, "aborted")!.get!;
  let observedPartialFile = false;
  // 真实文件观测触发停止，不依赖sleep或生产代码故障钩子。
  Object.defineProperty(stop.signal, "aborted", { get() {
    try {
      if (readdirSync(directory).some(name => name.endsWith(".tmp") && statSync(path.join(directory, name)).size > 0)) {
        observedPartialFile = true; stop.abort();
      }
    } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
    return nativeAborted.call(stop.signal);
  } });
  await assert.rejects(store.putIfAbsent(key, bytes, "image/png", { signal: stop.signal, deadline: Date.now() + 30_000 }),
    (error: unknown) => error instanceof AgentAssetUploadError && error.code === "request_aborted");
  assert.equal(observedPartialFile, true);
  assert.deepEqual(await readdir(directory), []);
}));

test("发布前lstat在途停止不再启动link", async () => ownedRoot(async root => {
  const bytes = await png(), key = `uploads/owner/${hash(bytes)}.png`, store = createLocalAgentUploadStore({ root });
  const stop = new AbortController(), nativeLstat = fsPromises.lstat, nativeLink = fsPromises.link;
  let stopped = false, links = 0;
  mock.method(fsPromises, "lstat", async (...args: Parameters<typeof fsPromises.lstat>) => {
    const result = await nativeLstat(...args);
    if (!stopped && String(args[0]).endsWith(".tmp")) { stopped = true; stop.abort(); }
    return result;
  });
  mock.method(fsPromises, "link", async (...args: Parameters<typeof fsPromises.link>) => { links++; return nativeLink(...args); });
  syncBuiltinESMExports();
  try {
    await assert.rejects(store.putIfAbsent(key, bytes, "image/png", { signal: stop.signal, deadline: Date.now() + 30_000 }),
      (error: unknown) => error instanceof AgentAssetUploadError && error.code === "request_aborted");
    assert.equal(stopped, true); assert.equal(links, 0);
    assert.deepEqual(await readdir(path.join(root, "uploads", "owner")), []);
  } finally { mock.restoreAll(); syncBuiltinESMExports(); }
}));

test("在途原子link完成后停止保留完整对象，重试可幂等复用", async () => ownedRoot(async root => {
  const bytes = await png(), key = `uploads/owner/${hash(bytes)}.png`, store = createLocalAgentUploadStore({ root });
  const stop = new AbortController(), nativeLink = fsPromises.link;
  mock.method(fsPromises, "link", async (...args: Parameters<typeof fsPromises.link>) => {
    await nativeLink(...args); stop.abort();
  });
  syncBuiltinESMExports();
  try {
    await assert.rejects(store.putIfAbsent(key, bytes, "image/png", { signal: stop.signal, deadline: Date.now() + 30_000 }),
      (error: unknown) => error instanceof AgentAssetUploadError && error.code === "request_aborted");
  } finally { mock.restoreAll(); syncBuiltinESMExports(); }
  assert.deepEqual(await readFile(path.join(root, ...key.split("/"))), bytes);
  assert.deepEqual(await readdir(path.join(root, "uploads", "owner")), [`${hash(bytes)}.png`]);
  await withUploadDeadline(control => store.putIfAbsent(key, bytes, "image/png", control));
}));

test("真实close已settle但报错时保留固定清理失败，不被abort覆盖", async () => ownedRoot(async root => {
  const bytes = await png(), key = "uploads/owner/legacy.png", directory = path.join(root, "uploads", "owner");
  await mkdir(directory, { recursive: true }); await writeFile(path.join(directory, "legacy.png"), bytes);
  const store = createLocalAgentUploadStore({ root }), stop = new AbortController(), nativeOpen = fsPromises.open;
  let closeFinished = false;
  mock.method(fsPromises, "open", async (...args: Parameters<typeof fsPromises.open>) => {
    const handle = await nativeOpen(...args), nativeClose = handle.close.bind(handle);
    handle.close = async () => { await nativeClose(); closeFinished = true; stop.abort(); throw new Error("private close failure"); };
    return handle;
  });
  syncBuiltinESMExports();
  try {
    await assert.rejects(store.read(key, 1024, { signal: stop.signal, deadline: Date.now() + 30_000 }),
      (error: unknown) => error instanceof AgentAssetUploadError && error.code === "upload_unavailable");
    assert.equal(closeFinished, true);
  } finally { mock.restoreAll(); syncBuiltinESMExports(); }
}));

test("put读回的close清理失败也保持503，已发布完整对象仍保留", async () => ownedRoot(async root => {
  const bytes = await png(), key = `uploads/owner/${hash(bytes)}.png`, store = createLocalAgentUploadStore({ root });
  const stop = new AbortController(), nativeOpen = fsPromises.open; let closed = false;
  mock.method(fsPromises, "open", async (...args: Parameters<typeof fsPromises.open>) => {
    const handle = await nativeOpen(...args);
    if (typeof args[1] === "number") {
      const nativeClose = handle.close.bind(handle);
      handle.close = async () => { await nativeClose(); closed = true; stop.abort(); throw new Error("private readback close failure"); };
    }
    return handle;
  });
  syncBuiltinESMExports();
  try {
    await assert.rejects(store.putIfAbsent(key, bytes, "image/png", { signal: stop.signal, deadline: Date.now() + 30_000 }),
      (error: unknown) => error instanceof AgentAssetUploadError && error.code === "upload_unavailable");
    assert.equal(closed, true);
  } finally { mock.restoreAll(); syncBuiltinESMExports(); }
  assert.deepEqual(await readFile(path.join(root, ...key.split("/"))), bytes);
  assert.deepEqual(await readdir(path.join(root, "uploads", "owner")), [`${hash(bytes)}.png`]);
}));
