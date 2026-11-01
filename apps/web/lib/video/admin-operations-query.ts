import { Prisma } from "@prisma/client";
import { activeOperationStatuses } from "./admin-operations";

export function operationsQuery(params: URLSearchParams) {
  const text = (name: string) => params.get(name)?.trim() || null;
  const q = text("q"), scope = text("scope") ?? (q ? "all" : "active"), status = text("status");
  const page = Number(text("page") ?? 0);
  if (!["active", "all", "history"].includes(scope) || !Number.isSafeInteger(page) || page < 0 || page > 100000) throw new Error("invalid_query");
  const terms: Prisma.Sql[] = [];
  const providerMatch = (value: string) => Prisma.sql`(data #>> '{directBinding,taskId}' = ${value}
    OR data #>> '{singleCall,provider_task_id}' = ${value} OR data #>> '{singleCall,directBinding,taskId}' = ${value}
    OR EXISTS (SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(data #> '{directAttempts,failures}') = 'array'
      THEN data #> '{directAttempts,failures}' ELSE '[]'::jsonb END) attempt WHERE attempt #>> '{binding,taskId}' = ${value})
    OR EXISTS (SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(data->'segments') = 'array' THEN data->'segments' ELSE '[]'::jsonb END) segment
      WHERE segment->>'providerTaskId' = ${value} OR EXISTS (SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(segment->'history') = 'array'
        THEN segment->'history' ELSE '[]'::jsonb END) history WHERE history->>'providerTaskId' = ${value})))`;
  if (q) terms.push(Prisma.sql`(id = ${q} OR data #>> '{singleCall,request_id}' = ${q} OR ${providerMatch(q)})`);
  for (const name of ["q", "platform_task_id", "request_id", "provider_task_id", "account_id"]) {
    const value = text(name);
    if (value && (value.length > 256 || !/^[A-Za-z0-9._:-]+$/.test(value))) throw new Error("invalid_query");
  }
  if (text("platform_task_id")) terms.push(Prisma.sql`id = ${text("platform_task_id")}`);
  if (text("request_id")) terms.push(Prisma.sql`data #>> '{singleCall,request_id}' = ${text("request_id")}`);
  if (text("provider_task_id")) terms.push(providerMatch(text("provider_task_id")!));
  if (text("account_id")) {
    const account = text("account_id");
    terms.push(Prisma.sql`(data #>> '{directBinding,accountId}' = ${account} OR data #>> '{singleCall,directBinding,accountId}' = ${account}
      OR EXISTS (SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(data #> '{directAttempts,failures}') = 'array'
        THEN data #> '{directAttempts,failures}' ELSE '[]'::jsonb END) attempt WHERE attempt #>> '{binding,accountId}' = ${account})
      OR EXISTS (SELECT 1 FROM "VideoPermit" permit WHERE permit.job_id = "VideoJob".id AND permit.account_id = ${account}))`);
  }
  if (scope === "active") terms.push(Prisma.sql`status IN (${Prisma.join(activeOperationStatuses)})`);
  if (scope === "history") terms.push(Prisma.sql`status NOT IN (${Prisma.join(activeOperationStatuses)})`);
  if (status) {
    if (!/^[a-z_]{1,40}$/.test(status)) throw new Error("invalid_query");
    terms.push(Prisma.sql`status = ${status}`);
  }
  // 按任务创建时间筛选；不将任意历史 JSON 时间强转为 SQL 时间导致整页失败。
  for (const [name, lower] of [["created_from", true], ["created_to", false]] as const) {
    const value = text(name);
    if (!value) continue;
    if (!Number.isFinite(Date.parse(value))) throw new Error("invalid_query");
    terms.push(lower ? Prisma.sql`created_at >= ${new Date(value)}` : Prisma.sql`created_at <= ${new Date(value)}`);
  }
  const where = terms.length ? Prisma.join(terms, " AND ") : Prisma.sql`TRUE`;
  return { page, scope, sql: Prisma.sql`SELECT id FROM "VideoJob" WHERE ${where} ORDER BY created_at DESC, id DESC LIMIT 51 OFFSET ${page * 50}` };
}
