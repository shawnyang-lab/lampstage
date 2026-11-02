import { isVideoDuration, VIDEO_DURATIONS } from "../duration";
import { createHash } from "node:crypto";
import type { RunningHubV2Application } from "../backends/runninghub-v2-protocol";

/** 官方匿名公开输入快照；启用前仍须以认证只读响应复核。 */
export const ORIGINAL_APP_ID = "2084192196529582081";
export const ORIGINAL_MAPPING_VERSION = "original-three-image-public-v1";
export const ORIGINAL_MAPPING_SOURCE = "https://www.runninghub.cn/ai-detail/2084192196529582081";
export const ORIGINAL_SCHEMA_EVIDENCE = "f77ee54c04bb61ec9c7d5f89aace877dd805e8a764086673b0ae053970a9285a";
export const ORIGINAL_ASPECT_RATIO = "9:16";

export const ORIGINAL_BINDINGS = Object.freeze([
  { inputKey: "image1", nodeId: "4", fieldName: "image" },
  { inputKey: "image2", nodeId: "19", fieldName: "image" },
  { inputKey: "image3", nodeId: "20", fieldName: "image" },
  { inputKey: "aspectRatio", nodeId: "6", fieldName: "aspect_ratio" },
  { inputKey: "durationSeconds", nodeId: "6", fieldName: "duration_seconds" },
  { inputKey: "height", nodeId: "6", fieldName: "height" },
  { inputKey: "width", nodeId: "6", fieldName: "width" },
  { inputKey: "prompt", nodeId: "7", fieldName: "prompt" },
].map(binding => Object.freeze(binding)));

const identifier = (value: unknown): value is string =>
  typeof value === "string" && /^[a-zA-Z0-9_.-]{1,80}$/.test(value);
const dimension = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 32 && value <= 4096 && value % 32 === 0;
function validDimensions(width: unknown, height: unknown): boolean {
  return dimension(width) && dimension(height) && height > width && Math.abs(width / height - 9 / 16) < 0.025;
}

export function originalApplication(accountId: string): RunningHubV2Application {
  if (!identifier(accountId)) throw new Error("original_account_invalid");
  return { accountId, appId: ORIGINAL_APP_ID, mappingVersion: ORIGINAL_MAPPING_VERSION,
    mappingEvidence: `${ORIGINAL_MAPPING_SOURCE}#${ORIGINAL_SCHEMA_EVIDENCE}`,
    instanceType: "default", bindings: ORIGINAL_BINDINGS };
}

export function originalConfiguration(accountId: string, width: number, height: number) {
  if (!validDimensions(width, height)) throw new Error("original_dimensions_invalid");
  const app = originalApplication(accountId);
  // 摘要字段与现有v2后端配置快照一致；输出尺寸作为独立冻结字段。
  const configurationDigest = createHash("sha256").update(JSON.stringify({ accountId, appId: app.appId,
    mappingVersion: app.mappingVersion, instanceType: app.instanceType, bindings: app.bindings,
    protocol: "v2-run-ai-app-v1" })).digest("hex");
  return Object.freeze({ backendId: `runninghub.v2.ai-app.${accountId}.${app.appId}.${app.mappingVersion}.${configurationDigest}`,
    applicationId: app.appId, mappingVersion: app.mappingVersion, configurationDigest, width, height });
}

export function originalValues(input: { references: string[]; prompt: string; duration: number; width: number; height: number }) {
  if (!input || !Array.isArray(input.references) || input.references.length !== 3 ||
    [...input.references].some(ref => typeof ref !== "string" || !ref.trim() || ref.trim() === "None" ||
      ref.length > 500 || /[\r\n]/.test(ref)) || new Set(input.references).size !== 3 ||
    typeof input.prompt !== "string" || !input.prompt.trim() || input.prompt.length > 10_000 ||
    !isVideoDuration(input.duration) || !validDimensions(input.width, input.height)) {
    throw new Error("original_input_invalid");
  }
  return Object.freeze({ image1: input.references[0], image2: input.references[1], image3: input.references[2],
    aspectRatio: ORIGINAL_ASPECT_RATIO, durationSeconds: String(input.duration),
    height: String(input.height), width: String(input.width), prompt: input.prompt });
}

const record = (value: unknown): Record<string, unknown> | undefined =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
function fieldData(node: Record<string, unknown>): unknown {
  try { return typeof node.fieldData === "string" ? JSON.parse(node.fieldData) : node.fieldData; }
  catch { return undefined; }
}
function supportsNumbers(node: Record<string, unknown>, type: "FLOAT" | "INT", values: readonly number[]): boolean {
  if (node.fieldType !== type) return false;
  const data = fieldData(node);
  const range = Array.isArray(data) && data[0] === type ? record(data[1]) : undefined;
  if (!range || typeof range.min !== "number" || typeof range.max !== "number" ||
    typeof range.step !== "number" || !Number.isFinite(range.min) ||
    !Number.isFinite(range.max) || !Number.isFinite(range.step) || range.step <= 0 ||
    range.min > range.max || (type === "INT" &&
      ![range.min, range.max, range.step].every(Number.isSafeInteger))) return false;
  const min = range.min, max = range.max, step = range.step;
  return values.every(value => {
    if (value < min || value > max) return false;
    if (type === "INT") return (BigInt(value) - BigInt(min)) % BigInt(step) === 0n;
    // Compare the represented value, not a quotient which approaches zero for an oversized step.
    const represented = min + Math.round((value - min) / step) * step;
    return Number.isFinite(represented) && Math.abs(represented - value) <= 1e-9 * Math.max(1, Math.abs(value));
  });
}

/** 仅匹配给定节点列表，不代表认证、权益、真实输出或商用许可已验证。 */
export function matchingOriginalPublishedSchema(value: unknown): boolean {
  if (!Array.isArray(value) || value.length !== ORIGINAL_BINDINGS.length) return false;
  const nodes = [...value].map(record);
  if (nodes.some(node => !node)) return false;
  const byTarget = new Map<string, Record<string, unknown>>();
  for (const node of nodes as Record<string, unknown>[]) {
    if (typeof node.nodeId !== "string" || typeof node.fieldName !== "string") return false;
    const key = `${node.nodeId}:${node.fieldName}`;
    if (byTarget.has(key)) return false;
    byTarget.set(key, node);
  }
  const find = (id: string, name: string) => byTarget.get(`${id}:${name}`);
  if (ORIGINAL_BINDINGS.some(binding => !find(binding.nodeId, binding.fieldName))) return false;
  // 认证响应若带 nodeName，必须与公开结构一致；通用协议允许省略此字段。
  for (const [id, name, expected] of [
    ["4", "image", "LoadImage"], ["19", "image", "LoadImage"], ["20", "image", "LoadImage"],
    ["6", "aspect_ratio", "RHMiniMaxH3Ref2VATarget"],
    ["6", "duration_seconds", "RHMiniMaxH3Ref2VATarget"],
    ["6", "height", "RHMiniMaxH3Ref2VATarget"], ["6", "width", "RHMiniMaxH3Ref2VATarget"],
    ["7", "prompt", "RHMiniMaxH3Ref2VAEncode"],
  ] as const) {
    const nodeName = find(id, name)!.nodeName;
    if (nodeName !== undefined && nodeName !== expected) return false;
  }
  if (["4", "19", "20"].some(id => find(id, "image")!.fieldType !== "IMAGE") ||
    find("7", "prompt")!.fieldType !== "STRING") return false;
  const aspect = find("6", "aspect_ratio")!;
  const data = fieldData(aspect);
  // 公开节点采用 [选项列表, 配置]；现有通用协议也有 ["COMBO", {options}] 表示法。
  const options = Array.isArray(data) && Array.isArray(data[0]) ? data[0]
    : Array.isArray(data) && data[0] === "COMBO" ? record(data[1])?.options : undefined;
  if (aspect.fieldType !== "LIST" || !Array.isArray(options) || !options.includes(ORIGINAL_ASPECT_RATIO)) return false;
  return supportsNumbers(find("6", "duration_seconds")!, "FLOAT", VIDEO_DURATIONS) &&
    // Adjacent grid points prove the stride; the last point proves the upper bound.
    supportsNumbers(find("6", "height")!, "INT", [32, 64, 4096]) &&
    supportsNumbers(find("6", "width")!, "INT", [32, 64, 4096]);
}
