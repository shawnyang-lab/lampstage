import { executionMode, FORMAL_SINGLE_CALL_BACKEND, FORMAL_ORIGINAL_BACKEND } from "../execution-policy";
export const DIRECT_SINGLE_CALL_ROUTE = FORMAL_SINGLE_CALL_BACKEND;
export const LEGACY_SINGLE_CALL_ROUTE = "hypit-single-call-v1";
export const ORIGINAL_SINGLE_CALL_ROUTE = FORMAL_ORIGINAL_BACKEND;
export function configuredOriginalCallRoute(env: Partial<NodeJS.ProcessEnv> = process.env): string {
  const config = originalProductionConfig(env);
  if (executionMode(env) !== "formal" || env.VIDEO_ORIGINAL_BACKEND !== "runninghub-direct" || !config.enabled || !config.valid)
    throw new Error("original_backend_unavailable");
  return ORIGINAL_SINGLE_CALL_ROUTE;
}

/** 只在创建任务时读取默认值；恢复任务绝不重新读默认值。 */
export function configuredSingleCallRoute(env: Partial<NodeJS.ProcessEnv> = process.env): string {
  const mode = executionMode(env);
  if (mode === "closed") throw new Error("video_execution_unavailable");
  const value = env.VIDEO_DEFAULT_BACKEND?.trim();
  if (!value) { if (mode === "formal") throw new Error("single_call_backend_unavailable"); return LEGACY_SINGLE_CALL_ROUTE; }
  const entries = value.split(",").map(v => v.trim().split("="));
  if (entries.some(e => e.length !== 2 || !["single_call", "six_references", "direct_references"].includes(e[0]) ||
    !["hypit", "runninghub-direct"].includes(e[1])) || new Set(entries.map(e => e[0])).size !== entries.length) throw new Error("invalid_video_backend_config");
  const route = entries.find(e => e[0] === "single_call")?.[1] === "runninghub-direct" ? DIRECT_SINGLE_CALL_ROUTE : LEGACY_SINGLE_CALL_ROUTE;
  if (mode === "formal" && (route !== DIRECT_SINGLE_CALL_ROUTE || entries.some(e => e[0] !== "single_call"))) throw new Error("single_call_backend_unavailable");
  // acceptVideoCall也调用本函数：预检之后禁用/破坏配置不能继续落受理扣款事务。
  if (mode === "formal") { const config = directProductionConfig(env); if (!config.enabled || !config.valid) throw new Error("single_call_backend_unavailable"); }
  return route;
}

export function singleCallRoute(data: { backendId?: unknown }): "legacy" | "direct" | "invalid" {
  if (data.backendId === undefined || (typeof data.backendId === "string" && data.backendId.startsWith("hypit-"))) return "legacy";
  return data.backendId === DIRECT_SINGLE_CALL_ROUTE || data.backendId === ORIGINAL_SINGLE_CALL_ROUTE ? "direct" : "invalid";
}

/** 静态配置门禁；运行时认证和心跳由 callAvailability 另行核验。 */
export function singleCallRouteUnavailable(env: Partial<NodeJS.ProcessEnv> = process.env): boolean {
  try { if (configuredSingleCallRoute(env) === LEGACY_SINGLE_CALL_ROUTE) return false;
    const c = directProductionConfig(env); return !c.enabled || !c.valid;
  } catch { return true; }
}
import { directProductionConfig, originalProductionConfig } from "./production-config";
