import assert from "node:assert/strict";
import test from "node:test";
import { mkdir, readFile, writeFile, symlink, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { randomUUID } from "node:crypto";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const evidence = path.join(repo, ".codex-tmp/formal-stage-prep/test-fixtures");
const generatorUrl = new URL("../stage-formal-build.mjs", import.meta.url);
const formalCheckUrl = new URL("../../apps/web/scripts/check-formal-stage.mjs", import.meta.url);
const executionCheckUrl = new URL("../../apps/web/scripts/check-video-execution-mode.mjs", import.meta.url);
let implementation;
let formalCheck;
let executionCheck;
async function api() {
  if (!implementation) {
    try { implementation = await import(generatorUrl.href); }
    catch (error) {
      if (error.code !== "ERR_MODULE_NOT_FOUND") throw error;
      assert.fail("The formal stage generator must exist before an input can be accepted.");
    }
  }
  return implementation;
}
async function formalCheckApi() {
  if (!formalCheck) formalCheck = await import(formalCheckUrl.href);
  return formalCheck;
}
async function executionCheckApi() {
  if (!executionCheck) executionCheck = await import(executionCheckUrl.href);
  return executionCheck;
}

const requiredFiles = {
  "package.json": JSON.stringify({ name: "fixture", version: "1.0.0", private: true,
    scripts: { dev: "next dev", build: "next build", "local:start": "tsx scripts/local-app.ts", "video:test": "node vendor/hypit/test.js" },
    prisma: { seed: "tsx prisma/seed.ts" }, dependencies: { next: "14.2.35" }, devDependencies: { typescript: "^5", tsx: "^4" } }),
  "package-lock.json": JSON.stringify({ name: "fixture", version: "1.0.0", lockfileVersion: 3,
    packages: { "": { name: "fixture", version: "1.0.0", dependencies: { next: "14.2.35" }, devDependencies: { typescript: "^5", tsx: "^4" } } } }),
  "tsconfig.json": JSON.stringify({ compilerOptions: { strict: true, noEmit: true, jsx: "preserve", target: "ES2022", module: "esnext", moduleResolution: "bundler", paths: { "@/*": ["./*"] } } }),
  "tsconfig.production.json": JSON.stringify({ extends: "./tsconfig.json", include: ["app/**/*.tsx", "scripts/video-worker.ts", "scripts/video-worker-direct.ts"] }),
  "next.config.mjs": "export default {};\n",
  "next-env.d.ts": "export {};\n",
  "postcss.config.mjs": "export default {};\n",
  "tailwind.config.ts": "export default {};\n",
  ".eslintrc.json": "{}\n",
  "prisma/schema.prisma": "// Synthetic schema. No database access.\n",
  "app/page.tsx": "import './page.css'; import type { Label } from '@/lib/label'; export const page: Label = { value: 'ready' };\n",
  "app/page.css": "body { background-image: url('/fixture.svg'); }\n",
  "lib/label.ts": "export type Label = { value: string };\n",
  "public/fixture.svg": "<svg xmlns=\"http://www.w3.org/2000/svg\"/>\n",
  "scripts/check-video-execution-mode.mjs": "export const checker = true;\n",
  "scripts/check-formal-stage.mjs": "export const checker = true;\n",
  "scripts/video-worker.ts": "import './video-worker-direct';\n",
  "scripts/video-worker-direct.ts": "export const worker = true;\n",
};

async function fixture(changes = {}) {
  await mkdir(evidence, { recursive: true });
  const root = path.join(evidence, randomUUID());
  const sourceRoot = path.join(root, "source");
  const outputRoot = path.join(root, "context");
  const files = { ...requiredFiles, ...changes };
  for (const [name, text] of Object.entries(files)) {
    if (text === null) continue;
    const file = path.join(sourceRoot, "apps/web", name);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, text);
  }
  await mkdir(path.join(sourceRoot, "infra/tencent"), { recursive: true });
  await writeFile(path.join(sourceRoot, "infra/tencent/Dockerfile.formal"), "FROM node:22-bookworm-slim\nCOPY formal-input /app/formal-input\n");
  const policy = {
    version: 1, status: "candidate-not-release", basis: "Synthetic inputs for isolation tests.",
    dockerfile: "infra/tencent/Dockerfile.formal",
    files: Object.keys(files).map(file => ({ path: `apps/web/${file}`,
      category: file.startsWith("public/") ? "public-asset" : file.endsWith(".json") || file.endsWith(".prisma") ? "configuration" : "source",
      basis: "synthetic-fixture" })),
    forbidden: [], runtimeResources: [],
  };
  const policyPath = path.join(sourceRoot, "infra/tencent/formal-input-policy.json");
  await writeFile(policyPath, JSON.stringify(policy, null, 2) + "\n");
  return { root, sourceRoot, outputRoot, policyPath, policy };
}
async function savePolicy(f) { await writeFile(f.policyPath, JSON.stringify(f.policy, null, 2) + "\n"); }
async function stage(f) { return (await api()).stageFormalBuild({ ...f, owner: "formal-stage-test" }); }

test("legal explicit inputs produce an owned verifiable context, with separate source and derived hashes", async () => {
  const f = await fixture();
  const result = await stage(f);
  assert.equal(result.status, "ready");
  const manifest = JSON.parse(await readFile(path.join(f.outputRoot, "formal-input/manifest.json"), "utf8"));
  assert.equal(manifest.candidateOnly, true);
  assert.ok(manifest.sources.some(file => file.path === "apps/web/package.json"));
  assert.ok(manifest.derived.some(file => file.path === "formal-input/apps/web/package.json"));
  assert.ok(manifest.graph.typeModules.includes("lib/label.ts"));
  assert.ok(manifest.graph.resources.includes("public/fixture.svg"));
  assert.equal(manifest.files.some(file => file.path === "formal-input/manifest.json"), false);
  const packageFile = JSON.parse(await readFile(path.join(f.outputRoot, "formal-input/apps/web/package.json"), "utf8"));
  assert.deepEqual(Object.keys(packageFile.scripts).sort(), ["build", "start", "video:worker", "typecheck:formal", "lint", "db:generate"].sort());
  assert.deepEqual(packageFile.dependencies, { next: "14.2.35" });
  assert.deepEqual(packageFile.devDependencies, { typescript: "^5", tsx: "^4" });
  assert.equal(packageFile.prisma, undefined);
  assert.match(packageFile.scripts.build, /check-video-execution-mode.*--complete/);
  assert.match(packageFile.scripts.build, /check-formal-stage.*prisma generate.*next build/);
  assert.equal(await readFile(path.join(f.outputRoot, "formal-input/apps/web/package-lock.json"), "utf8"), requiredFiles["package-lock.json"]);
  const checked = await (await api()).verifyFormalStage({ contextRoot: f.outputRoot });
  assert.equal(checked.status, "ready");
});

test("missing approved file fails and leaves the owned context marked failed", async () => {
  const f = await fixture({ "lib/label.ts": null });
  await assert.rejects(stage(f), /Missing approved file/);
  const status = JSON.parse(await readFile(path.join(f.outputRoot, "stage-status.json"), "utf8"));
  assert.equal(status.status, "failed");
});

test("an import cannot escape to an existing unlisted first-party module", async () => {
  const f = await fixture({ "app/page.tsx": "export { value } from '../lib/not-approved';\n" });
  await writeFile(path.join(f.sourceRoot, "apps/web/lib/not-approved.ts"), "export const value = 1;\n");
  await assert.rejects(stage(f), /not approved|allowlist/i);
});

test("an explicitly listed upload API source is not confused with private upload data", async () => {
  const f = await fixture({ "app/api/uploads/route.ts": "export const GET = () => new Response('fixture');\n" });
  const result = await stage(f);
  assert.equal(result.status, "ready");
});

test("all eight legacy executors and old worker are rejected before reading their bytes", async t => {
  for (const file of ["lib/video/processor.ts", "lib/video/hypit-runner.ts", "lib/video/sixref-processor.ts", "lib/video/sixref-media.ts", "lib/video/image-reference.ts", "lib/video/upstream.ts", "lib/video-calls/processor.ts", "lib/video-calls/engine.ts", "scripts/video-worker-legacy.ts"]) {
    await t.test(file, async () => {
      const f = await fixture();
      f.policy.files.push({ path: `apps/web/${file}`, category: "source", basis: "deliberately-invalid" });
      await savePolicy(f);
      await assert.rejects(stage(f), /Forbidden formal input/);
    });
  }
});

test("secret, vendor, development, cache, and private-runtime entries cannot be approved by policy", async t => {
  for (const file of [".env", ".env.local", ".npmrc", "vendor/hypit/index.js", "node_modules/@hypit/core/index.js", ".vercel/project.json", ".codex-tmp/state.json", ".next/server/page.js", "public/uploads/private.png", ".video-private/output.mp4", "scripts/local-profile.ts", "scripts/tests/private.test.ts", "scripts/video-input-dryrun.ts", "run.log"]) {
    await t.test(file, async () => {
      const f = await fixture();
      f.policy.files.push({ path: `apps/web/${file}`, category: "source", basis: "deliberately-invalid" });
      await savePolicy(f);
      await assert.rejects(stage(f), /Forbidden formal input/);
    });
  }
});

test("type-only import of the old processor is rejected by the complete build graph", async () => {
  const f = await fixture({ "lib/label.ts": "import type { VideoJobOutcome } from './video/processor'; export type Label = { value: VideoJobOutcome };\n" });
  await assert.rejects(stage(f), /Legacy.*type|Forbidden.*processor/i);
});

test("missing CSS and public resource dependencies are failures", async t => {
  await t.test("CSS", async () => {
    const f = await fixture({ "app/page.tsx": "import './missing.css'; export const page = true;\n" });
    await assert.rejects(stage(f), /Unresolved formal (module|resource)/);
  });
  await t.test("public asset", async () => {
    const f = await fixture({ "app/page.css": "body { background: url('/missing.svg'); }\n" });
    await assert.rejects(stage(f), /Unresolved formal (module|resource)/);
  });
});

test("missing module emits a dependency warning and keeps the original failure", async () => {
  const f = await fixture({ "app/page.tsx": "import './delivery-policy'; export const page = true;\n" });
  const warnings = [];
  const originalWarn = console.warn;
  console.warn = value => warnings.push(String(value));
  try {
    await assert.rejects(stage(f), /Unresolved formal module/);
  } finally {
    console.warn = originalWarn;
  }
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /WARNING/);
  assert.match(warnings[0], /delivery-policy\.ts/);
  assert.match(warnings[0], /app\/page\.tsx/);
  assert.match(warnings[0], /owner=website-maintainer/);
  assert.equal(JSON.parse(await readFile(path.join(f.outputRoot, "stage-status.json"), "utf8")).status, "failed");
});

test("normal formal inputs complete without dependency warnings", async () => {
  const f = await fixture();
  const warnings = [];
  const originalWarn = console.warn;
  console.warn = value => warnings.push(String(value));
  try {
    const result = await stage(f);
    assert.equal(result.status, "ready");
  } finally {
    console.warn = originalWarn;
  }
  assert.deepEqual(warnings, []);
});

test("missing Next generated type stub is created during formal staging", async () => {
  const f = await fixture({ "next-env.d.ts": null });
  const result = await stage(f);
  assert.equal(result.status, "ready");
  assert.equal(await readFile(path.join(f.outputRoot, "formal-input/apps/web/next-env.d.ts"), "utf8"), "export {};\n");
});

test("formal build input preparation creates the missing Next type stub", async () => {
  const f = await fixture({ "next-env.d.ts": null });
  await (await formalCheckApi()).generateFormalBuildInputs(f.sourceRoot);
  assert.equal(await readFile(path.join(f.sourceRoot, "apps/web/next-env.d.ts"), "utf8"), "export {};\n");
});

test("formal graph entry preparation creates the Next type stub before complete graph checks", async () => {
  const f = await fixture({ "next-env.d.ts": null });
  const previous = process.env.VIDEO_EXECUTION_MODE;
  process.env.VIDEO_EXECUTION_MODE = "formal";
  try {
    await (await executionCheckApi()).formalEntries(path.join(f.sourceRoot, "apps/web"));
  } finally {
    if (previous === undefined) delete process.env.VIDEO_EXECUTION_MODE;
    else process.env.VIDEO_EXECUTION_MODE = previous;
  }
  assert.equal(await readFile(path.join(f.sourceRoot, "apps/web/next-env.d.ts"), "utf8"), "export {};\n");
});

test("module-relative URL rejects an existing unapproved resource, with static import as control", async t => {
  for (const [form, source] of [
    ["static-import", "import './not-listed.svg'; export const icon = true;\n"],
    ["new-URL", "export const icon = new URL('./not-listed.svg', import.meta.url);\n"],
  ]) {
    await t.test(form, async () => {
      const f = await fixture({ "app/page.tsx": source });
      const resource = path.join(f.sourceRoot, "apps/web/app/not-listed.svg");
      await writeFile(resource, "<svg/>\n");
      let result, error;
      try { result = await stage(f); } catch (caught) { error = caught; }
      const status = JSON.parse(await readFile(path.join(f.outputRoot, "stage-status.json"), "utf8"));
      const copied = await stat(path.join(f.outputRoot, "formal-input/apps/web/app/not-listed.svg")).then(() => true).catch(() => false);
      await writeFile(path.join(f.root, "resource-witness.json"), JSON.stringify({ form, sourceResourceExists: true, stageStatus: status.status, copied, error: error?.message ?? null }, null, 2) + "\n");
      assert.match(error?.message ?? "", /not approved|allowlist/i);
      assert.equal(result, undefined);
      assert.equal(status.status, "failed");
      assert.equal(copied, false);
      assert.equal(await readFile(resource, "utf8"), "<svg/>\n");
    });
  }
});

test("module-relative URL copies approved string and no-substitution template resources with graph edges", async t => {
  for (const [form, expression] of [
    ["string", "new URL('./local.svg', import.meta.url)"],
    ["template", "new URL(`./local.svg`, import.meta.url)"],
    ["query-and-fragment", "new URL('./local.svg?raw#version', import.meta.url)"],
  ]) {
    await t.test(form, async () => {
      const f = await fixture({ "app/page.tsx": `export const icon = ${expression};\n`, "app/local.svg": "<svg/>\n" });
      const result = await stage(f);
      const manifest = JSON.parse(await readFile(path.join(f.outputRoot, "formal-input/manifest.json"), "utf8"));
      const resourceInGraph = manifest.graph.resources.includes("app/local.svg");
      const edge = manifest.graph.edges.find(item => item.importer === "app/page.tsx" && item.target === "app/local.svg" && item.kind === "resource");
      const copied = await readFile(path.join(f.outputRoot, "formal-input/apps/web/app/local.svg"), "utf8");
      await writeFile(path.join(f.root, "resource-witness.json"), JSON.stringify({ form, stageStatus: result.status, resourceInGraph, edge: edge ?? null, copied: copied === "<svg/>\n" }, null, 2) + "\n");
      assert.equal(result.status, "ready");
      assert.equal(resourceInGraph, true);
      assert.ok(edge);
      assert.equal(copied, "<svg/>\n");
    });
  }
});

test("module-relative URL fails when its resource is missing", async () => {
  const f = await fixture({ "app/page.tsx": "export const icon = new URL('./missing.svg', import.meta.url);\n" });
  await assert.rejects(stage(f), /Unresolved formal resource/);
  assert.equal(JSON.parse(await readFile(path.join(f.outputRoot, "stage-status.json"), "utf8")).status, "failed");
});

test("module-relative URL cannot reach an existing file outside the application root", async () => {
  const f = await fixture({ "app/page.tsx": "export const icon = new URL('../../../outside.svg', import.meta.url);\n" });
  await writeFile(path.join(f.sourceRoot, "outside.svg"), "<svg/>\n");
  await assert.rejects(stage(f), /Invalid formal path|escaped/i);
  assert.equal(JSON.parse(await readFile(path.join(f.outputRoot, "stage-status.json"), "utf8")).status, "failed");
});

test("module-relative URL file-root syntax cannot evade the application boundary", async () => {
  const f = await fixture();
  const outside = path.join(f.sourceRoot, "outside.svg");
  await writeFile(outside, "<svg/>\n");
  // With a file: module base, ///... is a local file root, not an HTTP CDN URL.
  const rooted = pathToFileURL(outside).href.replace(/^file:/, "");
  await writeFile(path.join(f.sourceRoot, "apps/web/app/page.tsx"), `export const icon = new URL(${JSON.stringify(rooted)}, import.meta.url);\n`);
  await assert.rejects(stage(f), /Invalid formal path|escaped/i);
  assert.equal(JSON.parse(await readFile(path.join(f.outputRoot, "stage-status.json"), "utf8")).status, "failed");
});

test("module-relative URL rejects a dynamic local expression with a structured diagnostic", async () => {
  const f = await fixture({ "app/page.tsx": "const name = 'icon.svg'; export const icon = new URL(`./${name}`, import.meta.url);\n" });
  await writeFile(path.join(f.sourceRoot, "apps/web/app/icon.svg"), "<svg/>\n");
  await assert.rejects(stage(f), error => {
    assert.equal(error.code, "formal_resource_dynamic_url");
    assert.equal(error.diagnostic?.file, "app/page.tsx");
    assert.equal(error.diagnostic?.line, 1);
    return true;
  });
  const status = JSON.parse(await readFile(path.join(f.outputRoot, "stage-status.json"), "utf8"));
  assert.equal(status.status, "failed");
  assert.equal(JSON.parse(status.reason).code, "formal_resource_dynamic_url");
});

test("unrelated URL bases, remote/data URLs and other constructors do not become local resources", async () => {
  const f = await fixture({ "app/page.tsx": [
    "export const remote = new URL('https://example.invalid/remote.svg', import.meta.url);",
    "export const data = new URL('data:image/svg+xml,%3Csvg/%3E', import.meta.url);",
    "export const otherBase = new URL('/remote.svg', 'https://example.invalid/');",
    "class Box { constructor(...values: unknown[]) { void values; } }",
    "const URLText = './not-a-resource.svg'; export const other = new Box(URLText, import.meta.url);",
    "export const direct = new Box('./also-not-a-resource.svg', import.meta.url);",
  ].join("\n") + "\n" });
  const result = await stage(f);
  const manifest = JSON.parse(await readFile(path.join(f.outputRoot, "formal-input/manifest.json"), "utf8"));
  assert.equal(result.status, "ready");
  assert.equal(manifest.graph.edges.some(edge => edge.importer === "app/page.tsx" && edge.kind === "resource"), false);
});

test("policy rejects traversal, absolute paths, and case collisions", async t => {
  for (const file of ["../outside.ts", "/absolute.ts", "C:/outside.ts", "apps/web/../outside.ts", "apps/web/lib\\label.ts"]) {
    await t.test(file, async () => {
      const f = await fixture();
      f.policy.files.push({ path: file, category: "source", basis: "deliberately-invalid" });
      await savePolicy(f);
      await assert.rejects(stage(f), /Invalid formal path|escaped/i);
    });
  }
  await t.test("case collision", async () => {
    const f = await fixture();
    f.policy.files.push({ path: "apps/web/lib/Label.ts", category: "source", basis: "deliberately-invalid" });
    await savePolicy(f);
    await assert.rejects(stage(f), /Case collision/i);
  });
});

test("external directory junction or symlink is refused without following it", async () => {
  const f = await fixture();
  const outside = path.join(f.root, "outside");
  await mkdir(outside);
  await writeFile(path.join(outside, "external.ts"), "export const external = 1;\n");
  await symlink(outside, path.join(f.sourceRoot, "apps/web/linked"), process.platform === "win32" ? "junction" : "dir");
  f.policy.files.push({ path: "apps/web/linked/external.ts", category: "source", basis: "deliberately-invalid" });
  await savePolicy(f);
  await assert.rejects(stage(f), /link|reparse/i);
});

test("changes between plan and copy are rejected, without ready state", async () => {
  const f = await fixture();
  const module = await api();
  const plan = await module.planFormalBuild(f);
  await writeFile(path.join(f.sourceRoot, "apps/web/lib/label.ts"), "export type Label = { value: number };\n");
  await assert.rejects(module.materializeFormalBuild(plan, { outputRoot: f.outputRoot, owner: "formal-stage-test" }), /changed/i);
  const status = JSON.parse(await readFile(path.join(f.outputRoot, "stage-status.json"), "utf8"));
  assert.equal(status.status, "failed");
});

test("an existing output target is never reused or overwritten", async () => {
  const f = await fixture();
  await mkdir(f.outputRoot);
  await writeFile(path.join(f.outputRoot, "keep.txt"), "keep\n");
  await assert.rejects(stage(f), /already exists/i);
  assert.equal(await readFile(path.join(f.outputRoot, "keep.txt"), "utf8"), "keep\n");
  assert.equal((await stat(f.outputRoot)).isDirectory(), true);
});

test("stage verification rejects unknown additions and changed approved bytes", async t => {
  await t.test("unknown file", async () => {
    const f = await fixture();
    await stage(f);
    await writeFile(path.join(f.outputRoot, "formal-input/apps/web/unapproved.ts"), "export {};\n");
    await assert.rejects((await api()).verifyFormalStage({ contextRoot: f.outputRoot }), /Unknown formal stage file/i);
  });
  await t.test("changed file", async () => {
    const f = await fixture();
    await stage(f);
    await writeFile(path.join(f.outputRoot, "formal-input/apps/web/lib/label.ts"), "export {};\n");
    await assert.rejects((await api()).verifyFormalStage({ contextRoot: f.outputRoot }), /hash|changed/i);
  });
});

test("stage verification rejects an unknown directory before inspecting its children", async () => {
  const f = await fixture();
  await stage(f);
  const unknown = path.join(f.outputRoot, "not-approved");
  await mkdir(unknown);
  await symlink(f.sourceRoot, path.join(unknown, "do-not-follow"), process.platform === "win32" ? "junction" : "dir");
  await assert.rejects((await api()).verifyFormalStage({ contextRoot: f.outputRoot }), /Unknown formal stage directory: not-approved/);
});

test("production Next type configuration is selected only for the explicit stage environment", async () => {
  const old = process.env.LAMP_FORMAL_STAGE;
  try {
    delete process.env.LAMP_FORMAL_STAGE;
    const ordinary = (await import(new URL(`../../apps/web/next.config.mjs?ordinary=${randomUUID()}`, import.meta.url))).default;
    assert.equal(ordinary.typescript, undefined);
    process.env.LAMP_FORMAL_STAGE = "1";
    const formal = (await import(new URL(`../../apps/web/next.config.mjs?formal=${randomUUID()}`, import.meta.url))).default;
    assert.equal(formal.typescript.tsconfigPath, "tsconfig.production.json");
    assert.equal(formal.typescript.ignoreBuildErrors, undefined);
    assert.equal(formal.eslint?.ignoreDuringBuilds, undefined);
  } finally { if (old === undefined) delete process.env.LAMP_FORMAL_STAGE; else process.env.LAMP_FORMAL_STAGE = old; }
});

test("generated Docker ignore rejects new siblings and descendants inside allowed directories", async () => {
  const { formalDockerignore } = await import(new URL("../../apps/web/scripts/check-formal-stage.mjs", import.meta.url));
  const approved = ["Dockerfile", ".dockerignore", "formal-input/policy.json", "formal-input/apps/web/package.json", "formal-input/apps/web/app/[id]/page.tsx"];
  const lines = formalDockerignore(approved).split("\n").filter(line => line && !line.startsWith("#"));
  // Model only the exact-path, parent-match and /** subset this generator emits.
  // Docker matches parent directories too; its actual context exporter is a Linux gate.
  function ignored(file) {
    let excluded = false;
    for (const line of lines) {
      const include = line.startsWith("!");
      const pattern = (include ? line.slice(1) : line).replace(/\\([\[\]])/g, "$1").replace(/\/$/, "");
      const descendants = pattern.endsWith("/**");
      const literal = descendants ? pattern.slice(0, -3) : pattern;
      const matches = pattern === "**" || (descendants ? file.startsWith(`${literal}/`) : file === literal || file.startsWith(`${literal}/`));
      if (matches) excluded = !include;
    }
    return excluded;
  }
  for (const file of [...approved, ".stage-owner.json", "stage-status.json", "formal-input/manifest.json"]) assert.equal(ignored(file), false, `Approved input must survive: ${file}`);
  for (const file of ["unknown.txt", "formal-input/unlisted.json", "formal-input/apps/web/unlisted.ts", "formal-input/apps/web/app/[id]/extra.tsx", "formal-input/apps/web/app/[id]/nested/private.json", "formal-input/apps/web/.env", "formal-input/apps/web/node_modules/a/index.js"]) assert.equal(ignored(file), true, `Unknown input must stay excluded: ${file}`);
});

test("isolated typecheck reports a real first-party type error without source fallback or old Next types", async () => {
  const f = await fixture({ "lib/label.ts": "export type Label = { value: number };\n" });
  await stage(f);
  const result = await (await api()).typecheckFormalStage({ contextRoot: f.outputRoot });
  assert.equal(result.status, "failed");
  assert.ok(result.diagnostics.some(item => item.code === 2322 && item.file === "app/page.tsx"));
  assert.equal(result.generatedNextTypes, false);
  assert.ok(result.firstPartyFiles.every(file => !file.startsWith("../") && !file.startsWith(".next/")));
});

test("runtime-only graph remains compatible while complete graph also catches erased type edges", async () => {
  const { formalModuleGraph, formalSourceGraph } = await import(new URL("../../apps/web/scripts/check-video-execution-mode.mjs", import.meta.url));
  const f = await fixture({ "lib/label.ts": "import type { VideoJobOutcome } from './video/processor'; export const value = true;\n" });
  const root = path.join(f.sourceRoot, "apps/web");
  assert.ok((await formalModuleGraph(["lib/label.ts"], root)).includes("lib/label.ts"));
  assert.equal(typeof formalSourceGraph, "function", "A separate complete source graph is required.");
  await assert.rejects(formalSourceGraph(["lib/label.ts"], root), /Legacy.*type|Forbidden.*processor/i);
});
