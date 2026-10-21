import { readFile } from "node:fs/promises";
import sharp from "sharp";
import type { Browser, BrowserContext, Page } from "playwright";
import { sha256, type OfflineHost } from "../agent-local-demo/offline-host";
import { verifyCompleted } from "../agent-local-demo/workflow";
import { loadUiTools } from "../agent-local-ui/build";
import { createUiGate } from "../agent-local-ui/control";
import { UI_COOKIE_NAME } from "../agent-local-ui/ui-server";

type Identity = "owner" | "other" | null;
type UploadServer = {
  origin: string;
  close(): Promise<void>;
  waitForIdle(): Promise<void>;
  control: { loseNextUploadAfter200: boolean; permissionDenied: boolean;
    holdUploadAfter200: null | { entered: () => void; wait: Promise<void>; release: () => void } };
  counters: { uploadRequests: number; uploadSuccesses: number; lostReceipts: number; storeWrites: number };
};
type EvidenceFiles = { newFile(name: string): Promise<string> };
export interface UploadBrowserDriver {
  host: OfflineHost;
  server: UploadServer;
  artifacts: EvidenceFiles;
  signal: AbortSignal;
  evidence: Record<string, unknown>;
  checkpoint?: (phase: "desktop_ready", page: Page) => Promise<void>;
  launchBrowser?: () => Promise<Browser>;
}

function check(value: unknown, code: string): asserts value {
  if (!value) throw new Error(`upload_ui_assertion_${code}`);
}
const shortId = (id: string) => id.length > 14 ? `${id.slice(0, 8)}…${id.slice(-4)}` : id;

/** 固定可重复的有效图片，压缩后仍大于普通32KiB请求边界。 */
async function testPng(seed: number): Promise<Buffer> {
  const width = 256, height = 256, raw = Buffer.alloc(width * height * 3);
  let state = seed >>> 0;
  for (let i = 0; i < raw.length; i++) { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; raw[i] = state >>> 24; }
  const bytes = await sharp(raw, { raw: { width, height, channels: 3 } }).png().toBuffer();
  check(bytes.length > 32 * 1024 && bytes.length < 5 * 1024 * 1024, "png_size_boundary");
  return bytes;
}

/** 新宿主的真实 HTTP/PG/store 与冻结工作台的浏览器交互；模型和图片 provider 仍是离线 fake。 */
export async function runUploadBrowserRegression({ host: h, server, artifacts, signal, evidence, checkpoint, launchBrowser }: UploadBrowserDriver): Promise<void> {
  const { chromium } = loadUiTools();
  const checks: string[] = [], scenarios: Record<string, "passed" | "failed" | "running"> = {};
  const expectedHttpConsoleStatuses: number[] = [];
  const browserEvidence = { checks, scenarios, pageErrors: 0, unexpectedConsoleErrors: 0,
    expectedHttpConsoleStatuses, externalRequests: 0, contextsCreated: 0, contextCloseEvents: 0, contextsClosed: false, browserClosed: false };
  evidence.browser = browserEvidence;
  const assert: (value: unknown, code: string) => asserts value = (value, code) => { check(value, code); checks.push(code); };
  const active = () => { if (signal.aborted) throw new Error("upload_ui_aborted"); };
  const scenario = async (name: string, action: () => Promise<void>) => {
    active(); scenarios[name] = "running"; evidence.browserStage = name;
    try { await action(); active(); scenarios[name] = "passed"; }
    catch (error) { scenarios[name] = "failed"; throw error; }
  };
  const contexts: BrowserContext[] = [], closedContexts = new Set<BrowserContext>();
  const pending = new Set<Promise<unknown>>();
  const track = <T>(promise: Promise<T>): Promise<T> => {
    pending.add(promise); void promise.then(() => pending.delete(promise), () => pending.delete(promise)); return promise;
  };
  const gates: Array<ReturnType<typeof createUiGate>> = [];
  let browser: Browser | undefined;
  let failed = false;
  const closingContexts = new Map<BrowserContext, Promise<void>>();
  const closeContext = (context: BrowserContext) => {
    let closing = closingContexts.get(context);
    if (!closing) { closing = context.close(); closingContexts.set(context, closing); }
    return closing;
  };
  let browserClosing: Promise<void> | undefined;
  const closeBrowser = () => {
    if (!browser) return Promise.resolve();
    const current = browser;
    return browserClosing ??= (async () => {
      await Promise.allSettled(contexts.map(closeContext));
      await current.close();
    })();
  };
  const stop = () => { void closeBrowser().catch(() => undefined); };
  signal.addEventListener("abort", stop, { once: true });
  try {
    active(); browser = await (launchBrowser ? launchBrowser() : chromium.launch({ headless: true }));
    if (signal.aborted) { await closeBrowser(); throw new Error("upload_ui_aborted"); }
    const newPage = async (width: number, height: number, identity: Identity): Promise<{ page: Page; context: BrowserContext }> => {
      active();
      const context = await browser!.newContext({ viewport: { width, height }, acceptDownloads: true });
      contexts.push(context);
      browserEvidence.contextsCreated++;
      context.once("close", () => { closedContexts.add(context); browserEvidence.contextCloseEvents++; });
      if (identity) await context.addCookies([{ name: UI_COOKIE_NAME, value: identity, url: server.origin, httpOnly: true, sameSite: "Strict" }]);
      await context.route("**/*", route => {
        if (new URL(route.request().url()).origin !== server.origin) {
          browserEvidence.externalRequests++; void route.abort().catch(() => undefined);
        } else void route.continue().catch(() => undefined);
      });
      const page = await context.newPage();
      page.setDefaultTimeout(20_000);
      page.on("pageerror", () => { browserEvidence.pageErrors++; });
      page.on("console", message => {
        if (message.type() !== "error") return;
        const match = /\b(?:status of|status code)\s+(401|403|404|413|415|503|504)\b/i.exec(message.text());
        if (match) expectedHttpConsoleStatuses.push(Number(match[1]));
        else browserEvidence.unexpectedConsoleErrors++;
      });
      await page.goto(server.origin, { waitUntil: "networkidle" });
      await page.getByRole("heading", { name: "从素材到作品", exact: true }).waitFor();
      await page.getByText("模型与图片服务为模拟；生成结果只用于链路验证。", { exact: true }).waitFor();
      await page.getByRole("heading", { name: "上传参考素材", exact: true }).waitFor();
      return { page, context };
    };
    const upload = async (page: Page, bytes: Buffer, name: string) => {
      await page.locator("#studio-upload-file").setInputFiles({ name, mimeType: "image/png", buffer: bytes });
      await page.getByText("图片已准备好，请明确点击上传。", { exact: true }).waitFor();
      const response = track(page.waitForResponse(reply => reply.request().method() === "POST" && reply.url() === `${server.origin}/api/agent/assets`));
      await page.getByRole("button", { name: "上传素材", exact: true }).click();
      return response;
    };
    const ownerImage = await testPng(0x51a7e), lostImage = await testPng(0x51a7f), lateImage = await testPng(0x51a80);
    evidence.fixtures = Object.fromEntries([["owner", ownerImage], ["lostReceipt", lostImage], ["lateReceipt", lateImage]].map(([name, bytes]) =>
      [name, { bytes: (bytes as Buffer).length, sha256: sha256(bytes as Buffer), mime: "image/png", width: 256, height: 256 }]));
    let desktop!: Page, ownerAssetId = "", lostAssetId = "", otherAssetId = "", runId = "";

    await scenario("desktop_real_upload_and_selection", async () => {
      ({ page: desktop } = await newPage(1440, 1000, "owner"));
      await checkpoint?.("desktop_ready", desktop);
      active();
      await desktop.getByRole("button", { name: "创建会话", exact: true }).click();
      await desktop.getByText("会话已创建。", { exact: true }).waitFor();
      await desktop.getByRole("button", { name: new RegExp(`^选择素材 ${shortId(h.assetId)}`) }).click();
      await desktop.getByLabel("标签", { exact: true }).fill("原有素材");
      const brief = "用刚上传的参考素材制作隔离链路色彩样本。";
      await desktop.getByLabel("画面需求", { exact: true }).fill(brief);
      const before = { contents: await h.db.imageContent.count({ where: { user_id: h.owner.userId } }),
        assets: await h.db.uploadedAsset.count({ where: { user_id: h.owner.userId } }), posts: h.counters.posts, models: h.counters.modelCalls };
      const response = await upload(desktop, ownerImage, "w5f-owner.png");
      assert(response.status() === 200, "upload_http_200");
      const receipt = await response.json() as { asset: { id: string; contentPath: string }; reused: boolean };
      ownerAssetId = receipt.asset.id;
      assert(!receipt.reused && ownerAssetId !== h.assetId, "new_asset_receipt");
      await desktop.getByText("上传成功，已加入素材目录。请手动选择并设置角色、标签。", { exact: true }).waitFor();
      assert(await desktop.getByLabel("画面需求", { exact: true }).inputValue() === brief, "brief_preserved_after_upload");
      assert(await desktop.getByRole("button", { name: new RegExp(`^取消选择素材 ${shortId(h.assetId)}`) }).count() === 1, "old_selection_preserved_after_upload");
      const ownerRow = await h.db.uploadedAsset.findUniqueOrThrow({ where: { id: ownerAssetId } });
      assert(ownerRow.image_content_id !== null, "new_asset_content_id_present");
      const content = await h.db.imageContent.findUniqueOrThrow({ where: { id: ownerRow.image_content_id } });
      assert(ownerRow.user_id === h.owner.userId && content.user_id === h.owner.userId && content.sha256 === sha256(ownerImage), "real_owner_database_binding");
      assert(await h.db.imageContent.count({ where: { user_id: h.owner.userId } }) === before.contents + 1 &&
        await h.db.uploadedAsset.count({ where: { user_id: h.owner.userId } }) === before.assets + 1, "real_new_database_rows");
      const contentReply = await desktop.context().request.get(new URL(receipt.asset.contentPath, server.origin).href);
      assert(contentReply.status() === 200 && sha256(Buffer.from(await contentReply.body())) === sha256(ownerImage), "new_asset_content_original_sha");
      assert(h.counters.posts === before.posts && h.counters.modelCalls === before.models, "upload_did_not_generate");
      await desktop.getByRole("button", { name: new RegExp(`^选择素材 ${shortId(ownerAssetId)}`) }).click();
      await desktop.getByLabel("标签", { exact: true }).nth(1).fill("新上传参考图");
      assert(await desktop.getByRole("button", { name: new RegExp(`^取消选择素材 ${shortId(ownerAssetId)}`) }).count() === 1, "new_asset_manually_selected");
      assert(await desktop.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "desktop_no_horizontal_overflow");
      await desktop.evaluate(() => { scrollTo(0, 0); return new Promise<void>(resolve => requestAnimationFrame(() => resolve())); });
      await desktop.screenshot({ path: await artifacts.newFile("upload-desktop.png"), fullPage: true });
    });

    await scenario("same_bytes_reuse_and_lost_receipt_retry", async () => {
      const count = await h.db.uploadedAsset.count({ where: { user_id: h.owner.userId } });
      const repeated = await upload(desktop, ownerImage, "same-owner.png");
      assert(repeated.status() === 200, "repeat_http_200");
      const reused = await repeated.json() as { asset: { id: string }; reused: boolean };
      assert(reused.reused && reused.asset.id === ownerAssetId, "same_bytes_reused_asset_id");
      assert(await h.db.uploadedAsset.count({ where: { user_id: h.owner.userId } }) === count, "repeat_did_not_duplicate_asset");
      server.control.loseNextUploadAfter200 = true;
      const lost = await upload(desktop, lostImage, "lost-receipt.png");
      assert(lost.status() === 503, "committed_receipt_lost_503");
      await desktop.getByText("上传结果尚未确认，服务器可能已经收到。请用原图片重试，或放弃本地意图。", { exact: true }).waitFor();
      const content = await h.db.imageContent.findFirstOrThrow({ where: { user_id: h.owner.userId, sha256: sha256(lostImage) } });
      const row = await h.db.uploadedAsset.findFirstOrThrow({ where: { user_id: h.owner.userId, image_content_id: content.id } });
      lostAssetId = row.id;
      assert(server.counters.lostReceipts >= 1 && await h.db.uploadedAsset.count({ where: { user_id: h.owner.userId } }) === count + 1, "lost_receipt_committed_once");
      const retry = track(desktop.waitForResponse(reply => reply.request().method() === "POST" && reply.url() === `${server.origin}/api/agent/assets`));
      await desktop.getByRole("button", { name: "用原文件重试", exact: true }).click();
      const retryReply = await retry;
      assert(retryReply.status() === 200, "original_bytes_retry_http_200");
      const recovered = await retryReply.json() as { asset: { id: string }; reused: boolean };
      assert(recovered.reused && recovered.asset.id === lostAssetId, "original_bytes_retry_same_id");
      assert(await h.db.uploadedAsset.count({ where: { user_id: h.owner.userId } }) === count + 1, "lost_retry_no_duplicate_asset");
      assert(await desktop.getByLabel("画面需求", { exact: true }).inputValue() === "用刚上传的参考素材制作隔离链路色彩样本。", "upload_retries_preserve_brief");
    });

    await scenario("cancel_abandon_after_real_commit_drops_late_receipt", async () => {
      const gate = createUiGate(signal, 30_000);
      gates.push(gate);
      server.control.holdUploadAfter200 = { entered: gate.entered, wait: gate.wait, release: gate.release };
      try {
        await desktop.locator("#studio-upload-file").setInputFiles({ name: "late-owner.png", mimeType: "image/png", buffer: lateImage });
        await desktop.getByRole("button", { name: "上传素材", exact: true }).click();
        await gate.ready;
        await desktop.getByRole("button", { name: "取消本次等待", exact: true }).click();
        await desktop.getByText("上传结果尚未确认，服务器可能已经收到。请用原图片重试，或放弃本地意图。", { exact: true }).waitFor();
        await desktop.getByRole("button", { name: "放弃本地上传", exact: true }).click();
        await desktop.getByText("选择一张图片后再上传。", { exact: true }).waitFor();
      } finally {
        gate.release();
        server.control.holdUploadAfter200 = null;
        await server.waitForIdle();
      }
      const lateContent = await h.db.imageContent.findFirstOrThrow({ where: { user_id: h.owner.userId, sha256: sha256(lateImage) } });
      const lateAsset = await h.db.uploadedAsset.findFirstOrThrow({ where: { user_id: h.owner.userId, image_content_id: lateContent.id } });
      assert(await desktop.getByRole("button", { name: new RegExp(`^选择素材 ${shortId(lateAsset.id)}`) }).count() === 0, "late_receipt_not_inserted_into_current_directory");
      assert(await desktop.getByLabel("画面需求", { exact: true }).inputValue() === "用刚上传的参考素材制作隔离链路色彩样本。", "late_result_did_not_change_brief");
      assert(await desktop.getByRole("button", { name: new RegExp(`^取消选择素材 ${shortId(ownerAssetId)}`) }).count() === 1, "late_result_kept_selection");
    });

    await scenario("other_account_and_mobile_owner", async () => {
      const { page: other } = await newPage(1440, 900, "other");
      await other.getByText("当前没有可用素材。可以先在上方上传一张图片。", { exact: true }).waitFor();
      assert(await other.evaluate(async id => (await fetch(`/api/agent/assets/${id}/content`)).status, ownerAssetId) === 404, "other_cannot_read_owner_asset");
      const otherReply = await upload(other, ownerImage, "other-same-bytes.png");
      assert(otherReply.status() === 200, "other_upload_http_200");
      const otherReceipt = await otherReply.json() as { asset: { id: string }; reused: boolean };
      assert(!otherReceipt.reused && otherReceipt.asset.id !== ownerAssetId, "same_bytes_other_owner_independent");
      otherAssetId = otherReceipt.asset.id;
      const otherRow = await h.db.uploadedAsset.findUniqueOrThrow({ where: { id: otherReceipt.asset.id } });
      assert(otherRow.user_id === h.other.userId, "other_database_owner");
      const { page: mobile } = await newPage(390, 844, "owner");
      await mobile.getByRole("button", { name: new RegExp(`^选择素材 ${shortId(ownerAssetId)}`) }).waitFor();
      await mobile.getByRole("button", { name: new RegExp(`^选择素材 ${shortId(ownerAssetId)}`) }).click();
      assert(await mobile.getByRole("button", { name: new RegExp(`^取消选择素材 ${shortId(ownerAssetId)}`) }).count() === 1, "mobile_owner_manual_select");
      assert(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "mobile_no_horizontal_overflow");
      await mobile.evaluate(() => { scrollTo(0, 0); return new Promise<void>(resolve => requestAnimationFrame(() => resolve())); });
      await mobile.screenshot({ path: await artifacts.newFile("upload-mobile.png"), fullPage: true });
    });

    await scenario("new_asset_run_approval_fake_execution_and_native_download", async () => {
      await desktop.getByRole("combobox", { name: "输出图片数量", exact: true }).selectOption("1");
      const created = track(desktop.waitForResponse(reply => reply.request().method() === "POST" && /\/api\/agent\/threads\/[^/]+\/runs$/.test(reply.url())));
      await desktop.getByRole("button", { name: "创建图片任务", exact: true }).click();
      const createReply = await created;
      assert(createReply.status() === 202, "new_asset_run_http_202");
      runId = ((await createReply.json()) as { runId: string }).runId;
      assert(!!runId, "new_asset_run_id");
      const originalRequest = createReply.request();
      const originalKey = originalRequest.headers()["idempotency-key"];
      const originalBody = originalRequest.postData() ?? "";
      assert(!!originalKey && !!originalBody, "original_run_request_captured");
      const replay = await desktop.context().request.post(originalRequest.url(), {
        headers: { "Idempotency-Key": originalKey, "Content-Type": "application/json", Origin: server.origin }, data: originalBody,
      });
      assert(replay.status() === 202 && ((await replay.json()) as { runId: string }).runId === runId, "original_run_request_reused");
      const runView = await h.db.agentRun.findUniqueOrThrow({ where: { id: runId } });
      assert(runView.user_id === h.owner.userId, "new_asset_run_owner");
      assert(JSON.stringify(runView.plan).includes(ownerAssetId), "run_plan_contains_new_asset");
      assert(await h.db.agentRun.count({ where: { thread_id: runView.thread_id } }) === 1, "run_replay_no_duplicate");
      assert(await h.db.agentImageJob.count({ where: { run_id: runId } }) === 0, "no_job_before_approval");
      const approved = track(desktop.waitForResponse(reply => reply.request().method() === "POST" && reply.url().endsWith(`/api/agent/runs/${runId}/approve`)));
      await desktop.getByRole("button", { name: "同意本次范围并开始", exact: true }).click();
      assert((await approved).status() === 200, "explicit_approval_http_200");
      assert(await h.db.agentImageJob.count({ where: { run_id: runId } }) === 0, "approval_did_not_wake");
      const readsBeforeWake = h.counters.storeReads;
      h.control.generate = async input => {
        assert(input.referenceImages?.some(ref => ref.mime === "image/png" && sha256(ref.bytes) === sha256(ownerImage)), "provider_received_original_uploaded_reference_bytes");
        await input.beforeSend!();
        return { ok: true, bytes: h.output, mime: "image/png", attempt: { status: "response_received", http_status: 200 } };
      };
      try {
        assert((await h.app.wakeOwnedRun(h.owner, runId, { signal })).status === "completed", "trusted_wake_completed");
      } finally { h.control.generate = undefined; }
      assert(h.counters.storeReads > readsBeforeWake, "compiler_read_asset_store");
      await verifyCompleted(h, runId, 1);
      await desktop.getByRole("button", { name: "手动刷新", exact: true }).last().click();
      await desktop.getByText("任务已完成，可查看正式作品。", { exact: true }).waitFor();
      const link = desktop.getByRole("link", { name: "下载作品", exact: true }).first();
      await link.waitFor();
      const href = await link.getAttribute("href");
      assert(/^\/api\/agent\/artifacts\/[A-Za-z0-9_-]{1,128}\/content\?download=1$/.test(href ?? ""), "native_download_fixed_path");
      const download = track(desktop.waitForEvent("download")); await link.click();
      const downloaded = await download;
      assert(downloaded.url() === new URL(href!, server.origin).href && await downloaded.failure() === null, "native_download_success");
      const target = await artifacts.newFile("upload-workflow-download.png");
      await downloaded.saveAs(target);
      assert(sha256(await readFile(target)) === sha256(h.output), "native_download_original_sha");
      const before = { posts: h.counters.posts, models: h.counters.modelCalls, jobs: await h.db.agentImageJob.count({ where: { run_id: runId } }) };
      await h.app.wakeOwnedRun(h.owner, runId, { signal });
      assert(h.counters.posts === before.posts && h.counters.modelCalls === before.models && await h.db.agentImageJob.count({ where: { run_id: runId } }) === before.jobs, "repeated_wake_no_extra_work");
      evidence.browserRunId = runId;
    });

    await scenario("epoch_and_anonymous_boundary", async () => {
      await desktop.context().clearCookies();
      await desktop.context().addCookies([{ name: UI_COOKIE_NAME, value: "other", url: server.origin, httpOnly: true, sameSite: "Strict" }]);
      await desktop.locator("#offline-session").click();
      await desktop.getByRole("button", { name: new RegExp(`^选择素材 ${shortId(otherAssetId)}`) }).waitFor();
      assert(await desktop.getByRole("button", { name: new RegExp(`^选择素材 ${shortId(ownerAssetId)}`) }).count() === 0, "epoch_hides_old_owner_asset");
      assert(await desktop.getByRole("link", { name: "下载作品", exact: true }).count() === 0, "epoch_cleared_old_results");
      const { page: anonymous } = await newPage(1440, 900, null);
      await anonymous.getByText("登录已失效，请重新登录后继续。", { exact: true }).waitFor();
      await anonymous.getByText("演示宿主已收到会话失效通知", { exact: true }).waitFor();
      assert(await anonymous.evaluate(async () => (await fetch("/api/agent/assets", { headers: { "x-offline-account": "owner" } })).status) === 401, "anonymous_forged_header_rejected");
      await anonymous.screenshot({ path: await artifacts.newFile("upload-anonymous.png"), fullPage: true });
    });
    assert(browserEvidence.pageErrors === 0, "no_page_errors");
    assert(browserEvidence.unexpectedConsoleErrors === 0, "no_unexpected_console_errors");
    assert(browserEvidence.externalRequests === 0, "no_external_requests");
    assert(h.counters.providerCalls === 1 && h.counters.posts === 1 && h.counters.modelCalls === 2 && h.counters.finalTurns === 1,
      "exact_fake_execution_counts");
    evidence.browserStage = "verified";
  } catch (error) {
    failed = true;
    throw error;
  } finally {
    signal.removeEventListener("abort", stop);
    const stopping = failed ? Promise.resolve().then(() => server.close()) : Promise.resolve();
    void stopping.catch(() => undefined);
    for (const gate of gates) gate.release();
    server.control.holdUploadAfter200 = null;
    const closed = await Promise.allSettled(contexts.map(closeContext));
    browserEvidence.contextsClosed = closed.every(result => result.status === "fulfilled") && closedContexts.size === contexts.length;
    if (browser) {
      try { await closeBrowser(); browserEvidence.browserClosed = !browser.isConnected(); }
      catch { browserEvidence.browserClosed = false; }
    }
    // 检查点若在上传故障门已进入后抛错，先停止宿主释放门，再等待真实请求清理。
    const stopped = await Promise.allSettled([stopping]);
    while (pending.size) await Promise.allSettled([...pending]);
    await server.waitForIdle();
    if (!browserEvidence.contextsClosed || !browserEvidence.browserClosed || stopped.some(result => result.status === "rejected"))
      throw new Error("upload_ui_browser_cleanup_failed");
  }
}
