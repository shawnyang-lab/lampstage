import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { mkdir, mkdtemp, realpath, rm, readFile, writeFile, readdir, stat, symlink, appendFile, rename } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import sharp from "sharp";
import { createLocalImageStore } from "../../lib/jobs/image-local-store";

const scope = path.resolve(__dirname, "../../../../.codex-tmp/commerce-agent/image");
const key = (letter = "a", ext = "png") => `generated/agent-images/image-${letter.repeat(64)}.${ext}`;
const code = (expected: string) => (error: unknown) => {
  assert.equal((error as { code?: string }).code, `image_local_store_${expected}`);
  assert.equal((error as Error).message, `image_local_store_${expected}`);
  return true;
};
async function fixture(t: TestContext) {
  await mkdir(scope, { recursive: true });
  const root = await mkdtemp(path.join(scope, "w3b-local-"));
  t.after(async () => {
    // 删除前解析并确认本测试创建的唯一根目录仍在授权范围内。
    const actual = await realpath(root), allowed = await realpath(scope);
    const relative = path.relative(allowed, actual);
    assert.equal(path.dirname(relative), ".");
    assert.match(path.basename(relative), /^w3b-local-/);
    assert.equal(actual.toLowerCase(), root.toLowerCase());
    await rm(actual, { recursive: true });
  });
  return root;
}
async function image(format: "png" | "jpeg" | "webp" = "png", red = 20) {
  return sharp({ create: { width: 8, height: 8, channels: 3, background: { r: red, g: 30, b: 40 } } }).toFormat(format).toBuffer();
}

test("实际 Windows 平台硬链接发布：相同内容并发幂等", async t => {
  assert.equal(process.platform, "win32");
  const root = await fixture(t), store = await createLocalImageStore({ root }), bytes = await image();
  await Promise.all(Array.from({ length: 8 }, () => store.putIfAbsent(key(), bytes, "image/png")));
  assert.deepEqual(await store.read(key(), 1024), bytes);
  assert.equal((await stat(path.join(root, key()))).nlink, 1);
  assert.deepEqual(await readdir(path.join(root, "generated/agent-images")), [path.basename(key())]);
});

test("不同内容并发仅一方发布，失败方固定冲突且不可覆盖", async t => {
  const root = await fixture(t), store = await createLocalImageStore({ root });
  const first = await image("png", 5), second = await image("png", 90);
  const results = await Promise.allSettled([store.putIfAbsent(key(), first, "image/png"), store.putIfAbsent(key(), second, "image/png")]);
  assert.equal(results.filter(result => result.status === "fulfilled").length, 1);
  const failed = results.find(result => result.status === "rejected") as PromiseRejectedResult;
  code("conflict")(failed.reason);
  const winner = await store.read(key(), 1024);
  assert(winner.equals(first) || winner.equals(second));
  await assert.rejects(store.putIfAbsent(key(), winner.equals(first) ? second : first, "image/png"), code("conflict"));
  assert.deepEqual(await readFile(path.join(root, key())), winner);
});

test("工厂只接受已存在绝对根目录，无生产默认目录", async t => {
  const root = await fixture(t);
  await assert.rejects(createLocalImageStore({ root: "relative" }), code("invalid_config"));
  await assert.rejects(createLocalImageStore({ root: path.join(root, "missing") }), code("unavailable"));
  await assert.rejects(createLocalImageStore({ root, timeoutMs: 0 }), code("invalid_config"));
});

test("拒绝 URL、绝对路径、编码、空段、遍历、设备名和临时对象 key", async t => {
  const root = await fixture(t), store = await createLocalImageStore({ root }), bytes = await image();
  for (const bad of ["https://a/b", "/uploads/a", "C:/uploads/a", "uploads//a", "uploads/./a", "uploads/../a",
    "uploads/%2e/a", "uploads/a\\b", "uploads/CON.png", "uploads/lpt9/a", "uploads/a./x", "uploads/COM0",
    "generated/agent-images/.image-local-dead.tmp", "generated/agent-images/x.png", "uploads", "elsewhere/a.png"]) {
    await assert.rejects(store.read(bad, 1024), code("invalid_key"));
    await assert.rejects(store.putIfAbsent(bad, bytes, "image/png"), code("invalid_key"));
  }
  await assert.rejects(store.putIfAbsent("uploads/user/image.png", bytes, "image/png"), code("invalid_key"));
});

test("三种后缀及真实 MIME 匹配；uploads 仅可读", async t => {
  const root = await fixture(t), store = await createLocalImageStore({ root });
  for (const format of ["png", "jpeg", "webp"] as const) {
    const bytes = await image(format);
    await store.putIfAbsent(key("a", format), bytes, `image/${format}`);
    assert.deepEqual(await store.read(key("a", format), 1024), bytes);
  }
  const png = await image();
  await assert.rejects(store.putIfAbsent(key(), png, "image/jpeg"), code("invalid_content"));
  await assert.rejects(store.putIfAbsent(key("b", "jpeg"), png, "image/jpeg"), code("invalid_content"));
  await mkdir(path.join(root, "uploads/u"), { recursive: true });
  await writeFile(path.join(root, "uploads/u/original"), png);
  assert.deepEqual(await store.read("uploads/u/original", 1024), png);
});

test("损坏、截断、空内容和实际超限均关闭；已损坏对象不可修复覆盖", async t => {
  const root = await fixture(t), store = await createLocalImageStore({ root }), png = await image();
  await mkdir(path.join(root, "generated/agent-images"), { recursive: true });
  for (const bytes of [Buffer.alloc(0), Buffer.from("not an image"), png.subarray(0, 40)]) {
    await assert.rejects(store.putIfAbsent(key(), bytes, "image/png"), code("invalid_content"));
    await writeFile(path.join(root, key()), bytes);
    await assert.rejects(store.read(key(), 1024), code("invalid_content"));
  }
  const damaged = await readFile(path.join(root, key()));
  await assert.rejects(store.putIfAbsent(key(), png, "image/png"), code("conflict"));
  assert.deepEqual(await readFile(path.join(root, key())), damaged);
  await writeFile(path.join(root, key()), png);
  await assert.rejects(store.read(key(), png.length - 1), code("too_large"));
  await assert.rejects(store.read(key(), 0), code("invalid_limit"));
  await assert.rejects(store.putIfAbsent(key(), Buffer.alloc(32 * 1024 * 1024 + 1), "image/png"), code("invalid_content"));
});

test("读期间增长按累计字节限额拒绝，不只依赖初始 stat", async t => {
  const root = await fixture(t), png = await image();
  await mkdir(path.join(root, "uploads/u"), { recursive: true });
  const file = path.join(root, "uploads/u/a.png");
  await writeFile(file, png);
  let appended = false;
  const store = await createLocalImageStore({ root, testHooks: { afterReadChunk: async () => {
    if (!appended) { appended = true; await appendFile(file, Buffer.alloc(100)); }
  } } });
  await assert.rejects(store.read("uploads/u/a.png", png.length + 10), code("too_large"));
});

test("Windows junction 位于根、根祖先、父目录或最终对象时均拒绝", async t => {
  const root = await fixture(t), outside = await fixture(t), png = await image();
  await mkdir(path.join(outside, "nested"));
  await symlink(outside, path.join(root, "redirect"), "junction");
  await assert.rejects(createLocalImageStore({ root: path.join(root, "redirect") }), code("unsafe_path"));
  await assert.rejects(createLocalImageStore({ root: path.join(root, "redirect/nested") }), code("unsafe_path"));
  const store = await createLocalImageStore({ root });
  await symlink(outside, path.join(root, "generated"), "junction");
  await assert.rejects(store.putIfAbsent(key(), png, "image/png"), code("unsafe_path"));
  await symlink(outside, path.join(root, "uploads"), "junction");
  await assert.rejects(store.read("uploads/x.png", 1024), code("unsafe_path"));
  const leafRoot = await fixture(t), leafStore = await createLocalImageStore({ root: leafRoot });
  await mkdir(path.join(leafRoot, "generated/agent-images"), { recursive: true });
  await symlink(outside, path.join(leafRoot, key()), "junction");
  await assert.rejects(leafStore.read(key(), 1024), code("unsafe_path"));
  await assert.rejects(leafStore.putIfAbsent(key(), png, "image/png"), code("conflict"));
  assert.deepEqual(await readdir(outside), ["nested"]);
});

test("半写失败无发布且仅清理本次临时文件", async t => {
  const root = await fixture(t);
  const png = await sharp(randomBytes(256 * 256 * 3), { raw: { width: 256, height: 256, channels: 3 } }).png().toBuffer();
  assert(png.length > 64 * 1024);
  const parent = path.join(root, "generated/agent-images");
  await mkdir(parent, { recursive: true });
  const stale = ".image-local-foreign.tmp";
  await writeFile(path.join(parent, stale), "other writer");
  const store = await createLocalImageStore({ root, testHooks: { afterTempChunk: async () => {
    const own = (await readdir(parent)).find(name => name !== stale)!;
    const partial = await stat(path.join(parent, own));
    assert.equal(partial.size, 64 * 1024);
    assert(partial.size < png.length);
    await assert.rejects(stat(path.join(root, key())), { code: "ENOENT" });
    throw new Error(`secret ${root}`);
  } } });
  await assert.rejects(store.putIfAbsent(key(), png, "image/png"), code("unavailable"));
  assert.deepEqual(await readdir(parent), [stale]);
  assert.equal(await readFile(path.join(parent, stale), "utf8"), "other writer");
});

test("清理时临时路径身份已变则保留，不删除替换对象", async t => {
  const root = await fixture(t), png = await image(), parent = path.join(root, "generated/agent-images");
  let replacement = "";
  const store = await createLocalImageStore({ root, testHooks: { beforePublish: async () => {
    replacement = (await readdir(parent))[0];
    await rename(path.join(parent, replacement), path.join(parent, "retained-original.tmp"));
    await writeFile(path.join(parent, replacement), "replacement must survive");
  } } });
  await assert.rejects(store.putIfAbsent(key(), png, "image/png"), code("unsafe_path"));
  assert.equal(await readFile(path.join(parent, replacement), "utf8"), "replacement must survive");
  assert.deepEqual(await readFile(path.join(parent, "retained-original.tmp")), png);
  await assert.rejects(stat(path.join(root, key())), { code: "ENOENT" });
});

test("发布前失败及遗留临时文件均不构成 published 对象", async t => {
  const root = await fixture(t), png = await image();
  const store = await createLocalImageStore({ root, testHooks: { beforePublish: async () => { throw new Error("injected"); } } });
  await assert.rejects(store.putIfAbsent(key(), png, "image/png"), code("unavailable"));
  await assert.rejects(store.read(key(), 1024), code("unavailable"));
  assert.deepEqual(await readdir(path.join(root, "generated/agent-images")), []);
});

test("发布前超时明确退出，回调恢复后不会继续发布", async t => {
  const root = await fixture(t), png = await image();
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  const store = await createLocalImageStore({ root, timeoutMs: 150, testHooks: { beforePublish: () => held } });
  const start = Date.now();
  await assert.rejects(store.putIfAbsent(key(), png, "image/png"), code("timeout"));
  assert(Date.now() - start < 1500);
  release();
  for (let i = 0; i < 50; i++) {
    if (!(await readdir(path.join(root, "generated/agent-images"))).length) break;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.deepEqual(await readdir(path.join(root, "generated/agent-images")), []);
});
