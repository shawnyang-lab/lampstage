import assert from "node:assert/strict";
import test from "node:test";
import path from "node:path";
import { loadUiTools } from "../agent-local-ui/build";

test("帐号池原生密钥输入可保存，视频默认 RunningHub，切换图片显示接口所需字段", { timeout: 30000 }, async () => {
  const { esbuild, chromium } = loadUiTools();
  const built = await esbuild.build({ absWorkingDir: process.cwd(), stdin: { contents:
    'import React from "react"; import {createRoot} from "react-dom/client"; import Page from "./app/admin/video-accounts/page"; createRoot(document.getElementById("root")).render(<Page/>);',
    resolveDir: process.cwd(), loader: "tsx" }, bundle: true, write: false, platform: "browser", format: "iife", jsx: "automatic",
    tsconfig: path.resolve("tsconfig.json"), define: { "process.env.NODE_ENV": '"test"' } });
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    const writes: Record<string, unknown>[] = [];
    await page.route("**/*", async route => {
      const req = route.request(), url = new URL(req.url());
      if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: '<div id="root"></div><script src="/bundle.js"></script>' });
      if (url.pathname === "/bundle.js") return route.fulfill({ contentType: "application/javascript", body: built.outputFiles[0].text });
      if (url.pathname === "/api/admin/video-accounts") {
        if (req.method() === "POST") { writes.push(req.postDataJSON()); return route.fulfill({ json: { ok: true } }); }
        return route.fulfill({ json: { accounts: [], summary: { usable_count: 0, total_free: 0 } } });
      }
      return route.abort();
    });
    await page.goto("http://pool-ui.test");
    await page.getByRole("heading", { name: "帐号池", exact: true }).waitFor();
    assert.equal(await page.getByLabel("生成接口", { exact: true }).inputValue(), "runninghub");
    const key = page.getByLabel("RunningHub API Key", { exact: false });
    assert.equal(await key.getAttribute("type"), "password");
    await page.getByLabel("账号 ID", { exact: true }).fill("rh-ui-test");
    await key.fill("offline-only-native-key");
    await page.getByRole("button", { name: "保存账号", exact: true }).click();
    await page.waitForFunction(() => (document.querySelector('input[type="password"]') as HTMLInputElement)?.value === "");
    assert.equal(writes.length, 1);
    assert.equal(writes[0].api_key, "offline-only-native-key");
    assert.equal(writes[0].provider, "runninghub");
    assert.equal(writes[0].credential_ref, "");
    await page.getByLabel("账号类型", { exact: true }).selectOption("image");
    assert.equal(await page.getByLabel("生成接口", { exact: true }).inputValue(), "openlux");
    await page.getByLabel("生成接口", { exact: true }).selectOption("openai");
    assert.equal(await page.getByLabel("接口地址", { exact: true }).inputValue(), "https://api.openai.com/v1");
    assert.equal(await page.getByLabel("模型", { exact: true }).getAttribute("required"), "");
    assert.equal(await page.getByLabel("图片编辑", { exact: true }).isChecked(), true);
  } finally { await browser.close(); }
});
