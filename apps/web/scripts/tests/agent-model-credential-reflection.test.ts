import assert from "node:assert/strict";
import { test } from "node:test";
import { createDeepSeekJsonSampler } from "../../lib/agent-model/sampler";
import type { JsonObject, SamplerOptions } from "../../lib/agent-model/contracts";

// 仅为本地离线哨兵；断言只报告布尔值或固定状态，不输出哨兵本身。
const credential = ["offline", "credential", "reflection", "fixture"].join("_");
const messages = [{ role: "system", content: "Return JSON only." }] as const;
function options(key: string, json: JsonObject, id = "offline-response-001"): SamplerOptions {
  return { endpoint: "https://api.deepseek.com/chat/completions", model: "deepseek-flash", credential: async () => key,
    transport: async () => Response.json({ object: "chat.completion", id, model: "deepseek-flash", choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: JSON.stringify(json) } }] }),
    maxRequestBytes: 4096, maxResponseBytes: 8192, timeoutMs: 1000, cleanupGraceMs: 100, maxTokens: 128 };
}

test("已知credential在JSON值、嵌套数组、键或completion id中回显时失败关闭", async () => {
  const fixtures: Array<{ json: JsonObject; id?: string }> = [
    { json: { echo: credential } },
    { json: { echo: `prefix ${credential} suffix` } },
    { json: { nested: [false, { values: ["ordinary", `prefix:${credential}:suffix`] }] } },
    { json: { [`key:${credential}:suffix`]: "ordinary" } },
    { json: { safe: true }, id: credential },
    { json: { safe: true }, id: `prefix_${credential}_suffix` },
  ];
  const logs: unknown[][] = [], originalWarn = console.warn;
  console.warn = (...args) => { logs.push(args); };
  try {
    for (const fixture of fixtures) {
      const result = await createDeepSeekJsonSampler(options(credential, fixture.json, fixture.id)).sample(messages);
      assert.equal(result.status, "response_received");
      assert.equal("code" in result && result.code === "unsafe_response", true);
      assert.equal("json" in result || "providerRequestId" in result, false);
      assert.equal(JSON.stringify(result).includes(credential), false);
    }
    assert.equal(JSON.stringify(logs).includes(credential), false);
  } finally { console.warn = originalWarn; }
});

test("可打印引号和反斜杠credential匹配解码后的键和值，不能被JSON转义绕过", async () => {
  const escapedCredential = `${credential}"\\tail`;
  const fixtures: JsonObject[] = [
    { echo: `prefix ${escapedCredential} suffix` },
    { nested: [{ deep: [escapedCredential] }] },
    { [`prefix${escapedCredential}suffix`]: true },
  ];
  const logs: unknown[][] = [], originalWarn = console.warn;
  console.warn = (...args) => { logs.push(args); };
  try {
    for (const json of fixtures) {
      // 证明此夹具确实绕过“序列化后直接 includes”的错误检查方式。
      assert.equal(JSON.stringify(json).includes(escapedCredential), false);
      const result = await createDeepSeekJsonSampler(options(escapedCredential, json)).sample(messages);
      assert.equal("code" in result && result.code === "unsafe_response", true);
      assert.equal("json" in result || "providerRequestId" in result, false);
      assert.equal(JSON.stringify(result).includes(credential), false);
    }
    assert.equal(JSON.stringify(logs).includes(credential), false);
  } finally { console.warn = originalWarn; }
});

test("普通JSON保持成功，上游额外字段中的credential继续丢弃", async () => {
  const config = options(credential, { value: "ordinary JSON", nested: [0, null, { text: "safe" }] });
  const response = config.transport;
  config.transport = async (endpoint, request) => {
    const base = await response(endpoint, request), body = await base.json();
    body.reasoning_content = credential; body.choices[0].message.reasoning_content = credential; body.extra = credential;
    return Response.json(body);
  };
  const result = await createDeepSeekJsonSampler(config).sample(messages);
  assert.equal("json" in result, true); assert.equal(JSON.stringify(result).includes(credential), false);
});

test("usage与模型等其它拟输出字符串字段也检查已知credential", async () => {
  for (const value of ["provider_reported", "deepseek-flash"]) {
    const originalWarn = console.warn; console.warn = () => {};
    try {
      const result = await createDeepSeekJsonSampler(options(value, { ordinary: true })).sample(messages);
      assert.equal("code" in result && result.code === "unsafe_response", true);
      assert.equal("json" in result || "providerRequestId" in result, false);
    } finally { console.warn = originalWarn; }
  }
});

test("数字及其它JSON原始值的字符表示也不能回显本次已知credential", async () => {
  const numericCredential = [41, 72, 63, 85].join("");
  const rawNumber = Number(numericCredential);
  const configs = [
    options(numericCredential, { nested: [null, { echo: rawNumber }] }),
    options("true", { echo: true }),
    options("false", { echo: false }),
    options("null", { echo: null }),
  ];
  const usageConfig = options(numericCredential, { ordinary: "safe" });
  const originalTransport = usageConfig.transport;
  usageConfig.transport = async (endpoint, request) => {
    const body = await (await originalTransport(endpoint, request)).json();
    body.usage = { prompt_tokens: rawNumber, completion_tokens: 2, total_tokens: rawNumber + 2, prompt_cache_hit_tokens: 0, prompt_cache_miss_tokens: rawNumber };
    return Response.json(body);
  };
  configs.push(usageConfig);
  const originalWarn = console.warn; console.warn = () => {};
  try {
    for (const config of configs) {
      const result = await createDeepSeekJsonSampler(config).sample(messages);
      assert.equal("code" in result && result.code === "unsafe_response", true);
      assert.equal("json" in result || "providerRequestId" in result || "usage" in result, false);
    }
  } finally { console.warn = originalWarn; }
});
