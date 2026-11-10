import assert from "node:assert/strict";
import test from "node:test";
import type { PrismaClient } from "@prisma/client";
import { createTestBudgetAuthorization } from "../../lib/test-budget-authorizations";

function fakeDb(balance = 35) {
  type FakeRow = { id: string; user_id: string; project: string; revision_id: string; request_id: string; max_credits: number; account_hold_credits: number; committed_credits: number; reserved_credits: number; max_video_attempts: number; used_video_attempts: number; unit: string; status: string; created_at: Date };
  type FakeDb = PrismaClient & { rows: FakeRow[] };
  const rows: FakeRow[] = [];
  const tx = {
    $queryRaw: async () => [{ credit_balance: balance, credits_unlimited: false }],
    testBudgetAuthorization: {
      findUnique: async ({ where }: { where: { user_id_project_revision_id_request_id: { user_id: string; project: string; revision_id: string; request_id: string } } }) => rows.find(row => row.user_id === where.user_id_project_revision_id_request_id.user_id &&
        row.project === where.user_id_project_revision_id_request_id.project && row.revision_id === where.user_id_project_revision_id_request_id.revision_id &&
        row.request_id === where.user_id_project_revision_id_request_id.request_id) ?? null,
      findFirst: async ({ where }: { where: { id: string; user_id: string } }) => rows.find(row => row.id === where.id && row.user_id === where.user_id) ?? null,
      aggregate: async () => ({ _sum: { account_hold_credits: rows.filter(row => row.status === "active").reduce((sum, row) => sum + row.account_hold_credits, 0),
        committed_credits: 0, reserved_credits: 0 } }),
      create: async ({ data }: { data: Omit<FakeRow, "committed_credits" | "reserved_credits" | "used_video_attempts" | "status" | "created_at"> }) => { const row: FakeRow = { ...data, committed_credits: 0, reserved_credits: 0, used_video_attempts: 0, status: "active", created_at: new Date() }; rows.push(row); return row; },
      update: async ({ where, data }: { where: { id: string }; data: { status: string; account_hold_credits: number } }) => { const row = rows.find(item => item.id === where.id)!; Object.assign(row, data); return row; },
    },
  };
  return { rows, $transaction: async (work: (value: typeof tx) => unknown) => work(tx) } as unknown as FakeDb;
}

const input = { userId: "user-1", project: "kids-clothing-source-visible-test-20261103", revisionId: "revision-f4390a5cc3be0233c1f00c2429ef3cc8", requestId: "kids-source-visible-20261109-seg-2-v1", maxCredits: 10, maxVideoAttempts: 1 };

test("creates an independent budget backed by available account balance", async () => {
  const db = fakeDb();
  const result = await createTestBudgetAuthorization(input, db);
  assert.equal(result.created, true);
  assert.equal(result.receipt.max_credits, 10);
  assert.equal(result.receipt.remaining, 10);
  assert.equal(result.receipt.video_attempts_remaining, 1);
  assert.equal(result.receipt.unit, "platform_credits");
  assert.equal(db.rows.length, 1);
});

test("reuses the same authorization identity without creating a second row", async () => {
  const db = fakeDb();
  const first = await createTestBudgetAuthorization(input, db);
  const second = await createTestBudgetAuthorization(input, db);
  assert.equal(first.created, true);
  assert.equal(second.created, false);
  assert.equal(first.receipt.authorization_id, second.receipt.authorization_id);
  assert.equal(db.rows.length, 1);
});

test("rejects a reservation that exceeds available balance", async () => {
  await assert.rejects(createTestBudgetAuthorization(input, fakeDb(9)), /insufficient_account_balance/);
});

test("release clears the account hold and is idempotent", async () => {
  const db = fakeDb();
  const { releaseTestBudgetAuthorization } = await import("../../lib/test-budget-authorizations");
  const created = await createTestBudgetAuthorization(input, db);
  const released = await releaseTestBudgetAuthorization(input.userId, created.receipt.authorization_id, db);
  assert.equal(released.status, "released");
  assert.equal(released.account_hold_credits, 0);
  const repeated = await releaseTestBudgetAuthorization(input.userId, created.receipt.authorization_id, db);
  assert.equal(repeated.status, "released");
});
