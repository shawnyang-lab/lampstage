import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { buildSafeImageFailureDiagnostics } from "../../lib/providers/image-diagnostics";
import { createOpenLuxImageProvider } from "../../lib/providers/openlux-images";
import { buildNano21Request } from "../../lib/providers/image-requests";
import { buildReferenceImagePrompt } from "../../lib/image-reference-contract";
import type { GenInput } from "../../lib/providers/types";
import type { ToolLogInput } from "../../lib/tool-log";

const sha256 = (value: Uint8Array | string) => createHash("sha256").update(value).digest("hex");
const reference = { bytes: Buffer.from("89504e470d0a1a0a0000000d494844520000000700000009", "hex"), mime: "image/png" };
const input: GenInput = {
  prompt: "Synthetic product image prompt", referenceImageUrl: "", aspectRatio: "1_1",
  platformStyle: "brand_site", outputCount: 1, jobId: "offline_diagnostic_test",
};

test("safe envelope recognizes alternate JSON error shapes without treating a message-only 400 as invalid argument", () => {
  const cases = [
    { body: { error: { code: "bad_request", type: "invalid_request_error", status: "INVALID_ARGUMENT", message: "Bad size" } }, structure: "error_object", category: "invalid_argument" },
    { body: { error: "flat provider failure" }, structure: "error_string", category: "unknown" },
    { body: { message: "invalid argument in plain text" }, structure: "message_object", category: "unknown" },
    { body: { error: { status: "RESOURCE_EXHAUSTED" } }, structure: "error_object", category: "resource_exhausted" },
    { body: { promptFeedback: { blockReason: "SAFETY" } }, structure: "other_json", category: "content_filtered" },
  ] as const;
  for (const item of cases) {
    const body = JSON.stringify(item.body);
    const diagnostics = buildSafeImageFailureDiagnostics({ body, httpStatus: 400, contentType: "application/json; charset=utf-8" });
    assert.equal(diagnostics.response_structure, item.structure);
    assert.equal(diagnostics.error_category, item.category);
    assert.equal(diagnostics.response_content_type, "json");
    assert.equal(diagnostics.response_body_bytes, Buffer.byteLength(body));
    assert.equal(diagnostics.response_body_sha256, sha256(body));
  }
});

test("plain-string provider error retains its safe reason without reflecting a bearer credential", () => {
  const prompt = "Synthetic private prompt phrase";
  const body = JSON.stringify({ error: `image reference limit exceeded. Bearer synthetic-bearer-xyz. Prompt: ${prompt}` });
  const diagnostics = buildSafeImageFailureDiagnostics({ body, httpStatus: 400, contentType: "application/json", prompt });
  assert.equal(diagnostics.response_structure, "error_string");
  assert.equal(diagnostics.error_category, "unknown");
  assert.match(diagnostics.error?.message ?? "", /image reference limit exceeded/);
  assert.equal(JSON.stringify(diagnostics).includes("synthetic-bearer-xyz"), false);
  assert.equal(JSON.stringify(diagnostics).includes(prompt), false);
});

test("prompt overlap redacts shared wording while retaining a useful provider reason", () => {
  const diagnostics = buildSafeImageFailureDiagnostics({
    body: JSON.stringify({ error: { code: "bad_request", message: "Too many reference images; count limit exceeded." } }),
    httpStatus: 400, prompt: "Ordered reference manifest: Image one, use each image only for its assigned role.",
  });
  assert.equal(diagnostics.error?.code, "bad_request");
  assert.match(diagnostics.error?.message ?? "", /count limit exceeded/);
});

test("legal long user instructions retain diagnostics after the reference wrapper is added", () => {
  const prompt = buildReferenceImagePrompt("x".repeat(11_700), [{ asset_id: "synthetic_asset", role: "character", label: "synthetic label" }], "brand_site");
  assert.ok(prompt.length > 12_000);
  const diagnostics = buildSafeImageFailureDiagnostics({
    body: JSON.stringify({ error: { code: "bad_request", message: "Too many reference images; count limit exceeded." } }),
    httpStatus: 400, prompt,
  });
  assert.equal(diagnostics.error?.code, "bad_request");
  assert.match(diagnostics.error?.message ?? "", /count limit exceeded/);
});

test("safe envelope excludes raw response, details, prompt, URLs, image data and synthetic credential variants", () => {
  const key = "FAKE/key+only=42";
  const forbidden = [
    key, encodeURIComponent(key), Buffer.from(key).toString("base64"),
    "Bearer synthetic-bearer-xyz", "lmp_synthetic_credential", "sk_synthetic_credential",
    "https://private.invalid/image?token=synthetic-query", "data:image/png;base64,U1lOVEhFVElDX0lNQUdF",
    "synthetic-labelled-secret", "synthetic-details", "synthetic-prompt",
  ];
  const body = JSON.stringify({
    error: {
      code: "bad_request", type: "invalid_request_error", status: "INVALID_ARGUMENT",
      message: `Retry ${key} ${encodeURIComponent(key)} ${Buffer.from(key).toString("base64")} ` +
        `${forbidden[3]} ${forbidden[4]} ${forbidden[5]} ${forbidden[6]} ${forbidden[7]} ` +
        "password: synthetic-labelled-secret",
      details: "synthetic-details", prompt: "synthetic-prompt", data: forbidden[7],
    },
    raw_response: "synthetic-details", prompt: "synthetic-prompt",
  });
  const diagnostics = buildSafeImageFailureDiagnostics({
    body, httpStatus: 400, contentType: "application/problem+json", apiKey: key,
    correlationId: "synthetic-correlation-id",
  });
  assert.deepEqual({ code: diagnostics.error?.code, type: diagnostics.error?.type, status: diagnostics.error?.status }, {
    code: "bad_request", type: "invalid_request_error", status: "INVALID_ARGUMENT",
  });
  assert.equal(diagnostics.correlation_id_sha256, sha256("synthetic-correlation-id"));
  const serialized = JSON.stringify(diagnostics);
  for (const secret of forbidden) assert.equal(serialized.includes(secret), false, `leaked ${secret}`);
  assert.equal(serialized.includes("raw_response"), false);
  assert.equal(serialized.includes("details"), false);
  assert.equal(serialized.includes("prompt"), false);
  assert.ok(diagnostics.error?.message?.length && diagnostics.error.message.length <= 320);
});

test("unsafe identifiers are omitted and non-JSON HTML is never surfaced as a message", () => {
  const diagnostics = buildSafeImageFailureDiagnostics({
    body: JSON.stringify({ error: { code: "x".repeat(49), type: "Bearer fake-token", status: "INVALID ARGUMENT", message: "Wrong size" } }),
    httpStatus: 400, contentType: "application/json",
  });
  assert.deepEqual(diagnostics.error, { message: "Wrong size" });
  const html = "<html><body>secret rendered failure</body></html>";
  const nonJson = buildSafeImageFailureDiagnostics({ body: html, httpStatus: 400, contentType: "text/html" });
  assert.equal(nonJson.response_content_type, "html");
  assert.equal(nonJson.response_structure, "non_json");
  assert.equal(nonJson.error_category, "unknown");
  assert.equal(nonJson.response_body_bytes, Buffer.byteLength(html));
  assert.equal(nonJson.response_body_sha256, sha256(html));
  assert.equal(JSON.stringify(nonJson).includes("secret rendered failure"), false);
  assert.equal(nonJson.message, undefined);
  assert.equal(nonJson.error, undefined);
});

test("failed provider call logs only bounded response and request fingerprints after exactly one fetch", async () => {
  const responseBody = JSON.stringify({ error: { status: "INVALID_ARGUMENT", message: "Wrong size" },
    details: "synthetic-private-details", prompt: "synthetic-private-prompt" });
  const logs: ToolLogInput[] = [];
  let fetchCount = 0;
  let postedBody: unknown;
  const provider = createOpenLuxImageProvider("nano_banana_21", {
    apiKey: () => "synthetic-test-key",
    readReferences: async () => [reference],
    fetch: (async (_url, init) => {
      fetchCount++;
      postedBody = init?.body;
      return new Response(responseBody, { status: 400, headers: { "content-type": "application/json" } });
    }) as typeof fetch,
    resolveImage: async () => { throw new Error("unexpected image resolution"); },
    log: async entry => { logs.push(entry); },
  });
  const result = await provider.generate(input);
  assert.equal(fetchCount, 1);
  assert.equal(result.ok, false);
  assert.equal(result.attempt?.status, "response_received");
  assert.equal(result.attempt?.error_category, "invalid_argument");
  assert.equal(logs.length, 1);
  assert.equal(typeof postedBody, "string");
  const exactBody = JSON.stringify(buildNano21Request(input.prompt, [reference]));
  assert.equal(postedBody, exactBody);
  const envelope = JSON.parse(logs[0].resultJson!);
  assert.equal(envelope.diagnostics.response.response_body_bytes, Buffer.byteLength(responseBody));
  assert.equal(envelope.diagnostics.response.response_body_sha256, sha256(responseBody));
  assert.equal(envelope.diagnostics.response.response_structure, "error_object");
  assert.equal(envelope.diagnostics.request.request_body_bytes, Buffer.byteLength(exactBody));
  assert.equal(envelope.diagnostics.request.request_body_sha256, sha256(exactBody));
  assert.deepEqual(envelope.diagnostics.request.references, [{ bytes: reference.bytes.length, mime: "image/png", width: 7, height: 9 }]);
  assert.equal(envelope.diagnostics.request.reference_count, 1);
  const serialized = JSON.stringify({ result, logs });
  for (const privateValue of [responseBody, exactBody, input.prompt, reference.bytes.toString("base64"),
    "synthetic-private-details", "synthetic-private-prompt"]) {
    assert.equal(serialized.includes(privateValue), false, `leaked ${privateValue}`);
  }
});

test("partial prompt echoed by provider is excluded from the persisted error envelope", async () => {
  const prompt = "Create a campaign image. User instructions: Confidential launch name VioletOrchid. Keep composition square.";
  const logs: ToolLogInput[] = [];
  const provider = createOpenLuxImageProvider("nano_banana_21", {
    apiKey: () => "synthetic-test-key",
    readReferences: async () => [reference],
    fetch: (async () => new Response(JSON.stringify({ error: {
      code: "bad_request", status: "INVALID_ARGUMENT",
      message: "Invalid prompt phrase: Confidential launch name VioletOrchid",
    } }), { status: 400, headers: { "content-type": "application/json" } })) as typeof fetch,
    resolveImage: async () => { throw new Error("unexpected image resolution"); },
    log: async entry => { logs.push(entry); },
  });
  const result = await provider.generate({ ...input, prompt });
  assert.equal(result.ok, false);
  assert.equal(logs.length, 1);
  const logged = logs[0].resultJson!;
  assert.equal(logged.includes("VioletOrchid"), false);
  assert.equal(logged.includes("Confidential launch name"), false);
  const envelope = JSON.parse(logged);
  assert.equal(envelope.diagnostics.response.response_structure, "error_object");
  assert.equal(envelope.diagnostics.response.error_category, "invalid_argument");
  assert.equal(envelope.diagnostics.response.error.code, "bad_request");
});

test("successful provider request keeps the established wire body and success log shape", async () => {
  const logs: ToolLogInput[] = [];
  let fetchCount = 0;
  const provider = createOpenLuxImageProvider("nano_banana_21", {
    apiKey: () => "synthetic-test-key",
    readReferences: async () => [reference],
    fetch: (async (_url, init) => {
      fetchCount++;
      assert.equal(init?.body, JSON.stringify(buildNano21Request(input.prompt, [reference])));
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: {
        mimeType: "image/png", data: reference.bytes.toString("base64"),
      } }] } }] }), { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch,
    resolveImage: async () => reference,
    log: async entry => { logs.push(entry); },
  });
  const result = await provider.generate(input);
  assert.equal(fetchCount, 1);
  assert.equal(result.ok, true);
  assert.equal(logs.length, 1);
  assert.deepEqual(JSON.parse(logs[0].resultJson!), { attempt: result.attempt });
  assert.equal(logs[0].status, "ok");
});
