import assert from "node:assert/strict";
import test from "node:test";
import type { Prisma } from "@prisma/client";
import {
  ApiKeyCreditLimitError, InsufficientCreditsError, consumeCredits, consumeVideoCallCredits, refundCredits, refundVideoCallCredits,
} from "../../lib/credits";

// 只模拟事务客户端；扣费、额度占用和退款归还逻辑使用真实实现，不连接数据库、不读取任何密钥。
type Ledger = { id: string; user_id: string; type: string; amount: number; related_job_id: string | null; note?: string; api_key_id: string | null };
type Key = { id: string; user_id: string; credit_limit: number | null; credits_used: number };

function fakeTx(options: { balance?: number; unlimited?: boolean; keys?: Key[] } = {}) {
  const user = { id: "owner", credit_balance: options.balance ?? 100, credits_unlimited: options.unlimited ?? false };
  const keys: Key[] = options.keys ?? [{ id: "key-a", user_id: "owner", credit_limit: 10, credits_used: 0 }];
  const ledger: Ledger[] = [];
  const sqlText = (strings: TemplateStringsArray) => strings.join("?");
  const tx = {
    $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const sql = sqlText(strings);
      if (sql.includes('FROM "User"')) return values[0] === user.id ? [{ ...user }] : [];
      if (sql.includes('FROM "ApiKey"')) {
        const key = keys.find(k => k.id === values[0] && k.user_id === values[1]);
        return key ? [{ credit_limit: key.credit_limit, credits_used: key.credits_used }] : [];
      }
      throw new Error(`unexpected query ${sql}`);
    },
    $executeRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const sql = sqlText(strings);
      if (!sql.includes('UPDATE "ApiKey"')) throw new Error(`unexpected statement ${sql}`);
      const [amount, id, userId] = values as [number, string, string];
      const key = keys.find(k => k.id === id && k.user_id === userId);
      if (key) key.credits_used = Math.max(0, key.credits_used - amount);
      return key ? 1 : 0;
    },
    apiKey: {
      updateMany: async (query: { where: { id: string; user_id: string }; data: { credits_used: { increment: number } } }) => {
        const key = keys.find(k => k.id === query.where.id && k.user_id === query.where.user_id);
        if (key) key.credits_used += query.data.credits_used.increment;
        return { count: key ? 1 : 0 };
      },
    },
    user: {
      update: async (query: { data: { credit_balance: { decrement?: number; increment?: number } } }) => {
        user.credit_balance += (query.data.credit_balance.increment ?? 0) - (query.data.credit_balance.decrement ?? 0);
        return { ...user };
      },
    },
    creditTransaction: {
      create: async (query: { data: Omit<Ledger, "id"> & { id?: string } }) => {
        const row = { id: query.data.id ?? `tx-${ledger.length + 1}`, ...query.data, api_key_id: query.data.api_key_id ?? null } as Ledger;
        ledger.push(row);
        return row;
      },
      aggregate: async (query: { where: { related_job_id: string } }) => ({
        _sum: { amount: ledger.filter(r => r.related_job_id === query.where.related_job_id && ["consume", "refund"].includes(r.type)).reduce((n, r) => n + r.amount, 0) },
      }),
      findFirst: async (query: { where: { related_job_id: string; type: string } }) =>
        ledger.find(r => r.related_job_id === query.where.related_job_id && r.type === query.where.type && r.api_key_id) ?? null,
      findUnique: async (query: { where: { id: string } }) => ledger.find(r => r.id === query.where.id) ?? null,
    },
  };
  return { tx: tx as unknown as Prisma.TransactionClient, user, keys, ledger };
}

test("image debit records the API key and counts against its Token allowance", async () => {
  const f = fakeTx();
  const result = await consumeCredits(f.tx, "owner", 4, "job-1", "generation_consume", { apiKeyId: "key-a" });
  assert.equal(result.chargedCredits, 4);
  assert.equal(f.user.credit_balance, 96);
  assert.equal(f.keys[0].credits_used, 4);
  assert.equal(f.ledger[0].api_key_id, "key-a");
});

test("a debit that would exceed the key allowance is rejected before any balance change", async () => {
  const f = fakeTx();
  f.keys[0].credits_used = 8;
  await assert.rejects(consumeCredits(f.tx, "owner", 3, "job-1", "generation_consume", { apiKeyId: "key-a" }), (error: unknown) => {
    assert.ok(error instanceof ApiKeyCreditLimitError);
    // 兼容：未专门处理的调用方仍把它当作额度不足。
    assert.ok(error instanceof InsufficientCreditsError);
    return true;
  });
  assert.equal(f.user.credit_balance, 100);
  assert.equal(f.keys[0].credits_used, 8);
  assert.equal(f.ledger.length, 0);
});

test("refund returns the allowance to the key that paid and is attributed to it", async () => {
  const f = fakeTx();
  await consumeCredits(f.tx, "owner", 6, "job-1", "generation_consume", { apiKeyId: "key-a" });
  await refundCredits(f.tx, "owner", 4, "job-1");
  assert.equal(f.user.credit_balance, 98);
  assert.equal(f.keys[0].credits_used, 2);
  assert.equal(f.ledger[1].type, "refund");
  assert.equal(f.ledger[1].api_key_id, "key-a");
  // 重复退款不会多退，也不会把已用额度减到负数。
  await refundCredits(f.tx, "owner", 6, "job-1");
  assert.equal(f.user.credit_balance, 100);
  assert.equal(f.keys[0].credits_used, 0);
  await refundCredits(f.tx, "owner", 6, "job-1");
  assert.equal(f.keys[0].credits_used, 0);
  assert.equal(f.ledger.length, 3);
});

test("web-initiated debits carry no key and leave key allowances untouched", async () => {
  const f = fakeTx();
  await consumeCredits(f.tx, "owner", 5, "job-web");
  await refundCredits(f.tx, "owner", 5, "job-web");
  assert.deepEqual(f.ledger.map(r => r.api_key_id), [null, null]);
  assert.equal(f.keys[0].credits_used, 0);
});

test("keys without an allowance are tracked but limited only by the account balance", async () => {
  const f = fakeTx({ balance: 5, keys: [{ id: "key-b", user_id: "owner", credit_limit: null, credits_used: 0 }] });
  await consumeCredits(f.tx, "owner", 5, "job-1", "generation_consume", { apiKeyId: "key-b" });
  assert.equal(f.keys[0].credits_used, 5);
  await assert.rejects(consumeCredits(f.tx, "owner", 1, "job-2", "generation_consume", { apiKeyId: "key-b" }), (error: unknown) =>
    error instanceof InsufficientCreditsError && !(error instanceof ApiKeyCreditLimitError));
});

test("another account's key id is ignored rather than charged", async () => {
  const f = fakeTx({ keys: [{ id: "key-x", user_id: "someone-else", credit_limit: 1, credits_used: 0 }] });
  await consumeCredits(f.tx, "owner", 5, "job-1", "generation_consume", { apiKeyId: "key-x" });
  assert.equal(f.keys[0].credits_used, 0);
});

test("video call debit and refund are attributed to the key and respect its allowance", async () => {
  const f = fakeTx();
  await consumeVideoCallCredits(f.tx, "owner", "vc_1", 7, { apiKeyId: "key-a" });
  assert.equal(f.keys[0].credits_used, 7);
  assert.equal(f.ledger[0].api_key_id, "key-a");
  await assert.rejects(consumeVideoCallCredits(f.tx, "owner", "vc_2", 4, { apiKeyId: "key-a" }), ApiKeyCreditLimitError);
  const refund = await refundVideoCallCredits(f.tx, "owner", "vc_1", 7);
  assert.equal(refund.refundedCredits, 7);
  assert.equal(f.keys[0].credits_used, 0);
  assert.equal(f.ledger.at(-1)?.api_key_id, "key-a");
  assert.equal(f.user.credit_balance, 100);
});

test("internal-test (unlimited) accounts are not charged against key allowances", async () => {
  const f = fakeTx({ unlimited: true });
  const result = await consumeCredits(f.tx, "owner", 50, "job-1", "generation_consume", { apiKeyId: "key-a" });
  assert.equal(result.chargedCredits, 0);
  assert.equal(f.keys[0].credits_used, 0);
});
