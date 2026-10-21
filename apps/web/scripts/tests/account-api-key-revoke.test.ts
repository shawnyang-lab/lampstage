import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { requestAsyncStorage, type RequestStore } from "next/dist/client/components/request-async-storage.external";
import { DELETE as deleteKey } from "../../app/api/account/api-keys/[id]/route";
import { POST as deactivateKey } from "../../app/api/account/api-keys/[id]/deactivate/route";
import { authenticateApiKey } from "../../lib/api-key";
import { prisma } from "../../lib/db";

// 2026-10-21：按 API Key 管理 SPEC 修正（用户确认）。原「撤销」= 软停用，现由
// POST /deactivate 承担并保留审计行；DELETE 改为永久删除。原断言语义平移到 deactivate。

type KeyRow = { id: string; user_id: string; revoked_at: Date | null; expires_at: Date | null; usage_limit: number | null; usage_count: number };
type Query = { where: { id?: string; user_id?: string; revoked_at?: null }; data?: { revoked_at?: Date } };

// Only persistence and request context are simulated. The real route and
// credential rejection code run without reading any local or production keys.
function fixture(t: TestContext, signedIn = true) {
  const base = { expires_at: null, usage_limit: null, usage_count: 0 };
  const keys: KeyRow[] = [
    { id: "own-key", user_id: "owner", revoked_at: null, ...base },
    { id: "foreign-key", user_id: "another-user", revoked_at: null, ...base },
  ];
  let revocations = 0;
  t.mock.method(requestAsyncStorage, "getStore", () => ({
    cookies: { get: () => signedIn ? { name: "lamp_session", value: "test-session" } : undefined },
  }) as unknown as RequestStore);
  const replace = (model: object, method: string, implementation: (query: Query) => unknown) => {
    const delegate = model as Record<string, (query: Query) => Promise<unknown>>;
    const original = delegate[method];
    delegate[method] = async query => implementation(query);
    t.after(() => { delegate[method] = original; });
  };
  replace(prisma.session, "findUnique", () => ({
    id: "test-session", user_id: "owner", expires_at: new Date("2099-01-01"),
    user: { id: "owner" },
  }));
  replace(prisma.apiKey, "updateMany", query => {
    const key = keys.find(row => row.id === query.where.id
      && (query.where.user_id === undefined || row.user_id === query.where.user_id)
      && (query.where.revoked_at === undefined || row.revoked_at === null));
    if (!key) return { count: 0 };
    if (query.data?.revoked_at) { key.revoked_at = query.data.revoked_at; revocations++; }
    return { count: 1 };
  });
  replace(prisma.apiKey, "findFirst", query => {
    const key = keys.find(row => row.id === query.where.id && row.user_id === query.where.user_id);
    return key ? { name: "WorkBuddy", key_prefix: "lmp_live_xxxxxxx", created_at: new Date(), last_used_at: null, ...key } : null;
  });
  replace(prisma.apiKey, "findUnique", () => ({ ...keys[0], user: { id: "owner" } }));
  replace(prisma.apiKey, "update", () => keys[0]);
  replace(prisma.apiKey, "deleteMany", query => {
    const index = keys.findIndex(row => row.id === query.where.id && row.user_id === query.where.user_id);
    if (index < 0) return { count: 0 };
    keys.splice(index, 1);
    return { count: 1 };
  });
  return { keys, get revocations() { return revocations; } };
}

const post = () => new Request("https://lampstage.com/api/account/api-keys/own-key/deactivate", { method: "POST", headers: { origin: "https://lampstage.com" } });
const del = () => new Request("https://lampstage.com/api/account/api-keys/own-key", { method: "DELETE", headers: { origin: "https://lampstage.com" } });

test("repeated deactivation of an owned key succeeds without changing its original timestamp", async t => {
  const f = fixture(t);
  assert.equal((await deactivateKey(post(), { params: { id: "own-key" } })).status, 200);
  const revokedAt = f.keys[0].revoked_at;
  assert.ok(revokedAt);
  const repeated = await deactivateKey(post(), { params: { id: "own-key" } });
  assert.equal(repeated.status, 200);
  assert.equal((await repeated.json()).credential.status, "disabled");
  assert.equal(f.revocations, 1);
  assert.equal(f.keys[0].revoked_at, revokedAt);
});

test("two concurrent deactivate requests acknowledge the same completed deactivation", async t => {
  const f = fixture(t);
  const responses = await Promise.all([
    deactivateKey(post(), { params: { id: "own-key" } }),
    deactivateKey(post(), { params: { id: "own-key" } }),
  ]);
  assert.deepEqual(responses.map(response => response.status), [200, 200]);
  assert.equal(f.revocations, 1);
});

test("a different account's key and a nonexistent key both return 404 for deactivate and delete", async t => {
  const f = fixture(t);
  for (const id of ["foreign-key", "missing-key"]) {
    const response = await deactivateKey(post(), { params: { id } });
    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), { error: "not_found" });
    assert.equal((await deleteKey(del(), { params: { id } })).status, 404);
  }
  assert.equal(f.revocations, 0);
  assert.equal(f.keys.length, 2);
  assert.ok(f.keys.every(key => key.revoked_at === null));
});

test("signed-out requests cannot deactivate or delete a key", async t => {
  const f = fixture(t, false);
  const response = await deactivateKey(post(), { params: { id: "own-key" } });
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "not_signed_in" });
  assert.equal((await deleteKey(del(), { params: { id: "own-key" } })).status, 401);
  assert.equal(f.revocations, 0);
  assert.equal(f.keys.length, 2);
});

test("deactivation invalidates authentication while preserving the audit row", async t => {
  const f = fixture(t);
  const apiRequest = new Request("https://lampstage.com/api/v1/account/usage", {
    headers: { Authorization: "Bearer lmp_live_test_fixture_only" },
  });
  assert.ok(await authenticateApiKey(apiRequest));
  assert.equal((await deactivateKey(post(), { params: { id: "own-key" } })).status, 200);
  assert.equal(await authenticateApiKey(apiRequest), null);
  assert.equal(f.keys.length, 2);
});

test("delete permanently removes only the owner's key; repeating returns 404", async t => {
  const f = fixture(t);
  const first = await deleteKey(del(), { params: { id: "own-key" } });
  assert.equal(first.status, 200);
  assert.deepEqual(await first.json(), { ok: true });
  assert.equal(f.keys.length, 1);
  assert.equal(f.keys[0].id, "foreign-key");
  assert.equal((await deleteKey(del(), { params: { id: "own-key" } })).status, 404);
});
