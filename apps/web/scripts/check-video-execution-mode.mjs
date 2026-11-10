import { mkdir, readFile, readdir, lstat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";
import { assertFormalPath, assertNoLinks, forbiddenWebPath, LEGACY_EXECUTORS, normalizeSlashes, validatePolicy } from "./check-formal-stage.mjs";

export function assertFormalEnvironment(env = process.env) {
  if (env.VIDEO_EXECUTION_MODE !== "formal") throw new Error("Formal build/start requires VIDEO_EXECUTION_MODE=formal.");
}
const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sourceExtension = /\.(?:[cm]?[jt]sx?)$/i;
const publicAssetExtension = /\.(?:png|jpe?g|gif|webp|avif|svg|ico|woff2?|ttf|otf|mp4|webm)(?:[?#].*)?$/i;

function relativePath(root, file) {
  const relative = normalizeSlashes(path.relative(root, file));
  assertFormalPath(relative);
  return relative;
}
function checkForbidden(relative, kind) {
  if (forbiddenWebPath(relative)) throw new Error(`Legacy ${kind} dependency / Forbidden formal input: ${relative}`);
}
function collectRuntimeImports(source, file) {
  if (file.endsWith(".d.ts")) return [];
  const js = ts.transpileModule(source, { fileName: file, compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  const ast = ts.createSourceFile(`${file}.js`, js, ts.ScriptTarget.ES2022, true, ts.ScriptKind.JS);
  const imports = new Set();
  function collect(node) {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) imports.add(node.moduleSpecifier.text);
    if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === "require"))) {
      if (node.arguments.length !== 1 || !ts.isStringLiteralLike(node.arguments[0])) throw new Error(`Nonliteral runtime import: ${file}`);
      imports.add(node.arguments[0].text);
    }
    ts.forEachChild(node, collect);
  }
  collect(ast);
  return [...imports];
}
function unwrapExpression(node) {
  while (node && (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isTypeAssertionExpression(node) || ts.isNonNullExpression(node) || ts.isSatisfiesExpression(node))) node = node.expression;
  return node;
}
function isUrlConstructor(node) {
  const expression = unwrapExpression(node.expression);
  return ts.isIdentifier(expression) && expression.text === "URL"
    || ts.isPropertyAccessExpression(expression) && ts.isIdentifier(expression.expression) && expression.expression.text === "globalThis" && expression.name.text === "URL";
}
function isImportMetaUrl(node) {
  node = unwrapExpression(node);
  if (!node) return false;
  const property = ts.isPropertyAccessExpression(node) && node.name.text === "url"
    || ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression) && node.argumentExpression.text === "url";
  const object = property && unwrapExpression(node.expression);
  return !!object && ts.isMetaProperty(object) && object.keywordToken === ts.SyntaxKind.ImportKeyword && object.name.text === "meta";
}
function dynamicUrlDiagnostic(file, node, ast) {
  const position = ast.getLineAndCharacterOfPosition(node.getStart(ast));
  const diagnostic = { code: "formal_resource_dynamic_url", file, line: position.line + 1, column: position.character + 1,
    message: "A URL based on import.meta.url needs a static string or a template without substitutions; its local resource cannot be verified." };
  const error = new Error(JSON.stringify(diagnostic));
  error.code = diagnostic.code;
  error.diagnostic = diagnostic;
  return error;
}
function collectSourceDependencies(source, file) {
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.ES2022, true);
  const imports = new Set(), assets = new Set(), moduleUrls = new Set();
  function collect(node, suppressPublicAssets = false) {
    const urlConstructor = ts.isNewExpression(node) && isUrlConstructor(node);
    if (urlConstructor && isImportMetaUrl(node.arguments?.[1])) {
      const resource = unwrapExpression(node.arguments?.[0]);
      if (!resource || !ts.isStringLiteralLike(resource)) throw dynamicUrlDiagnostic(file, node, ast);
      moduleUrls.add(resource.text);
    }
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) imports.add(node.moduleSpecifier.text);
    if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference) && node.moduleReference.expression && ts.isStringLiteral(node.moduleReference.expression)) imports.add(node.moduleReference.expression.text);
    if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) && ts.isStringLiteral(node.argument.literal)) imports.add(node.argument.literal.text);
    if (!suppressPublicAssets && ts.isStringLiteralLike(node) && node.text.startsWith("/") && !node.text.startsWith("//") && publicAssetExtension.test(node.text)) assets.add(node.text);
    // URL constructor arguments obey their URL base, not the public/ string heuristic.
    ts.forEachChild(node, child => collect(child, suppressPublicAssets || urlConstructor));
  }
  collect(ast);
  for (const reference of ast.referencedFiles) imports.add(reference.fileName.startsWith(".") ? reference.fileName : `./${reference.fileName}`);
  return { imports: [...imports], assets: [...assets], moduleUrls: [...moduleUrls] };
}

async function sourceGraph(entries, root, { complete = false, allowedFiles, typeEntries = [], runtimeResources = [] } = {}) {
  root = path.resolve(root);
  const allowed = allowedFiles ? new Set(allowedFiles) : null;
  const runtimeModules = new Set(), typeModules = new Set(), resources = new Set(), externalPackages = new Set();
  const visited = new Set(), edges = [], edgeKeys = new Set();
  function addEdge(importer, target, kind, reach) {
    const edge = { importer, target, kind, reach };
    const key = JSON.stringify(edge);
    if (!edgeKeys.has(key)) { edgeKeys.add(key); edges.push(edge); }
  }
  async function resolveLocal(specifier, importer, kind, resource = false, moduleRelativeUrl = false) {
    // Module-relative URLs must resolve their actual scheme first: ///... with
    // an import.meta.url file base is a local root, unlike a CSS CDN reference.
    if (resource && !moduleRelativeUrl && /^(?:data:|https?:|\/\/|#)/i.test(specifier)) return null;
    if (!resource && !specifier.startsWith(".") && !specifier.startsWith("@/")) {
      if (/^@hypit(?:\/|$)|^hypit(?:\/|$)/i.test(specifier)) throw new Error("Restricted runtime package in formal graph.");
      if (specifier.startsWith("/") || /^[A-Za-z]:|^file:/i.test(specifier)) throw new Error("Formal module escaped application root.");
      externalPackages.add(specifier.startsWith("node:") ? specifier : specifier.startsWith("@") ? specifier.split("/").slice(0, 2).join("/") : specifier.split("/")[0]);
      return null;
    }
    const clean = resource ? specifier.split(/[?#]/)[0] : specifier;
    let base;
    if (moduleRelativeUrl) {
      const url = new URL(specifier, pathToFileURL(importer));
      if (url.protocol !== "file:") return null;
      url.search = ""; url.hash = "";
      base = fileURLToPath(url);
    } else {
      base = resource && clean.startsWith("/") ? path.join(root, "public", clean.slice(1)) : clean.startsWith("@/") ? path.join(root, clean.slice(2)) : path.resolve(path.dirname(importer), clean);
    }
    const relativeBase = relativePath(root, base);
    const requestedSource = path.extname(base) ? relativeBase.replace(/\.[cm]?[jt]sx?$/, ".ts") : `${relativeBase}.ts`;
    if (LEGACY_EXECUTORS.includes(requestedSource)) checkForbidden(requestedSource, kind);
    const substitutions = /\.[cm]?jsx?$/.test(base) ? [base.replace(/\.[cm]?jsx?$/, ".ts"), base.replace(/\.[cm]?jsx?$/, ".tsx")] : [];
    const candidates = resource ? [base] : [...substitutions, base, ...[".ts", ".tsx", ".mjs", ".js", ".jsx", ".cjs", ".json", ".d.ts", "/index.ts", "/index.tsx", "/index.mjs", "/index.js", "/index.d.ts"].map(ext => base + ext)];
    for (const candidate of [...new Set(candidates)]) {
      const relative = relativePath(root, candidate);
      const info = await lstat(candidate).catch(error => { if (error.code === "ENOENT" || error.code === "ENOTDIR") return null; throw error; });
      if (!info) continue;
      if (info.isSymbolicLink()) throw new Error(`Symlink in formal graph: ${relative}`);
      if (!info.isFile()) continue;
      checkForbidden(relative, kind);
      if (allowed && !allowed.has(relative)) throw new Error(`Formal dependency not approved by allowlist: ${relative}`);
      await assertNoLinks(root, relative);
      return candidate;
    }
    throw new Error(`Unresolved formal ${resource ? "resource" : "module"}: ${specifier}`);
  }
  async function visit(file, reach) {
    const relative = relativePath(root, file);
    checkForbidden(relative, reach);
    if (allowed && !allowed.has(relative)) throw new Error(`Formal dependency not approved by allowlist: ${relative}`);
    await assertNoLinks(root, relative);
    const isSource = sourceExtension.test(relative), isCss = /\.css$/i.test(relative);
    if (!isSource) resources.add(relative);
    else if (reach === "runtime") runtimeModules.add(relative);
    else typeModules.add(relative);
    const key = `${reach}:${relative}`;
    if (visited.has(key)) return;
    visited.add(key);
    if (!isSource && !isCss) return;
    const source = await readFile(file, "utf8");
    if (isCss) {
      if (!complete) return;
      const targets = new Set();
      for (const match of source.matchAll(/url\(\s*["']?([^\s"')]+)["']?\s*\)|@import\s+["']([^"']+)["']/g)) targets.add(match[1] ?? match[2]);
      for (const target of targets) {
        const next = await resolveLocal(target, file, "resource", true);
        if (next) { addEdge(relative, relativePath(root, next), "resource", reach); await visit(next, "resource"); }
      }
      return;
    }
    const runtimeImports = collectRuntimeImports(source, relative);
    const all = complete ? collectSourceDependencies(source, relative) : { imports: [], assets: [], moduleUrls: [] };
    for (const specifier of new Set([...runtimeImports, ...all.imports])) {
      const kind = runtimeImports.includes(specifier) ? "runtime" : "type";
      const resource = /\.(?:css|png|jpe?g|gif|webp|avif|svg|ico|woff2?|ttf|otf|mp4|webm)$/i.test(specifier);
      const next = await resolveLocal(specifier, file, resource ? "resource" : kind, resource);
      if (next) {
        const nextReach = resource ? "resource" : reach === "runtime" && kind === "runtime" ? "runtime" : "type";
        addEdge(relative, relativePath(root, next), resource ? "resource" : kind, reach);
        await visit(next, nextReach);
      }
    }
    for (const asset of all.assets) {
      const next = await resolveLocal(asset, file, "resource", true);
      if (next) { addEdge(relative, relativePath(root, next), "resource", reach); await visit(next, "resource"); }
    }
    for (const url of all.moduleUrls) {
      const next = await resolveLocal(url, file, "resource", true, true);
      if (next) { addEdge(relative, relativePath(root, next), "resource", reach); await visit(next, "resource"); }
    }
  }
  for (const entry of entries) await visit(path.resolve(root, entry), "runtime");
  if (complete) {
    for (const entry of typeEntries) await visit(path.resolve(root, entry), "type");
    for (const entry of runtimeResources) await visit(path.resolve(root, entry), "resource");
  }
  return { entries: [...entries].map(normalizeSlashes).sort(), typeEntries: [...typeEntries].map(normalizeSlashes).sort(),
    runtimeModules: [...runtimeModules].sort(), typeModules: [...typeModules].sort(), resources: [...resources].sort(),
    externalPackages: [...externalPackages].sort(), edges: edges.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))) };
}

/** 仅分析我方源码；转译后再走图，避免把type-only import算作运行依赖。 */
export async function formalModuleGraph(entries = ["scripts/video-worker.ts"], root = webRoot) {
  const graph = await sourceGraph(entries, root);
  return [...new Set([...graph.runtimeModules, ...graph.resources])].sort();
}

/** The build graph also follows erased imports and local assets; never loads app code. */
export async function formalSourceGraph(entries = ["scripts/video-worker.ts"], root = webRoot, options = {}) {
  return sourceGraph(entries, root, { ...options, complete: true });
}

async function codeFiles(root, relative) {
  const result = [];
  async function walk(directory) {
    let contents;
    try { contents = await readdir(path.join(root, directory), { withFileTypes: true }); }
    catch (error) { if (error.code === "ENOENT") return; throw error; }
    for (const entry of contents) {
      const next = `${directory}/${entry.name}`;
      if (entry.isSymbolicLink()) throw new Error(`Symlink in formal entry tree: ${next}`);
      if (entry.isDirectory()) await walk(next);
      else if (sourceExtension.test(entry.name)) result.push(next);
    }
  }
  await walk(relative);
  return result.sort();
}
export async function formalEntries(root = webRoot) {
  const generatedNextEnv = path.join(root, "next-env.d.ts");
  if (process.env.VIDEO_EXECUTION_MODE === "formal") {
    try { await lstat(generatedNextEnv); }
    catch (error) {
      if (error?.code !== "ENOENT") throw error;
      await mkdir(path.dirname(generatedNextEnv), { recursive: true });
      await writeFile(generatedNextEnv, "export {};\n", { flag: "wx" });
    }
  }
  const app = await codeFiles(root, "app");
  const entries = app.filter(file => /\/(?:page|layout|template|loading|error|global-error|not-found|default|route|robots|sitemap|manifest|icon|apple-icon|opengraph-image|twitter-image)\.[cm]?[jt]sx?$/.test(file));
  for (const file of ["middleware.ts", "middleware.js", "instrumentation.ts", "instrumentation.js"]) if (await lstat(path.join(root, file)).then(info => info.isFile()).catch(() => false)) entries.push(file);
  entries.push("scripts/video-worker.ts", "scripts/video-worker-direct.ts", "scripts/check-video-execution-mode.mjs", "scripts/check-formal-stage.mjs", "next.config.mjs", "postcss.config.mjs");
  return { entries: [...new Set(entries)].sort(), typeEntries: [...new Set([...app, ...await codeFiles(root, "components"), "next-env.d.ts", "tailwind.config.ts"])].sort() };
}
export async function apiEntries(root = webRoot) {
  const result = [];
  async function walk(dir) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) throw new Error("Symlink in API entry tree.");
      if (entry.isDirectory()) await walk(file);
      else if (entry.name === "route.ts" || entry.name === "route.tsx") result.push(path.relative(root, file));
    }
  }
  await walk(path.join(root, "app/api"));
  return result;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    assertFormalEnvironment();
    if (process.argv.includes("--graph")) {
      if (process.argv.includes("--complete")) {
        const roots = await formalEntries();
        let stageOptions = {};
        if (process.env.LAMP_FORMAL_STAGE === "1") {
          const policyFile = path.resolve(webRoot, "../../policy.json");
          await assertNoLinks(path.dirname(policyFile), path.basename(policyFile));
          const policy = JSON.parse(await readFile(policyFile, "utf8"));
          const approved = validatePolicy(policy);
          stageOptions = { allowedFiles: [...approved].map(file => file.slice(9)), runtimeResources: policy.runtimeResources.map(file => file.path.slice(9)) };
        }
        const graph = await formalSourceGraph(roots.entries, webRoot, { typeEntries: roots.typeEntries, ...stageOptions });
        console.log(JSON.stringify({ formal_modules: graph.runtimeModules.length, ...graph }));
      } else {
        const graph = await formalModuleGraph(["scripts/video-worker.ts", ...await apiEntries()]);
        console.log(JSON.stringify({ formal_modules: graph.length, modules: graph }));
      }
    }
  } catch (error) { console.error(error instanceof Error ? error.message : "Formal execution check failed."); process.exitCode = 1; }
}
