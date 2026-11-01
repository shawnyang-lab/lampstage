import { legacyMutationDenial } from "./execution-policy";

/** 路由在认证后、读取制作参数及任何数据库写入前使用；服务层另外复核。 */
export function legacyMutationResponse(): Response | null {
  const denied = legacyMutationDenial();
  return denied ? Response.json(denied.body, { status: denied.status, headers: { "Cache-Control": "private, no-store" } }) : null;
}
