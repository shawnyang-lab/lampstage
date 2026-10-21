import assert from "node:assert/strict";
import test from "node:test";
import { createModelAccessService } from "../../lib/agent-model-access/service";
import { ModelAccessError, type ModelAccessDependencies } from "../../lib/agent-model-access/contracts";
import { MAX_TOKEN_LIMIT, ModelLedgerError, type LedgerSnapshot, type ModelAuthorization } from "../../lib/agent-model-ledger/contracts";
import { AgentError, type ActorContext, type AgentRun } from "../../lib/agent/contracts";

const policy = { provider: "deepseek" as const, model: "deepseek-flash" as const, policyVersion: "policy-v1",
  maxRequests: 5, maxInputTokens: 10000, maxOutputTokens: 1000, maxLifetimeMs: 60000 };

test("构造模型授权服务没有依赖IO且只提供三项能力", () => {
  let calls = 0;
  const unexpected = async () => { calls++; throw new Error("unexpected_port"); };
  const service = createModelAccessService({ policy, now: () => 1000,
    repository: { load: unexpected }, ledger: { authorize: unexpected, revoke: unexpected, readSnapshot: unexpected } });
  assert.deepEqual(Object.keys(service).sort(), ["authorize", "review", "revoke"]);
  assert.equal(calls, 0);
});

test("不合法可信policy在构造时固定拒绝且不触发端口", () => {
  let calls = 0;
  const unexpected = async () => { calls++; throw new Error("PRIVATE_PORT"); };
  for (const invalid of [{ ...policy, maxRequests: 1001 }, { ...policy, maxLifetimeMs: 0 },
    { ...policy, model: "other-model" }]) {
    assert.throws(() => createModelAccessService({ policy: invalid as typeof policy, now: () => 1000,
      repository: { load: unexpected }, ledger: { authorize: unexpected, revoke: unexpected, readSnapshot: unexpected } }),
    (error: unknown) => error instanceof ModelAccessError && error.code === "invalid_configuration");
  }
  assert.equal(calls, 0);
});

const actor: ActorContext = { userId: "user_1", source: "session", permissions: ["agent.model.authorize"] };
const readActor: ActorContext = { userId: "user_1", source: "session", permissions: [] };
const planDigest = "a".repeat(64);
const run: Pick<AgentRun, "id" | "userId" | "status" | "revision" | "planDigest"> =
  { id: "run_1", userId: "user_1", status: "waiting_review", revision: 7, planDigest };
const confirmation = { expectedRunRevision: 7, planDigest, policyVersion: "policy-v1",
  maxRequests: 3, maxInputTokens: 9000, maxOutputTokens: 900, expiresAt: 2000 };
const grant: ModelAuthorization = { id: "grant_1", runId: run.id, userId: run.userId,
  clientRequestId: "key.1", requestDigest: "b".repeat(64), provider: "deepseek", model: "deepseek-flash",
  ...confirmation, revision: 2, revokedAt: null, createdAt: 1000 };
const accounting = { requestAttempts: 2, inputTokensDecimal: "90071992547409931234567890",
  outputTokensDecimal: "90071992547409939876543210", unresolved: true, overage: false };

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

function fixture(options: { snapshot?: LedgerSnapshot; currentRun?: typeof run; currentPolicy?: typeof policy;
  now?: number; clock?: () => number } = {}) {
  const calls = { load: [] as unknown[][], read: [] as unknown[][], authorize: [] as unknown[][], revoke: [] as unknown[][] };
  let currentRun = options.currentRun ?? run;
  let currentSnapshot: LedgerSnapshot = options.snapshot ?? { authorization: null, validity: null, accounting: {
    requestAttempts: 0, inputTokensDecimal: "0", outputTokensDecimal: "0", unresolved: false, overage: false }, attempts: [] };
  let loadImpl: ModelAccessDependencies["repository"]["load"] = async () => ({ run: currentRun });
  let readImpl: ModelAccessDependencies["ledger"]["readSnapshot"] = async () => currentSnapshot;
  let authorizeImpl: ModelAccessDependencies["ledger"]["authorize"] = async (_actor, input) =>
    ({ authorization: { ...grant, ...input }, created: true, validity: "active" });
  const repository: ModelAccessDependencies["repository"] = { async load(...args) { calls.load.push(args); return loadImpl(...args); } };
  const ledger: ModelAccessDependencies["ledger"] = {
    async readSnapshot(...args) { calls.read.push(args); return readImpl(...args); },
    async authorize(...args) { calls.authorize.push(args); return authorizeImpl(...args); },
    async revoke(...args) { calls.revoke.push(args); return { ...grant, revokedAt: 1100, revision: 3 }; },
  };
  const service = createModelAccessService({ policy: options.currentPolicy ?? policy,
    now: options.clock ?? (() => options.now ?? 1000), repository, ledger });
  return { service, calls, repository, ledger,
    setRun(value: typeof run) { currentRun = value; }, setSnapshot(value: LedgerSnapshot) { currentSnapshot = value; },
    setLoad(value: typeof loadImpl) { loadImpl = value; }, setRead(value: typeof readImpl) { readImpl = value; },
    setAuthorize(value: typeof authorizeImpl) { authorizeImpl = value; } };
}

async function errorCode(promise: Promise<unknown>, code: ModelAccessError["code"]) {
  await assert.rejects(promise, (error: unknown) => error instanceof ModelAccessError && error.code === code);
}

test("审阅仅含公开白名单、精确十进制计量及单位", async () => {
  const f = fixture({ snapshot: { authorization: { ...grant, privateCompletion: "PRIVATE_COMPLETION" } as ModelAuthorization,
    validity: "active", accounting: { ...accounting, providerRequestId: "PRIVATE_PROVIDER_ID" } as typeof accounting,
    attempts: [{ id: "PRIVATE_ATTEMPT_ID", turnId: "PRIVATE_TURN_ID", state: "unknown", revision: 1,
      requestDigest: "PRIVATE_ATTEMPT_DIGEST", overage: false }] } });
  const result = await f.service.review(readActor, run.id);
  assert.deepEqual(result, {
    run: { id: run.id, status: run.status, revision: run.revision, planDigest: run.planDigest },
    policy: { provider: policy.provider, model: policy.model, policyVersion: policy.policyVersion,
      limits: { maxRequests: policy.maxRequests, maxInputTokens: policy.maxInputTokens, maxOutputTokens: policy.maxOutputTokens },
      maxLifetimeMs: policy.maxLifetimeMs,
      units: { requestAttempts: "requests", inputTokens: "tokens", outputTokens: "tokens" }, monetaryBudget: "not_configured" },
    authorization: { id: grant.id, runId: grant.runId, provider: grant.provider, model: grant.model,
      policyVersion: grant.policyVersion, planDigest: grant.planDigest, revision: grant.revision,
      limits: { maxRequests: grant.maxRequests, maxInputTokens: grant.maxInputTokens, maxOutputTokens: grant.maxOutputTokens },
      createdAt: grant.createdAt, expiresAt: grant.expiresAt, revokedAt: grant.revokedAt, validity: "active" },
    accounting: { requestAttempts: accounting.requestAttempts,
      accountedInputTokensDecimal: accounting.inputTokensDecimal,
      accountedOutputTokensDecimal: accounting.outputTokensDecimal, unresolved: true, overage: false },
  });
  assert.equal(JSON.stringify(result).includes("PRIVATE_"), false);
  assert.equal(f.calls.authorize.length + f.calls.revoke.length, 0);
});

test("新授权转发七项确认及原完整CAS，返回created和真实validity", async () => {
  const f = fixture();
  const receipt = await f.service.authorize(actor, run.id, "key.1", confirmation);
  assert.deepEqual(f.calls.authorize[0]?.[1], { runId: run.id, clientRequestId: "key.1",
    provider: policy.provider, model: policy.model, ...confirmation });
  assert.equal(receipt.created, true);
  assert.equal(receipt.validity, "active");
  assert.deepEqual(receipt.authorization.limits, { maxRequests: 3, maxInputTokens: 9000, maxOutputTokens: 900 });
  assert.equal(JSON.stringify(receipt).includes("PRIVATE_"), false);
});

test("新key的政策版本、额度和绝对到期严格拒绝，不静默缩小", async () => {
  const f = fixture();
  const cases = [
    { ...confirmation, policyVersion: "old" },
    { ...confirmation, maxRequests: 6 },
    { ...confirmation, maxInputTokens: 10001 },
    { ...confirmation, maxOutputTokens: 1001 },
    { ...confirmation, maxRequests: 0 },
    { ...confirmation, expiresAt: 1000 },
    { ...confirmation, expiresAt: 61001 },
  ];
  for (const input of cases) await assert.rejects(f.service.authorize(actor, run.id, "new.key", input), ModelAccessError);
  assert.equal(f.calls.authorize.length, 0);
});

test("相同key七字段一致时跨新policy、修订、closed、撤销和过期仍以原完整输入交ledger", async () => {
  const older = { ...grant, model: "deepseek-v4-pro" as const, policyVersion: "old-policy", expectedRunRevision: 4,
    planDigest: "c".repeat(64), maxRequests: 2, maxInputTokens: 200, maxOutputTokens: 100,
    createdAt: 100, expiresAt: 900, revokedAt: 850 };
  const original = { expectedRunRevision: older.expectedRunRevision, planDigest: older.planDigest,
    policyVersion: older.policyVersion, maxRequests: older.maxRequests, maxInputTokens: older.maxInputTokens,
    maxOutputTokens: older.maxOutputTokens, expiresAt: older.expiresAt };
  const f = fixture({ currentRun: { ...run, status: "completed", revision: 99, planDigest: "d".repeat(64) },
    currentPolicy: { ...policy, policyVersion: "new-policy", model: "deepseek-flash", maxRequests: 1 }, now: 2000,
    snapshot: { authorization: older, validity: "revoked", accounting, attempts: [] } });
  f.setAuthorize(async () => ({ authorization: older, created: false, validity: "revoked" }));
  const result = await f.service.authorize(actor, run.id, older.clientRequestId, original);
  assert.equal(result.created, false);
  assert.equal(result.validity, "revoked");
  assert.deepEqual(f.calls.authorize[0]?.[1], {
    runId: run.id, clientRequestId: older.clientRequestId, provider: older.provider, model: older.model, ...original });
  assert.equal(result.authorization.validity, "revoked");
});

test("同key在expired、plan_changed、run_closed下均保留真实validity且不读取当前clock", async () => {
  const original = { ...grant, provider: "deepseek" as const, model: "deepseek-v4-pro" as const,
    policyVersion: "old-policy", expectedRunRevision: 3, planDigest: "c".repeat(64),
    maxRequests: 4, maxInputTokens: 6000, maxOutputTokens: 500, createdAt: 100, expiresAt: 900 };
  const input = { expectedRunRevision: original.expectedRunRevision, planDigest: original.planDigest,
    policyVersion: original.policyVersion, maxRequests: original.maxRequests, maxInputTokens: original.maxInputTokens,
    maxOutputTokens: original.maxOutputTokens, expiresAt: original.expiresAt };
  for (const validity of ["expired", "plan_changed", "run_closed"] as const) {
    const f = fixture({ currentRun: { ...run, status: "completed", revision: 99, planDigest: "d".repeat(64) },
      currentPolicy: { ...policy, model: "deepseek-flash", policyVersion: "new-policy",
        maxRequests: 1, maxInputTokens: 100, maxOutputTokens: 50, maxLifetimeMs: 1 },
      clock: () => { throw Error("PRIVATE_CLOCK_MUST_NOT_RUN"); },
      snapshot: { authorization: original, validity, accounting, attempts: [] } });
    f.setAuthorize(async () => ({ authorization: original, created: false, validity }));
    const result = await f.service.authorize(actor, run.id, original.clientRequestId, input);
    assert.deepEqual(f.calls.authorize[0]?.[1], { runId: run.id, clientRequestId: original.clientRequestId,
      provider: original.provider, model: original.model, ...input });
    assert.equal(result.created, false);
    assert.equal(result.validity, validity);
    assert.equal(result.authorization.validity, validity);
  }
});

test("相同key改任意确认字段均固定幂等冲突，权限撤销先于回放", async () => {
  const f = fixture({ snapshot: { authorization: grant, validity: "active", accounting, attempts: [] } });
  const fields = ["expectedRunRevision", "planDigest", "policyVersion", "maxRequests", "maxInputTokens", "maxOutputTokens", "expiresAt"] as const;
  for (const field of fields) {
    const changed = { ...confirmation, [field]: field === "planDigest" ? "d".repeat(64)
      : typeof confirmation[field] === "number" ? (confirmation[field] as number) + 1 : "changed" };
    await errorCode(f.service.authorize(actor, run.id, grant.clientRequestId, changed), "idempotency_conflict");
  }
  await errorCode(f.service.authorize(readActor, run.id, grant.clientRequestId, confirmation), "forbidden");
  assert.equal(f.calls.authorize.length, 0);
});

test("同key七字段合法形状的越界变更仍是幂等冲突；新key越界仍拒绝原始确认", async () => {
  const f = fixture({ snapshot: { authorization: grant, validity: "active", accounting, attempts: [] } });
  const changed = [
    { ...confirmation, maxRequests: 1001 },
    { ...confirmation, maxRequests: 0 },
    { ...confirmation, maxInputTokens: MAX_TOKEN_LIMIT + 1 },
    { ...confirmation, expectedRunRevision: -1 },
    { ...confirmation, expiresAt: 0 },
    { ...confirmation, policyVersion: "policy-v2" },
  ];
  for (const input of changed) {
    await errorCode(f.service.authorize(actor, run.id, grant.clientRequestId, input), "idempotency_conflict");
  }
  assert.equal(f.calls.authorize.length, 0);
  for (const input of changed.slice(0, 5)) {
    await errorCode(f.service.authorize(actor, run.id, "new.key", input), "invalid_authorization");
  }
  assert.equal(f.calls.authorize.length, 0);
});

test("只接受session、同owner读写，且写入权限独立于旧图片/规划权限", async () => {
  const f = fixture();
  for (const unsafe of [
    { ...actor, source: "api_key" as const }, { ...actor, source: "worker" as const },
    { ...actor, userId: "user_2" },
  ]) {
    await assert.rejects(f.service.review(unsafe, run.id), ModelAccessError);
    await assert.rejects(f.service.authorize(unsafe, run.id, "key.1", confirmation), ModelAccessError);
    await assert.rejects(f.service.revoke(unsafe, run.id, grant.id), ModelAccessError);
  }
  const imageActor: ActorContext = { ...readActor, permissions: ["image.generate", "agent.full_plan"] };
  await errorCode(f.service.authorize(imageActor, run.id, "key.1", confirmation), "forbidden");
  await errorCode(f.service.revoke(imageActor, run.id, grant.id), "forbidden");
  assert.equal(f.calls.authorize.length + f.calls.revoke.length, 0);
});

test("撤销只转发指定run/id且返回安全revoked投影，不触及执行端口", async () => {
  const f = fixture();
  const result = await f.service.revoke(actor, run.id, grant.id);
  assert.deepEqual(f.calls.revoke[0]?.slice(0, 3), [actor, run.id, grant.id]);
  assert.equal(result.validity, "revoked");
  assert.equal(result.authorization.validity, "revoked");
  assert.equal(result.authorization.revokedAt, 1100);
  assert.equal(JSON.stringify(result).includes("PRIVATE_"), false);
  assert.deepEqual(Object.keys(f.service).sort(), ["authorize", "review", "revoke"]);
});

test("ledger决定跨run key、既有grant及并发冲突；服务不伪造成功", async () => {
  const f = fixture();
  f.setAuthorize(async () => { throw new ModelLedgerError("idempotency_conflict"); });
  await errorCode(f.service.authorize(actor, run.id, "key.1", confirmation), "idempotency_conflict");
  f.setAuthorize(async () => { throw new ModelLedgerError("authorization_conflict"); });
  await errorCode(f.service.authorize(actor, run.id, "key.2", confirmation), "authorization_conflict");
  const parallel = await Promise.allSettled([
    f.service.authorize(actor, run.id, "key.3", confirmation), f.service.authorize(actor, run.id, "key.4", confirmation),
  ]);
  assert.deepEqual(parallel.map((x) => x.status), ["rejected", "rejected"]);
  assert.equal(f.calls.authorize.length, 4);
});

test("同key并发的created由gated fake ledger原子决断，服务不做本地缓存", async () => {
  const f = fixture();
  const release = deferred<void>();
  let entries = 0;
  f.setAuthorize(async (_who, input) => {
    const order = ++entries;
    await release.promise;
    return { authorization: { ...grant, ...input }, created: order === 1, validity: "active" };
  });
  const first = f.service.authorize(actor, run.id, grant.clientRequestId, confirmation);
  const second = f.service.authorize(actor, run.id, grant.clientRequestId, confirmation);
  let results: PromiseSettledResult<Awaited<typeof first>>[] = [];
  try {
    for (let i = 0; i < 20 && entries < 2; i++) await Promise.resolve();
    assert.equal(entries, 2);
    assert.equal(f.calls.authorize.length, 2);
  } finally {
    release.resolve();
    results = await Promise.allSettled([first, second]);
  }
  assert.deepEqual(results.map((value) => value.status), ["fulfilled", "fulfilled"]);
  assert.deepEqual(results.map((value) => value.status === "fulfilled" && value.value.created), [true, false]);
  assert.deepEqual(f.calls.authorize.map((args) => args[1]), [
    { runId: run.id, clientRequestId: grant.clientRequestId, provider: policy.provider, model: policy.model, ...confirmation },
    { runId: run.id, clientRequestId: grant.clientRequestId, provider: policy.provider, model: policy.model, ...confirmation },
  ]);
});

test("污染的run、grant、计量及未知端口异常固定失败且不泄露哨兵", async () => {
  const f = fixture();
  const bad = [
    { authorization: { ...grant, userId: "user_2" }, validity: "active", accounting, attempts: [] },
    { authorization: grant, validity: "alien", accounting, attempts: [] },
    { authorization: grant, validity: "active", accounting: { ...accounting, inputTokensDecimal: "9007199254740993.5" }, attempts: [] },
    { authorization: grant, validity: "active", accounting: { ...accounting, outputTokensDecimal: "-1" }, attempts: [] },
    { authorization: { ...grant, createdAt: Number.NaN }, validity: "active", accounting, attempts: [] },
  ];
  for (const [index, value] of bad.entries()) {
    f.setSnapshot(value as LedgerSnapshot);
    await errorCode(f.service.review(actor, run.id), index === 0 ? "not_found" : "service_unavailable");
  }
  f.setLoad(async () => { throw new Error("PRIVATE_RAW_ERROR"); });
  await errorCode(f.service.review(actor, run.id), "service_unavailable");
  f.setLoad(async () => { throw new AgentError("PRIVATE_AGENT_ERROR"); });
  await errorCode(f.service.review(actor, run.id), "service_unavailable");
});

test("依赖输出的getter不执行，非法授权结果不回显私有值", async () => {
  let getterCalls = 0;
  const f = fixture();
  f.setRead(async () => ({ authorization: null, validity: null, accounting: {
    requestAttempts: 0, inputTokensDecimal: "0", outputTokensDecimal: "0", unresolved: false, overage: false },
    get attempts() { getterCalls++; return []; } } as LedgerSnapshot));
  await errorCode(f.service.review(actor, run.id), "service_unavailable");
  assert.equal(getterCalls, 0);
  f.setRead(async () => ({ authorization: null, validity: null, accounting: {
    requestAttempts: 0, inputTokensDecimal: "0", outputTokensDecimal: "0", unresolved: false, overage: false }, attempts: [] }));
  f.setAuthorize(async () => ({ authorization: { ...grant, model: "PRIVATE_MODEL" } as unknown as ModelAuthorization,
    created: true, validity: "active" }));
  await errorCode(f.service.authorize(actor, run.id, "key.1", confirmation), "service_unavailable");
});

test("首次await前冻结actor、确认和policy，输入getter不得运行", async () => {
  const gate = deferred<{ run: typeof run }>();
  const mutablePolicy = { ...policy };
  const f = fixture({ currentPolicy: mutablePolicy });
  f.setLoad(async () => gate.promise);
  const mutableActor: ActorContext = { userId: actor.userId, source: "session", permissions: ["agent.model.authorize"] };
  const mutableInput = { ...confirmation };
  const operation = f.service.authorize(mutableActor, run.id, "key.1", mutableInput);
  try {
    mutableInput.maxRequests = 99;
    (mutableActor as { userId: string }).userId = "user_2";
    (mutableActor.permissions as string[]).splice(0, 1);
    mutablePolicy.maxRequests = 1;
  } finally { gate.resolve({ run }); }
  await operation;
  assert.deepEqual(f.calls.authorize[0]?.[1], { runId: run.id, clientRequestId: "key.1", provider: policy.provider,
    model: policy.model, ...confirmation });
  assert.deepEqual(f.calls.authorize[0]?.[0], actor);
  let getterCalls = 0;
  const poisoned = { ...confirmation, get maxRequests() { getterCalls++; return 3; } };
  await assert.rejects(f.service.authorize(actor, run.id, "key.2", poisoned), ModelAccessError);
  assert.equal(getterCalls, 0);
});

test("无signal的load/readSnapshot必须等待真实settle才抛request_aborted", async () => {
  const loadGate = deferred<{ run: typeof run }>();
  const loadEntered = deferred<void>();
  const f = fixture();
  f.setLoad(async () => { loadEntered.resolve(); return loadGate.promise; });
  const controller = new AbortController();
  let settled = false;
  const pending = f.service.review(actor, run.id, controller.signal).finally(() => { settled = true; });
  try {
    await Promise.race([loadEntered.promise, pending.then(() => { throw Error("load not entered"); }, error => { throw error; })]);
    controller.abort();
    await Promise.resolve();
    assert.equal(settled, false);
  } finally { loadGate.resolve({ run }); }
  await errorCode(pending, "request_aborted");

  const readGate = deferred<LedgerSnapshot>();
  const readEntered = deferred<void>();
  const g = fixture();
  g.setRead(async () => { readEntered.resolve(); return readGate.promise; });
  const nextController = new AbortController();
  let nextSettled = false;
  const next = g.service.review(actor, run.id, nextController.signal).finally(() => { nextSettled = true; });
  try {
    await Promise.race([readEntered.promise, next.then(() => { throw Error("readSnapshot not entered"); }, error => { throw error; })]);
    nextController.abort();
    await Promise.resolve();
    assert.equal(nextSettled, false);
  } finally { readGate.resolve({ authorization: null, validity: null, accounting: {
    requestAttempts: 0, inputTokensDecimal: "0", outputTokensDecimal: "0", unresolved: false, overage: false }, attempts: [] });
  }
  await errorCode(next, "request_aborted");
});

test("authorize提交后abort结果未知，原key可获ledger真实回放", async () => {
  const gate = deferred<void>();
  const entered = deferred<void>();
  const f = fixture();
  const controller = new AbortController();
  f.setAuthorize(async () => { entered.resolve(); await gate.promise;
    return { authorization: grant, created: true, validity: "active" }; });
  const first = f.service.authorize(actor, run.id, grant.clientRequestId, confirmation, controller.signal);
  try {
    await Promise.race([entered.promise, first.then(() => { throw Error("authorize did not reach ledger"); }, error => { throw error; })]);
    controller.abort();
  } finally { gate.resolve(); }
  await errorCode(first, "request_aborted");
  f.setSnapshot({ authorization: grant, validity: "active", accounting, attempts: [] });
  f.setAuthorize(async () => ({ authorization: grant, created: false, validity: "active" }));
  const replay = await f.service.authorize(actor, run.id, grant.clientRequestId, confirmation);
  assert.equal(replay.created, false);
  assert.equal(replay.validity, "active");
});
