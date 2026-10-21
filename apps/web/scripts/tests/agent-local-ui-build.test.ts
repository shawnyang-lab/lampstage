import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, realpath, rm } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import { test } from "node:test";
import type { Metafile } from "esbuild";
import { auditUiMetafile, buildUiBundle, loadUiTools } from "../agent-local-ui/build";

const workspace = resolve(__dirname, "../../../..");
const parent = join(workspace, ".codex-tmp", "commerce-agent", "image", "w4c");

test("真实组件构建为隔离浏览器 bundle，依赖来自已安装路径，输出独占", async () => {
  await mkdir(parent, { recursive: true });
  const directory = await mkdtemp(join(parent, "build-test-"));
  try {
    const { sources } = loadUiTools();
    const result = await buildUiBundle(directory);
    assert.equal(result.serverImports, 0);
    assert.ok(result.inputs > 5);
    assert.deepEqual(result.dependencySources, sources);
    assert.match(sources.esbuild.replaceAll("\\", "/"), /\/apps\/web\/node_modules\/esbuild\//);
    assert.match(sources.playwright.replaceAll("\\", "/"), /\/node_modules\/playwright\//);
    assert.ok(result.js.length > 0 && result.css.length > 0);
    assert.deepEqual(await readFile(join(directory, "bundle.js")), result.js);
    assert.deepEqual(await readFile(join(directory, "bundle.css")), result.css);
    assert.equal(await readFile(join(directory, "index.html"), "utf8"), result.html);
    assert.match(result.html, /href="\/bundle.css"/);
    assert.match(result.html, /src="\/bundle.js"/);
    const metafile = JSON.parse(await readFile(join(directory, "metafile.json"), "utf8")) as Metafile;
    assert.deepEqual(auditUiMetafile(metafile), { serverImports: 0, inputs: result.inputs });
    const imports = Object.keys(metafile.inputs).join("\n");
    assert.match(imports, /AgentStudio\.tsx/);
    assert.match(imports, /StudioView\.module\.css/);
    await assert.rejects(buildUiBundle(directory), { code: "EEXIST" });
    assert.deepEqual(await readFile(join(directory, "bundle.js")), result.js);
    console.log(JSON.stringify({ inputs: result.inputs, serverImports: result.serverImports, dependencySources: sources }));
  } finally {
    const checkedParent = await realpath(parent);
    const checkedDirectory = await realpath(directory);
    assert.ok(checkedDirectory.startsWith(checkedParent + sep));
    assert.match(checkedDirectory.slice(checkedParent.length + 1), /^build-test-[^\\/]+$/);
    await rm(checkedDirectory, { recursive: true });
  }
});

test("metafile 审查拒绝服务端路径与导入边", () => {
  const base = { inputs: { "components/agent-studio/AgentStudio.tsx": { bytes: 10, imports: [] } }, outputs: {} } as Metafile;
  assert.deepEqual(auditUiMetafile(base), { serverImports: 0, inputs: 1 });
  for (const path of ["lib/agent-session/read/index.ts", "lib/agent-app.ts", "lib/agent/core/run.ts", "prisma/client", "node:fs", "lib/jobs/run.ts", "production/route.ts", "@prisma/client", "node_modules/@prisma/client/runtime/library.js", "node_modules/@prisma/engines/index.js", "os", "stream"]) {
    const altered = { ...base, inputs: { ...base.inputs, "entry.ts": { bytes: 1, imports: [{ path, kind: "import-statement" as const }] } } } as Metafile;
    assert.throws(() => auditUiMetafile(altered), { code: "UI_BUNDLE_FORBIDDEN_IMPORT" });
  }
  assert.throws(() => auditUiMetafile({ inputs: { "lib/server/index.ts": { bytes: 1, imports: [] } }, outputs: {} } as Metafile), { code: "UI_BUNDLE_FORBIDDEN_IMPORT" });
});
