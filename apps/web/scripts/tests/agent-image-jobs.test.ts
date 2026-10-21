import assert from "node:assert/strict";
import test from "node:test";
import { ImageJobError, type ImageCreateCommand, type ImageObservation, type ImageProviderPort,
  type ImageRepositoryPort } from "../../lib/jobs/image-contracts";
import { createImageService, imageInputDigest, imageQuoteDigest } from "../../lib/jobs/image-service";
import { InMemoryImageRepository, type ImageMemorySeed } from "../../lib/jobs/image-memory-repository";
import { createImageProcessor } from "../../lib/jobs/image-processor";
import { FakeImageProvider } from "../../lib/jobs/image-fake-provider";

const actor = { userId: "user-a" };
const success = (id = "output-1"): ImageObservation => ({ kind: "succeeded", output: { artifactId: id, sha256: "f".repeat(64) } });
const failure: ImageObservation = { kind: "failed", code: "fake_terminal_failure" };
const errorCode = (code: string, status?: number) => (error: unknown) =>
  error instanceof ImageJobError && error.code === code && (status === undefined || error.status === status);

function fixture(count = 1, unlimited = false) {
  let now = 1000;
  const command: ImageCreateCommand = { runId: "run-a", stepKey: "step-a", idempotencyKey: "key-a",
    approvalId: "approval-a", approvalRevision: 1, input: { imageModel: "image_25", aspectRatio: "1_1",
      platformStyle: "domestic_ecommerce", prompts: Array.from({ length: count }, (_, i) => `最终提示词 ${i + 1}`),
      references: [{ asset_id: "asset-a", role: "product", label: "商品", sha256: "a".repeat(64) }] } };
  // 不均匀的测试报价用于验证逐张结算；不是产品定价规则。
  const quote = { pricingVersion: "test-price-v1", outputCredits: Array.from({ length: count }, (_, i) => i + 2) };
  const seed: ImageMemorySeed = {
    accounts: [{ userId: actor.userId, balance: 100, unlimited }],
    runs: [{ id: command.runId, userId: actor.userId, active: true }],
    approvals: [{ id: command.approvalId, userId: actor.userId, runId: command.runId, revision: 1,
      inputDigest: imageInputDigest(command.input), pricingVersion: quote.pricingVersion, quoteDigest: imageQuoteDigest(quote), creditLimit: 100,
      outputLimit: 10, expiresAt: 1_000_000 }],
    assets: [{ id: "asset-a", userId: actor.userId, sha256: "a".repeat(64) }],
  };
  const repository = new InMemoryImageRepository(seed, () => now);
  const pricing = { quote: async () => structuredClone(quote) };
  return { command, quote, seed, repository, pricing, service: createImageService(repository, pricing),
    setNow: (value: number) => { now = value; } };
}

test("并发十次创建：一个 job、一次扣费、一个步骤映射，返回同一 ID", async () => {
  const f = fixture();
  const results = await Promise.all(Array.from({ length: 10 }, () => f.service.create(actor, f.command)));
  assert.equal(new Set(results.map(r => r.job.id)).size, 1);
  assert.equal(results.filter(r => !r.replayed).length, 1);
  const state = f.repository.inspect();
  assert.equal(state.jobs.length, 1); assert.equal(state.stepMappings.length, 1);
  assert.deepEqual(state.ledger.map(e => [e.kind, e.amount]), [["consume", 2]]);
  assert.equal(state.accounts[0].balance, 98);
  assert.equal(results[0].job.status, "queued");
});

test("同 key 不同输入或不同步骤均为 409；同一步骤换 key 不另扣费", async () => {
  const f = fixture(), first = await f.service.create(actor, f.command);
  const changed = structuredClone(f.command); changed.input.prompts[0] = "修改商品场景";
  await assert.rejects(f.service.create(actor, changed), errorCode("image_idempotency_conflict", 409));
  await assert.rejects(f.service.create(actor, { ...f.command, stepKey: "other" }), errorCode("image_idempotency_conflict", 409));
  const replay = await f.service.create(actor, { ...f.command, idempotencyKey: "new-key" });
  assert.equal(replay.job.id, first.job.id); assert.equal(f.repository.inspect().ledger.length, 1);
});

test("跨用户同 key 创建各自 job，不能读取或使用另一用户素材/run", async () => {
  const f = fixture(), other = { userId: "user-b" };
  f.seed.accounts.push({ userId: other.userId, balance: 100 });
  f.seed.runs.push({ id: "run-b", userId: other.userId, active: true });
  f.seed.assets.push({ id: "asset-b", userId: other.userId, sha256: "b".repeat(64) });
  const second = structuredClone(f.command);
  second.runId = "run-b"; second.approvalId = "approval-b";
  second.input.references[0] = { asset_id: "asset-b", role: "product", label: "商品", sha256: "b".repeat(64) };
  f.seed.approvals.push({ ...f.seed.approvals[0], id: "approval-b", userId: other.userId, runId: "run-b", inputDigest: imageInputDigest(second.input) });
  const repository = new InMemoryImageRepository(f.seed), service = createImageService(repository, f.pricing);
  // 固定审批时钟，使用与该仓库时钟相容的有效期。
  f.seed.approvals.forEach(a => repository.setApproval({ ...a, expiresAt: Date.now() + 60_000 }));
  const a = await service.create(actor, f.command), b = await service.create(other, second);
  assert.notEqual(a.job.id, b.job.id);
  await assert.rejects(service.get(other, a.job.id), errorCode("image_job_not_found", 404));
  const stolen = structuredClone(second); stolen.idempotencyKey = "steal"; stolen.stepKey = "steal";
  stolen.input.references = f.command.input.references;
  repository.setApproval({ ...f.seed.approvals[1], inputDigest: imageInputDigest(stolen.input), expiresAt: Date.now() + 60_000 });
  await assert.rejects(service.create(other, stolen), errorCode("asset_not_found", 404));
  await assert.rejects(service.create(other, { ...second, runId: "run-a", stepKey: "run-steal", idempotencyKey: "run-steal" }),
    errorCode("image_run_not_authorized", 403));
  assert.equal(repository.inspect().jobs.length, 2);
});

test("沿用模型、1:1、引用、输出数量契约，失败不产生扣费", async () => {
  const changes: Array<[string, (c: ImageCreateCommand) => void]> = [
    ["unsupported_model_aspect", c => { c.input.aspectRatio = "16_9"; }],
    ["bad_image_model", c => { c.input.imageModel = "invented-model"; }],
    ["bad_reference_assets", c => { c.input.references = []; }],
    ["bad_reference_assets", c => { c.input.references = Array.from({ length: 7 }, () => c.input.references[0]); }],
    ["duplicate_reference_asset", c => { c.input.references.push(c.input.references[0]); }],
    ["duplicate_reference_image", c => { c.input.references.push({ ...c.input.references[0], asset_id: "other" }); }],
    ["bad_image_prompts", c => { c.input.prompts = Array(5).fill("提示词"); }],
    ["bad_reference_digest", c => { c.input.references[0].sha256 = "bad"; }],
    ["invalid_character_binding", c => { c.input.references[0].character_version_id = "v1"; }],
  ];
  for (const [code, change] of changes) {
    const f = fixture(), command = structuredClone(f.command); change(command);
    await assert.rejects(f.service.create(actor, command), errorCode(code, 400));
    assert.equal(f.repository.inspect().jobs.length, 0); assert.equal(f.repository.inspect().ledger.length, 0);
  }
});

test("授权、素材快照、报价、余额失败均没有半提交；共享审批预算并发只容纳一个任务", async () => {
  const f = fixture();
  f.repository.setApproval({ ...f.seed.approvals[0], creditLimit: 2, outputLimit: 1 });
  const outcomes = await Promise.allSettled(Array.from({ length: 10 }, (_, i) =>
    f.service.create(actor, { ...f.command, stepKey: `step-${i}`, idempotencyKey: `key-${i}` })));
  assert.equal(outcomes.filter(r => r.status === "fulfilled").length, 1);
  assert.equal(f.repository.inspect().ledger.length, 1);
  const g = fixture(); g.seed.accounts[0].balance = 1;
  const poor = new InMemoryImageRepository(g.seed, () => 1000);
  await assert.rejects(createImageService(poor, g.pricing).create(actor, g.command), errorCode("insufficient_credits"));
  assert.equal(poor.inspect().jobs.length, 0); assert.equal(poor.inspect().stepMappings.length, 0);
  g.repository.setAsset({ ...g.seed.assets[0], sha256: "b".repeat(64) });
  await assert.rejects(g.service.create(actor, g.command), errorCode("image_content_changed"));
  assert.equal(g.repository.inspect().ledger.length, 0);
  const h = fixture();
  await assert.rejects(createImageService(h.repository, { quote: async () => ({ pricingVersion: "v1", outputCredits: [-2] }) }).create(actor, h.command),
    errorCode("bad_image_quote", 400));
  h.repository.setApproval({ ...h.seed.approvals[0], revoked: true });
  await assert.rejects(h.service.create(actor, h.command), errorCode("image_approval_changed", 403));
  assert.equal(h.repository.inspect().ledger.length, 0);
});

test("创建已提交但响应丢失：重放原 job，不因审批失效再次扣费", async () => {
  const f = fixture(); let loseResponse = true;
  const port: ImageRepositoryPort = new Proxy(f.repository, { get(target, property) {
    if (property === "createAtomic") return async (...args: Parameters<ImageRepositoryPort["createAtomic"]>) => {
      const result = await target.createAtomic(...args);
      if (loseResponse) { loseResponse = false; throw new Error("fake_response_lost"); }
      return result;
    };
    const value = Reflect.get(target, property); return typeof value === "function" ? value.bind(target) : value;
  } });
  const service = createImageService(port, f.pricing);
  await assert.rejects(service.create(actor, f.command), /fake_response_lost/);
  f.repository.setApproval({ ...f.seed.approvals[0], revoked: true });
  const replay = await service.create(actor, f.command);
  assert.equal(replay.job.id, f.repository.inspect().jobs[0].id); assert.equal(replay.replayed, true);
  assert.equal(f.repository.inspect().ledger.length, 1);
});

test("已提交创建重放不依赖当前报价服务；报价内容变化需要匹配审批摘要", async () => {
  const f = fixture(), first = await f.service.create(actor, f.command);
  const unavailable = createImageService(f.repository, { quote: async () => { throw new Error("fake_pricing_unavailable"); } });
  assert.equal((await unavailable.create(actor, f.command)).job.id, first.job.id);
  await assert.rejects(unavailable.create(actor, { ...f.command, input: { ...f.command.input, prompts: ["新提示词"] } }),
    errorCode("image_idempotency_conflict"));
  const g = fixture();
  await assert.rejects(createImageService(g.repository, { quote: async () => ({ ...g.quote, outputCredits: [3] }) }).create(actor, g.command),
    errorCode("image_approval_changed", 403));
  assert.equal(g.repository.inspect().ledger.length, 0);
});

test("固定模型、输入、attempt；执行与恢复不重新创建或扣费", async () => {
  const f = fixture(2), provider = new FakeImageProvider([success("out-1"), success("out-2")]);
  const created = await f.service.create(actor, f.command), processor = createImageProcessor(f.repository, provider);
  const expectedInput = structuredClone(created.job.input); created.job.input.prompts[0] = "外部修改快照";
  const result = await processor.execute(actor, created.job.id, "worker");
  assert.equal(result.status, "completed"); assert.equal(result.reservation.reserved, 0);
  assert.equal(result.reservation.settled, 5);
  assert.equal(provider.submissions.length, 2);
  provider.submissions.forEach((request, i) => {
    assert.deepEqual(request.input, expectedInput); assert.equal(request.input.providerModel, "gpt-image-2-c");
    assert.equal(request.attemptId, result.slots[i].attemptId); assert.equal(request.outputIndex, i);
  });
  await processor.execute(actor, result.id, "again"); await processor.reconcile(actor, result.id, "recover");
  assert.equal(provider.submissions.length, 2); assert.equal(f.repository.inspect().ledger.length, 1);
});

test("部分失败按已注入逐张费用退款；重复/乱序回调不覆盖成功图、不重复退款", async () => {
  const f = fixture(2), { job } = await f.service.create(actor, f.command);
  const claim = (await f.repository.claim(actor, job.id, "worker", 1000))!;
  await f.repository.beginSubmission(claim.lease, 0);
  await Promise.all(Array.from({ length: 10 }, () => f.repository.observe(claim.lease, 0, success())));
  await f.repository.observe(claim.lease, 0, failure);
  await f.repository.beginSubmission(claim.lease, 1);
  await Promise.all(Array.from({ length: 10 }, () => f.repository.observe(claim.lease, 1, failure)));
  await f.repository.observe(claim.lease, 1, success("too-late"));
  const result = await f.repository.get(actor, job.id);
  assert.equal(result.status, "partial"); assert.equal(result.slots[0].output?.artifactId, "output-1");
  assert.equal(result.slots[1].output, undefined); assert.equal(result.refundedCredits, 3);
  assert.deepEqual(result.reservation, { unit: "platform_credits", reserved: 0, settled: 2, released: 3, outputCount: 2 });
  assert.deepEqual(f.repository.inspect().ledger.map(e => [e.kind, e.amount]), [["consume", 5], ["refund", 3]]);
  assert.equal(f.repository.inspect().accounts[0].balance, 98);
});

test("免费内部测试账户不会因失败退款凭空增额", async () => {
  const f = fixture(2, true), { job } = await f.service.create(actor, f.command);
  const result = await createImageProcessor(f.repository, new FakeImageProvider([failure, failure])).execute(actor, job.id, "worker");
  assert.equal(result.status, "failed"); assert.equal(result.billingMode, "internal_test");
  assert.equal(result.chargedCredits, 0); assert.equal(result.refundedCredits, 0);
  assert.equal(f.repository.inspect().accounts[0].balance, 100); assert.equal(f.repository.inspect().ledger.length, 0);
});

test("超时不明停止剩余输出并保持预算；恢复只查询原 attempt，已有成功图保留", async () => {
  const f = fixture(3), provider = new FakeImageProvider([success(), "throw_after_send", success("unused")]);
  const { job } = await f.service.create(actor, f.command), processor = createImageProcessor(f.repository, provider);
  const unknown = await processor.execute(actor, job.id, "worker");
  assert.equal(unknown.status, "attention"); assert.equal(provider.submissions.length, 2);
  assert.equal(unknown.slots[0].output?.artifactId, "output-1"); assert.equal(unknown.slots[2].status, "queued");
  assert.equal(unknown.refundedCredits, 0); assert.equal(unknown.reservation.reserved, 7);
  await processor.execute(actor, job.id, "resume"); await processor.reconcile(actor, job.id, "query-1");
  assert.equal(provider.submissions.length, 2); assert.equal(f.repository.inspect().ledger.length, 1);
  provider.results.set(unknown.slots[1].attemptId, failure);
  const resolved = await processor.reconcile(actor, job.id, "query-2");
  assert.equal(resolved.slots[0].output?.artifactId, "output-1"); assert.equal(resolved.refundedCredits, 3);
  assert.equal(resolved.reservation.reserved, 4);
  const completed = await processor.execute(actor, job.id, "continue");
  assert.equal(completed.status, "partial"); assert.equal(provider.submissions.length, 3);
  assert.ok(provider.queries.every(q => q.attemptId === unknown.slots[1].attemptId));
});

test("没有查询能力时保持 attention，不重发、不退款、不释放占用", async () => {
  const f = fixture(), fake = new FakeImageProvider(["throw_after_send"]);
  const provider: ImageProviderPort = { submit: fake.submit.bind(fake) };
  const { job } = await f.service.create(actor, f.command), processor = createImageProcessor(f.repository, provider);
  await processor.execute(actor, job.id, "worker");
  const recovered = await processor.reconcile(actor, job.id, "recovery");
  assert.equal(recovered.status, "attention"); assert.equal(recovered.attentionCode, "provider_query_unavailable");
  assert.equal(recovered.reservation.reserved, 2); assert.equal(recovered.refundedCredits, 0); assert.equal(fake.submissions.length, 1);
});

test("已知 taskId pending 仅查询并结算同一 job", async () => {
  const f = fixture(), provider = new FakeImageProvider([{ kind: "pending", taskId: "task-123" }]);
  const { job } = await f.service.create(actor, f.command), processor = createImageProcessor(f.repository, provider);
  const pending = await processor.execute(actor, job.id, "worker");
  assert.equal(pending.status, "running"); assert.equal(pending.reservation.reserved, 2);
  provider.results.set(pending.slots[0].attemptId, success());
  assert.equal((await processor.reconcile(actor, job.id, "recover")).status, "completed");
  assert.equal(provider.submissions.length, 1); assert.equal(provider.queries[0].taskId, "task-123");
});

test("提交意图落盘后崩溃、尚无 taskId：过期接管转 unknown，旧 Worker 不能重发或写回", async () => {
  const f = fixture(), { job } = await f.service.create(actor, f.command);
  const old = (await f.repository.claim(actor, job.id, "old", 10))!;
  await f.repository.beginSubmission(old.lease, 0); f.setNow(1011);
  const provider = new FakeImageProvider([success()]);
  const state = await createImageProcessor(f.repository, provider).execute(actor, job.id, "new");
  assert.equal(state.status, "attention"); assert.equal(state.slots[0].status, "unknown");
  assert.equal(provider.submissions.length, 0); assert.equal(state.reservation.reserved, 2);
  await assert.rejects(f.repository.beginSubmission(old.lease, 0), errorCode("image_lease_lost"));
  await assert.rejects(f.repository.observe(old.lease, 0, success()), errorCode("image_lease_lost"));
});

test("旧 Worker 预处理暂停后租约过期，新 Worker 完成；旧 Worker 的 POST gate 被 fencing 拒绝", async () => {
  const f = fixture(), { job } = await f.service.create(actor, f.command);
  let resume!: () => void, prepared!: () => void, oldSends = 0;
  const pause = new Promise<void>(resolve => { resume = resolve; });
  const ready = new Promise<void>(resolve => { prepared = resolve; });
  const slow: ImageProviderPort = { async submit(_request, beforeSend) {
    prepared(); await pause; await beforeSend(); oldSends += 1; return success("old");
  } };
  const oldWork = createImageProcessor(f.repository, slow).execute(actor, job.id, "old", 10);
  await ready; f.setNow(1011);
  const fresh = new FakeImageProvider([success("new")]);
  assert.equal((await createImageProcessor(f.repository, fresh).execute(actor, job.id, "new")).status, "completed");
  resume(); await oldWork;
  assert.equal(oldSends, 0); assert.equal(fresh.submissions.length, 1);
  assert.equal((await f.service.get(actor, job.id)).slots[0].output?.artifactId, "new");
});

test("批准范围在预处理期间改变，真实提交前再次检查并阻止 POST", async () => {
  const f = fixture(), { job } = await f.service.create(actor, f.command); let sent = 0;
  const provider: ImageProviderPort = { async submit(_request, beforeSend) {
    f.repository.setApproval({ ...f.seed.approvals[0], revision: 2 });
    await beforeSend(); sent += 1; return success();
  } };
  const state = await createImageProcessor(f.repository, provider).execute(actor, job.id, "worker");
  assert.equal(sent, 0); assert.equal(state.status, "attention"); assert.equal(state.slots[0].submissionIntent, undefined);
  assert.equal(state.reservation.reserved, 2);
});

test("人物版本归属/归档校验和提交前素材快照复查", async () => {
  const f = fixture(); f.command.input.references[0] = { ...f.command.input.references[0], role: "character", character_version_id: "version-a", image_index: 0 };
  f.repository.setApproval({ ...f.seed.approvals[0], inputDigest: imageInputDigest(f.command.input) });
  await assert.rejects(f.service.create(actor, f.command), errorCode("character_image_mismatch", 400));
  f.repository.setAsset({ ...f.seed.assets[0], characterBindings: [{ versionId: "version-a", imageIndex: 0, archived: true }] });
  await assert.rejects(f.service.create(actor, f.command), errorCode("character_archived"));
  f.repository.setAsset({ ...f.seed.assets[0], characterBindings: [{ versionId: "version-a", imageIndex: 0 }] });
  const { job } = await f.service.create(actor, f.command);
  f.repository.setAsset({ ...f.seed.assets[0], sha256: "b".repeat(64) });
  const provider = new FakeImageProvider([success()]);
  assert.equal((await createImageProcessor(f.repository, provider).execute(actor, job.id, "worker")).status, "attention");
  assert.equal(provider.submissions.length, 0);
});

test("供应商已完成但持久化前崩溃：重建处理器查询原 attempt 后恢复结果", async () => {
  const f = fixture(), provider = new FakeImageProvider([success()]); let crash = true;
  const port = new Proxy(f.repository, { get(target, property) {
    if (property === "observe") return async (...args: Parameters<ImageRepositoryPort["observe"]>) => {
      if (crash) { crash = false; throw new Error("fake_process_crash"); }
      return target.observe(...args);
    };
    const value = Reflect.get(target, property); return typeof value === "function" ? value.bind(target) : value;
  } });
  const { job } = await f.service.create(actor, f.command);
  await assert.rejects(createImageProcessor(port, provider).execute(actor, job.id, "old"), /fake_process_crash/);
  assert.equal((await f.repository.get(actor, job.id)).slots[0].status, "submitting");
  const result = await createImageProcessor(f.repository, provider).reconcile(actor, job.id, "new");
  assert.equal(result.status, "completed"); assert.equal(provider.submissions.length, 1);
  assert.equal(provider.queries.length, 1); assert.equal(f.repository.inspect().ledger.length, 1);
});

test("结算完成后响应丢失，恢复不会再次退款", async () => {
  const f = fixture(), provider = new FakeImageProvider([failure]); let crash = true;
  const port = new Proxy(f.repository, { get(target, property) {
    if (property === "observe") return async (...args: Parameters<ImageRepositoryPort["observe"]>) => {
      const result = await target.observe(...args);
      if (crash) { crash = false; throw new Error("fake_settlement_response_lost"); }
      return result;
    };
    const value = Reflect.get(target, property); return typeof value === "function" ? value.bind(target) : value;
  } });
  const { job } = await f.service.create(actor, f.command);
  await assert.rejects(createImageProcessor(port, provider).execute(actor, job.id, "old"), /fake_settlement_response_lost/);
  const result = await createImageProcessor(f.repository, provider).reconcile(actor, job.id, "new");
  assert.equal(result.status, "failed"); assert.equal(result.refundedCredits, 2);
  assert.equal(f.repository.inspect().ledger.length, 2); assert.equal(provider.submissions.length, 1);
});

test("明确未提交可以结算退款；非法供应商结果保留占用为 unknown", async () => {
  const f = fixture(), { job } = await f.service.create(actor, f.command);
  const before = new FakeImageProvider(["throw_before_send"]);
  const state = await createImageProcessor(f.repository, before).execute(actor, job.id, "worker");
  assert.equal(state.status, "failed"); assert.equal(state.refundedCredits, 2); assert.equal(before.submissions.length, 0);
  const g = fixture(), other = await g.service.create(actor, g.command);
  const invalid = new FakeImageProvider([{ kind: "succeeded", output: { artifactId: "bad", sha256: "not-a-hash" } }]);
  const unknown = await createImageProcessor(g.repository, invalid).execute(actor, other.job.id, "worker");
  assert.equal(unknown.status, "attention"); assert.equal(unknown.refundedCredits, 0); assert.equal(unknown.reservation.reserved, 2);
});

test("无需发送的明确 not_submitted 返回值退款；未确认 gate 的结果隔离且不自动重发", async () => {
  const f = fixture(), { job } = await f.service.create(actor, f.command); let calls = 0;
  const noSend: ImageProviderPort = { async submit() { return { kind: "not_submitted", code: "preparation_rejected" }; } };
  const failed = await createImageProcessor(f.repository, noSend).execute(actor, job.id, "worker");
  assert.equal(failed.status, "failed"); assert.equal(failed.refundedCredits, 2); assert.equal(failed.reservation.reserved, 0);
  const g = fixture(), other = await g.service.create(actor, g.command);
  const broken: ImageProviderPort = { async submit() { calls += 1; return success(); } };
  const processor = createImageProcessor(g.repository, broken);
  const held = await processor.execute(actor, other.job.id, "worker");
  assert.equal(held.status, "attention"); assert.equal(held.refundedCredits, 0);
  await processor.execute(actor, other.job.id, "worker2"); await processor.reconcile(actor, other.job.id, "worker3");
  assert.equal(calls, 1); assert.equal((await g.service.get(actor, other.job.id)).reservation.reserved, 2);
});

test("最终 prompt 按字节保存；允许六个有序引用和四张输出", async () => {
  const f = fixture(4);
  f.command.input.prompts[0] = "\n  已规划的最终提示词  \n";
  f.command.input.references = Array.from({ length: 6 }, (_, i) => ({ asset_id: `asset-${i}`, role: "product_detail",
    label: `细节 ${i}`, sha256: String(i).repeat(64) }));
  f.command.input.references.forEach(r => f.repository.setAsset({ id: r.asset_id, userId: actor.userId, sha256: r.sha256 }));
  f.repository.setApproval({ ...f.seed.approvals[0], inputDigest: imageInputDigest(f.command.input) });
  const { job } = await f.service.create(actor, f.command);
  assert.equal(job.input.prompts[0], f.command.input.prompts[0]); assert.equal(job.slots.length, 4);
  assert.deepEqual(job.input.references, f.command.input.references);
});

for (const initialKind of ["pending", "unknown"] as const) {
  test(`${initialKind}(taskId) 遇到 not_submitted 保持占用；后来可信成功可恢复且不重发`, async () => {
    const f = fixture(), provider = new FakeImageProvider([initialKind === "pending"
      ? { kind: "pending", taskId: "known-task" } : { kind: "unknown", taskId: "known-task", code: "interrupted" }]);
    const { job } = await f.service.create(actor, f.command), processor = createImageProcessor(f.repository, provider);
    const submitted = await processor.execute(actor, job.id, "worker");
    const attemptId = submitted.slots[0].attemptId;
    // 即使后续携带看似权威的缺失证据，也不能抹去已知 taskId 的受理事实。
    for (const evidence of [undefined, { source: "authoritative_lookup" as const, attemptId, reference: "audit-contradiction" }]) {
      provider.results.set(attemptId, { kind: "not_submitted", code: "task_not_visible",
        ...(evidence ? { noSubmissionEvidence: evidence } : {}) });
      const held = await processor.reconcile(actor, job.id, "lookup");
      assert.equal(held.status, "attention"); assert.equal(held.slots[0].status, "unknown");
      assert.equal(held.slots[0].providerTaskId, "known-task");
      assert.equal(held.reservation.reserved, 2); assert.equal(held.reservation.released, 0);
      assert.equal(held.refundedCredits, 0); assert.equal(f.repository.inspect().accounts[0].balance, 98);
      assert.equal(f.repository.inspect().ledger.length, 1);
      await processor.execute(actor, job.id, "must-not-resubmit");
    }
    provider.results.set(attemptId, success("recovered-output"));
    const result = await processor.reconcile(actor, job.id, "success-lookup");
    assert.equal(result.status, "completed"); assert.equal(result.slots[0].output?.artifactId, "recovered-output");
    assert.equal(result.reservation.settled, 2); assert.equal(result.reservation.released, 0); assert.equal(result.refundedCredits, 0);
    assert.equal(provider.submissions.length, 1);
    assert.ok(provider.queries.every(request => request.attemptId === attemptId && request.taskId === "known-task"));
  });
}

test("无 taskId 的 unknown：无证据/错误 attempt/本地预检不能将查询 404 当作未提交", async () => {
  const f = fixture(), provider = new FakeImageProvider(["throw_after_send"]);
  const { job } = await f.service.create(actor, f.command), processor = createImageProcessor(f.repository, provider);
  const submitted = await processor.execute(actor, job.id, "worker"), attemptId = submitted.slots[0].attemptId;
  const rejectedEvidence = [undefined,
    { source: "authoritative_lookup" as const, attemptId: "other-attempt", reference: "audit-other" },
    { source: "authoritative_lookup" as const, attemptId, reference: "" },
    { source: "local_preflight" as const, attemptId, reference: "late-preflight" }];
  for (const evidence of rejectedEvidence) {
    provider.results.set(attemptId, { kind: "not_submitted", code: "http_404",
      ...(evidence ? { noSubmissionEvidence: evidence } : {}) });
    const held = await processor.reconcile(actor, job.id, "recover");
    assert.equal(held.status, "attention"); assert.equal(held.reservation.reserved, 2);
    assert.equal(held.reservation.released, 0); assert.equal(held.refundedCredits, 0);
    await processor.execute(actor, job.id, "must-not-resubmit");
  }
  provider.results.set(attemptId, success("finally-found"));
  assert.equal((await processor.reconcile(actor, job.id, "found")).status, "completed");
  assert.equal(provider.submissions.length, 1); assert.equal(f.repository.inspect().ledger.length, 1);
});

test("无 taskId 的恢复只有匹配 attempt 的权威未提交证据才退款一次", async () => {
  const f = fixture(), provider = new FakeImageProvider(["throw_after_send"]);
  const { job } = await f.service.create(actor, f.command), processor = createImageProcessor(f.repository, provider);
  const submitted = await processor.execute(actor, job.id, "worker"), attemptId = submitted.slots[0].attemptId;
  const evidence = { source: "authoritative_lookup" as const, attemptId, reference: "provider-absence-audit-1" };
  provider.results.set(attemptId, { kind: "not_submitted", code: "authoritatively_absent", noSubmissionEvidence: evidence });
  const result = await processor.reconcile(actor, job.id, "recover");
  assert.equal(result.status, "failed"); assert.equal(result.refundedCredits, 2);
  assert.deepEqual(result.slots[0].noSubmissionEvidence, evidence);
  assert.equal(result.reservation.reserved, 0); assert.equal(result.reservation.released, 2);
  await processor.reconcile(actor, job.id, "repeat"); await processor.execute(actor, job.id, "no-new-attempt");
  assert.equal(provider.submissions.length, 1); assert.equal(f.repository.inspect().ledger.length, 2);
});

test("已知 taskId 的确定 failed 仍正常退款，不能与 not_submitted 混同", async () => {
  const f = fixture(), provider = new FakeImageProvider([{ kind: "pending", taskId: "known-failed-task" }]);
  const { job } = await f.service.create(actor, f.command), processor = createImageProcessor(f.repository, provider);
  const submitted = await processor.execute(actor, job.id, "worker");
  provider.results.set(submitted.slots[0].attemptId, failure);
  const failed = await processor.reconcile(actor, job.id, "lookup");
  assert.equal(failed.status, "failed"); assert.equal(failed.refundedCredits, 2); assert.equal(failed.reservation.released, 2);
  assert.equal(failed.slots[0].providerTaskId, "known-failed-task"); assert.equal(provider.submissions.length, 1);
  await processor.reconcile(actor, job.id, "repeat"); assert.equal(f.repository.inspect().ledger.length, 2);
});

test("仓库端独立拒绝矛盾未提交；原提交本地证据仅限同一 fence 的 submitting", async () => {
  const f = fixture(), { job } = await f.service.create(actor, f.command);
  const claim = (await f.repository.claim(actor, job.id, "worker", 1000))!;
  await f.repository.beginSubmission(claim.lease, 0);
  await f.repository.observe(claim.lease, 0, { kind: "pending", taskId: "accepted-task" });
  await assert.rejects(f.repository.observe(claim.lease, 0, { kind: "not_submitted", code: "missing" }),
    errorCode("invalid_submission_evidence"));
  const held = await f.repository.get(actor, job.id);
  assert.equal(held.slots[0].status, "pending"); assert.equal(held.refundedCredits, 0); assert.equal(held.reservation.reserved, 2);
  const g = fixture(), other = await g.service.create(actor, g.command);
  const original = (await g.repository.claim(actor, other.job.id, "original", 10))!;
  await g.repository.beginSubmission(original.lease, 0);
  const evidence = { source: "local_preflight" as const, attemptId: other.job.slots[0].attemptId, reference: "preflight-record" };
  const settled = await g.repository.observe(original.lease, 0, { kind: "not_submitted", code: "local_abort", noSubmissionEvidence: evidence });
  assert.equal(settled.refundedCredits, 2); assert.deepEqual(settled.slots[0].noSubmissionEvidence, evidence);
  const h = fixture(), last = await h.service.create(actor, h.command);
  const old = (await h.repository.claim(actor, last.job.id, "old", 10))!;
  await h.repository.beginSubmission(old.lease, 0); h.setNow(1011);
  const newer = (await h.repository.claim(actor, last.job.id, "new", 1000))!;
  await assert.rejects(h.repository.observe(newer.lease, 0, { kind: "not_submitted", code: "late_local_abort",
    noSubmissionEvidence: { ...evidence, attemptId: last.job.slots[0].attemptId } }), errorCode("invalid_submission_evidence"));
  assert.equal((await h.repository.get(actor, last.job.id)).refundedCredits, 0);
});
