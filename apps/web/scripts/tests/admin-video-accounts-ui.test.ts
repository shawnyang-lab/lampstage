import assert from "node:assert/strict";
import test from "node:test";
import path from "node:path";
import type { Browser } from "playwright";
import { loadUiTools } from "../agent-local-ui/build";

const origin = "http://admin-ui.test";
const account = { id: "test-account", label: "测试账号", provider_label: "上游视频账号", credential_ref: null,
  credential_configured: false, enabled: false, health: "unknown", health_label: "待核清", cooldown_until: null,
  max_concurrency: 5, active_permits: 0, unknown_permits: 2, free: 0, usable: false, skip_reason: "unknown",
  skip_reason_label: "待核清", weight: 100, capabilities: ["single_call"], capability_labels: ["单次生成"],
  last_error_code: null, last_error_at: null };
const permits = [0, 1].map(index => ({ attempt_id: `job-${index}:0:0`, job_id: `job-${index}`, segment_index: 0,
  created_at: "2026-10-25T00:00:00Z", unknown_at: "2026-10-25T00:00:00Z" }));
type Reply = number | "network";

async function openPage(browser: Browser, js: string, replies: Reply[], pending?: Promise<void>) {
  const context = await browser.newContext();
  const page = await context.newPage();
  const requests = { patches: [] as Record<string, unknown>[], lists: 0, permits: 0, unexpected: [] as string[] };
  await page.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin !== origin) { requests.unexpected.push(url.origin); return route.abort(); }
    if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: '<!doctype html><html lang="zh-CN"><body><div id="root"></div><script src="/bundle.js"></script></body></html>' });
    if (url.pathname === "/bundle.js") return route.fulfill({ contentType: "application/javascript", body: js });
    if (url.pathname === "/api/admin/video-accounts/permits") {
      requests.permits++;
      return route.fulfill({ json: { permits } });
    }
    if (url.pathname === "/api/admin/video-accounts" && request.method() === "GET") {
      requests.lists++;
      return route.fulfill({ json: { accounts: [account], summary: { usable_count: 0, total_free: 0 } } });
    }
    if (url.pathname === "/api/admin/video-accounts" && request.method() === "PATCH") {
      requests.patches.push(request.postDataJSON());
      if (pending) await pending;
      const reply = replies.shift();
      if (reply === "network") return route.abort("failed");
      return route.fulfill({ status: reply ?? 500, json: reply === 200 ? { ok: true } : { error: "resolve_rejected" } });
    }
    requests.unexpected.push(url.pathname);
    return route.abort();
  });
  await page.goto(origin);
  await page.getByRole("button", { name: "核清名额", exact: true }).click();
  await page.getByRole("dialog").waitFor();
  return { page, context, requests };
}

test("账号池核清对话框按实际请求结果关闭，失败可见且允许重试", { timeout: 90000 }, async t => {
  const { esbuild, chromium } = loadUiTools();
  const built = await esbuild.build({ absWorkingDir: process.cwd(), stdin: { contents:
    'import React from "react"; import {createRoot} from "react-dom/client"; import Page from "./app/admin/video-accounts/page"; createRoot(document.getElementById("root")).render(<Page/>);',
    resolveDir: process.cwd(), loader: "tsx" }, bundle: true, write: false, platform: "browser", format: "iife", jsx: "automatic",
    tsconfig: path.resolve("tsconfig.json"), define: { "process.env.NODE_ENV": '"test"' } });
  const js = built.outputFiles[0].text;
  const browser = await chromium.launch({ headless: true });
  try {
    for (const reply of [400, 403, 500, "network"] as const) await t.test(`失败 ${reply} 保留名额列表和对话框`, async () => {
      const f = await openPage(browser, js, [reply]);
      try {
        f.page.once("dialog", d => d.accept("  人工核对依据  "));
        await f.page.getByRole("button", { name: "确认未提交", exact: true }).first().click();
        await f.page.getByRole("alert").waitFor();
        assert.equal(await f.page.getByRole("dialog").count(), 1, "失败不能关闭对话框");
        assert.match(await f.page.getByRole("dialog").getByRole("alert").innerText(), reply === "network" ? /网络错误/ : /resolve_rejected/);
        assert.equal(await f.page.getByRole("button", { name: "确认未提交", exact: true }).count(), 2);
        assert.equal(await f.page.getByRole("button", { name: "确认未提交", exact: true }).first().isEnabled(), true);
        assert.deepEqual(f.requests.patches, [{ account_id: account.id, action: "resolve_permit", attempt_id: "job-0:0:0", outcome: "released", note: "人工核对依据" }]);
        assert.equal(f.requests.permits, 1, "失败不刷新覆盖当前列表");
        assert.equal(f.requests.lists, 1);
        assert.deepEqual(f.requests.unexpected, []);
      } finally { await f.context.close(); }
    });
    await t.test("取消及空白核对依据均不发请求", async () => {
      const f = await openPage(browser, js, []);
      try {
        f.page.once("dialog", d => d.dismiss());
        await f.page.getByRole("button", { name: "确认已扣费", exact: true }).first().click();
        f.page.once("dialog", d => d.accept("   "));
        await f.page.getByRole("button", { name: "确认已扣费", exact: true }).first().click();
        await f.page.getByRole("alert").waitFor();
        assert.equal(await f.page.getByRole("dialog").count(), 1);
        assert.match(await f.page.getByRole("dialog").getByRole("alert").innerText(), /必须填写核对依据/);
        assert.equal(f.requests.patches.length, 0);
      } finally { await f.context.close(); }
    });
    for (const [label, outcome] of [["确认已扣费", "charged"], ["确认未提交", "released"]]) await t.test(`${outcome} 成功刷新并关闭`, async () => {
      const f = await openPage(browser, js, [200]);
      try {
        f.page.once("dialog", d => d.accept("核对完成"));
        await f.page.getByRole("button", { name: label, exact: true }).first().click();
        await f.page.getByRole("dialog").waitFor({ state: "hidden" });
        assert.equal(f.requests.patches.length, 1);
        assert.equal(f.requests.patches[0].outcome, outcome);
        assert.equal(f.requests.lists, 2);
        assert.equal(f.requests.permits, 2);
        assert.equal(await f.page.getByRole("alert").count(), 0);
      } finally { await f.context.close(); }
    });
    await t.test("失败后可在同一对话框重新提交", async () => {
      const f = await openPage(browser, js, [500, 200]);
      try {
        f.page.once("dialog", d => d.accept("首次核对"));
        await f.page.getByRole("button", { name: "确认未提交", exact: true }).first().click();
        await f.page.getByRole("alert").waitFor();
        f.page.once("dialog", d => d.accept("再次核对"));
        await f.page.getByRole("button", { name: "确认未提交", exact: true }).first().click();
        await f.page.getByRole("dialog").waitFor({ state: "hidden" });
        assert.equal(f.requests.patches.length, 2);
        assert.equal(f.requests.permits, 2);
        assert.equal(f.requests.patches[1].note, "再次核对");
      } finally { await f.context.close(); }
    });
    await t.test("提交中禁止其他核清操作和关闭，失败后恢复按钮", async () => {
      let release!: () => void;
      const pending = new Promise<void>(resolve => { release = resolve; });
      const f = await openPage(browser, js, [500], pending);
      try {
        f.page.once("dialog", d => d.accept("核对中"));
        await f.page.getByRole("button", { name: "确认未提交", exact: true }).first().click();
        await f.page.waitForFunction(() => [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].every(b => b.disabled));
        assert.equal(await f.page.getByRole("dialog").getByRole("button").count(), 5);
        await f.page.getByRole("button", { name: "关闭", exact: true }).evaluate((button: HTMLButtonElement) => button.click());
        assert.equal(await f.page.getByRole("dialog").count(), 1);
        release();
        await f.page.getByRole("alert").waitFor();
        assert.equal(await f.page.getByRole("button", { name: "关闭", exact: true }).isEnabled(), true);
        assert.equal(f.requests.patches.length, 1);
      } finally { release(); await f.context.close(); }
    });
  } finally { await browser.close(); }
});
