import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { test } from "node:test";
import { GetObjectCommand, PutObjectCommand, type S3Client } from "@aws-sdk/client-s3";
import { ImageJobError } from "../../lib/jobs/image-contracts";
import { createS3ImageStore } from "../../lib/jobs/image-s3-store";

const key = `generated/agent-images/image-${"a".repeat(64)}.png`;
const bytes = Buffer.from("known image bytes");
const match = (code: string) => (error: unknown) => error instanceof ImageJobError && error.code === code;
const absent = () => Object.assign(new Error("private provider message"), { name: "NoSuchKey", $metadata: { httpStatusCode: 404 } });
const precondition = () => Object.assign(new Error("private provider message"), { name: "PreconditionFailed", $metadata: { httpStatusCode: 412 } });
const response = (value = bytes, mime = "image/png") => ({ Body: Readable.from([value]), ContentType: mime });
function fake(handler: (command: GetObjectCommand | PutObjectCommand) => Promise<unknown>) {
  const calls: Array<GetObjectCommand | PutObjectCommand> = [];
  const client = { send: async (command: GetObjectCommand | PutObjectCommand) => {
    calls.push(command);
    return handler(command);
  } } as unknown as Pick<S3Client, "send">;
  return { client, calls };
}

test("条件写入成功后完整读回，命令参数固定", async () => {
  const transport = fake(async command => command instanceof GetObjectCommand ? response() : {});
  await createS3ImageStore({ client: transport.client, bucket: "b" }).putIfAbsent(key, bytes, "image/png");
  assert.equal(transport.calls.length, 2);
  const put = transport.calls[0];
  assert.ok(put instanceof PutObjectCommand);
  assert.deepEqual(put.input, { Bucket: "b", Key: key, Body: bytes, ContentType: "image/png", IfNoneMatch: "*" });
  const get = transport.calls[1];
  assert.ok(get instanceof GetObjectCommand);
  assert.deepEqual(get.input, { Bucket: "b", Key: key });
});

test("412 和 PUT 回包丢失均只读回核验", async () => {
  for (const putError of [precondition(), new Error("private transport response")]) {
    const transport = fake(async command => {
      if (command instanceof PutObjectCommand) throw putError;
      return response();
    });
    await createS3ImageStore({ client: transport.client, bucket: "b" }).putIfAbsent(key, bytes, "image/png");
    assert.equal(transport.calls.filter(call => call instanceof PutObjectCommand).length, 1);
  }
});

test("缺失、内容不符、MIME 不符、超限均不出具成功", async () => {
  const cases: Array<[() => Promise<unknown>, string]> = [
    [async () => { throw absent(); }, "image_storage_unconfirmed"],
    [async () => response(Buffer.from("other image bytes")), "image_storage_conflict"],
    [async () => response(bytes, "image/jpeg"), "image_storage_conflict"],
    [async () => response(Buffer.concat([bytes, Buffer.from("!")])), "image_storage_conflict"],
  ];
  for (const [get, code] of cases) {
    const transport = fake(async command => command instanceof GetObjectCommand ? get() : {});
    await assert.rejects(createS3ImageStore({ client: transport.client, bucket: "b" }).putIfAbsent(key, bytes, "image/png"), match(code));
    assert.equal(transport.calls.filter(call => call instanceof PutObjectCommand).length, 1);
  }
});

test("未知回包后读回缺失仍不发第二次 PUT，错误文本不外泄", async () => {
  const transport = fake(async command => { if (command instanceof PutObjectCommand) throw Error("secret details"); throw absent(); });
  await assert.rejects(createS3ImageStore({ client: transport.client, bucket: "b" }).putIfAbsent(key, bytes, "image/png"), error => {
    assert.ok(match("image_storage_unconfirmed")(error));
    assert.equal((error as Error).message.includes("secret"), false);
    return true;
  });
  assert.equal(transport.calls.length, 2);
});

test("传输与流永不结束时有界退出，晚到结果不触发 GET 或 PUT", async () => {
  let finish: ((value: unknown) => void) | undefined;
  const hangingPut = fake(async () => new Promise(resolve => { finish = resolve; }));
  const store = createS3ImageStore({ client: hangingPut.client, bucket: "b", timeoutMs: 20 });
  await assert.rejects(store.putIfAbsent(key, bytes, "image/png"), match("image_storage_timeout"));
  finish?.({});
  await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(hangingPut.calls.length, 1);

  const hangingStream = fake(async () => ({ Body: { [Symbol.asyncIterator]: () => ({ next: () => new Promise(() => {}) }) }, ContentType: "image/png" }));
  await assert.rejects(createS3ImageStore({ client: hangingStream.client, bucket: "b", timeoutMs: 20 }).read(key, 100), match("image_storage_timeout"));
  assert.equal(hangingStream.calls.length, 1);
});

test("PUT 后 GET 的流超时与中止均拒绝成功，且只发一次 PUT", async () => {
  for (const abort of [false, true]) {
    const controller = new AbortController();
    const transport = fake(async command => command instanceof PutObjectCommand ? {} : {
      Body: { [Symbol.asyncIterator]: () => ({ next: () => new Promise(() => {}) }) },
      ContentType: "image/png",
    });
    const store = createS3ImageStore({ client: transport.client, bucket: "b", timeoutMs: 25, signal: controller.signal });
    const pending = store.putIfAbsent(key, bytes, "image/png");
    if (abort) setTimeout(() => controller.abort(), 5);
    await assert.rejects(pending, match(abort ? "image_storage_aborted" : "image_storage_timeout"));
    assert.equal(transport.calls.filter(call => call instanceof PutObjectCommand).length, 1);
  }
});

test("外部 abort 在读写期间退出；路径与 MIME 在发送前拒绝", async () => {
  const controller = new AbortController();
  const transport = fake(async () => new Promise(() => {}));
  const store = createS3ImageStore({ client: transport.client, bucket: "b", signal: controller.signal, timeoutMs: 200 });
  const pending = store.read(key, 100);
  controller.abort();
  await assert.rejects(pending, match("image_storage_aborted"));
  await assert.rejects(store.putIfAbsent(key, bytes, "image/png"), match("image_storage_aborted"));
  assert.equal(transport.calls.length, 1);

  const other = createS3ImageStore({ client: transport.client, bucket: "b" });
  await assert.rejects(other.read("https://example.com/a", 100), match("unsafe_image_storage_key"));
  await assert.rejects(other.read("uploads/user/../x", 100), match("unsafe_image_storage_key"));
  await assert.rejects(other.putIfAbsent("uploads/user/a.png", bytes, "image/png"), match("unsafe_image_storage_key"));
  await assert.rejects(other.putIfAbsent(key, bytes, "image/jpeg"), match("bad_image_artifact"));
  assert.equal(transport.calls.length, 1);
});

test("同步 AbortError 不能抢走超时语义或启动读回", async () => {
  for (const abort of [false, true]) {
    const calls: unknown[] = [], controller = new AbortController();
    const client = { send: (command: unknown, options: { abortSignal: AbortSignal }) => {
      calls.push(command);
      if (command instanceof GetObjectCommand) return Promise.resolve(response());
      return new Promise((_, reject) => options.abortSignal.addEventListener("abort", () => reject(Object.assign(new Error("private"), { name: "AbortError" }))));
    } } as unknown as Pick<S3Client, "send">;
    const pending = createS3ImageStore({ client, bucket: "b", timeoutMs: 25, signal: controller.signal }).putIfAbsent(key, bytes, "image/png");
    if (abort) setTimeout(() => controller.abort(), 5);
    await assert.rejects(pending, match(abort ? "image_storage_aborted" : "image_storage_timeout"));
    assert.equal(calls.length, 1);
  }
});

test("无限立即空 chunk 有截止时间与迭代边界，不阻塞中止", async () => {
  for (const abort of [false, true]) {
    const controller = new AbortController(); let destroyed = false;
    const transport = fake(async () => ({ Body: { destroy: () => { destroyed = true; },
      [Symbol.asyncIterator]: () => ({ next: () => Promise.resolve({ done: false, value: new Uint8Array(0) }) }) }, ContentType: "image/png" }));
    const pending = createS3ImageStore({ client: transport.client, bucket: "b", timeoutMs: 10, signal: controller.signal }).read(key, 100);
    if (abort) setTimeout(() => controller.abort(), 1);
    await assert.rejects(pending, error => error instanceof ImageJobError &&
      ["image_storage_timeout", "image_storage_aborted", "image_storage_read_failed"].includes(error.code));
    assert.equal(destroyed, true);
    assert.equal(transport.calls.length, 1);
  }
});
