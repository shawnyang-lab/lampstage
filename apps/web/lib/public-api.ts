import { NextResponse } from "next/server";
import { authenticateApiKeyDetailed, type ApiKeyFailure } from "@/lib/api-key";

export function apiJson(value: unknown, init?: ResponseInit) {
  const headers = new Headers(init?.headers);
  headers.set("Cache-Control", "no-store");
  return NextResponse.json(value, { ...init, headers });
}

/**
 * 鉴权失败时给调用方的提示。
 * 兼容性：已分发的 WorkBuddy 专家包按固定错误码判断（invalid_api_key = 受理前拒绝、可安全不重试），
 * 因此 401 时 error 仍固定为 invalid_api_key，具体原因放在新增的 reason 字段与 message 中。
 */
const FAILURE_MESSAGES: Record<ApiKeyFailure, string> = {
  invalid_api_key: "请在 Authorization: Bearer <key> 中提供有效的 API Key。",
  api_key_disabled: "该 API Key 已停用，请在 Lampstage 账号页重新启用或换用其他 Key。",
  api_key_expired: "该 API Key 已过期，请在 Lampstage 账号页修改有效期或换用其他 Key。",
  api_key_usage_limit_reached: "该 API Key 的调用次数已用完，请在 Lampstage 账号页提高上限或换用其他 Key。",
  auth_unavailable: "API 鉴权服务暂时不可用，请稍后重试。",
};

export const API_KEY_CREDIT_LIMIT_MESSAGE = "该 API Key 的 Token 额度不足以完成本次任务，请在 Lampstage 账号页提高额度或换用其他 Key。本次未扣费。";

export async function requireApiUser(request: Request) {
  const result = await authenticateApiKeyDetailed(request);
  if (!result.ok) {
    const message = FAILURE_MESSAGES[result.reason];
    if (result.reason === "auth_unavailable") {
      return { response: apiJson({ error: "unavailable", reason: result.reason, message }, { status: 503 }) } as const;
    }
    return { response: apiJson({ error: "invalid_api_key", reason: result.reason, message }, { status: 401 }) } as const;
  }
  return { auth: { key: result.key, user: result.user } } as const;
}
