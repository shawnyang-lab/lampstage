import test from "node:test";
import assert from "node:assert/strict";
import type { Prisma, VideoJob } from "@prisma/client";
import { acceptVideoCall, callView } from "../../lib/video-calls/service";
import { chargeVideoCallLocked } from "../../lib/video-calls/settlement";
import { callIdentity, isSingleCallJob, inputDigest, parseCallInput, type SingleCall } from "../../lib/video-calls/contract";
import { generationMode } from "../../lib/video/reference-inputs";
import { videoData } from "../../lib/video/types";

process.env.NODE_ENV = "test";
process.env.VIDEO_EXECUTION_MODE = "legacy-test";
process.env.VIDEO_DEFAULT_BACKEND = "single_call=hypit";
process.env.VIDEO_SINGLE_CALL_QUOTE_CREDITS = "12";

const input = parseCallInput({ request_id: "one", motion_asset_id: "motion", reference_assets: [{ asset_id: "image" }], prompt: "first\nsecond", duration: 5, max_credits: 20 });
const base: SingleCall = { version: 1, kind: "single_call", request_id: "one", input_digest: inputDigest(input), input,
  motion: { asset_id: "motion", key: "videos/vc_test/motion.mp4", sha256: "a".repeat(64), mime: "video/mp4", size_bytes: 100 },
  references: [{ asset_id: "image", key: "videos/vc_test/ref.png", sha256: "b".repeat(64), mime: "image/png", size_bytes: 100 }],
  quote_credits: 12, max_credits: 20, billing: { mode: "standard", charged_credits: 0, refunded_credits: 0 } };
function fixture(unlimited = false, initialBalance = 30) {
  let job: VideoJob | null = null, balance = initialBalance, debitCount = 0, settlement: any = null;
  const ledger: any[] = [];
  const tx = {
    $queryRaw: async () => [{ id: "u", credit_balance: balance }],
    videoJob: { findFirst: async () => job, findMany: async () => [], count: async () => 0, create: async ({ data }: any) => { job = { ...data, revision: 0, created_at: new Date(), updated_at: new Date(), error: null }; return job; }, update: async ({ data }: any) => { job = { ...job!, data: data.data ?? job!.data, updated_at: new Date() }; return job; } },
    videoCallSettlement: { findFirst: async () => settlement, create: async ({ data }: any) => { settlement = data; return data; }, updateMany: async ({ data }: any) => { settlement = { ...settlement, ...data, revision: (settlement?.revision ?? 1) + 1 }; return { count: 1 }; } },
    creditTransaction: { findMany: async () => ledger, findUnique: async ({ where }: any) => ledger.find(row => row.id === where.id) ?? null, create: async ({ data }: any) => { debitCount++; ledger.push(data); return data; } },
    user: { update: async ({ data }: any) => { balance -= data.credit_balance.decrement; return { credit_balance: balance }; } },
  } as unknown as Prisma.TransactionClient;
  return { tx, balance: () => balance, debitCount: () => debitCount };
}
test("同幂等键恢复原任务与原账本，异摘要409", async () => {
  const f = fixture();
  const id = callIdentity("u", "one");
  const first = await acceptVideoCall(f.tx, "u", id, structuredClone(base));
  const second = await acceptVideoCall(f.tx, "u", id, structuredClone(base));
  assert.equal(second.reused, true);
  assert.equal(first.job.id, second.job.id);
  assert.equal(f.balance(), 30);
  assert.equal(f.debitCount(), 0);
  await assert.rejects(acceptVideoCall(f.tx, "u", id, { ...structuredClone(base), input_digest: "different" }), { code: "request_id_conflict", status: 409 });
});

test("标准账户在 worker 缺席时先排队，真实扣费延迟到 worker 受理", async () => {
  const f = fixture(false, 30);
  const result = await acceptVideoCall(f.tx, "u", callIdentity("u", "one"), structuredClone(base));
  const view = callView(result.job);
  assert.equal(view.billing.charged_credits, 0);
  assert.equal(view.quote.billing_mode, "standard");
  assert.equal(f.balance(), 30);
  assert.equal(f.debitCount(), 0);
  const charged = await chargeVideoCallLocked(f.tx, result.job);
  assert.equal(charged.data.singleCall!.billing.charged_credits, 12);
  assert.equal(f.balance(), 18);
  assert.equal(f.debitCount(), 1);
  const replay = await chargeVideoCallLocked(f.tx, { ...result.job, data: charged.data } as VideoJob);
  assert.equal(replay.data.singleCall!.billing.debit_id, charged.data.singleCall!.billing.debit_id);
  assert.equal(f.balance(), 18);
  assert.equal(f.debitCount(), 1);
});

test("标准账户零上限拒绝；历史免扣记录不能转为收费", async () => {
  const f = fixture();
  await assert.rejects(acceptVideoCall(f.tx, "u", callIdentity("u", "cap"), { ...structuredClone(base), max_credits: 0 }), { code: "max_credits_exceeded" });
  await assert.rejects(acceptVideoCall(f.tx, "u", callIdentity("u", "changed"), { ...structuredClone(base), quote_credits: 0, billing: { mode: "internal_test", charged_credits: 0, refunded_credits: 0 } }), { code: "authorization_changed" });
  assert.equal(f.balance(), 30);
  assert.equal(f.debitCount(), 0);
});
test("singleCall可显式分流且旧generationMode解析器拒绝；视图不泄露存储键和provider回执", async () => {
  const f = fixture();
  const result = await acceptVideoCall(f.tx, "u", callIdentity("u", "one"), structuredClone(base));
  assert.equal(isSingleCallJob(result.job.data), true);
  assert.throws(() => generationMode(videoData(result.job.data)));
  assert.equal(isSingleCallJob({ version: 1, segments: [] }), false);
  assert.equal(isSingleCallJob({ singleCall: null }), true);
  const view = callView(result.job);
  assert.equal(view.billing.charged_credits, 0);
  assert.equal(view.billing.supplier_cost, null);
  assert.ok(!JSON.stringify(view).includes("videos/"));
});
