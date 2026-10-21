import sharp from "sharp";
import type { Page } from "playwright";
import { createInFlightTracker } from "../../lib/agent-app/in-flight";
import { OfflineHostError, withOfflineHost, type CleanupEvidence } from "../agent-local-demo/offline-host";
import { loopbackRefused } from "../agent-local-ui/run";
import { createUiGate } from "../agent-local-ui/control";
import { createUploadArtifacts, type UploadArtifacts } from "./artifacts";
import { buildUploadUi } from "./build";
import { runUploadBrowserRegression } from "./browser-regression";
import { runUploadHttpRegression } from "./http-regression";
import { startUploadUiServer, type UploadUiServer } from "./ui-server";

export interface UploadUiOptions {
  signal?: AbortSignal;
  checkpoint?: (phase: "before_upload_send" | "upload_store_waiting", page: Page) => Promise<void>;
  observe?: (resource: { origin: string; backendOrigin: string; storeRoot: string; directory: string }) => void;
}
export interface UploadUiReport {
  offline: true; success: boolean; reportSaved: boolean; stage: string; error?: "upload_ui_failed";
  real: readonly string[]; fake: readonly string[]; evidence: Record<string, unknown>;
  counts: Record<string, number>; cleanup: Partial<CleanupEvidence> & Record<string, boolean>;
  directory?: string; durationMs: number;
}
/** 上传真实工作必须在内层结束，冻结 host 才可以断DB、停PG和删root。 */
export async function runOfflineUploadUi(options: UploadUiOptions = {}): Promise<UploadUiReport> {
  const started = Date.now();
  const report: UploadUiReport = { offline: true, success: false, reportSaved: false, stage: "build",
    real: ["browser", "HTTP", "isolated PostgreSQL", "local upload store", "upload service", "compiler/reference loader", "native download"],
    fake: ["offline model", "image provider"], evidence: {}, counts: {}, cleanup: {}, durationMs: 0 };
  let files: UploadArtifacts | undefined, backend = { origin: "", root: "" };
  try {
    files = await createUploadArtifacts(); report.directory = files.directory; const artifacts = files;
    const bundle = await buildUploadUi(files.directory);
    await files.write("preview.html", bundle.html); await files.write("bundle.js", bundle.js); await files.write("bundle.css", bundle.css);
    await files.write("metafile.json", `${JSON.stringify(bundle.metafile, null, 2)}\n`);
    report.evidence.bundle = { browserOnlyAuditPassed: true, jsBytes: bundle.js.length, cssBytes: bundle.css.length,
      inputs: bundle.inputs, serverImports: bundle.serverImports, credentialImports: bundle.credentialImports };
    report.stage = "host_setup";
    const completed = await withOfflineHost(async host => {
      const ownStop = new AbortController(), operations = createInFlightTracker();
      let server: UploadUiServer | undefined, failed = false;
      const stop = () => { ownStop.abort(); if (server) void server.close().catch(() => undefined); };
      options.signal?.addEventListener("abort", stop, { once: true });
      const deadline = setTimeout(stop, 90_000);
      try {
        if (options.signal?.aborted) { stop(); throw new Error("upload_ui_aborted"); }
        server = await startUploadUiServer({ host, bundle, root: backend.root, signal: ownStop.signal }); const ui = server;
        await artifacts.write("resources.json", `${JSON.stringify({ origin: ui.origin, backendOrigin: backend.origin, storeRoot: backend.root }, null, 2)}\n`);
        options.observe?.({ origin: ui.origin, backendOrigin: backend.origin, storeRoot: backend.root, directory: artifacts.directory });
        report.stage = "http_regression";
        if (!options.checkpoint) await runUploadHttpRegression({ host, server: ui, signal: ownStop.signal, evidence: report.evidence });
        else report.evidence.httpRegression = { skipped: true, reason: "lifecycle probe" };
        report.stage = "browser_regression";
        await runUploadBrowserRegression({ host, server: ui, artifacts, signal: ownStop.signal, evidence: report.evidence,
          checkpoint: options.checkpoint ? async (_phase, page) => {
            const hold = createUiGate(ownStop.signal, 15_000);
            const probe = { actualUploadEnteredStore: false, released: false, evaluateStarted: false, evaluateSettled: false };
            report.evidence.lifecycleProbe = probe;
            ui.control.holdNextStore = { ...hold, entered() { probe.actualUploadEnteredStore = true; hold.entered(); } };
            let actual: Promise<void> | undefined;
            try {
              const png = await sharp({ create: { width: 9, height: 9, channels: 3, background: "#223f5a" } }).png().toBuffer();
              await options.checkpoint!("before_upload_send", page);
              if (ownStop.signal.aborted) throw new Error("upload_ui_aborted");
              probe.evaluateStarted = true;
              actual = operations.track(() => page.evaluate(async data => {
                const form = new FormData(); form.set("file", new Blob([Uint8Array.from(data)], { type: "image/png" }), "lifecycle.png");
                try { const reply = await fetch("/api/agent/assets", { method: "POST", body: form }); await reply.arrayBuffer(); }
                catch { /* context关闭会终止真实fetch；外层仍等待此evaluate Promise。 */ }
              }, [...png]));
              // 请求在进入store前已失败/结束时也解除ready；实际Promise在finally和tracker中都被等待。
              void actual.then(hold.release, hold.release);
              await hold.ready;
              await options.checkpoint!("upload_store_waiting", page);
              if (ownStop.signal.aborted) throw new Error("upload_ui_aborted");
            } catch (error) { stop(); throw error; }
            finally { hold.release(); probe.released = true; if (actual) await Promise.allSettled([actual]); probe.evaluateSettled = true; }
          } : undefined,
        });
        if (ownStop.signal.aborted) throw new Error("upload_ui_aborted");
        report.stage = "verified";
      } catch { failed = true; }
      finally {
        // 不允许清理异常提前穿透至冻结host；先停止所有入口并释放gate，再等待真实工作。
        stop(); clearTimeout(deadline); options.signal?.removeEventListener("abort", stop);
        const closed = await Promise.allSettled([Promise.resolve().then(() => server?.close())]);
        report.cleanup.uiServerClosed = closed.every(result => result.status === "fulfilled");
        const drained = await Promise.allSettled([Promise.resolve().then(() => server?.waitForIdle()), operations.waitForIdle(), host.app.waitForIdle()]);
        report.cleanup.uploadAndAppDrained = drained.every(result => result.status === "fulfilled");
        report.cleanup.uiPortRefused = server ? await loopbackRefused(server.origin) : true;
        const browser = report.evidence.browser as { contextsClosed?: boolean; browserClosed?: boolean } | undefined;
        report.cleanup.contextsClosed = browser?.contextsClosed ?? true; report.cleanup.browserClosed = browser?.browserClosed ?? true;
        const counted = await Promise.allSettled([async () => {
          Object.assign(report.counts, server?.counters, host.counters, { uploadStoreWrites: server?.counters.storeWrites ?? 0,
            uploadStoreReads: server?.counters.storeReads ?? 0, runs: await host.db.agentRun.count(), jobs: await host.db.agentImageJob.count(),
            receipts: await host.db.agentImageArtifact.count(), outputs: await host.db.outputImage.count(),
            debits: await host.db.creditTransaction.count({ where: { type: "consume" } }), assets: await host.db.uploadedAsset.count(), contents: await host.db.imageContent.count() });
        }].map(action => action()));
        if (counted.some(result => result.status === "rejected") || Object.values(report.cleanup).some(value => value !== true)) failed = true;
      }
      if (failed) throw new Error("upload_ui_failed");
    }, { signal: options.signal, observe: resource => { backend = resource; } });
    Object.assign(report.cleanup, completed.cleanup); report.success = true;
  } catch (error) {
    if (error instanceof OfflineHostError) Object.assign(report.cleanup, error.cleanup);
    report.error = "upload_ui_failed";
  }
  report.durationMs = Date.now() - started;
  try { if (!files) throw new Error(); report.reportSaved = true; await files.write("report.json", `${JSON.stringify(report, null, 2)}\n`); }
  catch { report.success = false; report.reportSaved = false; report.error = "upload_ui_failed"; }
  return report;
}
