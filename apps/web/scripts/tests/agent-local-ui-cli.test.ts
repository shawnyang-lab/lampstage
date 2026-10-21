import assert from "node:assert/strict";
import test from "node:test";
import { readFile, readdir, lstat } from "node:fs/promises";
import { spawn } from "node:child_process";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createUiArtifacts, uiArtifactParent } from "../agent-local-ui/artifacts";
import { createUiGate } from "../agent-local-ui/control";

async function run(file: string, args: string[]) {
  return new Promise<{ code: number | null; output: string }>((resolve, reject) => {
    const child = spawn(process.execPath, ["--import", "tsx", file, ...args], { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let output = ""; child.stdout.on("data", value => { output += value.toString(); }); child.stderr.on("data", value => { output += value.toString(); });
    const timer = setTimeout(() => { child.kill(); reject(new Error("offline_ui_cli_timeout")); }, 10000);
    child.once("error", () => { clearTimeout(timer); reject(new Error("offline_ui_cli_start_failed")); });
    child.once("close", code => { clearTimeout(timer); resolve({ code, output }); });
  });
}
test("CLI 默认/help/正常import零业务IO，未知或多余参数失败关闭", async () => {
  const contents = async () => { try { return (await readdir(uiArtifactParent)).sort(); } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null; throw error;
  } };
  const before = await contents(), file = path.resolve("scripts/agent-local-ui.ts");
  for (const args of [[], ["--help"]]) { const result = await run(file, args); assert.equal(result.code, 0); assert.match(result.output, /--offline-ui/); }
  for (const args of [["--real"], ["--offline-ui", "extra"], ["--offline-ui", "--offline-ui"]]) {
    const result = await run(file, args); assert.equal(result.code, 2); assert.equal(result.output.trim(), "offline_ui_invalid_arguments");
  }
  const imported = await run("--eval", [`import(${JSON.stringify(pathToFileURL(file).href)})`]);
  assert.equal(imported.code, 0); assert.equal(imported.output, "");
  assert.deepEqual(await contents(), before);
  assert.doesNotMatch(await readFile(file, "utf8"), /^import .*agent-local-ui\//m);
});
test("证据目录独占wx、路径白名单与安全删除仅针对本次身份", async () => {
  const a = await createUiArtifacts(), b = await createUiArtifacts();
  try {
    assert.notEqual(a.directory, b.directory); await a.write("report.json", "{}\n");
    await assert.rejects(a.write("report.json", "replacement"));
    for (const name of ["../escape.json", "/outside.json", "file.js", "a/b.png", "C:\\outside.png"]) await assert.rejects(a.newFile(name));
    assert.equal(await readFile(path.join(a.directory, "report.json"), "utf8"), "{}\n");
  } finally { await a.remove(); await b.remove(); }
  await assert.rejects(lstat(a.directory), { code: "ENOENT" });
});
test("受控门在abort/finally/超时均有界释放，未进入不会永久等待", async () => {
  const stopped = new AbortController(), gate = createUiGate(stopped.signal, 1000);
  gate.entered(); await gate.ready; stopped.abort(); await gate.wait; gate.release();
  const timeout = createUiGate(new AbortController().signal, 20);
  await assert.rejects(timeout.ready, /offline_ui_gate_not_reached/); await timeout.wait;
  const disposed = createUiGate(new AbortController().signal); disposed.release(); await assert.rejects(disposed.ready); await disposed.wait;
});
test("新harness不读取业务凭据、不引入生产入口或默认外部依赖", async () => {
  const directory = path.resolve("scripts/agent-local-ui");
  for (const file of (await readdir(directory)).filter(name => /\.[cm]?tsx?$/.test(name))) {
    const source = await readFile(path.join(directory, file), "utf8");
    assert.doesNotMatch(source.replaceAll('"process.env.NODE_ENV"', ""), /dotenv|DATABASE_URL|RUNNINGHUB_API_KEY|R2_ACCESS_KEY|process\.env/);
    assert.doesNotMatch(source, /lib\/agent-session\/production|lib\/auth|vendor\/hypit|node_modules\/@hypit/);
  }
});
