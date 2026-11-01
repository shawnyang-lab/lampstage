import test from "node:test";
import assert from "node:assert/strict";
import { isAdminUser, isSuperAdminUser } from "../../lib/auth";
import * as pool from "../../lib/video/account-pool-store";

test("总管可撤销白名单普通管理员，旧配置不能重新授予权限", () => {
  const oldAdmin = process.env.ADMIN_EMAILS, oldSuper = process.env.SUPER_ADMIN_EMAILS;
  process.env.ADMIN_EMAILS = "ordinary@example.test";
  process.env.SUPER_ADMIN_EMAILS = "owner@example.test";
  try {
    const revoked = { email: "ordinary@example.test", role: "USER", admin_revoked: true };
    assert.equal(isAdminUser(revoked), false);
    assert.equal(isAdminUser({ ...revoked, admin_revoked: false }), true);
    assert.equal(isAdminUser({ ...revoked, email: "owner@example.test" }), true);
    assert.equal(isSuperAdminUser(revoked), false);
    assert.equal(isAdminUser(null), false);
  } finally {
    if (oldAdmin === undefined) delete process.env.ADMIN_EMAILS; else process.env.ADMIN_EMAILS = oldAdmin;
    if (oldSuper === undefined) delete process.env.SUPER_ADMIN_EMAILS; else process.env.SUPER_ADMIN_EMAILS = oldSuper;
  }
});

function fixture(permits = 0, deleted = false, exists = true) {
  const row = { id: "rh-delete", account_type: "video", provider: "runninghub", enabled: false,
    health: "ok", deleted_at: deleted ? new Date() : null, credential_ref: "RUNNINGHUB_API_KEY_TEST" };
  const writes: unknown[] = [], audits: unknown[] = [], locks: string[] = [];
  const tx = {
    $queryRaw: async () => { locks.push("account"); return exists ? [{ id: row.id }] : []; },
    videoPermitAccount: {
      findUnique: async () => exists ? row : null,
      update: async ({ data }: { data: object }) => { writes.push(data); Object.assign(row, data); return row; },
    },
    videoPermit: { count: async ({ where }: { where: { status: { in: string[] } } }) => {
      assert.deepEqual(where.status.in, ["active", "unknown"]);
      assert.equal(locks.length, 1, "必须先持有账号锁再核对名额"); return permits;
    } },
    videoAccountAudit: { create: async (input: unknown) => { audits.push(input); } },
  };
  return { row, writes, audits, db: { ...tx, $transaction: async (fn: (t: typeof tx) => unknown) => fn(tx) } as unknown as pool.PoolDb };
}

test("删除空闲账号保留历史身份并写审计，重复删除幂等", async () => {
  assert.equal(typeof pool.deletePoolAccount, "function");
  const f = fixture();
  await pool.deletePoolAccount(f.row.id, f.db, { actor: "owner-id" });
  assert.equal(f.row.enabled, false);
  assert.ok(f.row.deleted_at instanceof Date);
  assert.equal(f.row.credential_ref, "RUNNINGHUB_API_KEY_TEST");
  assert.equal(f.audits.length, 1);
  await pool.deletePoolAccount(f.row.id, f.db, { actor: "owner-id" });
  assert.equal(f.audits.length, 1);
});

test("有 active/unknown 名额时拒绝删除，账号与审计不变", async () => {
  assert.equal(typeof pool.deletePoolAccount, "function");
  const f = fixture(1);
  await assert.rejects(pool.deletePoolAccount(f.row.id, f.db), /account_in_use/);
  assert.deepEqual(f.writes, []);
  assert.deepEqual(f.audits, []);
});

test("已删除账号不能通过启用、恢复健康或同 ID 保存复活", async () => {
  const f = fixture(0, true);
  await assert.rejects(pool.setAccountEnabled(f.row.id, true, f.db), /account_deleted/);
  await assert.rejects(pool.restoreAccountHealth(f.row.id, f.db), /account_deleted/);
  await assert.rejects(pool.upsertPoolAccount({ id: f.row.id }, f.db), /account_deleted/);
  assert.deepEqual(f.writes, []);
});

test("不存在的账号返回稳定错误", async () => {
  assert.equal(typeof pool.deletePoolAccount, "function");
  const f = fixture(0, false, false);
  await assert.rejects(pool.deletePoolAccount("missing", f.db), /account_not_found/);
});
