import assert from "node:assert/strict";
import test from "node:test";
import type { AuthorizeInput, ModelAuthorization } from "../../lib/agent-model-ledger/contracts";
import { ModelLedgerError } from "../../lib/agent-model-ledger/contracts";
import type { ModelAccessDependencies, ModelAccessHttpDependencies } from "../../lib/agent-model-access/contracts";
import { createModelAccessService } from "../../lib/agent-model-access/service";
import { createModelAccessHandler } from "../../lib/agent-model-access/http";

const origin = "https://agent.example";
const path = "/api/agent/runs/run_1/model-access";
const digest = "a".repeat(64);
const confirmation = { expectedRunRevision: 7, planDigest: digest, policyVersion: "policy-v1",
  maxRequests: 2, maxInputTokens: 1000, maxOutputTokens: 500, expiresAt: 5000 };
function deferred() { let resolve!: () => void; const promise = new Promise<void>(r => { resolve = r; }); return { promise, resolve }; }
function fixture() {
  const events: string[] = [];
  let grant: ModelAuthorization | null = null;
  const dependencies: ModelAccessDependencies = {
    policy: { provider: "deepseek", model: "deepseek-flash", policyVersion: "policy-v1", maxRequests: 3,
      maxInputTokens: 10000, maxOutputTokens: 10000, maxLifetimeMs: 60000 }, now: () => 1000,
    repository: { async load(actor, runId) { events.push("load"); if (actor.userId !== "owner_1") throw new ModelLedgerError("not_found");
      return { run: { id: runId, userId: "owner_1", status: "attention", revision: 7, planDigest: digest } }; } },
    ledger: {
      async readSnapshot() { events.push("snapshot"); return { authorization: grant,
        validity: grant ? grant.revokedAt ? "revoked" : "active" : null,
        accounting: { requestAttempts: 0, inputTokensDecimal: "0", outputTokensDecimal: "0", unresolved: false, overage: false }, attempts: [] }; },
      async authorize(actor, input) { events.push("authorize"); const created = grant === null;
        if (grant && Object.keys(input).some(k => input[k as keyof AuthorizeInput] !== grant![k as keyof AuthorizeInput])) throw new ModelLedgerError("idempotency_conflict");
        grant ??= { ...input, id: "authorization_1", userId: actor.userId, requestDigest: "b".repeat(64), revision: 1, createdAt: 1000, revokedAt: null };
        return { authorization: grant, created, validity: grant.revokedAt ? "revoked" : "active" }; },
      async revoke(_actor, runId, id) { events.push("revoke"); if (!grant || grant.runId !== runId || grant.id !== id) throw new ModelLedgerError("not_found");
        if (!grant.revokedAt) grant = { ...grant, revokedAt: 1500, revision: 2 }; return grant; },
    },
  };
  return { dependencies, events, service: () => createModelAccessService(dependencies), grant: () => grant };
}
function makeHandler(f: ReturnType<typeof fixture>, overrides: Partial<ModelAccessHttpDependencies> = {}) {
  return createModelAccessHandler({ origin, authenticate: async () => ({ id: "owner_1" }),
    permissions: () => ["agent.model.authorize"], service: f.service(), ...overrides });
}
function request(suffix = "", method = "GET", value: unknown = confirmation, headers: Record<string, string> = {}, signal?: AbortSignal) {
  return new Request(origin + path + suffix, { method, headers: { ...(method === "POST"
    ? { origin, "content-type": "application/json", "idempotency-key": "key_1" } : {}), ...headers },
    ...(method === "POST" ? { body: JSON.stringify(value) } : {}), signal });
}
async function expectError(response: Response, status: number, error: string) {
  assert.equal(response.status, status);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await response.json(), { error });
}

test("工厂校验固定origin和deadline且构造零IO", () => {
  const f = fixture(); let calls = 0;
  const deps = { origin, authenticate: async () => { calls++; return null; }, permissions: () => { calls++; return []; } };
  assert.equal(typeof createModelAccessHandler(deps), "function");
  for (const bad of ["*", "https://agent.example/", "https://agent.example/path", "https://u:p@agent.example", "file://agent.example", "https://AGENT.example"]) {
    assert.throws(() => createModelAccessHandler({ ...deps, origin: bad }), { message: "invalid_configuration" });
  }
  for (const deadlineMs of [0, -1, 30001, 1.5, NaN]) assert.throws(() => createModelAccessHandler({ ...deps, deadlineMs }), { message: "invalid_configuration" });
  assert.equal(calls, 0); assert.equal(f.events.length, 0);
});

test("精确路径方法和空query/hash均拒绝且Allow准确", async () => {
  const f = fixture(), handle = makeHandler(f);
  for (const suffix of ["/", "/extra", "/authorize/", "/revoke/extra"]) await expectError(await handle(request(suffix)), 404, "not_found");
  for (const suffix of ["?", "?x=1", "#", "#private-sentinel"]) await expectError(await handle(request(suffix)), 400, "invalid_query");
  for (const id of ["run%5F1", "run%2F1", "run.1"]) await expectError(await handle(new Request(origin + path.replace("run_1", id))), 404, "not_found");
  for (const [suffix, method, allow] of [["", "POST", "GET"], ["/authorize", "GET", "POST"], ["/revoke", "PUT", "POST"]]) {
    const response = await handle(request(suffix, method));
    assert.equal(response.status, 405); assert.equal(response.headers.get("allow"), allow);
    assert.deepEqual(await response.json(), { error: "method_not_allowed" });
  }
  assert.equal(f.events.length, 0);
});

test("先认证并每次刷新权限，未装配和被拒请求不读body", async () => {
  const f = fixture(); let permissionCalls = 0, reads = 0;
  let allowed = true;
  const handle = makeHandler(f, { permissions: () => { permissionCalls++; return allowed ? ["agent.model.authorize"] : ["image.generate"]; } });
  const first = await handle(request("/authorize", "POST")); assert.equal(first.status, 200);
  allowed = false;
  const stream = () => new ReadableStream<Uint8Array>({ pull(controller) { reads++; controller.enqueue(new TextEncoder().encode("{}")); controller.close(); } }, { highWaterMark: 0 });
  const streamed = () => new Request(origin + path + "/authorize", { method: "POST", headers: { origin, "content-type": "application/json" }, body: stream(), duplex: "half" } as RequestInit);
  await expectError(await handle(streamed()), 403, "forbidden");
  await expectError(await makeHandler(f, { authenticate: async () => null })(streamed()), 401, "unauthorized");
  await expectError(await makeHandler(f, { service: undefined })(streamed()), 503, "service_unavailable");
  await expectError(await handle(request("/authorize", "POST", confirmation, { origin: "https://foreign.example" })), 403, "invalid_origin");
  assert.equal(permissionCalls, 3); assert.equal(reads, 0); assert.equal(f.events.filter(v => v === "authorize").length, 1);
});

test("三个端点仅返回公开白名单且GET不写，跨owner固定404", async () => {
  const f = fixture(), handle = makeHandler(f);
  const review = await handle(request()); assert.equal(review.status, 200);
  const before = await review.json(); assert.equal(before.policy.monetaryBudget, "not_configured"); assert.equal(before.authorization, null);
  assert.deepEqual(f.events, ["load", "snapshot"]);
  const authorization = await (await handle(request("/authorize", "POST"))).json();
  assert.equal(authorization.created, true); assert.equal(authorization.validity, "active");
  assert.equal((await (await handle(request("/authorize", "POST"))).json()).created, false);
  const revoke = () => handle(request("/revoke", "POST", { authorizationId: "authorization_1" }));
  assert.equal((await (await revoke()).json()).validity, "revoked");
  assert.equal((await (await revoke()).json()).authorization.revision, 2);
  const text = JSON.stringify(await (await handle(request())).json());
  for (const forbidden of ["owner_1", "key_1", "requestDigest", "expectedRunRevision", "attempts", "userId"]) assert.equal(text.includes(forbidden), false);
  await expectError(await makeHandler(f, { authenticate: async () => ({ id: "other_owner" }) })(request()), 404, "not_found");
});

test("授权body字段与Idempotency-Key严格，撤销无需key", async () => {
  const f = fixture(), handle = makeHandler(f);
  for (const extra of ["owner", "source", "permissions", "model", "provider", "money", "pricing"]) {
    await expectError(await handle(request("/authorize", "POST", { ...confirmation, [extra]: "private-sentinel" })), 400, "invalid_authorization");
  }
  for (const key of ["", "a,b", "key key", "a".repeat(129)]) await expectError(await handle(request("/authorize", "POST", confirmation, { "idempotency-key": key })), 400, "invalid_idempotency_key");
  const missing = request("/authorize", "POST"); missing.headers.delete("idempotency-key");
  await expectError(await handle(missing), 400, "invalid_idempotency_key");
  const duplicate = request("/authorize", "POST"); duplicate.headers.append("idempotency-key", "key_1");
  await expectError(await handle(duplicate), 400, "invalid_idempotency_key");
  assert.equal((await handle(request("/authorize", "POST"))).status, 200);
  await expectError(await handle(request("/authorize", "POST", { ...confirmation, maxRequests: 1001 })), 409, "idempotency_conflict");
  await expectError(await handle(request("/authorize", "POST", { ...confirmation, maxRequests: 1001 }, { "idempotency-key": "new_key" })), 400, "invalid_authorization");
  const revoke = request("/revoke", "POST", { authorizationId: "authorization_1" }); revoke.headers.delete("idempotency-key");
  assert.equal((await handle(revoke)).status, 200);
  await expectError(await handle(request("/revoke", "POST", { authorizationId: "authorization_1", owner: "x" })), 400, "invalid_authorization");
});

test("可信origin不随请求URL或Host改变，身份和权限污染固定拒绝", async () => {
  const f = fixture(), handle = makeHandler(f); let getters = 0;
  const foreign = new Request("https://foreign.example" + path + "/authorize", { method: "POST",
    headers: { origin: "https://foreign.example", host: "foreign.example", "content-type": "application/json", "idempotency-key": "key_1" }, body: JSON.stringify(confirmation) });
  await expectError(await handle(foreign), 403, "invalid_origin");
  const poisoned = { get id() { getters++; return "owner_1"; } };
  await expectError(await makeHandler(f, { authenticate: async () => poisoned })(request()), 503, "service_unavailable");
  await expectError(await makeHandler(f, { permissions: () => ["agent.model.authorize", 1] as unknown as string[] })(request()), 503, "service_unavailable");
  assert.equal(getters, 0); assert.equal(f.events.length, 0);
});

test("已中止请求零端口IO，正常返回后移除父signal监听", async () => {
  const f = fixture(), before = new AbortController(); before.abort();
  let calls = 0;
  await expectError(await makeHandler(f, { authenticate: async () => { calls++; return { id: "owner_1" }; } })(request("", "GET", undefined, {}, before.signal)), 499, "request_aborted");
  assert.equal(calls, 0);
  const parent = new AbortController(); let workSignal: AbortSignal | undefined;
  const handle = makeHandler(f, { authenticate: async (_req, signal) => { workSignal = signal; return { id: "owner_1" }; } });
  assert.equal((await handle(request("", "GET", undefined, {}, parent.signal))).status, 200);
  assert.ok(workSignal); assert.equal(workSignal.aborted, false);
  parent.abort();
  assert.equal(workSignal.aborted, false, "响应后父监听应已移除，不再触发已结束的工作signal");
});

test("HTTP用真实流校验JSON/UTF8和实际32KiB上限", async () => {
  const f = fixture(), handle = makeHandler(f);
  await expectError(await handle(request("/authorize", "POST", confirmation, { "content-type": "text/plain" })), 415, "json_required");
  for (const bytes of [new Uint8Array([0xc3, 0x28]), new TextEncoder().encode("{"), new TextEncoder().encode("[]")]) {
    const req = new Request(origin + path + "/authorize", { method: "POST", headers: { origin, "content-type": "application/json", "idempotency-key": "k" }, body: bytes });
    await expectError(await handle(req), 400, "invalid_json");
  }
  const huge = new Request(origin + path + "/authorize", { method: "POST", headers: { origin, "content-type": "application/json", "idempotency-key": "k", "content-length": "1" }, body: " ".repeat(32769) });
  await expectError(await handle(huge), 413, "body_too_large");
  assert.equal(f.events.length, 0);
});

test("认证和无signal只读端口中止后等真实settle，不开启下一端口", async () => {
  const f = fixture(), entered = deferred(), release = deferred(), controller = new AbortController();
  let settled = false;
  const handle = makeHandler(f, { authenticate: async () => { entered.resolve(); await release.promise; return { id: "owner_1" }; } });
  const work = handle(request("", "GET", undefined, {}, controller.signal)).then(r => { settled = true; return r; });
  try { await entered.promise; controller.abort(); await Promise.resolve(); assert.equal(settled, false); assert.equal(f.events.length, 0); }
  finally { release.resolve(); }
  await expectError(await work, 499, "request_aborted");

  const readEntered = deferred(), readRelease = deferred(), aborted = new AbortController();
  f.dependencies.ledger.readSnapshot = async () => { readEntered.resolve(); await readRelease.promise;
    return { authorization: null, validity: null, accounting: { requestAttempts: 0, inputTokensDecimal: "0", outputTokensDecimal: "0", unresolved: false, overage: false }, attempts: [] }; };
  const second = makeHandler(f); let readSettled = false;
  const readWork = second(request("", "GET", undefined, {}, aborted.signal)).then(r => { readSettled = true; return r; });
  try { await readEntered.promise; aborted.abort(); await Promise.resolve(); assert.equal(readSettled, false); }
  finally { readRelease.resolve(); }
  await expectError(await readWork, 499, "request_aborted");
});

test("deadline限制后续工作但等待忽略signal的权限端口真实结束", async () => {
  const f = fixture(), stopped = deferred(), release = deferred(); let settled = false;
  const handle = makeHandler(f, { deadlineMs: 10, permissions: async (_user, signal) => {
    assert.ok(signal); signal.addEventListener("abort", stopped.resolve, { once: true }); await release.promise; return ["agent.model.authorize"]; } });
  const work = handle(request()).then(r => { settled = true; return r; });
  try { await stopped.promise; assert.equal(settled, false); assert.equal(f.events.length, 0); }
  finally { release.resolve(); }
  await expectError(await work, 504, "request_timeout");
});

test("deadline取消慢body后等待底层cancel与reader释放", async () => {
  const f = fixture(), cancelEntered = deferred(), release = deferred(), pullRelease = deferred();
  const body = new ReadableStream<Uint8Array>({
    pull() { return pullRelease.promise; },
    cancel() { cancelEntered.resolve(); return release.promise; },
  }, { highWaterMark: 0 });
  const req = new Request(origin + path + "/authorize", { method: "POST", headers: { origin,
    "content-type": "application/json", "idempotency-key": "slow_key" }, body, duplex: "half" } as RequestInit);
  let settled = false;
  const work = makeHandler(f, { deadlineMs: 10 })(req).then(r => { settled = true; return r; });
  try { await cancelEntered.promise; assert.equal(settled, false); assert.equal(f.events.length, 0); }
  finally { release.resolve(); pullRelease.resolve(); }
  await expectError(await work, 504, "request_timeout");
  assert.equal(req.body!.locked, false);
});

test("已提交后abort返回未知499，原key与原expiresAt可明确重放", async () => {
  const f = fixture(), committed = deferred(), release = deferred(), controller = new AbortController();
  const original = f.dependencies.ledger.authorize;
  f.dependencies.ledger.authorize = async (...args) => { const result = await original(...args); committed.resolve(); await release.promise; return result; };
  const handle = makeHandler(f); let settled = false;
  const work = handle(request("/authorize", "POST", confirmation, {}, controller.signal)).then(r => { settled = true; return r; });
  try { await committed.promise; assert.ok(f.grant()); controller.abort(); await Promise.resolve(); assert.equal(settled, false); }
  finally { release.resolve(); }
  await expectError(await work, 499, "request_aborted");
  const replay = await handle(request("/authorize", "POST")); assert.equal(replay.status, 200);
  assert.equal((await replay.json()).created, false); assert.equal(f.grant()!.expiresAt, confirmation.expiresAt);
  assert.equal(f.events.filter(v => v === "authorize").length, 2);
});

test("依赖污染与原始异常不会进入HTTP成功或错误响应", async () => {
  const f = fixture(), actual = f.service(); let getterCalls = 0;
  const handle = makeHandler(f, { service: { ...actual, async review(...args) {
    const dto = await actual.review(...args); return { ...dto, private: "private-sentinel" };
  } } });
  const response = await handle(request()); assert.equal(response.status, 200); assert.equal((await response.text()).includes("private-sentinel"), false);
  const poisoned = makeHandler(f, { service: { ...actual, async review(...args) { const dto = { ...await actual.review(...args) };
    Object.defineProperty(dto, "private", { get() { getterCalls++; return "private-sentinel"; } }); return dto; } } });
  await expectError(await poisoned(request()), 503, "service_unavailable"); assert.equal(getterCalls, 0);
  await expectError(await makeHandler(f, { authenticate: async () => { throw new Error("private-sentinel https://secret.invalid"); } })(request()), 503, "service_unavailable");
});
