import { createConnection } from "node:net";
import type { Browser, BrowserContext, Page } from "playwright";
import { createInFlightTracker } from "../../lib/agent-app/in-flight";
import { OfflineHostError, withOfflineHost, type CleanupEvidence } from "../agent-local-demo/offline-host";
import { createUiArtifacts, type UiArtifacts } from "./artifacts";
import { buildUiBundle, loadUiTools } from "./build";
import { runBrowserRegression, type BrowserRunEvidence, type UiServer } from "./browser-regression";
import { createUiGate } from "./control";
import { startOfflineUiServer, UI_COOKIE_NAME } from "./ui-server";

export interface UiCleanup {
  contextsClosed: boolean; browserClosed: boolean; uiServerClosed: boolean; uiPortRefused: boolean;
  uiWorkDrained: boolean; actualOperationsDrained: boolean;
}
export interface OfflineUiReport {
  offline: true; success: boolean; reportSaved: boolean; stage: string; error?: "offline_ui_failed";
  scenarios: BrowserRunEvidence["scenarios"]; assertionCount: number; checks: string[];
  build?: { serverImports: number; inputs: number; dependencySources: { esbuild: string; playwright: string } };
  counts: { requests: number; providerCalls: number; posts: number; modelCalls: number; runs: number; jobs: number; receipts: number; outputs: number; debits: number; contextsCreated: number; contextsClosed: number; consoleErrors: number; pageErrors: number; expectedHttpErrors: number; externalRequests: number };
  downloads: { desktop: boolean; mobile: boolean }; lateWork: { providerFinished: boolean; artifactRecorded: boolean };
  cleanup: UiCleanup & Partial<CleanupEvidence>; durationMs: number;
}
export interface OfflineUiOptions {
  signal?: AbortSignal;
  checkpoint?: (phase: "provider_waiting") => Promise<void>;
  observe?: (resource: { origin: string; backendOrigin: string; storeRoot: string; directory: string }) => void;
}
export async function loopbackRefused(origin: string): Promise<boolean> {
  const url = new URL(origin);
  if (url.protocol !== "http:" || url.hostname !== "127.0.0.1" || origin !== url.origin) return false;
  return new Promise(resolve => {
    const socket = createConnection({ host: "127.0.0.1", port: Number(url.port) });
    const finish = (value: boolean) => { socket.destroy(); resolve(value); };
    socket.setTimeout(1000, () => finish(false)); socket.once("connect", () => finish(false));
    socket.once("error", error => finish((error as NodeJS.ErrnoException).code === "ECONNREFUSED"));
  });
}

/** 唯一自动入口：内层主动停止并完成清理后，才返回原 host 的 finally。 */
export async function runOfflineUi(options: OfflineUiOptions = {}): Promise<OfflineUiReport> {
  const start = Date.now(), evidence: BrowserRunEvidence = { checks: [], scenarios: {}, stage: "build", desktopDownloadVerified: false,
    mobileDownloadVerified: false, lateProviderFinished: false, lateArtifactRecorded: false };
  const report: OfflineUiReport = { offline: true, success: false, reportSaved: false, stage: "build", scenarios: evidence.scenarios,
    assertionCount: 0, checks: evidence.checks, counts: { requests: 0, providerCalls: 0, posts: 0, modelCalls: 0, runs: 0, jobs: 0,
      receipts: 0, outputs: 0, debits: 0, contextsCreated: 0, contextsClosed: 0, consoleErrors: 0, pageErrors: 0, expectedHttpErrors: 0, externalRequests: 0 },
    downloads: { desktop: false, mobile: false }, lateWork: { providerFinished: false, artifactRecorded: false },
    cleanup: { contextsClosed: false, browserClosed: false, uiServerClosed: false, uiPortRefused: false, uiWorkDrained: false, actualOperationsDrained: false }, durationMs: 0 };
  let artifacts: UiArtifacts | undefined, backend = { origin: "", root: "" };
  try {
    artifacts = await createUiArtifacts(); const workspace = artifacts;
    const bundle = await buildUiBundle(workspace.directory); const { chromium } = loadUiTools();
    report.build = { inputs: bundle.inputs, serverImports: bundle.serverImports, dependencySources: bundle.dependencySources };
    evidence.stage = "host_setup";
    const completed = await withOfflineHost(async h => {
      const ownStop = new AbortController(), work = createInFlightTracker(), contexts = new Set<BrowserContext>();
      const closingContexts = new Map<BrowserContext, Promise<void>>();
      const closeContext = (context: BrowserContext) => {
        let closing = closingContexts.get(context);
        if (!closing) { closing = work.track(() => context.close()); closingContexts.set(context, closing); }
        return closing;
      };
      const releases = new Set<ReturnType<typeof createUiGate>>();
      let browser: Browser | undefined, server: UiServer | undefined, failed = false, browserClosing: Promise<void> | undefined, lastPage: Page | undefined;
      const stop = () => {
        ownStop.abort(); for (const hold of releases) hold.release();
        // 真实关闭操作被追踪；中断浏览器等待，避免只取消等待留下 request/页面。
        for (const context of contexts) void closeContext(context).catch(() => undefined);
      };
      options.signal?.addEventListener("abort", stop, { once: true });
      const deadline = setTimeout(stop, 90000);
      try {
        if (options.signal?.aborted) { stop(); throw new Error("offline_ui_aborted"); }
        server = await startOfflineUiServer({ host: h, bundle, signal: ownStop.signal }); const ui = server;
        options.observe?.({ origin: ui.origin, backendOrigin: backend.origin, storeRoot: backend.root, directory: workspace.directory });
        evidence.stage = "browser_launch";
        browser = await chromium.launch({ headless: true, timeout: 15000 }); const launched = browser;
        const newPage = async (width: number, height: number, identity: "owner" | "other" | null) => {
          if (ownStop.signal.aborted) throw new Error("offline_ui_aborted");
          const context = await work.track(() => launched.newContext({ viewport: { width, height }, acceptDownloads: true,
            timezoneId: "Asia/Shanghai",
          }));
          contexts.add(context); report.counts.contextsCreated++;
          context.once("close", () => { report.counts.contextsClosed++; });
          const setIdentity = async (identity: "owner" | "other" | null) => {
            await context.clearCookies();
            if (identity) await context.addCookies([{ name: UI_COOKIE_NAME, value: identity, url: `${ui.origin}/`, httpOnly: true, sameSite: "Strict" }]);
            const own = await context.cookies(ui.origin);
            if (identity ? own.length !== 1 || !own[0].httpOnly || own[0].sameSite !== "Strict" || own[0].path !== "/" || own[0].domain !== "127.0.0.1" : own.length !== 0)
              throw new Error("offline_ui_identity_transport_invalid");
          };
          await setIdentity(identity);
          await context.route("**/*", async route => {
            let local = false;
            try { local = new URL(route.request().url()).origin === ui.origin; } catch { /* 非 URL 一律失败关闭。 */ }
            if (!local) { report.counts.externalRequests++; await route.abort(); }
            else if (ownStop.signal.aborted) await route.abort();
            else await route.continue();
          });
          const page = await context.newPage(); lastPage = page; page.setDefaultTimeout(10000); page.setDefaultNavigationTimeout(15000);
          page.on("download", download => {
            if (new URL(download.url()).origin === ui.origin) return;
            report.counts.externalRequests++; void work.track(() => download.cancel()).catch(() => undefined);
          });
          page.on("pageerror", () => { report.counts.pageErrors++; });
          page.on("console", message => {
            if (message.type() !== "error") return;
            // 只记录分类计数，不保存控制台原文或 URL。
            if (/^Failed to load resource: the server responded with a status of (?:401|404|503)\b/.test(message.text())) report.counts.expectedHttpErrors++;
            else report.counts.consoleErrors++;
          });
          return { page, context, setIdentity };
        };
        await runBrowserRegression({ host: h, server: ui, artifacts: workspace, signal: ownStop.signal, evidence, newPage, track: work.track,
          gate: () => { const hold = createUiGate(ownStop.signal); releases.add(hold); return hold; }, checkpoint: options.checkpoint });
        if (report.counts.consoleErrors || report.counts.pageErrors || report.counts.externalRequests || ownStop.signal.aborted) throw new Error("offline_ui_browser_boundary_failed");
      } catch {
        failed = true;
        if (lastPage && !lastPage.isClosed() && !ownStop.signal.aborted) {
          try { await lastPage.screenshot({ path: await workspace.newFile("failure.png"), fullPage: true, timeout: 3000 }); } catch { /* 清理仍须继续。 */ }
        }
      }
      finally {
        // 此处必须先 abort/释放，再 await。host.signal/onCleanup 仅在本回调返回后触发。
        stop(); clearTimeout(deadline); options.signal?.removeEventListener("abort", stop);
        const closed = await Promise.allSettled([...contexts].map(closeContext));
        report.cleanup.contextsClosed = closed.every(value => value.status === "fulfilled") && report.counts.contextsCreated === report.counts.contextsClosed;
        if (browser) {
          browserClosing ??= work.track(() => browser!.close());
          const result = await Promise.allSettled([browserClosing]);
          report.cleanup.browserClosed = result[0].status === "fulfilled" && !browser.isConnected();
        } else report.cleanup.browserClosed = true;
        if (server) {
          const closed = await Promise.allSettled([server.close()]); report.cleanup.uiServerClosed = closed[0].status === "fulfilled";
          await server.waitForIdle(); report.cleanup.uiWorkDrained = true;
          report.cleanup.uiPortRefused = await loopbackRefused(server.origin); report.counts.requests = server.evidence.requests;
        } else report.cleanup.uiServerClosed = report.cleanup.uiWorkDrained = report.cleanup.uiPortRefused = true;
        await work.waitForIdle(); await h.app.waitForIdle(); report.cleanup.actualOperationsDrained = true;
        // 真实晚回 artifact 已保存后才读取此证据，DB 此时仍连接。
        report.counts.providerCalls = h.counters.providerCalls; report.counts.posts = h.counters.posts; report.counts.modelCalls = h.counters.modelCalls;
        report.counts.runs = await h.db.agentRun.count(); report.counts.jobs = await h.db.agentImageJob.count();
        report.counts.receipts = await h.db.agentImageArtifact.count(); report.counts.outputs = await h.db.outputImage.count();
        report.counts.debits = await h.db.creditTransaction.count({ where: { type: "consume" } });
        evidence.lateArtifactRecorded = evidence.lateProviderFinished && report.counts.receipts > 0;
        if (Object.values(report.cleanup).some(value => value !== true)) failed = true;
      }
      if (failed) throw new Error("offline_ui_failed");
    }, { signal: options.signal, observe: value => { backend = value; } });
    Object.assign(report.cleanup, completed.cleanup); report.success = true;
  } catch (error) {
    if (error instanceof OfflineHostError) Object.assign(report.cleanup, error.cleanup);
    report.error = "offline_ui_failed";
  }
  report.stage = evidence.stage; report.assertionCount = evidence.checks.length;
  report.downloads = { desktop: evidence.desktopDownloadVerified, mobile: evidence.mobileDownloadVerified };
  report.lateWork = { providerFinished: evidence.lateProviderFinished, artifactRecorded: evidence.lateArtifactRecorded };
  report.durationMs = Date.now() - start;
  try {
    if (!artifacts) throw new Error("offline_ui_no_artifacts");
    report.reportSaved = true; await artifacts.write("report.json", `${JSON.stringify(report, null, 2)}\n`);
  } catch { report.success = false; report.reportSaved = false; report.error = "offline_ui_failed"; }
  return report;
}
