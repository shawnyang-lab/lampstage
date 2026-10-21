import assert from "node:assert/strict";
import test from "node:test";
import { AgentReadError, type ListCursor, type ListKind } from "../../lib/agent-session/read/contracts";
import { assertPage, decodeCursor, encodeCursor, parseContentQuery, parsePageQuery } from "../../lib/agent-session/read/pagination";

const date = "2026-10-17T00:00:00.000Z";
const allKinds: ListKind[] = ["assets", "threads", "runs", "artifacts"];

function code(expected: "invalid_cursor" | "invalid_query") {
  return (error: unknown) => error instanceof AgentReadError && error.code === expected;
}

function rawCursor(value: unknown): string {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
}

test("游标四种列表可往返，但不可跨列表使用", () => {
  for (const kind of allKinds) {
    const cursor: ListCursor = kind === "assets" || kind === "threads"
      ? { v: 1, kind, id: "safe_ID-123", createdAt: date }
      : { v: 1, kind, id: "safe_ID-123" };
    const encoded = encodeCursor(cursor);
    assert.equal(encoded, rawCursor(cursor));
    assert.deepEqual(decodeCursor(encoded, kind), cursor);
    for (const other of allKinds.filter((item) => item !== kind)) {
      assert.throws(() => decodeCursor(encoded, other), code("invalid_cursor"));
    }
  }
});

test("游标拒绝非精确日期、字段差异和 ID 注入", () => {
  const bad = [
    { v: 1, kind: "assets", id: "ok", createdAt: "2026-10-17T00:00:00Z" },
    { v: 1, kind: "threads", id: "ok", createdAt: "2026-10-17T00:00:00.000+00:00" },
    { v: 1, kind: "assets", id: "ok", createdAt: "not-a-date" },
    { v: 1, kind: "assets", id: "ok" },
    { v: 1, kind: "runs", id: "ok", createdAt: date },
    { v: 2, kind: "runs", id: "ok" },
    { v: 1, kind: "runs", id: "ok", extra: true },
    { v: 1, kind: "runs", id: "x' OR 1=1 --" },
    { v: 1, kind: "artifacts", id: "" },
    { v: 1, kind: "artifacts", id: "x".repeat(129) },
  ];
  for (const item of bad) {
    const kind = item.kind as ListKind;
    assert.throws(() => decodeCursor(rawCursor(item), kind), code("invalid_cursor"));
    assert.throws(() => encodeCursor(item as ListCursor), code("invalid_cursor"));
  }
});

test("游标拒绝非规范 base64url、非法 UTF-8 和非规范 JSON", () => {
  const good = rawCursor({ v: 1, kind: "runs", id: "xx" });
  const bytes = Buffer.from(good, "base64url");
  const first = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_".indexOf(good.at(-1)!);
  const alt = good.slice(0, -1) + "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"[first ^ 1];
  assert.deepEqual(Buffer.from(alt, "base64url"), bytes); // 只改末尾未使用余位
  for (const raw of ["", "a".repeat(513), `${good}=`, `${good}+`, alt,
    Buffer.from([0xff]).toString("base64url"),
    Buffer.from('{"kind":"runs","v":1,"id":"x"}').toString("base64url"),
    Buffer.from('{"v":1,"kind":"runs","id":"x","id":"x"}').toString("base64url")]) {
    assert.throws(() => decodeCursor(raw, "runs"), code("invalid_cursor"));
  }
});

test("列表查询仅接受 limit 和 cursor，数值边界明确", () => {
  assert.deepEqual(parsePageQuery("https://example.test/api/agent/assets", "assets"), { limit: 20, cursor: null });
  for (const limit of [1, 20, 50]) {
    assert.deepEqual(parsePageQuery(`https://example.test/?limit=${limit}`, "assets"), { limit, cursor: null });
  }
  const cursor = encodeCursor({ v: 1, kind: "assets", id: "a", createdAt: date });
  assert.deepEqual(parsePageQuery(`https://example.test/?cursor=${cursor}&limit=7`, "assets"),
    { limit: 7, cursor: { v: 1, kind: "assets", id: "a", createdAt: date } });
  for (const query of ["limit=0", "limit=51", "limit=-1", "limit=01", "limit=1.0", "limit=+1", "limit=1e1", "limit=", "limit=1&limit=2", "offset=0", "sort=id", "limit=1&foo=x", "limit=%GG", "limit=%FF", "cursor=%GG", "cursor=%FF"]) {
    assert.throws(() => parsePageQuery(`https://example.test/?${query}`, "assets"), code("invalid_query"), query);
  }
  for (const query of ["cursor=", "cursor=a", `cursor=${encodeCursor({ v: 1, kind: "runs", id: "x" })}`]) {
    assert.throws(() => parsePageQuery(`https://example.test/?${query}`, "assets"), code("invalid_cursor"), query);
  }
});

test("内容查询只接受一个 download=1", () => {
  assert.deepEqual(parseContentQuery("https://example.test/content"), { download: false });
  assert.deepEqual(parseContentQuery("https://example.test/content?download=1"), { download: true });
  for (const query of ["download=", "download=0", "download=true", "download=1&download=1", "width=100", "download=%GG", "download=%FF", "download=1&foo=x"]) {
    assert.throws(() => parseContentQuery(`https://example.test/content?${query}`), code("invalid_query"), query);
  }
});

test("assertPage 校验 limit 和当前列表的游标", () => {
  assert.doesNotThrow(() => assertPage({ limit: 50, cursor: null }, "runs"));
  assert.throws(() => assertPage({ limit: 0, cursor: null }, "runs"), code("invalid_query"));
  assert.throws(() => assertPage({ limit: 1.5, cursor: null }, "runs"), code("invalid_query"));
  assert.throws(() => assertPage({ limit: 1, cursor: { v: 1, kind: "assets", id: "x", createdAt: date } }, "runs"), code("invalid_cursor"));
});
