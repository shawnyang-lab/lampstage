import assert from "node:assert/strict";
import test from "node:test";
import { spawn } from "node:child_process";
import path from "node:path";
import type { OfflineUiReport } from "../agent-local-ui/run";

test("真实浏览器/PG在执行中失败与外部abort：子进程退出1且资源真实清理", { timeout: 240000 }, async t => {
  for (const mode of ["failure", "abort"]) await t.test(mode, async () => {
    const result = await new Promise<{ code: number | null; output: string; watchdog: boolean }>((resolve, reject) => {
      const child = spawn(process.execPath, ["--import", "tsx", path.resolve("scripts/agent-local-ui/failure-probe.ts"), mode],
        { windowsHide: true, stdio: ["ignore", "pipe", "pipe", "ipc"] });
      let output = "", watchdog = false; child.stdout?.on("data", value => { output += value.toString(); }); child.stderr?.on("data", value => { output += value.toString(); });
      // Windows kill 会跳过 finally；仅用IPC协作停止，仍等待实际子进程关闭。
      const timer = setTimeout(() => { watchdog = true; if (child.connected) child.send("abort_offline_ui", () => undefined); }, 60000);
      child.once("error", () => { clearTimeout(timer); reject(new Error("offline_ui_probe_start_failed")); });
      child.once("close", code => { clearTimeout(timer); resolve({ code, output, watchdog }); });
    });
    assert.equal(result.code, 1); assert.equal(result.watchdog, false);
    const line = result.output.trim().split(/\r?\n/).findLast(line => line.startsWith('{"report":'));
    assert.ok(line);
    const { report, verified } = JSON.parse(line) as { report: OfflineUiReport; verified: Record<string, boolean> };
    assert.equal(report.offline, true); assert.equal(report.success, false); assert.equal(report.error, "offline_ui_failed");
    assert.equal(report.counts.posts, 1); assert.equal(report.counts.jobs, 1);
    assert.ok(report.lateWork.providerFinished && report.lateWork.artifactRecorded);
    assert.equal(report.counts.contextsCreated, report.counts.contextsClosed);
    assert.ok(Object.values(report.cleanup).every(value => value === true)); assert.ok(Object.values(verified).every(value => value === true));
    assert.equal(report.counts.externalRequests, 0); assert.equal(report.build?.serverImports, 0); assert.ok(report.reportSaved);
    assert.doesNotMatch(result.output, /postgresql:\/\/|uploads\/|"userId"|"snapshot"|"runId"|"cookie"|"token"/i);
  });
});
