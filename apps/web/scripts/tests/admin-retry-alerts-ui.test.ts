import assert from "node:assert/strict";
import test from "node:test";
import path from "node:path";
import { loadUiTools } from "../agent-local-ui/build";

test("紧急告警独立于任务筛选并展示白名单诊断", { timeout: 30000 }, async () => {
  const { esbuild, chromium } = loadUiTools();
  const built = await esbuild.build({ absWorkingDir: process.cwd(), stdin: { contents:
    'import React from "react"; import {createRoot} from "react-dom/client"; import Page from "./app/admin/video-operations/page"; createRoot(document.getElementById("root")).render(<Page/>);',
    resolveDir: process.cwd(), loader: "tsx" }, bundle: true, write: false, platform: "browser", format: "iife", jsx: "automatic",
    tsconfig: path.resolve("tsconfig.json"), define: { "process.env.NODE_ENV": '"test"' } });
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
  try {
    const page = await context.newPage();
    const queries: URLSearchParams[] = [];
    await page.route("**/*", async route => {
      const url = new URL(route.request().url());
      if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: '<!doctype html><html lang="zh-CN"><body><div id="root"></div><script src="/bundle.js"></script></body></html>' });
      if (url.pathname === "/bundle.js") return route.fulfill({ contentType: "application/javascript", body: built.outputFiles[0].text });
      if (url.pathname === "/api/admin/video-operations") {
        queries.push(url.searchParams);
        return route.fulfill({ json: { observed_at: "2026-11-02T09:00:00Z", jobs: [{ id: "vc_job", status: "failed", phase: "reconcile", created_at: "2026-11-02T08:00:00Z", updated_at: "2026-11-02T09:00:00Z", request_id: "req_job", provider_task_id: "123456", account_id: "account_job", attempt_id: "vc_job:0:0", submitted_at: "2026-11-02T08:01:00Z", provider_task_status: "recorded", attempts: [{ source: "direct", current: true, state: "failed", attempt_id: "vc_job:0:0", account_id: "account_job", provider_task_id: "123456", submitted_at: "2026-11-02T08:01:00Z", provider_observation: "failed_observed", observed_at: "2026-11-02T09:00:00Z", failure_reason: "model_capacity" }], diagnosis: { code: "provider_failed", label: "供应商明确失败", provider_failed_observed: true, provider_completed_observed: false } }], queue: { active_count: 0, queued_count: 0, oldest_age_seconds: 0 },
          pagination: { page: 0, has_more: false }, worker_summary: { fresh_count: 0, ready_count: 0 }, workers: [], accounts: [],
          urgent_alerts: [{ id: "retry_exhausted:vc_123", job_id: "vc_123", attempt_id: "vc_123:0:7", task_id: "123456",
            code: "model_at_capacity", attempts: 8, reason: "execution_timeout", severity: "urgent", observed_at: "2026-11-02T09:00:00Z" }] } });
      }
      return route.abort();
    });
    await page.goto("http://admin-ui.test/");
    await page.getByRole("region", { name: "紧急告警" }).waitFor();
    assert.match(await page.getByRole("region", { name: "紧急告警" }).innerText(), /8 次尝试.*model_at_capacity.*执行超时/);
    await page.getByLabel("任务范围").selectOption("history");
    await page.waitForFunction(() => document.querySelector('select[aria-label="任务范围"]')?.value === "history");
     assert.equal(await page.getByRole("region", { name: "紧急告警" }).count(), 1);
     assert.equal(await page.getByRole("region", { name: "第三方尝试" }).count(), 1);
     assert.match(await page.getByRole("region", { name: "第三方尝试" }).innerText(), /模型容量不足/);
    assert.equal(queries.at(-1)?.get("scope"), "history");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  } finally { await context.close(); await browser.close(); }
});
