import { AgentReadError, assertReadId, type ListCursor, type ListKind, type PageRequest } from "./contracts";

const KINDS: readonly ListKind[] = ["assets", "threads", "runs", "artifacts"];
const BASE64URL = /^[A-Za-z0-9_-]+$/;

function invalidCursor(): never { throw new AgentReadError("invalid_cursor"); }
function invalidQuery(): never { throw new AgentReadError("invalid_query"); }

function isKind(value: unknown): value is ListKind {
  return typeof value === "string" && KINDS.includes(value as ListKind);
}

function checkedCursor(value: unknown, kind?: ListKind): ListCursor {
  if (value === null || typeof value !== "object" || Array.isArray(value)) invalidCursor();
  const record = value as Record<string, unknown>;
  if (record.v !== 1 || !isKind(record.kind) || (kind && record.kind !== kind)) invalidCursor();
  try { assertReadId(record.id); } catch { invalidCursor(); }
  const dated = record.kind === "assets" || record.kind === "threads";
  const keys = Object.keys(record);
  const expected = dated ? ["v", "kind", "id", "createdAt"] : ["v", "kind", "id"];
  if (keys.length !== expected.length || expected.some((key) => !Object.hasOwn(record, key))) invalidCursor();
  if (dated) {
    if (typeof record.createdAt !== "string") invalidCursor();
    try {
      if (new Date(record.createdAt).toISOString() !== record.createdAt) invalidCursor();
    } catch { invalidCursor(); }
    return { v: 1, kind: record.kind, id: record.id as string, createdAt: record.createdAt };
  }
  return { v: 1, kind: record.kind, id: record.id as string };
}

export function encodeCursor(cursor: ListCursor): string {
  const valid = checkedCursor(cursor);
  const encoded = Buffer.from(JSON.stringify(valid), "utf8").toString("base64url");
  if (encoded.length > 512) invalidCursor();
  return encoded;
}

export function decodeCursor(raw: string, kind: ListKind): ListCursor {
  if (!isKind(kind) || typeof raw !== "string" || raw.length === 0 || raw.length > 512 || !BASE64URL.test(raw)) invalidCursor();
  try {
    const bytes = Buffer.from(raw, "base64url");
    // Node 的 base64 解码会容忍非规范余位，必须做字节级回编码核对。
    if (bytes.toString("base64url") !== raw) invalidCursor();
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    const parsed: unknown = JSON.parse(text);
    const valid = checkedCursor(parsed, kind);
    // 固定字段顺序也防止重复键、空白与其他可解码却非规范的 JSON。
    if (JSON.stringify(valid) !== text) invalidCursor();
    return valid;
  } catch { invalidCursor(); }
}

function queryPairs(url: string): Array<[string, string]> {
  let search: string;
  try { search = new URL(url).search.slice(1); } catch { invalidQuery(); }
  if (!search) return [];
  return search.split("&").map((pair) => {
    if (!pair) invalidQuery();
    const divider = pair.indexOf("=");
    const rawKey = divider < 0 ? pair : pair.slice(0, divider);
    const rawValue = divider < 0 ? "" : pair.slice(divider + 1);
    try {
      return [decodeURIComponent(rawKey.replace(/\+/g, " ")), decodeURIComponent(rawValue.replace(/\+/g, " "))];
    } catch { invalidQuery(); }
  });
}

export function assertPage(page: PageRequest, kind: ListKind): void {
  if (!isKind(kind) || !page || !Number.isInteger(page.limit) || page.limit < 1 || page.limit > 50) invalidQuery();
  if (page.cursor !== null) checkedCursor(page.cursor, kind);
}

export function parsePageQuery(url: string, kind: ListKind): PageRequest {
  if (!isKind(kind)) invalidQuery();
  let limit = 20;
  let cursor: ListCursor | null = null;
  const seen = new Set<string>();
  for (const [key, value] of queryPairs(url)) {
    if ((key !== "limit" && key !== "cursor") || seen.has(key)) invalidQuery();
    seen.add(key);
    if (key === "limit") {
      if (!/^[1-9][0-9]*$/.test(value)) invalidQuery();
      limit = Number(value);
      if (!Number.isInteger(limit) || limit > 50) invalidQuery();
    } else {
      cursor = decodeCursor(value, kind);
    }
  }
  const page = { limit, cursor };
  assertPage(page, kind);
  return page;
}

export function parseContentQuery(url: string): { download: boolean } {
  const pairs = queryPairs(url);
  if (pairs.length === 0) return { download: false };
  if (pairs.length !== 1 || pairs[0][0] !== "download" || pairs[0][1] !== "1") invalidQuery();
  return { download: true };
}
