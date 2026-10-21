import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { requestAsyncStorage, type RequestStore } from "next/dist/client/components/request-async-storage.external";
import { POST as createKey } from "../../app/api/account/api-keys/route";
import { GET as copyKey } from "../../app/api/account/api-keys/[id]/route";
import { PATCH as updateKey, DELETE as deleteKey } from "../../app/api/account/api-keys/[id]/route";
import { POST as resetKey } from "../../app/api/account/api-keys/[id]/reset/route";
import { POST as deactivateKey } from "../../app/api/account/api-keys/[id]/deactivate/route";
import { POST as activateKey } from "../../app/api/account/api-keys/[id]/activate/route";
import { authenticateApiKey, decryptApiKey, encryptApiKey, generateApiKey } from "../../lib/api-key";
import { prisma } from "../../lib/db";
import { requireApiUser } from "../../lib/public-api";

type Row = {
  id: string;
  user_id: string;
  name: string;
  key_prefix: string;
  key_hash: string;
  secret_ciphertext: string | null;
  usage_count: number;
  usage_limit: number | null;
  created_at: Date;
  last_used_at: Date | null;
  revoked_at: Date | null;
  expires_at: Date | null;
};

function fixture(t: TestContext, options: { signedIn?: boolean; row?: Row } = {}) {
  process.env.API_KEY_ENCRYPTION_SECRET = "unit-test-api-key-encryption-secret";
  const generated = generateApiKey();
  const row: Row = options.row ?? {
    id: "key-1", user_id: "owner", name: "WorkBuddy", key_prefix: generated.prefix,
    key_hash: generated.hash, secret_ciphertext: encryptApiKey(generated.secret), usage_count: 0,
    usage_limit: 3, created_at: new Date("2026-01-01T00:00:00Z"), last_used_at: null,
    revoked_at: null, expires_at: new Date("2099-01-01T00:00:00Z"),
  };
  const rows = [row];
  t.mock.method(requestAsyncStorage, "getStore", () => ({
    cookies: { get: () => options.signedIn === false ? undefined : { name: "lamp_session", value: "test-session" } },
  }) as unknown as RequestStore);
  const replace = (model: object, method: string, implementation: (...args: any[]) => unknown) => {
    const delegate = model as Record<string, (...args: any[]) => Promise<unknown>>;
    const original = delegate[method];
    delegate[method] = async (...args) => implementation(...args);
    t.after(() => { delegate[method] = original; });
  };
  replace(prisma.session, "findUnique", () => ({ id: "test-session", user_id: "owner", expires_at: new Date("2099-01-01"), user: { id: "owner" } }));
  replace(prisma.apiKey, "findMany", () => rows);
  replace(prisma.apiKey, "count", () => rows.filter(value => !value.revoked_at).length);
  replace(prisma.apiKey, "findUnique", (query: { where: { key_hash?: string; id?: string } }) => rows.find(value =>
    (query.where.key_hash ? value.key_hash === query.where.key_hash : value.id === query.where.id)) ?? null);
  replace(prisma.apiKey, "findFirst", (query: { where: { id: string; user_id: string } }) => rows.find(value => value.id === query.where.id && value.user_id === query.where.user_id) ?? null);
  replace(prisma.apiKey, "create", (query: { data: Omit<Row, "created_at" | "last_used_at" | "revoked_at"> }) => {
    const created = { ...query.data, created_at: new Date(), last_used_at: null, revoked_at: null } as Row;
    rows.unshift(created);
    return created;
  });
  replace(prisma.apiKey, "update", (query: { where: { id: string }; data: Partial<Row> }) => {
    const value = rows.find(item => item.id === query.where.id);
    if (!value) throw new Error("missing");
    Object.assign(value, query.data);
    return value;
  });
  replace(prisma.apiKey, "updateMany", (query: { where: { id: string; user_id?: string; key_hash?: string; revoked_at?: null | { not: null }; usage_count?: { lt: number } }; data: Partial<Row> }) => {
    const revoked = query.where.revoked_at;
    const value = rows.find(item => item.id === query.where.id && (!query.where.user_id || item.user_id === query.where.user_id)
      && (!query.where.key_hash || item.key_hash === query.where.key_hash)
      && (revoked === undefined || (revoked === null ? item.revoked_at === null : item.revoked_at !== null))
      && (!query.where.usage_count || item.usage_count < query.where.usage_count.lt));
    if (!value) return { count: 0 };
    if (query.data.usage_count && typeof query.data.usage_count === "object" && "increment" in query.data.usage_count) value.usage_count += Number((query.data.usage_count as { increment: number }).increment);
    Object.assign(value, Object.fromEntries(Object.entries(query.data).filter(([key]) => key !== "usage_count")));
    return { count: 1 };
  });
  replace(prisma.apiKey, "deleteMany", (query: { where: { id: string; user_id: string } }) => {
    const before = rows.length;
    for (let i = rows.length - 1; i >= 0; i--) if (rows[i].id === query.where.id && rows[i].user_id === query.where.user_id) rows.splice(i, 1);
    return { count: before - rows.length };
  });
  // 严格上限使用 $transaction + 用户行锁；测试中直接把同一个 prisma 当作事务客户端。
  const client = prisma as unknown as Record<string, unknown>;
  const originalTransaction = client.$transaction;
  const originalQueryRaw = client.$queryRaw;
  client.$transaction = async (fn: (tx: unknown) => unknown) => fn(prisma);
  client.$queryRaw = async () => [{ id: "owner" }];
  t.after(() => { client.$transaction = originalTransaction; client.$queryRaw = originalQueryRaw; });
  return { row, rows, generated };
}

const request = (body?: unknown) => new Request("https://lampstage.com/api/account/api-keys/key-1", {
  method: body === undefined ? "GET" : "PATCH", headers: body === undefined ? {} : { "content-type": "application/json", origin: "https://lampstage.com" },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});

test("encrypted key can be decrypted for repeat copy and reset keeps management metadata", async t => {
  const f = fixture(t);
  const copied = await copyKey(request(), { params: { id: f.row.id } });
  assert.equal(copied.status, 200);
  // 复制接口返回明文供浏览器写入剪贴板（2026-10-21 用户确认按 SPEC 修正：原断言对返回值再解密有误）。
  assert.equal((await copied.json()).key, f.generated.secret);
  assert.match(copied.headers.get("cache-control") ?? "", /no-store/);

  const before = { name: f.row.name, usage_limit: f.row.usage_limit, expires_at: f.row.expires_at };
  const reset = await resetKey(new Request("https://lampstage.com/api/account/api-keys/key-1/reset", { method: "POST", headers: { origin: "https://lampstage.com" } }), { params: { id: f.row.id } });
  assert.equal(reset.status, 200);
  const resetBody = await reset.json();
  assert.notEqual(resetBody.key, f.generated.secret);
  assert.deepEqual({ name: f.row.name, usage_limit: f.row.usage_limit, expires_at: f.row.expires_at }, before);
  assert.equal(await authenticateApiKey(new Request("https://lampstage.com/api/v1/account/usage", { headers: { authorization: `Bearer ${f.generated.secret}` } })), null);
});

test("successful authentication increments usage and enforces usage limit and expiry atomically", async t => {
  const f = fixture(t);
  const makeRequest = () => new Request("https://lampstage.com/api/v1/account/usage", { headers: { authorization: `Bearer ${f.generated.secret}` } });
  assert.ok(await authenticateApiKey(makeRequest()));
  assert.ok(await authenticateApiKey(makeRequest()));
  assert.ok(await authenticateApiKey(makeRequest()));
  assert.equal(await authenticateApiKey(makeRequest()), null);
  f.row.usage_count = 0;
  f.row.usage_limit = null;
  f.row.expires_at = new Date("2000-01-01T00:00:00Z");
  assert.equal(await authenticateApiKey(makeRequest()), null);
});

test("unlimited keys still authenticate when the usage write fails, and count usage in the background", async t => {
  const f = fixture(t);
  f.row.usage_limit = null;
  const makeRequest = () => new Request("https://lampstage.com/api/v1/account/usage", { headers: { authorization: `Bearer ${f.generated.secret}` } });
  const original = prisma.apiKey.update;
  let writes = 0;
  (prisma.apiKey as unknown as { update: () => Promise<never> }).update = async () => { writes++; throw new Error("db write unavailable"); };
  t.after(() => { (prisma.apiKey as unknown as { update: typeof original }).update = original; });
  assert.ok(await authenticateApiKey(makeRequest()));
  assert.equal(writes, 1);
});

test("account owner can modify, deactivate, activate, and permanently delete only their own key", async t => {
  const f = fixture(t);
  const updated = await updateKey(request({ name: "Production", usage_limit: 20, expires_at: null }), { params: { id: f.row.id } });
  assert.equal(updated.status, 200);
  assert.equal(f.row.name, "Production");
  assert.equal(f.row.usage_limit, 20);
  assert.equal(f.row.expires_at, null);
  const deactivated = await deactivateKey(new Request("https://lampstage.com/api/account/api-keys/key-1/deactivate", { method: "POST", headers: { origin: "https://lampstage.com" } }), { params: { id: f.row.id } });
  assert.equal(deactivated.status, 200);
  assert.ok(f.row.revoked_at);
  const activated = await activateKey(new Request("https://lampstage.com/api/account/api-keys/key-1/activate", { method: "POST", headers: { origin: "https://lampstage.com" } }), { params: { id: f.row.id } });
  assert.equal(activated.status, 200);
  assert.equal(f.row.revoked_at, null);
  const deleted = await deleteKey(new Request("https://lampstage.com/api/account/api-keys/key-1", { method: "DELETE", headers: { origin: "https://lampstage.com" } }), { params: { id: f.row.id } });
  assert.equal(deleted.status, 200);
  assert.equal(f.rows.length, 0);
});

test("creation persists encrypted secret and requested limits", async t => {
  const f = fixture(t);
  const response = await createKey(new Request("https://lampstage.com/api/account/api-keys", {
    method: "POST", headers: { "content-type": "application/json", origin: "https://lampstage.com" },
    body: JSON.stringify({ name: "CI", usage_limit: 12, expires_at: "2099-01-01T00:00:00.000Z" }),
  }));
  assert.equal(response.status, 201);
  const body = await response.json();
  assert.equal(body.credential.name, "CI");
  assert.equal(f.rows[0].usage_limit, 12);
  assert.equal(decryptApiKey(f.rows[0].secret_ciphertext), body.key);
  assert.equal(body.credential.copyable, true);
  assert.equal("secret_ciphertext" in body.credential, false);
});

test("without the encryption secret, creation still succeeds but the key is not copyable", async t => {
  const f = fixture(t);
  delete process.env.API_KEY_ENCRYPTION_SECRET;
  t.mock.method(console, "warn", () => undefined);
  const response = await createKey(new Request("https://lampstage.com/api/account/api-keys", {
    method: "POST", headers: { "content-type": "application/json", origin: "https://lampstage.com" }, body: JSON.stringify({ name: "NoSecret" }),
  }));
  assert.equal(response.status, 201);
  const body = await response.json();
  assert.equal(body.credential.copyable, false);
  assert.equal(f.rows[0].secret_ciphertext, null);
  assert.ok(await authenticateApiKey(new Request("https://lampstage.com/api/v1/account/usage", { headers: { authorization: `Bearer ${body.key}` } })));
  const copied = await copyKey(request(), { params: { id: f.rows[0].id } });
  assert.equal(copied.status, 409);
  assert.deepEqual(await copied.json(), { error: "secret_unavailable_reset_required" });
});

test("another account's key cannot be copied, edited, reset, deactivated or deleted", async t => {
  const f = fixture(t);
  f.row.user_id = "another-user";
  const params = { params: { id: f.row.id } };
  const post = () => new Request("https://lampstage.com/api/account/api-keys/key-1/x", { method: "POST", headers: { origin: "https://lampstage.com" } });
  assert.equal((await copyKey(request(), params)).status, 404);
  assert.equal((await updateKey(request({ name: "Hijack" }), params)).status, 404);
  assert.equal((await resetKey(post(), params)).status, 404);
  assert.equal((await deactivateKey(post(), params)).status, 404);
  assert.equal((await deleteKey(new Request("https://lampstage.com/api/account/api-keys/key-1", { method: "DELETE", headers: { origin: "https://lampstage.com" } }), params)).status, 404);
  assert.equal(f.rows.length, 1);
  assert.equal(f.row.name, "WorkBuddy");
  assert.equal(f.row.revoked_at, null);
});

test("invalid limits and past expiry are rejected on create and update", async t => {
  fixture(t);
  const create = (body: unknown) => createKey(new Request("https://lampstage.com/api/account/api-keys", {
    method: "POST", headers: { "content-type": "application/json", origin: "https://lampstage.com" }, body: JSON.stringify(body),
  }));
  assert.equal((await create({ usage_limit: 0 })).status, 400);
  assert.equal((await create({ usage_limit: 1.5 })).status, 400);
  assert.equal((await create({ expires_at: "2000-01-01T00:00:00Z" })).status, 400);
  assert.equal((await updateKey(request({ usage_limit: -1 }), { params: { id: "key-1" } })).status, 400);
  assert.equal((await updateKey(request({ name: "  " }), { params: { id: "key-1" } })).status, 400);
  assert.equal((await updateKey(request({}), { params: { id: "key-1" } })).status, 400);
});

test("state-changing key requests from another origin are rejected", async t => {
  const f = fixture(t);
  const foreign = { origin: "https://evil.example" };
  const params = { params: { id: f.row.id } };
  assert.equal((await resetKey(new Request("https://lampstage.com/api/account/api-keys/key-1/reset", { method: "POST", headers: foreign }), params)).status, 403);
  assert.equal((await deactivateKey(new Request("https://lampstage.com/api/account/api-keys/key-1/deactivate", { method: "POST" }), params)).status, 403);
  assert.equal((await deleteKey(new Request("https://lampstage.com/api/account/api-keys/key-1", { method: "DELETE", headers: foreign }), params)).status, 403);
  assert.equal(f.rows.length, 1);
  assert.equal(f.row.revoked_at, null);
  assert.equal(f.row.key_hash, f.generated.hash);
});

test("active key limit is enforced for create and activate", async t => {
  const f = fixture(t);
  for (let i = 0; i < 9; i++) f.rows.push({ ...f.row, id: `extra-${i}`, key_hash: `hash-${i}` });
  const disabled = { ...f.row, id: "disabled-key", key_hash: "hash-disabled", revoked_at: new Date() };
  f.rows.push(disabled);
  const created = await createKey(new Request("https://lampstage.com/api/account/api-keys", {
    method: "POST", headers: { "content-type": "application/json", origin: "https://lampstage.com" }, body: JSON.stringify({ name: "Eleventh" }),
  }));
  assert.equal(created.status, 409);
  assert.deepEqual(await created.json(), { error: "key_limit_reached" });
  const activated = await activateKey(new Request("https://lampstage.com/api/account/api-keys/disabled-key/activate", { method: "POST", headers: { origin: "https://lampstage.com" } }), { params: { id: "disabled-key" } });
  assert.equal(activated.status, 409);
  assert.ok(disabled.revoked_at);
  assert.equal(f.rows.length, 11);
});

test("public API reports why a key was rejected while keeping the invalid_api_key code", async t => {
  const f = fixture(t);
  const call = async () => {
    const result = await requireApiUser(new Request("https://lampstage.com/api/v1/account/usage", { headers: { authorization: `Bearer ${f.generated.secret}` } }));
    if (!result.response) return { status: 200, body: {} as Record<string, unknown> };
    return { status: result.response.status, body: await result.response.json() as Record<string, unknown> };
  };
  f.row.usage_limit = 1;
  assert.equal((await call()).status, 200);
  assert.deepEqual((({ error, reason }) => ({ error, reason }))((await call()).body), { error: "invalid_api_key", reason: "api_key_usage_limit_reached" });
  f.row.usage_limit = null;
  f.row.expires_at = new Date("2000-01-01T00:00:00Z");
  const expired = await call();
  assert.equal(expired.status, 401);
  assert.equal(expired.body.reason, "api_key_expired");
  f.row.expires_at = null;
  f.row.revoked_at = new Date();
  assert.equal((await call()).body.reason, "api_key_disabled");
  const unknown = await requireApiUser(new Request("https://lampstage.com/api/v1/account/usage", { headers: { authorization: "Bearer lmp_live_unknown" } }));
  assert.ok(unknown.response);
  assert.equal((await unknown.response.json()).reason, "invalid_api_key");
});
