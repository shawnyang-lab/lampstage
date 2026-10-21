import assert from "node:assert/strict";
import { test } from "node:test";
import { readModelAccessBody } from "../../lib/agent-model-access/body";
import { ModelAccessError } from "../../lib/agent-model-access/contracts";

function gate() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => { release = resolve; });
  return { promise, release };
}

function request(body: ReadableStream<Uint8Array>, signal?: AbortSignal, headers?: HeadersInit): Request {
  return new Request("https://example.test/", {
    method: "POST", body, signal, headers: { "content-type": "application/json", ...headers },
    duplex: "half",
  } as RequestInit & { duplex: "half" });
}

function stream(chunks: readonly Uint8Array[]): ReadableStream<Uint8Array> {
  return new ReadableStream({ start(controller) { for (const chunk of chunks) controller.enqueue(chunk); controller.close(); } });
}

function bytes(value: string): Uint8Array { return new TextEncoder().encode(value); }

async function rejectsCode(promise: Promise<unknown>, code: ModelAccessError["code"]): Promise<void> {
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof ModelAccessError);
    assert.equal(error.code, code);
    assert.equal(error.message, code);
    assert.equal((error as Error & { cause?: unknown }).cause, undefined);
    return true;
  });
}

test("accepts strict JSON media type and returns a safe top-level record", async () => {
  const result = await readModelAccessBody(request(stream([bytes('{"__proto__":{"polluted":true},"constructor":1,"name":"你好"}')]), undefined, {
    "content-type": "application/json; charset=utf-8",
  }), new AbortController().signal);
  assert.equal(Object.getPrototypeOf(result), null);
  assert.deepEqual(Object.keys(result), ["__proto__", "constructor", "name"]);
  assert.equal(Object.getOwnPropertyDescriptor(result, "__proto__")?.value &&
    (Object.getOwnPropertyDescriptor(result, "__proto__")?.value as { polluted: boolean }).polluted, true);
  assert.equal(({} as { polluted?: boolean }).polluted, undefined);
  assert.equal(result.name, "你好");
});

test("rejects media types, malformed JSON, nonobjects and fatal UTF-8", async () => {
  for (const contentType of ["text/json", "application/json-seq", "application/json; charset=latin1", "application/json; boundary=x", "application/json; charset=utf-8; x=y"]) {
    await rejectsCode(readModelAccessBody(request(stream([bytes("{}")]), undefined, { "content-type": contentType }), new AbortController().signal), "json_required");
  }
  await rejectsCode(readModelAccessBody(request(stream([bytes("{}")]), undefined, { "content-type": "" }), new AbortController().signal), "json_required");
  for (const json of ["", "null", "[]", "42", "true", '"str"', "{oops}"]) {
    await rejectsCode(readModelAccessBody(request(stream([bytes(json)])), new AbortController().signal), "invalid_json");
  }
  await rejectsCode(readModelAccessBody(request(stream([Uint8Array.from([123, 34, 120, 34, 58, 34, 0xc3, 0x28, 34, 125])])), new AbortController().signal), "invalid_json");
});

test("counts actual bytes across chunks and ignores a forged Content-Length", async () => {
  const good = bytes(`{"v":"${"界".repeat(10920)}"}`);
  assert.equal(good.byteLength, 32768);
  const ok = await readModelAccessBody(request(stream([good.subarray(0, 5), good.subarray(5)]), undefined, { "content-length": "1" }), new AbortController().signal);
  assert.equal(typeof ok.v, "string");
  const large = bytes(`{"v":"${"界".repeat(10921)}"}`);
  await rejectsCode(readModelAccessBody(request(stream([large]), undefined, { "content-length": "0" }), new AbortController().signal), "body_too_large");
});

test("overflow waits for underlying cancel to settle", async () => {
  const cancelGate = gate();
  const cancelEntered = gate();
  const body = new ReadableStream<Uint8Array>({
    start(controller) { controller.enqueue(new Uint8Array(32769)); },
    cancel() { cancelEntered.release(); return cancelGate.promise; },
  });
  let settled = false;
  try {
    const reading = readModelAccessBody(request(body), new AbortController().signal).finally(() => { settled = true; });
    await cancelEntered.promise;
    assert.equal(settled, false);
    cancelGate.release();
    await rejectsCode(reading, "body_too_large");
  } finally { cancelGate.release(); }
});

test("单个远超限额chunk在复制前拒绝，仍等待真实cancel收尾", async () => {
  const NativeBytes = globalThis.Uint8Array;
  const chunk = new NativeBytes(1024 * 1024);
  const cancelGate = gate(), cancelEntered = gate();
  const body = new ReadableStream<Uint8Array>({
    start(controller) { controller.enqueue(chunk); },
    cancel() { cancelEntered.release(); return cancelGate.promise; },
  });
  const req = request(body);
  let copies = 0, settled = false;
  // 只观察对原chunk的额外复制，不测不稳定的进程内存/GC。
  globalThis.Uint8Array = new Proxy(NativeBytes, {
    construct(target, args, newTarget) {
      if (args[0] === chunk || (typeof args[0] === "number" && args[0] > 32768)) copies++;
      return Reflect.construct(target, args, newTarget);
    },
  });
  try {
    const reading = readModelAccessBody(req, new AbortController().signal).finally(() => { settled = true; });
    await cancelEntered.promise;
    assert.equal(settled, false);
    cancelGate.release();
    await rejectsCode(reading, "body_too_large");
    assert.equal(copies, 0, "拒绝超大chunk前不得完整复制它");
  } finally { globalThis.Uint8Array = NativeBytes; cancelGate.release(); }
});

test("限额内chunk复制后不受producer复用缓冲影响", async () => {
  const first = bytes('{"x":');
  let phase = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (phase++ === 0) controller.enqueue(first);
      else { first.fill(32); controller.enqueue(bytes("1}")); controller.close(); }
    },
  }, { highWaterMark: 0 });
  const result = await readModelAccessBody(request(body), new AbortController().signal);
  assert.equal(result.x, 1);
});

test("零进度chunk超过64个固定拒绝，并等待实际cancel", async () => {
  const cancelGate = gate(), cancelEntered = gate();
  let emitted = 0, settled = false;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (emitted++ < 65) controller.enqueue(new Uint8Array(0));
      else { controller.enqueue(bytes("{}")); controller.close(); }
    },
    cancel() { cancelEntered.release(); return cancelGate.promise; },
  }, { highWaterMark: 0 });
  const reading = readModelAccessBody(request(body), new AbortController().signal).finally(() => { settled = true; });
  try {
    const first = await Promise.race([cancelEntered.promise.then(() => "cancel"), reading.then(() => "success", () => "error")]);
    assert.equal(first, "cancel", "不能由无进度帧无限延后字节上限和deadline");
    assert.equal(settled, false);
    cancelGate.release();
    await rejectsCode(reading, "invalid_json");
    assert.equal(emitted, 65);
  } finally { cancelGate.release(); }
});

test("invalid media type waits for underlying cancel to settle", async () => {
  const cancelGate = gate();
  const cancelEntered = gate();
  const body = new ReadableStream<Uint8Array>({ cancel() { cancelEntered.release(); return cancelGate.promise; } });
  let settled = false;
  try {
    const reading = readModelAccessBody(request(body, undefined, { "content-type": "text/plain" }), new AbortController().signal)
      .finally(() => { settled = true; });
    await cancelEntered.promise;
    assert.equal(settled, false);
    cancelGate.release();
    await rejectsCode(reading, "json_required");
  } finally { cancelGate.release(); }
});

test("invalid stream chunk waits for underlying cancel to settle", async () => {
  const cancelGate = gate();
  const cancelEntered = gate();
  const body = new ReadableStream<Uint8Array>({
    start(controller) { controller.enqueue("private chunk" as unknown as Uint8Array); },
    cancel() { cancelEntered.release(); return cancelGate.promise; },
  });
  let settled = false;
  try {
    const reading = readModelAccessBody(request(body), new AbortController().signal).finally(() => { settled = true; });
    await cancelEntered.promise;
    assert.equal(settled, false);
    cancelGate.release();
    await rejectsCode(reading, "invalid_json");
  } finally { cancelGate.release(); }
});

test("abort during pending read waits for underlying cancel to settle", async () => {
  const controller = new AbortController();
  const cancelGate = gate();
  const cancelEntered = gate();
  const pullGate = gate();
  const body = new ReadableStream<Uint8Array>({
    pull() { return pullGate.promise; },
    cancel() { cancelEntered.release(); return cancelGate.promise; },
  });
  let settled = false;
  try {
    const reading = readModelAccessBody(request(body, controller.signal), controller.signal).finally(() => { settled = true; });
    controller.abort("private reason");
    await cancelEntered.promise;
    assert.equal(settled, false);
    cancelGate.release();
    await rejectsCode(reading, "request_aborted");
  } finally { cancelGate.release(); pullGate.release(); }
});

test("already aborted signal still cancels the existing body and waits", async () => {
  const controller = new AbortController();
  controller.abort("private reason");
  const cancelGate = gate();
  const cancelEntered = gate();
  const body = new ReadableStream<Uint8Array>({ cancel() { cancelEntered.release(); return cancelGate.promise; } });
  let settled = false;
  try {
    const reading = readModelAccessBody(request(body), controller.signal).finally(() => { settled = true; });
    await cancelEntered.promise;
    assert.equal(settled, false);
    cancelGate.release();
    await rejectsCode(reading, "request_aborted");
  } finally { cancelGate.release(); }
});

test("invalid chunk and rejected cancel retain fixed errors", async () => {
  const invalid = new ReadableStream<Uint8Array>({
    start(controller) { controller.enqueue("secret" as unknown as Uint8Array); },
    cancel() { return Promise.reject(new Error("private cancel error")); },
  });
  await rejectsCode(readModelAccessBody(request(invalid), new AbortController().signal), "invalid_json");
  const over = new ReadableStream<Uint8Array>({
    start(controller) { controller.enqueue(new Uint8Array(32769)); },
    cancel() { return Promise.reject(new Error("private cancel error")); },
  });
  await rejectsCode(readModelAccessBody(request(over), new AbortController().signal), "body_too_large");
});

test("read rejection is converted to fixed error", async () => {
  const broken = new ReadableStream<Uint8Array>({ pull() { throw new Error("private read error"); } });
  await rejectsCode(readModelAccessBody(request(broken), new AbortController().signal), "invalid_json");
  const injected = new ModelAccessError("body_too_large") as ModelAccessError & { cause?: unknown };
  injected.cause = "private cause";
  const spoofed = new ReadableStream<Uint8Array>({ pull() { throw injected; } });
  await rejectsCode(readModelAccessBody(request(spoofed), new AbortController().signal), "invalid_json");
});
