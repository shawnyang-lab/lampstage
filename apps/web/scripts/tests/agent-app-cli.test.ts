import assert from "node:assert/strict";
import test from "node:test";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";

const script = path.resolve("scripts/agent-local-demo.ts");
async function cli(args: string[]) {
  return new Promise<{ code: number | null; out: string }>((resolve, reject) => {
    const child = spawn(process.execPath, ["--import", "tsx", script, ...args], { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    child.stdout.on("data", bytes => { out += bytes.toString(); }); child.stderr.on("data", bytes => { out += bytes.toString(); });
    const timer = setTimeout(() => { child.kill(); reject(new Error("offline_cli_timeout")); }, 10000);
    child.once("error", () => { clearTimeout(timer); reject(new Error("offline_cli_start_failed")); });
    child.once("close", code => { clearTimeout(timer); resolve({ code, out }); });
  });
}
test("CLI 无参/help仅用途；未知和混合参数失败关闭，不创建临时资源", async () => {
  const parent = path.resolve("../../.codex-tmp/commerce-agent/image/w4a"), before = (await readdir(parent)).sort();
  for (const args of [[], ["--help"]]) {
    const result = await cli(args); assert.equal(result.code, 0); assert.match(result.out, /--offline-demo/);
  }
  for (const args of [["--real"], ["--offline-demo", "--extra"], ["--offline-demo", "--offline-demo"]]) {
    const result = await cli(args); assert.equal(result.code, 2); assert.equal(result.out.trim(), "offline_demo_invalid_arguments");
  }
  assert.deepEqual((await readdir(parent)).sort(), before);
});
test("CLI业务模块仅显式动态导入，演示不读取环境业务凭据", async () => {
  const source = await readFile(script, "utf8");
  assert.doesNotMatch(source, /^import .*agent-local-demo\//m); assert.match(source, /await import\("\.\/agent-local-demo\/run"\)/);
  for (const file of [script, ...["offline-host.ts", "workflow.ts", "run.ts", "http-client.ts"].map(name => path.resolve("scripts/agent-local-demo", name))]) {
    assert.doesNotMatch(await readFile(file, "utf8"), /dotenv|process\.env|DATABASE_URL|RUNNINGHUB_API_KEY|R2_ACCESS_KEY/);
  }
});
