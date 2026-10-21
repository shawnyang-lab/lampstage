import assert from "node:assert/strict";
import test from "node:test";
import { createAgentAppDispatcher } from "../../lib/agent-app/http-dispatcher";

test("上传显式注入后仅固定 assets 路径支持 GET/POST，原 Request 不代理", async () => {
  const calls: string[] = [];
  let actual: Request | undefined;
  const dispatch = createAgentAppDispatcher({ origin: "http://127.0.0.1", sessionHandlers: {} as never,
    readHandlers: { listAssets: async () => { calls.push("read"); return new Response("read"); } } as never,
    uploadHandler: async request => { calls.push("upload"); actual = request; return new Response("upload"); },
  });
  const request = new Request("http://127.0.0.1/api/agent/assets", { method: "POST", body: "body" });
  assert.equal(await (await dispatch(request)).text(), "upload");
  assert.equal(actual, request);
  assert.equal(await (await dispatch(new Request("http://127.0.0.1/api/agent/assets"))).text(), "read");
  const wrong = await dispatch(new Request(request.url, { method: "PATCH" }));
  assert.equal(wrong.status, 405); assert.equal(wrong.headers.get("allow"), "GET, POST");
  for (const url of ["http://127.0.0.1/api/agent/assets/", "http://127.0.0.1/api/agent/%61ssets", "http://else.invalid/api/agent/assets"]) {
    assert.equal((await dispatch(new Request(url, { method: "POST" }))).status, 404);
  }
  assert.deepEqual(calls, ["upload", "read"]);
});

test("可选 uploadHandler 必须为函数", () => {
  for (const uploadHandler of [null, true, {}, "upload"]) assert.throws(() => createAgentAppDispatcher({
    origin: "http://127.0.0.1", sessionHandlers: {} as never, readHandlers: {} as never, uploadHandler,
  } as unknown as Parameters<typeof createAgentAppDispatcher>[0]), /invalid_agent_app_upload_handler/);
});
