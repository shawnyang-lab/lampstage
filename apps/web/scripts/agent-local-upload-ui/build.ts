import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Metafile } from "esbuild";
import { auditUiMetafile, loadUiTools } from "../agent-local-ui/build";

const here = dirname(fileURLToPath(import.meta.url));
const webRoot = resolve(here, "../..");
const evidenceRoot = resolve(here, "../../../../.codex-tmp/commerce-agent/image/w5f");

export interface UiBundle { html: string; js: Buffer; css: Buffer; metafile: Metafile; inputs: number; serverImports: number; credentialImports: number }

function assertOutputDirectory(outputDirectory: string): void {
  if (!isAbsolute(outputDirectory) || resolve(outputDirectory) !== outputDirectory ||
      !/^(?:ui-run|upload-ui-run)-[A-Za-z0-9-]+$/.test(basename(outputDirectory)) ||
      relative(evidenceRoot, dirname(outputDirectory)) !== "") {
    throw new Error("UPLOAD_UI_OUTPUT_DIRECTORY_INVALID");
  }
}

/** 只构建新入口，产物留在内存中由本批 runner 写入独占证据目录。 */
export async function buildUploadUi(outputDirectory: string): Promise<UiBundle> {
  assertOutputDirectory(outputDirectory);
  const { esbuild } = loadUiTools();
  const result = await esbuild.build({
    entryPoints: [join(here, "preview-entry.tsx")],
    outdir: outputDirectory,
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
  if (!result.metafile || !result.outputFiles) throw new Error("UPLOAD_UI_BUNDLE_OUTPUT_MISSING");
  const audit = auditUiMetafile(result.metafile);
  const sourcePaths = [
    ...Object.keys(result.metafile.inputs),
    ...Object.values(result.metafile.inputs).flatMap(input => input.imports.map(item => item.path)),
  ];
  if (sourcePaths.some(path => /(?:^|[\\/])(?:\.env(?:\.|$)|credentials?(?:[\\/.]|$)|secrets?(?:[\\/.]|$))/i.test(path))) {
    throw new Error("UPLOAD_UI_BUNDLE_CREDENTIAL_IMPORT");
  }
  const output = (name: string): Buffer => {
    const file = result.outputFiles!.find(item => basename(item.path) === name);
    if (!file) throw new Error("UPLOAD_UI_BUNDLE_OUTPUT_MISSING");
    return Buffer.from(file.contents);
  };
  const js = output("preview-entry.js");
  const css = output("preview-entry.css");
  if (/\b(?:DATABASE_URL|PRIVATE_KEY|API_KEY|process\.env\.[A-Z_]+)\b/.test(js.toString("utf8"))) {
    throw new Error("UPLOAD_UI_BUNDLE_CREDENTIAL_CODE");
  }
  const html = '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"><title>Lampstage · 隔离上传验证</title><link rel="stylesheet" href="/bundle.css"></head><body><div id="root"></div><script src="/bundle.js"></script></body></html>';
  return { html, js, css, metafile: result.metafile, ...audit, credentialImports: 0 };
}
