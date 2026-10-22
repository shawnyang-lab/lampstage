import { PUBLIC_TEXT, VENDOR_TERM_PATTERN } from "./public-vocabulary";

// Keep account migration details in private diagnostics; the client receives a stable code.
export function isProviderMigrationError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  return /已迁移|migrated/i.test(message) && /openlux\.ai/i.test(message);
}

/**
 * 对外失败原因（S6）：迁移类错误给固定提示；含供应商词、URL 或原始 HTTP 响应文本的
 * 一律换成平台通用说法。完整原文仍保存在 failure_reason，仅后台可见。
 */
export function publicGenerationFailure(reason: string | null): string | null {
  if (reason === null) return null;
  if (isProviderMigrationError(reason)) return "图片服务账号已迁移，请管理员更新图片配置后重试。";
  if (VENDOR_TERM_PATTERN.test(reason) || /https?:\/\/|\{|<html/i.test(reason)) return PUBLIC_TEXT.imageGenerationFailed;
  return reason;
}
