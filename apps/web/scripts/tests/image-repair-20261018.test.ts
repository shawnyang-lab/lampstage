import { test } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { NextResponse } from "next/server";
import {
  classifyImageFailure, imageErrorCategory, recordedImageDiagnostics,
} from "../../lib/providers/image-diagnostics";
import { validateImageSelection } from "../../lib/image-models";
import { buildNano21Request, type ImageReference } from "../../lib/providers/image-requests";
import { createOpenLuxImageProvider } from "../../lib/providers/openlux-images";
import { invokeMcpTool } from "../../lib/mcp-tools";
import type { GenInput } from "../../lib/providers/types";
import type { ToolLogInput } from "../../lib/tool-log";

test("图片失败只按可信结构分类，普通 HTTP 400 和 404 保持未知", () => {
  assert.equal(classifyImageFailure({ error: { status: "INVALID_ARGUMENT", message: "wrong size" } }, 400), "invalid_argument");
  assert.equal(classifyImageFailure({ error: { status: "RESOURCE_EXHAUSTED" } }, 429), "resource_exhausted");
  assert.equal(classifyImageFailure({ error: { message: "request entity too large" } }, 413), "request_too_large");
  assert.equal(classifyImageFailure({ error: { message: "invalid argument" } }, 400), "unknown");
  assert.equal(classifyImageFailure({ error: { message: "not found" } }, 404), "unknown");
  assert.equal(classifyImageFailure(null, 400), "unknown");
});

test("Gemini 显式过滤标记可分类，消息内容不能冒充过滤信号", () => {
  assert.equal(classifyImageFailure({ promptFeedback: { blockReason: "SAFETY" } }, 200), "content_filtered");
  assert.equal(classifyImageFailure({ candidates: [{ finishReason: "SAFETY" }] }, 200), "content_filtered");
  assert.equal(classifyImageFailure({ error: { message: "finishReason SAFETY blockReason SAFETY" } }, 400), "unknown");
});

test("诊断投影只保留白名单枚举，不反射恶意提供方消息", () => {
  const secret = "https://private.invalid/token?api_key=must-not-appear";
  assert.equal(imageErrorCategory("invalid_argument"), "invalid_argument");
  assert.equal(imageErrorCategory("content_filtered"), "content_filtered");
  assert.equal(imageErrorCategory("request_too_large"), "request_too_large");
  assert.equal(imageErrorCategory("resource_exhausted"), "resource_exhausted");
  assert.equal(imageErrorCategory("unknown"), "unknown");
  for (const value of [secret, "INVALID_ARGUMENT", "unexpected", null, 413, { message: secret }]) {
    assert.equal(imageErrorCategory(value), null);
  }
  assert.deepEqual(recordedImageDiagnostics({}), {});
  assert.deepEqual(recordedImageDiagnostics({ usage: {} }), {});
  const metadata = {
    usage: { provider_attempts: [
      { error_category: "invalid_argument", message: secret },
      { error_category: secret, error: { message: secret } },
      { error_category: "content_filtered", raw_response: secret },
    ] },
    raw_message: secret,
  };
  const diagnostics = recordedImageDiagnostics(metadata);
  assert.deepEqual(diagnostics, { provider_error_categories: ["invalid_argument", "content_filtered"] });
  assert.equal(JSON.stringify(diagnostics).includes(secret), false);
  assert.equal(JSON.stringify(classifyImageFailure({ error: { status: "INVALID_ARGUMENT", message: secret } }, 400)).includes(secret), false);
});

test("2K 只适用于 nano banana 2.1；省略尺寸仍是原有两参数契约", () => {
  assert.deepEqual(validateImageSelection("nano_banana_21", "1_1"), { ok: true, imageModel: "nano_banana_21" });
  assert.deepEqual(validateImageSelection("image_25", "1_1"), { ok: true, imageModel: "image_25" });
  assert.deepEqual(validateImageSelection("nano_banana_21", "1_1", "2K"), {
    ok: true, imageModel: "nano_banana_21", imageSize: "2K",
  });
  assert.equal(validateImageSelection("image_25", "1_1", "2K").ok, false);
  for (const size of ["1K", "4K", "2k", "", null]) {
    assert.equal(validateImageSelection("nano_banana_21", "1_1", size).ok, false);
  }
  assert.equal(validateImageSelection("unknown-model", "1_1", "2K").ok, false);
});

test("六张不同 PNG 的原始顺序和字节进入 2K 请求，缺省请求体逐字节兼容", async () => {
  const colors = ["red", "green", "blue", "yellow", "magenta", "cyan"];
  const refs: ImageReference[] = await Promise.all(colors.map(async (color, index) => ({
    bytes: await sharp({ create: { width: index + 2, height: index + 3, channels: 3, background: color } }).png().toBuffer(),
    mime: "image/png",
  })));
  const prompt = "Six ordered references";
  const legacyBody = {
    contents: [{ role: "user", parts: [
      { text: prompt },
      ...refs.map(ref => ({ inlineData: { mimeType: "image/png", data: ref.bytes.toString("base64") } })),
    ] }],
    generationConfig: { responseModalities: ["TEXT", "IMAGE"] },
  };
  assert.equal(JSON.stringify(buildNano21Request(prompt, refs)), JSON.stringify(legacyBody));
  const body = buildNano21Request(prompt, refs, "2K");
  assert.deepEqual(body, {
    ...legacyBody,
    generationConfig: { responseModalities: ["TEXT", "IMAGE"], imageConfig: { aspectRatio: "1:1", imageSize: "2K" } },
  });
  const parts = body.contents[0].parts.slice(1);
  assert.equal(parts.length, 6);
  for (const [index, part] of parts.entries()) {
    assert.deepEqual(part, { inlineData: { mimeType: "image/png", data: refs[index].bytes.toString("base64") } });
  }
  assert.equal(new Set(refs.map(ref => ref.bytes.toString("base64"))).size, 6);
});

const providerInput: GenInput = {
  prompt: "A product image", referenceImageUrl: "", aspectRatio: "1_1",
  platformStyle: "brand_site", outputCount: 1, jobId: "offline_image_test",
};

test("提供方 400 的标准状态写入 attempt 和日志，恶意正文与 URL 不外泄", async () => {
  const secret = "https://private.invalid/download?token=secret-provider-value";
  const png = await sharp({ create: { width: 2, height: 2, channels: 3, background: "red" } }).png().toBuffer();
  let fetchCount = 0;
  const logs: ToolLogInput[] = [];
  const provider = createOpenLuxImageProvider("nano_banana_21", {
    apiKey: () => "static-test-placeholder",
    readReferences: async () => [{ bytes: png, mime: "image/png" }],
    fetch: (async () => {
      fetchCount++;
      return { ok: false, status: 400, json: async () => ({ error: { status: "INVALID_ARGUMENT", message: secret } }) } as Response;
    }) as typeof fetch,
    resolveImage: async () => { throw new Error("Unexpected image resolution"); },
    log: async entry => { logs.push(entry); },
  });
  const result = await provider.generate(providerInput);
  assert.equal(fetchCount, 1);
  assert.equal(result.ok, false);
  assert.deepEqual(result.attempt, { status: "response_received", http_status: 400, error_category: "invalid_argument" });
  assert.equal(logs.length, 1);
  assert.deepEqual(JSON.parse(logs[0].resultJson!), { attempt: result.attempt });
  assert.equal(logs[0].status, "failed");
  assert.equal(logs[0].httpStatus, 400);
  assert.equal(JSON.stringify({ result, logs }).includes(secret), false);
  assert.equal(JSON.stringify({ result, logs }).includes("secret-provider-value"), false);
});

test("成功响应与无图过滤响应各调用一次，并记录各自结果", async () => {
  const png = await sharp({ create: { width: 2, height: 2, channels: 3, background: "blue" } }).png().toBuffer();
  const cases = [
    { payload: { candidates: [{ content: { parts: [{ inlineData: { mimeType: "image/png", data: png.toString("base64") } }] } }] }, ok: true, category: undefined },
    { payload: { promptFeedback: { blockReason: "SAFETY" }, candidates: [] }, ok: false, category: "content_filtered" },
  ];
  for (const item of cases) {
    let fetchCount = 0;
    const logs: ToolLogInput[] = [];
    const provider = createOpenLuxImageProvider("nano_banana_21", {
      apiKey: () => "static-test-placeholder",
      readReferences: async () => [{ bytes: png, mime: "image/png" }],
      fetch: (async () => {
        fetchCount++;
        return { ok: true, status: 200, json: async () => item.payload } as Response;
      }) as typeof fetch,
      resolveImage: async () => ({ bytes: png, mime: "image/png" }),
      log: async entry => { logs.push(entry); },
    });
    const result = await provider.generate(providerInput);
    assert.equal(fetchCount, 1);
    assert.equal(result.ok, item.ok);
    assert.equal(result.attempt?.status, "response_received");
    assert.equal(result.attempt?.error_category, item.category);
    assert.equal(logs.length, 1);
    assert.equal(JSON.parse(logs[0].resultJson!).attempt.error_category, item.category);
    assert.equal(logs[0].status, item.ok ? "ok" : "failed");
  }
});

test("MCP 将 nano 2K 送达图片路由，其他模型和非法尺寸在路由前拒绝", async () => {
  const request = new Request("https://lampstage.com/api/mcp", { headers: { authorization: "Bearer static-test-placeholder" } });
  const base = { asset_id: "asset_1", custom_prompt: "A product image", image_count: 1, aspect_ratio: "1_1" };
  let routeCalls = 0;
  const imageJobs = async (route: Request) => {
    routeCalls++;
    assert.equal(new URL(route.url).pathname, "/api/v1/image-jobs");
    assert.equal(route.headers.get("authorization"), "Bearer static-test-placeholder");
    assert.deepEqual(await route.json(), {
      ...base, image_model: "nano_banana_21", image_size: "2K", uploaded_asset_id: "asset_1",
    });
    return NextResponse.json({ job_id: "offline_job_1" }, { status: 202 });
  };
  assert.deepEqual(await invokeMcpTool("create_image_job", {
    ...base, image_model: "nano_banana_21", image_size: "2K",
  }, request, { imageJobs }), { job_id: "offline_job_1" });
  assert.equal(routeCalls, 1);
  for (const args of [
    { ...base, image_model: "image_25", image_size: "2K" },
    { ...base, image_model: "nano_banana_21", image_size: "4K" },
    { ...base, image_model: "nano_banana_21", image_size: "2k" },
  ]) {
    await assert.rejects(invokeMcpTool("create_image_job", args, request, { imageJobs }), { code: -32602 });
  }
  assert.equal(routeCalls, 1);
});
