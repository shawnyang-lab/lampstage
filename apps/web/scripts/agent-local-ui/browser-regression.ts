import { readFile } from "node:fs/promises";
import type { BrowserContext, Page } from "playwright";
import { sha256, type OfflineHost } from "../agent-local-demo/offline-host";
import { json, verifyCompleted } from "../agent-local-demo/workflow";
import type { UiArtifacts } from "./artifacts";
import { createUiGate } from "./control";
import type { startOfflineUiServer } from "./ui-server";

export type UiServer = Awaited<ReturnType<typeof startOfflineUiServer>>;
export interface BrowserRunEvidence {
  checks: string[]; scenarios: Record<string, "passed" | "failed" | "running">;
  stage: string; desktopDownloadVerified: boolean; mobileDownloadVerified: boolean;
  lateProviderFinished: boolean; lateArtifactRecorded: boolean;
}
export interface BrowserDriver {
  host: OfflineHost; server: UiServer; artifacts: UiArtifacts; signal: AbortSignal;
  evidence: BrowserRunEvidence;
  newPage(width: number, height: number, identity: "owner" | "other" | null): Promise<{ page: Page; context: BrowserContext; setIdentity(identity: "owner" | "other" | null): Promise<void> }>;
  track<T>(work: () => Promise<T>): Promise<T>;
  gate(): ReturnType<typeof createUiGate>;
  checkpoint?(phase: "provider_waiting"): Promise<void>;
}
const shortId = (id: string) => id.length > 14 ? `${id.slice(0, 8)}…${id.slice(-4)}` : id;

/** 只用真实组件和原生同源 fetch；已知 run 的 wake 由此进程明确调用。 */
export async function runBrowserRegression(driver: BrowserDriver) {
  const { host: h, server, artifacts, evidence: e, signal } = driver;
  const check = (name: string, value: unknown) => {
    if (!value) throw new Error("offline_ui_assertion_failed"); e.checks.push(name);
  };
  const active = () => { if (signal.aborted) throw new Error("offline_ui_aborted"); };
  async function scenario(name: string, run: () => Promise<void>) {
    active(); e.stage = name; e.scenarios[name] = "running";
    try { await run(); active(); e.scenarios[name] = "passed"; }
    catch { e.scenarios[name] = "failed"; throw new Error("offline_ui_scenario_failed"); }
  }
  async function open(page: Page) {
    await page.goto(server.origin, { waitUntil: "networkidle" });
    await page.getByRole("heading", { name: "从素材到作品", exact: true }).waitFor();
    await page.getByText("隔离离线演示，模型/图片服务为模拟", { exact: true }).waitFor();
  }
  async function overflow(page: Page) { check("viewport_no_horizontal_overflow", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); }
  async function directory(page: Page) {
    const button = page.getByRole("button", { name: "打开目录", exact: true });
    if (await button.isVisible()) await button.click();
  }
  async function fill(page: Page, count: number) {
    const prefix = count === 2 ? "desktop" : "unknown";
    e.stage = `${prefix}_create_thread`;
    await directory(page); await page.getByRole("button", { name: "创建会话", exact: true }).click();
    await page.getByText("会话已创建。", { exact: true }).waitFor();
    e.stage = `${prefix}_fill_reference`;
    const close = page.getByRole("button", { name: "收起目录", exact: true }); if (await close.isVisible()) await close.click();
    await page.getByRole("button", { name: /^选择素材 / }).first().click();
    await page.getByLabel("标签", { exact: true }).fill("离线色彩样本");
    await page.getByLabel("画面需求", { exact: true }).fill("为离线链路验证创建简单色彩样本。");
    await page.getByRole("combobox", { name: "输出图片数量", exact: true }).selectOption(String(count));
    e.stage = `${prefix}_submit_run`;
  }
  async function created(page: Page) {
    await page.getByRole("button", { name: "创建图片任务", exact: true }).click();
    await page.getByRole("button", { name: "同意本次范围并开始", exact: true }).waitFor();
    const attempt = server.evidence.createAttempts.at(-1);
    check("real_create_http_202", attempt?.status === 202 && attempt.realStatus === 202 && !!attempt.runId);
    return attempt!.runId!;
  }
  async function approve(page: Page, runId: string) {
    const approved = page.waitForResponse(response => response.request().method() === "POST" && response.url().endsWith(`/api/agent/runs/${runId}/approve`) && response.status() === 200);
    await page.getByRole("button", { name: "同意本次范围并开始", exact: true }).click(); await approved;
    check("real_http_approval_before_wake", server.evidence.approvedRuns.has(runId));
    await page.getByText("本次范围授权已记录，正在刷新任务状态。", { exact: true }).waitFor();
  }
  async function completed(page: Page, count: number) {
    await page.getByRole("button", { name: "手动刷新", exact: true }).last().click();
    await page.getByText("任务已完成，可查看正式作品。", { exact: true }).waitFor();
    await page.getByRole("link", { name: "下载作品", exact: true }).nth(count - 1).waitFor();
    check("formal_artifact_count", await page.getByRole("link", { name: "下载作品", exact: true }).count() === count);
    // lazy 图片滚入视区后检查实际解码，而非仅检查 src 或标签数量。
    for (const image of await page.locator("article img").all()) {
      await image.scrollIntoViewIfNeeded();
      await image.evaluate(async node => { const image = node as HTMLImageElement; if (!image.complete) await image.decode(); });
      check("formal_image_decoded", await image.evaluate(node => (node as HTMLImageElement).naturalWidth === 8 && (node as HTMLImageElement).naturalHeight === 8));
    }
    await overflow(page);
  }
  async function download(page: Page, name: string, knownRunId: string) {
    e.stage = name.startsWith("desktop") ? "desktop_download" : "mobile_download";
    const requests = server.evidence.requests;
    // 原生下载绕过页面 route；点击前核对真实已验证作品 DTO 的准确路径与 origin。
    const link = page.getByRole("link", { name: "下载作品", exact: true }).first(), href = await link.getAttribute("href");
    const match = /^\/api\/agent\/artifacts\/([A-Za-z0-9_-]{1,128})\/content\?download=1$/.exec(href ?? "");
    check("native_download_href_is_exact_artifact_path", match && new URL(href!, server.origin).origin === server.origin);
    const published = json<{ items: Array<{ id: string; downloadPath: string }> }>(await h.http.request(`/api/agent/runs/${knownRunId}/artifacts`)).items;
    check("native_download_matches_published_dto", published.some(item => item.id === match![1] && item.downloadPath === href));
    const output = await h.db.outputImage.findFirstOrThrow({ where: { id: match![1], job: { user_id: h.owner.userId } } });
    check("native_download_href_matches_verified_output", href === `/api/agent/artifacts/${output.id}/content?download=1`);
    const pending = page.waitForEvent("download"); await link.click();
    const artifact = await pending;
    const sameTarget = artifact.url() === new URL(href!, server.origin).href;
    if (!sameTarget) await artifact.cancel(); check("native_download_url_matches_verified_target", sameTarget);
    check("native_download_reached_ui_server", server.evidence.requests > requests);
    const response = server.evidence.downloads.at(-1);
    if (response) e.stage = `native_download_http_${response.status}`;
    check("native_download_backend_200", response?.status === 200);
    check("native_download_offline_identity_present", response?.accountPresent);
    check("native_download_attachment_header", response?.attachment);
    const failure = await artifact.failure();
    if (failure !== null) { e.stage = failure === "canceled" ? "native_download_canceled" : "native_download_failed"; throw new Error("offline_ui_download_failed"); }
    const target = await artifacts.newFile(name); await artifact.saveAs(target);
    check("download_original_sha256", sha256(await readFile(target)) === sha256(h.output));
    check("download_completed", await artifact.failure() === null);
  }
  async function snapshot() {
    return { runs: await h.db.agentRun.count(), jobs: await h.db.agentImageJob.count(), debits: await h.db.creditTransaction.count({ where: { type: "consume" } }),
      outputs: await h.db.outputImage.count(), receipts: await h.db.agentImageArtifact.count(), posts: h.counters.posts, models: h.counters.modelCalls };
  }

  let desktop!: Page, setDesktopIdentity!: (identity: "owner" | "other" | null) => Promise<void>, runId = "", threadId = "";
  await scenario("desktop_create_approve_execute_download", async () => {
    ({ page: desktop, setIdentity: setDesktopIdentity } = await driver.newPage(1440, 1000, "owner")); await open(desktop); await fill(desktop, 2);
    const before = { posts: h.counters.posts, models: h.counters.modelCalls };
    runId = await created(desktop);
    const run = await h.db.agentRun.findUniqueOrThrow({ where: { id: runId } }); threadId = run.thread_id;
    check("no_generation_before_approval", h.counters.posts === before.posts && h.counters.modelCalls === before.models && await h.db.agentImageJob.count() === 0);
    check("quote_from_real_plan", await desktop.getByText("上限 4", { exact: true }).count() === 1);
    await approve(desktop, runId);
    check("approval_and_get_do_not_wake", h.counters.posts === before.posts && h.counters.modelCalls === before.models);
    const hold = driver.gate();
    h.control.generate = async input => {
      await input.beforeSend!();
      if (h.counters.posts === before.posts + 1) { hold.entered(); await hold.wait;
        await h.db.$queryRaw`SELECT 1`; e.lateProviderFinished = true; }
      return { ok: true, bytes: h.output, mime: "image/png", attempt: { status: "response_received", http_status: 200 } };
    };
    const waking = driver.track(() => h.app.wakeOwnedRun(h.owner, runId, { signal }));
    void waking.catch(() => undefined);
    await hold.ready; await driver.checkpoint?.("provider_waiting"); active();
    await desktop.getByRole("button", { name: "手动刷新", exact: true }).last().click();
    // 冻结 Tool 在正式产物回填前保留“结果待核对”，按真实事件展示进度。
    await desktop.getByText("步骤 1 · 结果待核对", { exact: true }).waitFor();
    check("real_in_progress_visible", await h.db.agentImageJob.count() === 1 && h.counters.posts === 1);
    // 等真实有限页结束后再手动重连，组件自动保留原连续 cursor。
    await desktop.getByText(/已接收 \d+ 条增量事件/).waitFor();
    const readPosts = h.counters.posts;
    const reconnected = desktop.waitForResponse(response => response.url().includes(`/api/agent/runs/${runId}/events?after=`) && Number(new URL(response.url()).searchParams.get("after")) > 0);
    await desktop.getByRole("button", { name: "手动刷新", exact: true }).last().click(); await reconnected;
    const rows = server.evidence.sseRequests.filter(row => row.runId === runId && row.account === "owner");
    const seq = (await h.db.agentEvent.findMany({ where: { run_id: runId } })).map(row => row.event_seq);
    check("sse_browser_continuous_cursor", rows.length >= 2 && rows.some(row => row.after > 0) && rows.every((row, i) => (row.after === 0 || seq.includes(row.after)) && row.after >= (i ? rows[i - 1].after : 0)));
    check("sse_get_zero_execution", h.counters.posts === readPosts && h.counters.modelCalls === before.models + 1);
    hold.release(); check("explicit_wake_completed", (await waking).status === "completed"); h.control.generate = undefined;
    await completed(desktop, 2); await verifyCompleted(h, runId, 2);
    check("real_database_binding_and_ledger", h.counters.posts === 2 && h.counters.modelCalls === 2 && h.counters.finalTurns === 1);
    await download(desktop, "desktop-download.png", runId); e.desktopDownloadVerified = true;
    await desktop.screenshot({ path: await artifacts.newFile("desktop.png"), fullPage: true });
  });

  await scenario("mobile_persistent_restore_read_only", async () => {
    const before = await snapshot(), { page } = await driver.newPage(390, 844, "owner"); await open(page);
    await directory(page); await page.getByRole("button", { name: new RegExp(`会话 ${shortId(threadId)}`) }).click();
    await directory(page); await page.getByRole("button", { name: new RegExp(`任务 ${shortId(runId)}`) }).click();
    await completed(page, 2); await download(page, "mobile-download.png", runId); e.mobileDownloadVerified = true;
    await page.reload({ waitUntil: "networkidle" });
    await directory(page); await page.getByRole("button", { name: new RegExp(`会话 ${shortId(threadId)}`) }).click();
    await directory(page); await page.getByRole("button", { name: new RegExp(`任务 ${shortId(runId)}`) }).click();
    await completed(page, 2); check("refresh_remount_no_new_work", JSON.stringify(await snapshot()) === JSON.stringify(before));
    await page.screenshot({ path: await artifacts.newFile("mobile.png"), fullPage: true });
  });

  await scenario("unknown_committed_create_same_request_retry", async () => {
    const before = await snapshot(), { page } = await driver.newPage(1440, 1000, "owner"); await open(page); await fill(page, 1);
    const offset = server.evidence.createAttempts.length; server.control.loseNextCreate = true;
    await page.getByRole("button", { name: "创建图片任务", exact: true }).click();
    await page.getByText("请求结果尚未确认", { exact: true }).waitFor();
    const lost = server.evidence.createAttempts[offset];
    check("lost_response_after_real_commit", lost.realStatus === 202 && lost.status === 503 && await h.db.agentRun.count() === before.runs + 1);
    await page.getByLabel("画面需求", { exact: true }).fill("后续编辑不会改变待确认请求。");
    check("unknown_write_is_locked", await page.getByRole("button", { name: "创建图片任务", exact: true }).isDisabled());
    await page.screenshot({ path: await artifacts.newFile("unknown.png"), fullPage: true });
    await page.getByRole("button", { name: "重试本次请求", exact: true }).click();
    await page.getByRole("button", { name: "同意本次范围并开始", exact: true }).waitFor();
    const replay = server.evidence.createAttempts[offset + 1];
    check("retry_original_key_and_normalized_snapshot", !!lost.key && lost.key === replay.key && lost.snapshot === replay.snapshot && lost.runId === replay.runId && replay.status === 202);
    check("retry_did_not_duplicate_run", await h.db.agentRun.count() === before.runs + 1 && server.evidence.createAttempts.length === offset + 2);
    await approve(page, replay.runId!); check("retry_explicit_wake_completed", (await driver.track(() => h.app.wakeOwnedRun(h.owner, replay.runId!, { signal }))).status === "completed");
    await completed(page, 1); await verifyCompleted(h, replay.runId!, 1);
    const after = await snapshot(); check("retry_no_duplicate_job_debit_provider", after.jobs === before.jobs + 1 && after.debits === before.debits + 1 && after.posts === before.posts + 1 && after.models === before.models + 2);
  });

  await scenario("other_account_and_unauthenticated_boundaries", async () => {
    const before = { ...h.counters }, { page } = await driver.newPage(1440, 1000, "other"); await open(page);
    await page.getByText("当前没有可用的 Agent 素材。请稍后刷新素材列表。", { exact: true }).waitFor();
    await page.getByText("还没有会话。创建一个会话后即可安排图片任务。", { exact: true }).waitFor();
    const output = await h.db.outputImage.findFirstOrThrow({ where: { job: { user_id: h.owner.userId } } });
    const paths = [`/api/agent/runs/${runId}`, `/api/agent/runs/${runId}/events?after=0`, `/api/agent/assets/${h.assetId}/content`,
      `/api/agent/artifacts/${output.id}/content`, `/api/agent/artifacts/${output.id}/content?download=1`];
    const statuses = await page.evaluate(async paths => Promise.all(paths.map(async path => { const response = await fetch(path); await response.arrayBuffer(); return response.status; })), paths);
    check("other_owner_paths_all_404", statuses.every(status => status === 404));
    check("other_zero_object_reads_and_execution", h.counters.storeReads === before.storeReads && h.counters.posts === before.posts && h.counters.modelCalls === before.modelCalls);
    const anonymous = await driver.newPage(1440, 1000, null); await open(anonymous.page);
    await anonymous.page.getByText("登录已失效，请重新登录后继续。", { exact: true }).waitFor();
    await anonymous.page.getByText("演示宿主已收到会话失效通知", { exact: true }).waitFor();
    check("anonymous_native_api_401", await anonymous.page.evaluate(async () => (await fetch("/api/agent/assets")).status) === 401);
    check("anonymous_forged_header_cannot_authenticate", await anonymous.page.evaluate(async () => (await fetch("/api/agent/assets", { headers: { "x-offline-account": "owner" } })).status) === 401);
    check("anonymous_old_results_absent", await anonymous.page.locator("article").count() === 0);
    await anonymous.page.screenshot({ path: await artifacts.newFile("unauthenticated.png"), fullPage: true });
  });

  await scenario("real_identity_epoch_and_late_response_clear_old_ui", async () => {
    const before = await snapshot(), hold = driver.gate();
    server.control.holdRun = { runId, entered: hold.entered, wait: hold.wait };
    await desktop.getByRole("button", { name: "手动刷新", exact: true }).last().click(); await hold.ready;
    // 必须先切换驱动身份，再改变原组件的非秘密 epoch。
    await setDesktopIdentity("other");
    await desktop.locator("#offline-session").click();
    await desktop.getByText("当前没有可用的 Agent 素材。请稍后刷新素材列表。", { exact: true }).waitFor();
    check("epoch_clears_old_results_and_form", await desktop.locator("article").count() === 0 && await desktop.getByLabel("画面需求", { exact: true }).inputValue() === "");
    hold.release(); await server.waitForIdle();
    await desktop.getByText("还没有会话。创建一个会话后即可安排图片任务。", { exact: true }).waitFor();
    check("late_old_response_cannot_restore_results", await desktop.locator("article").count() === 0 && await desktop.getByRole("link", { name: "下载作品", exact: true }).count() === 0);
    check("epoch_and_read_no_new_work", JSON.stringify(await snapshot()) === JSON.stringify(before));
    await desktop.screenshot({ path: await artifacts.newFile("session-boundary.png"), fullPage: true });
  });
  e.stage = "verified";
}
