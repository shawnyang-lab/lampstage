import test from "node:test";
import assert from "node:assert/strict";
import { upsertPoolAccount, validCapabilities, type PoolDb } from "../../lib/video/account-pool-store";
import { resolvePoolCredential } from "../../lib/video/pool-credentials";

test("图片能力可以登记，视频和图片能力不能混用", async () => {
  assert.deepEqual(validCapabilities(["image_edit", "image_generation"]), ["image_edit", "image_generation"]);
  await assert.rejects(upsertPoolAccount({ id: "bad-image", accountType: "image", provider: "openlux", capabilities: ["single_call"] }, {} as PoolDb), /invalid_capability/);
});

test("原生 Key 加密保存；留空编辑保留密钥；占用中的账号禁止换 Key", async () => {
  process.env.API_KEY_ENCRYPTION_SECRET = "isolated-pool-test-encryption-only";
  let stored: Record<string, any> | null = null;
  let busy = false;
  const tx = {
    $executeRaw: async () => 0,
    $queryRaw: async () => [],
    videoPermit: { count: async () => busy ? 1 : 0 },
    videoPermitAccount: {
      findUnique: async () => stored,
      upsert: async (args: any) => { stored = { ...(stored ?? {}), ...(stored ? args.update : args.create) }; return stored; },
    },
  };
  const db = { ...tx, $transaction: async (fn: any) => fn(tx) } as unknown as PoolDb;
  const input = { id: "rh-native", accountType: "video", provider: "runninghub", capabilities: ["single_call"], apiKey: "unit-test-provider-key" };
  const created = await upsertPoolAccount(input, db);
  assert.equal(JSON.stringify(created).includes(input.apiKey), false);
  assert.equal(resolvePoolCredential(created), input.apiKey);
  const ref = created.credential_ref;
  const edited = await upsertPoolAccount({ ...input, apiKey: "", label: "改名" }, db);
  assert.equal(edited.credential_ref, ref);
  assert.equal(resolvePoolCredential(edited), input.apiKey);
  busy = true;
  await assert.rejects(upsertPoolAccount({ ...input, apiKey: "replacement-test-key" }, db), /account_in_use/);
  delete process.env.API_KEY_ENCRYPTION_SECRET;
  assert.equal(resolvePoolCredential(created), null);
});

test("兼容原环境变量引用，不将缺失引用视为已配置", () => {
  const row = { credential_ref: "RUNNINGHUB_API_KEY_TEST", secret_ciphertext: null };
  assert.equal(resolvePoolCredential(row, {}), null);
  assert.equal(resolvePoolCredential(row, { RUNNINGHUB_API_KEY_TEST: "test-env-key" }), "test-env-key");
});
