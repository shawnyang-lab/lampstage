import { isStoredVideoDuration } from "../duration";
import { createHash } from "node:crypto";
import type { RunningHubV2Application } from "../backends/runninghub-v2-protocol";
import type { DirectOutputPolicy } from "./output-contract";

/** 依据 2026-10-25 官方公开 inputNodes + 10-14 用户原始 API 示例；不依赖 provider 源码。 */
export const DIRECT_APP_ID = "2104148114306322433";
export const DIRECT_MAPPING_VERSION = "single-call-public-20261025-v1";
export const DIRECT_MAPPING_SOURCE = "https://www.runninghub.cn/ai-detail/2104148114306322433";
export const DIRECT_SCHEMA_EVIDENCE = "31377fd2b45a06a4c3fb58ad3ff150475052a8a45b01b07ace448b88bcadf20c";
export const DIRECT_ASPECT_RATIO = "9:16 (Portrait Widescreen)";
const imageNodes = ["51", "366", "364", "43", "19", "23"];
export const DIRECT_BINDINGS = Object.freeze([
  ...imageNodes.map((nodeId, i) => ({ inputKey: `image${i + 1}`, nodeId, fieldName: "image" })),
  { inputKey: "video", nodeId: "27", fieldName: "video" },
  { inputKey: "sourceSeconds", nodeId: "381", fieldName: "value" },
  { inputKey: "megapixels", nodeId: "252", fieldName: "megapixels" },
  { inputKey: "aspectRatio", nodeId: "252", fieldName: "aspect_ratio" },
  { inputKey: "durationMode", nodeId: "376", fieldName: "index" },
  { inputKey: "durationSeconds", nodeId: "259", fieldName: "value" },
  { inputKey: "upscale", nodeId: "283", fieldName: "value" },
  { inputKey: "prompt", nodeId: "263", fieldName: "text" },
].map(b => Object.freeze(b)));

export function directApplication(accountId: string): RunningHubV2Application {
  return { accountId, appId: DIRECT_APP_ID, mappingVersion: DIRECT_MAPPING_VERSION,
    mappingEvidence: `${DIRECT_MAPPING_SOURCE}#${DIRECT_SCHEMA_EVIDENCE}`, instanceType: "default", bindings: DIRECT_BINDINGS };
}
export function directConfiguration(accountId: string, width: number, height: number, outputPolicy: DirectOutputPolicy | null = null) {
  const app = directApplication(accountId);
  // 与既有 v2 后端的配置快照完全相同，账号身份进入摘要。
  const configurationDigest = createHash("sha256").update(JSON.stringify({ accountId, appId: app.appId,
    mappingVersion: app.mappingVersion, instanceType: app.instanceType, bindings: app.bindings, protocol: "v2-run-ai-app-v1" })).digest("hex");
  return { backendId: `runninghub.v2.ai-app.${accountId}.${app.appId}.${app.mappingVersion}.${configurationDigest}`,
    applicationId: app.appId, mappingVersion: app.mappingVersion, configurationDigest, width, height, ...(outputPolicy ? { outputPolicy } : {}) };
}
const record = (v: unknown): Record<string, unknown> | undefined => v !== null && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : undefined;
function fieldData(node: Record<string, unknown>): unknown {
  try { return typeof node.fieldData === "string" ? JSON.parse(node.fieldData) : node.fieldData; } catch { return null; }
}
/** 认证只读响应必须包含当前14项匹配参数，不能以200/健康检查代替认证与映射核验。 */
export function matchingPublishedSchema(value: unknown): boolean {
  if (!Array.isArray(value) || value.length !== DIRECT_BINDINGS.length) return false;
  const nodes = value.map(record);
  if (nodes.some(n => !n)) return false;
  const find = (id: string, name: string) => nodes.find(n => n!.nodeId === id && n!.fieldName === name)!;
  if (new Set(nodes.map(n => `${n!.nodeId}:${n!.fieldName}`)).size !== nodes.length || DIRECT_BINDINGS.some(b => !find(b.nodeId, b.fieldName))) return false;
  if (imageNodes.some((id, i) => find(id, "image").fieldType !== "IMAGE" || (i > 0 && find(id, "image").fieldValue !== "None")) ||
    find("27", "video").fieldType !== "VIDEO" || find("263", "text").fieldType !== "STRING") return false;
  const aspect = fieldData(find("252", "aspect_ratio"));
  if (find("252", "aspect_ratio").fieldType !== "LIST" || !Array.isArray(aspect) || aspect[0] !== "COMBO" || !Array.isArray(record(aspect[1])?.options) || !(record(aspect[1])!.options as unknown[]).includes(DIRECT_ASPECT_RATIO)) return false;
  const mode = fieldData(find("376", "index"));
  if (find("376", "index").fieldType !== "SWITCH" || !Array.isArray(mode) || !mode.some(v => record(v)?.index === 1)) return false;
  for (const [id, name, minimum, maximum] of [["381", "value", 1, 31], ["259", "value", 5, 15], ["252", "megapixels", 0.5, 0.5], ["283", "value", 1.5, 1.5]] as const) {
    const data = fieldData(find(id, name)), range = Array.isArray(data) ? record(data[1]) : undefined;
    const type = id === "381" ? "INT" : "FLOAT";
    if (find(id, name).fieldType !== type || !Array.isArray(data) || data[0] !== type || !range ||
      typeof range.min !== "number" || typeof range.max !== "number" || !Number.isFinite(range.min) || !Number.isFinite(range.max) || range.min > minimum || range.max < maximum) return false;
    // 连续整数秒要求步长能够表示每一秒；不能只验证两个端点。
    if (id === "259" && (typeof range.step !== "number" || !Number.isFinite(range.step) || range.step <= 0 ||
      !Number.isSafeInteger(1 / range.step) || 1 / range.step < 1 || !Number.isInteger(range.min / range.step))) return false;
  }
  return true;
}

export function directValues(input: { references: string[]; video: string; prompt: string; sourceSeconds: number; duration: number }) {
  if (input.references.length < 1 || input.references.length > 6 || input.references.some(v => !v) || !input.video ||
    !input.prompt.trim() || !Number.isSafeInteger(input.sourceSeconds) || input.sourceSeconds < 1 || input.sourceSeconds > 31 || !isStoredVideoDuration(input.duration)) throw new Error("direct_input_invalid");
  return { ...Object.fromEntries(imageNodes.map((_, i) => [`image${i + 1}`, input.references[i] ?? "None"])),
    video: input.video, prompt: input.prompt, sourceSeconds: String(input.sourceSeconds), megapixels: "0.5", aspectRatio: DIRECT_ASPECT_RATIO,
    durationMode: "1", durationSeconds: String(input.duration), upscale: "1.5" };
}
