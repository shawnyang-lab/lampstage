import { builtinModules, createRequire } from "node:module";
import { dirname, join, resolve, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { open } from "node:fs/promises";
import type { Metafile } from "esbuild";

const here = dirname(fileURLToPath(import.meta.url));
const webRoot = resolve(here, "../..");
const webRequire = createRequire(join(webRoot, "package.json"));
const nodeBuiltins = new Set(builtinModules.map(name => name.replace(/^node:/, "")));

function buildError(code: string, cause?: unknown): Error {
  return Object.assign(new Error(code, cause === undefined ? undefined : { cause }), { code });
}

function resolveTool(name: "esbuild" | "playwright"): string {
  try { return webRequire.resolve(name); }
  catch (cause) { throw buildError(`UI_DEPENDENCY_${name.toUpperCase()}_UNAVAILABLE`, cause); }
}

export function loadUiTools(): {
  esbuild: typeof import("esbuild");
  chromium: typeof import("playwright").chromium;
  sources: { esbuild: string; playwright: string };
} {
  const sources = { esbuild: resolveTool("esbuild"), playwright: resolveTool("playwright") };
  try {
    const esbuild = webRequire(sources.esbuild) as typeof import("esbuild");
    const playwright = webRequire(sources.playwright) as typeof import("playwright");
    if (typeof esbuild.build !== "function") throw buildError("UI_DEPENDENCY_ESBUILD_INVALID");
    if (typeof playwright.chromium?.launch !== "function") throw buildError("UI_DEPENDENCY_PLAYWRIGHT_INVALID");
    return { esbuild, chromium: playwright.chromium, sources };
  } catch (cause) {
    if (cause instanceof Error && "code" in cause && String(cause.code).startsWith("UI_DEPENDENCY_")) throw cause;
    throw buildError("UI_DEPENDENCY_LOAD_FAILED", cause);
  }
}

// 仅接受客户端源码；导入边也检查，防止 external 包绕过 inputs 清单。
export function auditUiMetafile(metafile: Metafile): { serverImports: number; inputs: number } {
  if (!metafile || typeof metafile !== "object" || !metafile.inputs || !metafile.outputs) {
    throw buildError("UI_BUNDLE_METAFILE_MISSING");
  }
  const forbidden = (path: string): boolean => {
    const normalized = path.replaceAll("\\", "/").toLowerCase();
    return normalized.startsWith("node:") || nodeBuiltins.has(normalized)
      || /(?:^|\/)@prisma(?:\/|$)/.test(normalized)
      || /(?:^|\/)(?:prisma|server|core|session|jobs|agent-app|agent-session|production)(?:\/|$|\.)/.test(normalized)
      || /(?:^|\/)lib\/agent(?:\/|$)/.test(normalized);
  };
  const paths = [
    ...Object.keys(metafile.inputs),
    ...Object.values(metafile.inputs).flatMap(input => input.imports.map(item => item.path)),
    ...Object.values(metafile.outputs).flatMap(output => output.imports.map(item => item.path)),
  ];
  if (paths.some(forbidden)) throw buildError("UI_BUNDLE_FORBIDDEN_IMPORT");
  return { serverImports: 0, inputs: Object.keys(metafile.inputs).length };
}

const html = '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"><title>Lampstage · 隔离离线演示</title><link rel="stylesheet" href="/bundle.css"></head><body><div id="root"></div><script src="/bundle.js"></script></body></html>';

export async function buildUiBundle(directory: string): Promise<{
  html: string;
  js: Buffer;
  css: Buffer;
  serverImports: number;
  inputs: number;
  dependencySources: { esbuild: string; playwright: string };
}> {
  const { esbuild, sources } = loadUiTools();
  const result = await esbuild.build({
    entryPoints: [join(here, "preview-entry.tsx")],
    outdir: directory,
    bundle: true,
    write: false,
    metafile: true,
    platform: "browser",
    format: "iife",
    jsx: "automatic",
    minify: false,
    nodePaths: [join(webRoot, "node_modules")],
    define: { "process.env.NODE_ENV": '"production"' },
  });
  if (!result.metafile || !result.outputFiles) throw buildError("UI_BUNDLE_OUTPUT_MISSING");
  const audit = auditUiMetafile(result.metafile);
  const output = (name: string): Buffer => {
    const file = result.outputFiles!.find(item => basename(item.path) === name);
    if (!file) throw buildError("UI_BUNDLE_OUTPUT_MISSING");
    return Buffer.from(file.contents);
  };
  const js = output("preview-entry.js");
  const css = output("preview-entry.css");
  const files: [string, Buffer][] = [
    ["bundle.js", js], ["bundle.css", css],
    ["metafile.json", Buffer.from(JSON.stringify(result.metafile, null, 2))],
    ["index.html", Buffer.from(html)],
  ];
  // 所有输出都只允许首次创建；失败时不清理调用者目录里的既有内容。
  for (const [name, contents] of files) {
    const handle = await open(join(directory, name), "wx");
    try { await handle.writeFile(contents); }
    finally { await handle.close(); }
  }
  return { html, js, css, ...audit, dependencySources: sources };
}
