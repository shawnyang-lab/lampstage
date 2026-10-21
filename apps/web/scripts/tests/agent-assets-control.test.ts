import assert from "node:assert/strict";
import test from "node:test";
import { assertUploadActive, withUploadDeadline } from "../../lib/agent-assets/control";
import { AgentAssetUploadError } from "../../lib/agent-assets/errors";

test("停止检查区分外部abort和deadline且不遗留回调工作", async () => {
  const outside = new AbortController(); outside.abort();
  await assert.rejects(withUploadDeadline(async control => { assertUploadActive(control); }, { signal: outside.signal }),
    (error: unknown) => error instanceof AgentAssetUploadError && error.code === "request_aborted");
  let settled = false;
  await assert.rejects(withUploadDeadline(async control => {
    await new Promise<void>(resolve => {
      control.signal.addEventListener("abort", () => { settled = true; resolve(); }, { once: true });
    });
    assertUploadActive(control);
  }, { timeoutMs: 5 }), (error: unknown) => error instanceof AgentAssetUploadError && error.code === "upload_timeout");
  assert.equal(settled, true);
});

test("回调实际完成后才返回，错误只用白名单", async () => {
  assert.equal(await withUploadDeadline(async control => { assertUploadActive(control); return 7; }), 7);
  assert.throws(() => assertUploadActive({ signal: new AbortController().signal, deadline: Date.now() - 1 }),
    (error: unknown) => error instanceof AgentAssetUploadError && error.code === "upload_timeout");
});

test("底层取消后raw异常晚回仍保留真实停止原因", async () => {
  await assert.rejects(withUploadDeadline(async control => {
    await new Promise<void>(resolve => control.signal.addEventListener("abort", () => resolve(), { once: true }));
    throw new Error("private native abort failure");
  }, { timeoutMs: 5 }), (error: unknown) => error instanceof AgentAssetUploadError && error.code === "upload_timeout");
});

test("真实清理失败的固定不可用错误不会被停止原因掩盖", async () => {
  await assert.rejects(withUploadDeadline(async control => {
    await new Promise<void>(resolve => control.signal.addEventListener("abort", () => resolve(), { once: true }));
    throw new AgentAssetUploadError("upload_unavailable");
  }, { timeoutMs: 5 }), (error: unknown) => error instanceof AgentAssetUploadError && error.code === "upload_unavailable");
});
