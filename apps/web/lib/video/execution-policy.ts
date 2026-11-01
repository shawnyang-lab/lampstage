import { Prisma } from "@prisma/client";

export const FORMAL_SINGLE_CALL_BACKEND = "runninghub-direct:single_call:v1";
export const FORMAL_ORIGINAL_BACKEND = "runninghub-direct:original_images:v2";
type Environment = Partial<NodeJS.ProcessEnv>;

/** 未声明的部署不执行视频；历史行为仅供显式、隔离的离线测试。 */
export function executionMode(env: Environment = process.env): "formal" | "legacy-test" | "closed" {
  if (env.VIDEO_EXECUTION_MODE === "formal") return "formal";
  if (env.NODE_ENV === "test" && env.VIDEO_EXECUTION_MODE === "legacy-test") return "legacy-test";
  return "closed";
}
export function legacyExecutionAllowed(env: Environment = process.env) { return executionMode(env) === "legacy-test"; }
export class VideoExecutionPolicyError extends Error {
  constructor(public code: "video_execution_unavailable" | "legacy_execution_disabled", public status: number) { super(code); }
}
export function assertFormalStartup(env: Environment = process.env) {
  if (executionMode(env) !== "formal") throw new VideoExecutionPolicyError("video_execution_unavailable", 503);
}
export function legacyMutationDenial(env: Environment = process.env) {
  if (legacyExecutionAllowed(env)) return null;
  return { ok: false as const, status: executionMode(env) === "formal" ? 409 : 503,
    body: { error: executionMode(env) === "formal" ? "legacy_execution_disabled" : "video_execution_unavailable" } };
}
export function assertLegacyMutation(env: Environment = process.env) {
  const denied = legacyMutationDenial(env);
  if (denied) throw new VideoExecutionPolicyError(denied.body.error as VideoExecutionPolicyError["code"], denied.status);
}
function record(value: unknown): value is Record<string, unknown> { return Boolean(value) && typeof value === "object" && !Array.isArray(value); }
export function isFormalVideoData(value: unknown): boolean {
  if (!record(value) || value.generationMode !== "single_call" || !record(value.singleCall) || value.singleCall.kind !== "single_call") return false;
  const call = value.singleCall;
  return (value.backendId === FORMAL_SINGLE_CALL_BACKEND && call.version === 1 &&
    (!record(call.input) || (!("mode" in call.input) && !("input_contract" in call.input)))) ||
    (value.backendId === FORMAL_ORIGINAL_BACKEND && call.version === 2 && !("motion" in call) && record(call.input) &&
      call.input.mode === "original_images" && call.input.input_contract === "video-call-input@2");
}
export function assertExecutableData(data: unknown, env: Environment = process.env) {
  const mode = executionMode(env);
  if (mode === "legacy-test" || (mode === "formal" && isFormalVideoData(data))) return;
  throw new VideoExecutionPolicyError(mode === "formal" ? "legacy_execution_disabled" : "video_execution_unavailable", mode === "formal" ? 409 : 503);
}
/** 同一范围用于领取、过期扫描、CAS、心跳与延迟再排队，不能只过滤SELECT。 */
export function executionJobScope(env: Environment = process.env): Prisma.VideoJobWhereInput {
  if (legacyExecutionAllowed(env)) return {};
  assertFormalStartup(env);
  return { AND: [
    { source_mode: { in: ["reference_video", "original_images"] } },
    { data: { path: ["generationMode"], equals: "single_call" } },
    { OR: [
      { AND: [{ source_mode: "reference_video" }, { source_asset_id: { not: null } },
        { data: { path: ["backendId"], equals: FORMAL_SINGLE_CALL_BACKEND } }, { data: { path: ["singleCall", "version"], equals: 1 } },
        { data: { path: ["singleCall", "input", "mode"], equals: Prisma.DbNull } },
        { data: { path: ["singleCall", "input", "input_contract"], equals: Prisma.DbNull } }] },
      { AND: [{ source_mode: "original_images" }, { source_asset_id: null },
        { data: { path: ["backendId"], equals: FORMAL_ORIGINAL_BACKEND } }, { data: { path: ["singleCall", "version"], equals: 2 } },
        { data: { path: ["singleCall", "input", "mode"], equals: "original_images" } },
        { data: { path: ["singleCall", "input", "input_contract"], equals: "video-call-input@2" } },
        { data: { path: ["singleCall", "motion"], equals: Prisma.DbNull } }] },
    ] },
    { data: { path: ["singleCall", "kind"], equals: "single_call" } },
    { phase: { in: ["render", "reconcile"] } },
  ] };
}
