import assert from "node:assert/strict";
import { lstat, readdir } from "node:fs/promises";
import os from "node:os";
import test from "node:test";
import { loopbackRefused } from "../agent-local-ui/run";
import { runOfflineUploadUi } from "../agent-local-upload-ui/run";

for (const mode of ["controlled-failure", "external-abort", "before-send-failure", "before-send-abort", "evaluate-failure"] as const) test(`上传生命周期 ${mode} 先drain再关闭DB/PG/root`, async () => {
  const stopped = new AbortController();
  let resource: { origin: string; backendOrigin: string; storeRoot: string; directory: string } | undefined;
  const beforePg = new Set((await readdir(os.tmpdir())).filter(name => name.startsWith("lamp-agent-pg-")));
  const report = await runOfflineUploadUi({ signal: stopped.signal, observe: value => { resource = value; },
    checkpoint: async (phase, page) => {
      if (phase === "before_upload_send") {
        if (mode === "before-send-failure") throw new Error("deliberate_before_send_failure");
        if (mode === "before-send-abort") stopped.abort();
        if (mode === "evaluate-failure") await page.close();
        return;
      }
      assert.equal(phase, "upload_store_waiting");
      if (mode === "external-abort") stopped.abort();
      else throw new Error("deliberate_upload_probe_failure");
    },
  });
  assert.equal(report.success, false); assert.equal(report.reportSaved, true);
  const entered = mode === "controlled-failure" || mode === "external-abort";
  const probe = report.evidence.lifecycleProbe as { actualUploadEnteredStore: boolean; evaluateSettled: boolean; released: boolean };
  assert.equal(probe.actualUploadEnteredStore, entered); assert.equal(probe.evaluateSettled, true); assert.equal(probe.released, true);
  assert.equal(report.counts.uploadRequests, entered ? 1 : 0); assert.equal(report.counts.uploadStoreWrites, entered ? 1 : 0);
  assert.equal(report.counts.assets, 1); assert.equal(report.counts.contents, 1);
  for (const count of ["providerCalls", "posts", "modelCalls", "runs", "jobs", "debits"]) assert.equal(report.counts[count], 0, count);
  assert.ok(Object.keys(report.cleanup).length >= 11);
  for (const [name, value] of Object.entries(report.cleanup)) assert.equal(value, true, name);
  assert.ok(resource); assert.equal(await loopbackRefused(resource.origin), true); assert.equal(await loopbackRefused(resource.backendOrigin), true);
  await assert.rejects(lstat(resource.storeRoot), { code: "ENOENT" });
  const afterPg = (await readdir(os.tmpdir())).filter(name => name.startsWith("lamp-agent-pg-") && !beforePg.has(name));
  assert.deepEqual(afterPg, []);
  console.log(JSON.stringify({ mode, success: report.success, directory: report.directory, cleanup: report.cleanup, counts: report.counts }));
});
