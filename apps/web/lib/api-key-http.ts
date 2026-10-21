import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";

/** 账号页 API Key 管理接口的公共出口：所有响应禁止缓存（部分响应携带明文密钥）。 */
export const KEY_NO_STORE = { "Cache-Control": "no-store, private" } as const;

export function keyJson(value: unknown, status = 200) {
  return NextResponse.json(value, { status, headers: KEY_NO_STORE });
}

/**
 * 校验登录会话；非 GET/HEAD 请求另外要求同源 Origin，与 lib/billing/http.ts 的约定一致，
 * 防止同站子域或旧浏览器对重置／停用／删除等无请求体操作发起跨站伪造。
 */
export async function keyManagementUser(request: Request): Promise<{ user: { id: string } } | { response: Response }> {
  const user = await getCurrentUser();
  if (!user) return { response: keyJson({ error: "not_signed_in" }, 401) };
  if (!["GET", "HEAD"].includes(request.method)) {
    const url = new URL(request.url);
    const expected = `${url.protocol}//${request.headers.get("host") || url.host}`;
    if (request.headers.get("origin") !== expected) return { response: keyJson({ error: "invalid_origin" }, 403) };
  }
  return { user };
}
