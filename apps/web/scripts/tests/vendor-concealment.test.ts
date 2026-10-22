/**
 * S6 供应商隐藏：客户能看到的文本里不得出现供应商名、上游模型名、供应商任务号、上游计费单位。
 *
 * 覆盖：MCP 工具定义、capabilities 完整响应、对外文案表、单次视频调用视图、
 * 历史 stage/error 读取转述、图片失败原因、Creative Expert 专家包目录（tests/ 除外）。
 * 内部标识符（文件名、变量名、环境变量名）不在范围内。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { VideoJob } from "@prisma/client";
import { GET as capabilitiesGet } from "../../app/api/v1/capabilities/route";
import { MCP_TOOLS } from "../../lib/mcp-tools";
import { PUBLIC_BRAND, PUBLIC_TEXT, VENDOR_TERM_PATTERN, publicJobText } from "../../lib/public-vocabulary";
import { publicGenerationFailure } from "../../lib/provider-errors";
import { callView } from "../../lib/video-calls/service";
import { inputDigest, parseCallInput, type SingleCall } from "../../lib/video-calls/contract";
import { IMAGE_MODELS, normalizeImageModel, publicImageModelId, recordedPublicImageModel, validateImageSelection } from "../../lib/image-models";
import { invokeMcpTool } from "../../lib/mcp-tools";

const here = path.dirname(fileURLToPath(import.meta.url));
const EXPERT_ROOT = path.resolve(here, "../../../../workbuddy-expert/lampstage-creative-expert");

function leaks(text: string): string[] {
  const global = new RegExp(VENDOR_TERM_PATTERN.source, "gi");
  return [...new Set(text.match(global) ?? [])];
}

test("扫描规则本身能识别全部供应商词", () => {
  for (const word of ["Hypit", "RunningHub", "Minimax", "H3", "OpenLux", "nano banana", "nano_banana_21", "Gemini", "gpt-image-2", "RH 币", "RH币", "account01"])
    assert.ok(VENDOR_TERM_PATTERN.test(word), word);
  for (const word of ["创境渲染", "lampstage_standard", "lampstage_hifi", "h3x", "image_25"])
    assert.equal(VENDOR_TERM_PATTERN.test(word), false, word);
});

test("MCP 工具描述与 schema 不含供应商词", () => {
  assert.deepEqual(leaks(JSON.stringify(MCP_TOOLS)), []);
});

test("capabilities 完整响应不含供应商词，也不再输出上游模型名", async () => {
  const body = await (await capabilitiesGet()).text();
  assert.deepEqual(leaks(body), []);
  assert.doesNotMatch(body, /api_model/);
  const image = JSON.parse(body).capabilities.find((c: { id: string }) => c.id === "image.generate");
  assert.deepEqual(image.models.map((m: { id: string; name: string }) => [m.id, m.name]),
    [["lampstage_standard", PUBLIC_BRAND.imageStandard], ["lampstage_hifi", PUBLIC_BRAND.imageHifi]]);
  assert.equal(image.default_model, "lampstage_standard");
  assert.deepEqual(image.legacy_model_ids, { accepted: true, accepted_until: "2026-12-20", applies_to: "expert_package_0.11_and_earlier", response_echo: "current_id_only" });
});

test("对外文案表与对外模型名不含供应商词", () => {
  assert.deepEqual(leaks(JSON.stringify({ PUBLIC_BRAND, PUBLIC_TEXT })), []);
  assert.deepEqual(leaks(JSON.stringify(IMAGE_MODELS.map(m => ({ id: m.publicId, name: m.name })))), []);
});

test("历史 stage / error 读取时转述，不改其他文本", () => {
  assert.equal(publicJobText("等待 Hypit / RunningHub Minimax H3 生成", "stage"), PUBLIC_TEXT.renderQueued);
  assert.equal(publicJobText("RunningHub 01 视频服务尚未就绪。"), PUBLIC_TEXT.renderServiceNotReady);
  assert.equal(publicJobText("Minimax H3 account01 工作环境尚未就绪。"), PUBLIC_TEXT.renderRuntimeNotReady);
  assert.equal(publicJobText("六图 account01 工作环境尚未就绪。"), PUBLIC_TEXT.renderRuntimeNotReady);
  assert.equal(publicJobText("本次预算需至少为 1300 RH 币。"), "本次预算需至少为 1300。");
  assert.equal(publicJobText("The local build stopped without proof of a terminal RunningHub result.", "stage"), PUBLIC_TEXT.genericStage);
  assert.equal(publicJobText("Unable to query the existing H3 build."), PUBLIC_TEXT.genericError);
  assert.equal(publicJobText("请播放审阅已生成片段", "stage"), "请播放审阅已生成片段");
  assert.equal(publicJobText(null), null);
});

test("图片失败原因：供应商原文换成平台说法，普通原因原样保留", () => {
  assert.equal(publicGenerationFailure("all generations failed: nano banana 2.1: image generation did not complete (HTTP 500)."), PUBLIC_TEXT.imageGenerationFailed);
  assert.equal(publicGenerationFailure("all generations failed: {\"error\":{\"message\":\"quota\"}}"), PUBLIC_TEXT.imageGenerationFailed);
  assert.equal(publicGenerationFailure("all generations failed: see https://api.example.com/x"), PUBLIC_TEXT.imageGenerationFailed);
  assert.equal(publicGenerationFailure("all 4 generations failed"), "all 4 generations failed");
  assert.equal(publicGenerationFailure(null), null);
});

test("单次视频调用视图：不含供应商名和供应商任务号，内部仍保留任务号", () => {
  const input = parseCallInput({ request_id: "one", motion_asset_id: "motion", reference_assets: [{ asset_id: "image" }], prompt: "p", duration: 4, max_credits: 20 });
  const call: SingleCall = { version: 1, kind: "single_call", request_id: "one", input_digest: inputDigest(input), input,
    motion: { asset_id: "motion", key: "videos/vc/motion.mp4", sha256: "a".repeat(64), mime: "video/mp4", size_bytes: 1 },
    references: [{ asset_id: "image", key: "videos/vc/ref.png", sha256: "b".repeat(64), mime: "image/png", size_bytes: 1 }],
    quote_credits: 0, max_credits: 20, billing: { mode: "internal_test", charged_credits: 0, refunded_credits: 0 },
    provider_task_id: "1987654321098765432", submission_intent_at: "2026-10-21T10:00:00.000Z" };
  const job = { id: "vc_1", status: "generating", stage: "等待 Hypit / RunningHub Minimax H3 生成", error: "Unable to query the existing H3 build.",
    created_at: new Date(), updated_at: new Date(), data: { version: 1, segments: [], imageCalls: 0, singleCall: call } } as unknown as VideoJob;
  const view = callView(job);
  const text = JSON.stringify(view);
  assert.deepEqual(leaks(text), []);
  assert.doesNotMatch(text, /1987654321098765432/);
  assert.deepEqual(view.provider_receipt, { submitted_at: "2026-10-21T10:00:00.000Z" });
  assert.equal(view.stage, PUBLIC_TEXT.renderQueued);
  assert.equal(call.provider_task_id, "1987654321098765432");
});

async function expertFiles(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name === "tests" || entry.name === "__pycache__" || entry.name === "avatars") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...await expertFiles(full));
    else if (/\.(md|mjs|js|json)$/i.test(entry.name)) out.push(full);
  }
  return out;
}

test("Creative Expert 专家包（客户电脑上的明文）不含供应商词", async () => {
  const files = await expertFiles(EXPERT_ROOT);
  assert.ok(files.length > 10, "expert package must be readable");
  const found: string[] = [];
  for (const file of files) {
    const hits = leaks(await readFile(file, "utf8"));
    if (hits.length) found.push(`${path.relative(EXPERT_ROOT, file)}: ${hits.join(", ")}`);
  }
  assert.deepEqual(found, []);
});

test("兼容期：旧模型 id 仍被接受并映射到同一内部模型，对外只回显新 id", async () => {
  assert.equal(normalizeImageModel("nano_banana_21"), "nano_banana_21");
  assert.equal(normalizeImageModel("lampstage_standard"), "nano_banana_21");
  assert.equal(normalizeImageModel("image_25"), "image_25");
  assert.equal(normalizeImageModel("lampstage_hifi"), "image_25");
  for (const bad of ["gemini-nano-banana-2.1", "gpt-image-2-c", "", null, 3]) assert.equal(normalizeImageModel(bad), null);
  assert.deepEqual(validateImageSelection("nano_banana_21", "1_1", "2K"), { ok: true, imageModel: "nano_banana_21", imageSize: "2K" });
  assert.deepEqual(validateImageSelection("lampstage_standard", "1_1", "2K"), { ok: true, imageModel: "nano_banana_21", imageSize: "2K" });
  assert.deepEqual(validateImageSelection("lampstage_hifi", "1_1", "2K"), { ok: false, reason: "unsupported_model_image_size" });
  assert.deepEqual(validateImageSelection(undefined, "1_1"), { ok: true, imageModel: "nano_banana_21" });
  assert.equal(publicImageModelId("image_25"), "lampstage_hifi");
  assert.equal(recordedPublicImageModel({ image_model: "nano_banana_21" }), "lampstage_standard");
  assert.equal(recordedPublicImageModel({ image_model: "old" }), null);

  // 旧专家包（0.11.x）发来的 MCP 调用：旧 id 原样转发给 image-jobs 路由，由路由换算。
  const request = new Request("https://lampstage.com/api/mcp", { headers: { authorization: "Bearer lmp_live_test" } });
  const bodies: Record<string, unknown>[] = [];
  const imageJobs = async (req: Request) => { bodies.push(await req.json()); return Response.json({ id: "job" }, { status: 202 }); };
  for (const image_model of ["nano_banana_21", "lampstage_standard", "image_25", "lampstage_hifi"])
    await invokeMcpTool("create_image_job", { asset_id: "asset_1", custom_prompt: "x", image_count: 1, image_model }, request, { imageJobs } as never);
  assert.deepEqual(bodies.map(b => b.image_model), ["nano_banana_21", "lampstage_standard", "image_25", "lampstage_hifi"]);
  await invokeMcpTool("create_image_job", { asset_id: "asset_1", custom_prompt: "x", image_count: 1, image_model: "nano_banana_21", image_size: "2K" }, request, { imageJobs } as never);
  await assert.rejects(invokeMcpTool("create_image_job", { asset_id: "asset_1", custom_prompt: "x", image_count: 1, image_model: "gpt-image-2-c" }, request, { imageJobs } as never), /image_model/);
});
