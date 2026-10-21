import assert from "node:assert/strict";
import test from "node:test";
import { projectCompletion } from "../../lib/agent-model/projection";
import { projectUsage } from "../../lib/agent-model/usage";

test("部分usage联合缓存与输出仍须存在非负安全计数解，不填补缺失字段", () => {
  for (const value of [
    { completion_tokens: 9, total_tokens: 10, prompt_cache_hit_tokens: 8, prompt_cache_miss_tokens: 2 },
    { completion_tokens: 9, total_tokens: 10, prompt_cache_hit_tokens: 2 },
    { completion_tokens: 9, total_tokens: 20, prompt_cache_hit_tokens: 8, prompt_cache_miss_tokens: 2 },
    { completion_tokens: Number.MAX_SAFE_INTEGER, prompt_cache_hit_tokens: 1 },
  ]) assert.equal(projectUsage(value).state, "invalid");
  for (const value of [
    { completion_tokens: 9, total_tokens: 10, prompt_cache_hit_tokens: 1 },
    { completion_tokens: 9, total_tokens: 19, prompt_cache_hit_tokens: 8, prompt_cache_miss_tokens: 2 },
  ]) {
    const result = projectUsage(value); assert.equal(result.state, "missing"); assert.equal(result.inputTokens, null);
  }
});

test("五类部分计数的有限组合与独立完整计数解一致", () => {
  const fields = ["prompt_tokens", "completion_tokens", "total_tokens", "prompt_cache_hit_tokens", "prompt_cache_miss_tokens"] as const;
  const solutions: number[][] = [];
  for (let hit = 0; hit <= 3; hit++) for (let miss = 0; miss <= 3; miss++) for (let output = 0; output <= 3; output++) {
    solutions.push([hit + miss, output, hit + miss + output, hit, miss]);
  }
  // 缺失值或0..3组成的3125种观察：已知计数一致才存在完整的非负解。
  for (let pattern = 0; pattern < 3125; pattern++) {
    let remaining = pattern;
    const values = fields.map(() => { const value = remaining % 5; remaining = Math.floor(remaining / 5); return value === 4 ? null : value; });
    const possible = solutions.some(solution => values.every((value, index) => value === null || value === solution[index]));
    const observed = Object.fromEntries(fields.map((field, index) => [field, values[index]]));
    const result = projectUsage(observed);
    assert.equal(result.state === "invalid", !possible, JSON.stringify(observed));
    if (possible) {
      assert.equal(result.state, values.every(value => value !== null) ? "complete" : "missing");
      assert.deepEqual([result.inputTokens, result.outputTokens, result.totalTokens, result.cacheHitTokens, result.cacheMissTokens], values);
    }
  }
});

const model = "deepseek-flash" as const;
const fullUsage = {
  prompt_tokens: 10, completion_tokens: 4, total_tokens: 14,
  prompt_cache_hit_tokens: 3, prompt_cache_miss_tokens: 7,
};
const completion = (content = '{"answer":[true,{"score":1.5}]}') => ({
  id: "chatcmpl_123-abc", object: "chat.completion", model,
  choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content } }],
  usage: fullUsage,
});

test("官方非流式形状只投影安全正文和用量", () => {
  const source = {
    ...completion(), private_extra: "PRIVATE_SENTINEL",
    choices: [{ ...completion().choices[0], message: {
      ...completion().choices[0].message, reasoning_content: "PRIVATE_SENTINEL",
    } }],
    usage: { ...fullUsage, reasoning_tokens: 999 },
  };
  const result = projectCompletion(source, model);
  assert.deepEqual(result, {
    ok: true, json: { answer: [true, { score: 1.5 }] },
    usage: { source: "provider_reported", state: "complete", inputTokens: 10,
      outputTokens: 4, totalTokens: 14, cacheHitTokens: 3, cacheMissTokens: 7 },
    providerRequestId: "chatcmpl_123-abc", model,
  });
  assert.equal(JSON.stringify(result).includes("PRIVATE_SENTINEL"), false);
  const uuid = projectCompletion({ ...completion(), id: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee" }, model);
  assert.equal(uuid.ok, true);
});

test("用量缺失、别名和局部一致性", () => {
  assert.equal(projectUsage(undefined).state, "missing");
  assert.deepEqual(projectUsage({ prompt_tokens: 10, completion_tokens: 4, total_tokens: 14,
    prompt_tokens_details: { cached_tokens: 3 }, prompt_cache_miss_tokens: 7 }),
  { source: "provider_reported", state: "complete", inputTokens: 10,
    outputTokens: 4, totalTokens: 14, cacheHitTokens: 3, cacheMissTokens: 7 });
  const missing = projectUsage({ completion_tokens: 4, total_tokens: 14 });
  assert.equal(missing.state, "missing");
  assert.equal(missing.inputTokens, null);
  assert.equal(missing.outputTokens, 4);
  assert.equal(projectUsage({ prompt_tokens: null, completion_tokens: 4, total_tokens: 14 }).inputTokens, null);
});

test("坏用量全部计数归空，不能把缺失当零", () => {
  const invalid = [
    false, { prompt_tokens: -1 }, { prompt_tokens: 1.1 },
    { prompt_tokens: Number.MAX_SAFE_INTEGER + 1 },
    { prompt_tokens: 10, completion_tokens: 4, total_tokens: 13 },
    { prompt_tokens: 10, prompt_cache_hit_tokens: 11 },
    { prompt_tokens: 10, prompt_cache_hit_tokens: 3, prompt_cache_miss_tokens: 6 },
    { prompt_cache_hit_tokens: 3, prompt_tokens_details: { cached_tokens: 4 } },
    { prompt_tokens_details: [] },
    { prompt_tokens: 10, total_tokens: 3 },
    { completion_tokens: 10, total_tokens: 3 },
    { prompt_tokens: Number.MAX_SAFE_INTEGER, completion_tokens: 1 },
    { prompt_cache_hit_tokens: Number.MAX_SAFE_INTEGER, prompt_cache_miss_tokens: 1 },
    { prompt_cache_hit_tokens: 8, prompt_cache_miss_tokens: 4, total_tokens: 10 },
    { prompt_cache_hit_tokens: 8, total_tokens: 7 },
    { prompt_cache_miss_tokens: 8, total_tokens: 7 },
  ];
  for (const item of invalid) {
    const result = projectUsage(item);
    assert.equal(result.state, "invalid");
    for (const key of ["inputTokens", "outputTokens", "totalTokens", "cacheHitTokens", "cacheMissTokens"] as const) {
      assert.equal(result[key], null);
    }
  }
  assert.equal(projectUsage({ prompt_tokens: Number.MAX_SAFE_INTEGER,
    completion_tokens: 1, total_tokens: Number.MAX_SAFE_INTEGER }).state, "invalid");
  assert.equal(projectCompletion({ ...completion(), usage: { prompt_tokens: -1 } }, model).ok, true);
});

test("响应外壳、模型和选择项失败码固定", () => {
  const cases: Array<[unknown, string]> = [
    [null, "invalid_response"],
    [{ ...completion(), object: "other" }, "invalid_response"],
    [{ ...completion(), id: "bad id" }, "invalid_response"],
    [{ ...completion(), id: "x".repeat(129) }, "invalid_response"],
    [{ ...completion(), model: "unknown" }, "invalid_response"],
    [{ ...completion(), model: "deepseek-v4-pro" }, "model_mismatch"],
    [{ ...completion(), choices: [] }, "invalid_choice"],
    [{ ...completion(), choices: [completion().choices[0], completion().choices[0]] }, "invalid_choice"],
    [{ ...completion(), choices: [{ ...completion().choices[0], index: 1 }] }, "invalid_choice"],
    [{ ...completion(), choices: [{ ...completion().choices[0], finish_reason: "length" }] }, "invalid_choice"],
    [{ ...completion(), choices: [{ ...completion().choices[0], message: {
      ...completion().choices[0].message, role: "tool" } }] }, "invalid_choice"],
    [{ ...completion(), choices: [{ ...completion().choices[0], message: {
      ...completion().choices[0].message, tool_calls: [] } }] }, "invalid_choice"],
    [{ ...completion(), choices: [{ ...completion().choices[0], message: {
      ...completion().choices[0].message, content: "  " } }] }, "invalid_content"],
  ];
  for (const [value, code] of cases) {
    const result = projectCompletion(value, model);
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.code, code);
  }
});

test("正文只接受严格JSON对象且局部安全界限有效", () => {
  let tooDeep: unknown = {};
  for (let i = 0; i < 25; i += 1) tooDeep = { next: tooDeep };
  const contents = [
    "[1]", "null", "3", "```json\n{}\n```", '{"x":}',
    '{"__proto__":1}', '{"a":{"constructor":2}}', '{"prototype":3}',
    '{"x":1e999}', '{"x":9007199254740992}',
    JSON.stringify({ x: "a".repeat(262145) }),
    JSON.stringify({ ["k".repeat(129)]: 1 }),
    JSON.stringify(Object.fromEntries(Array.from({ length: 129 }, (_, i) => [String(i), i]))),
    JSON.stringify(tooDeep),
    JSON.stringify({ nodes: Array(10001).fill(0) }),
  ];
  for (const content of contents) {
    const result = projectCompletion(completion(content), model);
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.code, "invalid_json");
  }
});

test("恶意外部对象和私密哨兵不抛出、不输出", () => {
  const secret = "PRIVATE_SENTINEL";
  const bad = Object.defineProperty(completion(), "choices", {
    get() { throw new Error(secret); },
  });
  const original = console.warn;
  const calls: unknown[] = [];
  console.warn = (...args: unknown[]) => { calls.push(args); };
  try {
    const result = projectCompletion(bad, model);
    assert.equal(result.ok, false);
    assert.equal(JSON.stringify({ result, calls }).includes(secret), false);
    const usage = projectUsage(Object.defineProperty({}, "prompt_tokens", {
      get() { throw new Error(secret); },
    }));
    assert.equal(usage.state, "invalid");
    assert.equal(JSON.stringify(usage).includes(secret), false);
  } finally {
    console.warn = original;
  }
});
