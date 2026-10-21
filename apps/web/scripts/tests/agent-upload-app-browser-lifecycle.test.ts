import assert from "node:assert/strict";
import test from "node:test";
import type { Browser } from "playwright";
import { loadUiTools } from "../agent-local-ui/build";
import { runUploadBrowserRegression } from "../agent-local-upload-ui/browser-regression";

test("chromium.launch真实晚回前abort，晚取得的browser仍被实际关闭", async () => {
  const stopped = new AbortController();
  let release!: () => void, launched!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const ready = new Promise<void>(resolve => { launched = resolve; });
  let actualBrowser: Browser | undefined, disconnected = false, serverClosed = false, settled = false;
  const evidence: Record<string, unknown> = {};
  const actual = runUploadBrowserRegression({ host: {} as never, artifacts: { newFile: async () => { throw new Error("unexpected_artifact"); } },
    server: { origin: "http://127.0.0.1:1", close: async () => { serverClosed = true; }, waitForIdle: async () => {},
      control: { loseNextUploadAfter200: false, permissionDenied: false, holdUploadAfter200: null },
      counters: { uploadRequests: 0, uploadSuccesses: 0, lostReceipts: 0, storeWrites: 0 } },
    signal: stopped.signal, evidence, launchBrowser: async () => {
      actualBrowser = await loadUiTools().chromium.launch({ headless: true });
      actualBrowser.once("disconnected", () => { disconnected = true; });
      launched(); await gate; return actualBrowser;
    },
  });
  void actual.then(() => { settled = true; }, () => { settled = true; });
  try {
    await ready; stopped.abort(); await new Promise<void>(resolve => setImmediate(resolve));
    assert.equal(settled, false); assert.equal(actualBrowser?.isConnected(), true);
    release(); await assert.rejects(actual, /upload_ui_aborted/);
    assert.equal(actualBrowser?.isConnected(), false); assert.equal(disconnected, true); assert.equal(serverClosed, true);
    const browser = evidence.browser as { contextsCreated: number; contextsClosed: boolean; browserClosed: boolean };
    assert.equal(browser.contextsCreated, 0); assert.equal(browser.contextsClosed, true); assert.equal(browser.browserClosed, true);
  } finally {
    stopped.abort(); release(); await Promise.allSettled([actual]); await actualBrowser?.close();
  }
});
