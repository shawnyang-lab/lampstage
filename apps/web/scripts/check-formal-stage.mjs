import { constants } from "node:fs";
import { lstat, mkdir, open, readFile, readdir, realpath, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const FORMAL_SCRIPT_FILES = Object.freeze([
  "scripts/check-video-execution-mode.mjs", "scripts/check-formal-stage.mjs",
  "scripts/video-worker.ts", "scripts/video-worker-direct.ts",
]);
export const LEGACY_EXECUTORS = Object.freeze([
  "lib/video/processor.ts", "lib/video/hypit-runner.ts", "lib/video/sixref-processor.ts",
  "lib/video/sixref-media.ts", "lib/video/image-reference.ts", "lib/video/upstream.ts",
  "lib/video-calls/processor.ts", "lib/video-calls/engine.ts", "scripts/video-worker-legacy.ts",
]);
export const FORMAL_SCRIPTS = Object.freeze({
  build: "node scripts/check-video-execution-mode.mjs --graph --complete && node scripts/check-formal-stage.mjs --build-input && prisma generate && next build",
  start: "node scripts/check-video-execution-mode.mjs && next start",
  "video:worker": "node scripts/check-video-execution-mode.mjs && exec tsx scripts/video-worker.ts",
  "typecheck:formal": "tsc --noEmit --incremental false -p tsconfig.production.json",
  lint: "next lint",
  "db:generate": "prisma generate",
});
const requiredInputs = ["package.json", "package-lock.json", "tsconfig.json", "tsconfig.production.json",
  "next.config.mjs", "next-env.d.ts", "postcss.config.mjs", "tailwind.config.ts", ".eslintrc.json",
  "prisma/schema.prisma", ...FORMAL_SCRIPT_FILES];
const categories = new Set(["source", "configuration", "runtime-resource", "public-asset"]);
export const STAGE_SPECIAL_FILES = Object.freeze([".stage-owner.json", "stage-status.json", "formal-input/manifest.json"]);
const GENERATED_BUILD_INPUTS = Object.freeze({ "apps/web/next-env.d.ts": "export {};\n" });

export function normalizeSlashes(value) { return value.replaceAll("\\", "/"); }
export function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(",")}}`;
  return JSON.stringify(value);
}
export function sha256(value) { return createHash("sha256").update(value).digest("hex"); }

export function assertFormalPath(value) {
  if (typeof value !== "string" || !value || value.startsWith("/") || /[\\:\x00-\x1f\x7f]/.test(value)) throw new Error(`Invalid formal path: ${String(value)}`);
  for (const part of value.split("/")) {
    if (!part || part === "." || part === ".." || /[. ]$/.test(part) || /[*?]/.test(part) || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part)) throw new Error(`Invalid formal path: ${value}`);
  }
  return value;
}
export function forbiddenWebPath(relative) {
  const value = normalizeSlashes(relative).toLowerCase();
  const parts = value.split("/");
  if (LEGACY_EXECUTORS.includes(value)) return true;
  if (parts.some(part => part === "vendor" || part === "node_modules" || part === "@hypit" || part === ".git" || part === ".next" || part === ".vercel" || part === ".codex-tmp" || part === "coverage" || part === "test-results" || part === ".npmrc" || part === ".yarnrc" || part === ".yarnrc.yml" || part === ".env" || part.startsWith(".env.") || part.startsWith(".video-") || part === ".local-runtime")) return true;
  if (/^(?:public\/)?(?:uploads|private|logs)(?:\/|$)/.test(value)) return true;
  if (/\.(?:log|tsbuildinfo|pem|key|p12|pfx)$/i.test(value)) return true;
  if (value.startsWith("scripts/") && !FORMAL_SCRIPT_FILES.includes(value)) return true;
  if (value.startsWith("prisma/") && value !== "prisma/schema.prisma") return true;
  return /(?:^|\/)(?:__tests__|tests|fixtures)(?:\/|$)|\.(?:test|spec)\.[cm]?[jt]sx?$/.test(value);
}

export function validatePolicy(policy) {
  if (policy?.version !== 1 || policy.status !== "candidate-not-release" || typeof policy.basis !== "string" || !policy.basis.trim() || !Array.isArray(policy.files) || !Array.isArray(policy.forbidden) || !Array.isArray(policy.runtimeResources)) throw new Error("Invalid formal input policy.");
  if (policy.dockerfile !== "infra/tencent/Dockerfile.formal") throw new Error("Unexpected formal Dockerfile source.");
  const seen = new Map();
  const approved = new Set();
  for (const entry of policy.files) {
    const value = assertFormalPath(entry.path);
    if (!value.startsWith("apps/web/")) throw new Error(`Invalid formal path outside apps/web: ${value}`);
    if (forbiddenWebPath(value.slice(9))) throw new Error(`Forbidden formal input: ${value}`);
    if (!categories.has(entry.category) || typeof entry.basis !== "string" || !entry.basis.trim()) throw new Error(`Missing formal input classification: ${value}`);
    const key = value.toLowerCase();
    if (seen.has(key)) throw new Error(`Case collision or duplicate formal path: ${seen.get(key)} / ${value}`);
    seen.set(key, value); approved.add(value);
  }
  for (const denied of policy.forbidden) {
    assertFormalPath(denied);
    if (approved.has(denied)) throw new Error(`Forbidden formal input: ${denied}`);
  }
  for (const required of requiredInputs) if (!approved.has(`apps/web/${required}`)) throw new Error(`Missing required formal policy entry: ${required}`);
  for (const resource of policy.runtimeResources) {
    assertFormalPath(resource.path);
    if (!approved.has(resource.path) || typeof resource.basis !== "string" || !resource.basis.trim()) throw new Error(`Unapproved runtime resource: ${resource.path}`);
  }
  return approved;
}

function isInside(root, target) {
  const relative = path.relative(root, target);
  return relative === "" || (!relative.startsWith(`..${path.sep}`) && relative !== ".." && !path.isAbsolute(relative));
}
export async function assertNoLinks(root, relative = "") {
  const absoluteRoot = path.resolve(root);
  if (relative) assertFormalPath(normalizeSlashes(relative));
  const target = path.resolve(absoluteRoot, relative);
  if (!isInside(absoluteRoot, target)) throw new Error("Formal input escaped source root.");
  const parsed = path.parse(target);
  let current = parsed.root;
  const pieces = target.slice(parsed.root.length).split(path.sep).filter(Boolean);
  for (const piece of pieces) {
    current = path.join(current, piece);
    let info;
    try { info = await lstat(current); }
    catch (error) { if (error.code === "ENOENT") throw new Error(`Missing approved file: ${relative || path.basename(target)}`); throw error; }
    if (info.isSymbolicLink()) throw new Error(`Symlink or reparse point in formal input: ${relative || path.basename(target)}`);
  }
  const resolved = await realpath(target);
  if (path.resolve(resolved).toLowerCase() !== target.toLowerCase()) throw new Error(`Reparse path in formal input: ${relative || path.basename(target)}`);
  return target;
}

/** Next creates this declaration during local development. Formal builds must create the fixed stub themselves. */
export async function generateFormalBuildInputs(root) {
  const absoluteRoot = path.resolve(root);
  const stageRoot = await lstat(path.join(absoluteRoot, "formal-input")).then(() => path.join(absoluteRoot, "formal-input")).catch(error => {
    if (error?.code !== "ENOENT") throw error;
    return absoluteRoot;
  });
  for (const [relative, content] of Object.entries(GENERATED_BUILD_INPUTS)) {
    const target = path.join(stageRoot, relative);
    try { await lstat(target); }
    catch (error) {
      if (error?.code !== "ENOENT") throw error;
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, content, { flag: "wx" });
    }
  }
}

/** lstat catches junctions/symlinks. Windows also has other reparse-point kinds. */
export async function assertNoWindowsReparsePoints(paths) {
  if (process.platform !== "win32") return;
  const all = new Set();
  for (const target of paths) {
    let current = path.resolve(target);
    for (;;) { all.add(current); const parent = path.dirname(current); if (parent === current) break; current = parent; }
  }
  const code = "[Console]::InputEncoding = [Text.UTF8Encoding]::new($false); $ErrorActionPreference='Stop'; $taskPaths = ConvertFrom-Json ([Console]::In.ReadToEnd()); foreach ($taskPath in $taskPaths) { $taskItem = Get-Item -LiteralPath $taskPath -Force; if (($taskItem.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) { [Console]::Out.WriteLine('REPARSE'); exit 23 } }";
  await new Promise((resolve, reject) => {
    const child = spawn("powershell.exe", ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", code], { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
    let output = "";
    child.stdout.on("data", data => { output += data.toString(); });
    // Do not print PowerShell's raw diagnostics: only bounded status is needed.
    child.stderr.resume();
    child.on("error", () => reject(new Error("Windows reparse-point inspection could not run.")));
    child.on("close", status => status === 0 ? resolve() : reject(new Error(output.includes("REPARSE") ? "Windows reparse point in formal inputs." : "Windows reparse-point inspection failed.")));
    child.stdin.on("error", () => {});
    child.stdin.end(JSON.stringify([...all]));
  });
}

export function fingerprint(info) {
  return [info.dev, info.ino, info.size, info.mtimeNs ?? info.mtimeMs, info.ctimeNs ?? info.ctimeMs].map(String).join(":");
}
export async function hashFile(file) {
  const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const before = await handle.stat({ bigint: true });
    if (!before.isFile()) throw new Error("Formal input is not a regular file.");
    const hash = createHash("sha256");
    let size = 0;
    for await (const chunk of handle.createReadStream({ autoClose: false })) { hash.update(chunk); size += chunk.length; }
    const after = await handle.stat({ bigint: true });
    if (fingerprint(before) !== fingerprint(after) || BigInt(size) !== after.size) throw new Error("Formal input changed while hashing.");
    return { size, sha256: hash.digest("hex"), fingerprint: fingerprint(after) };
  } finally { await handle.close(); }
}

export function packageMetadataDigest(value) {
  const copy = structuredClone(value);
  delete copy.scripts;
  if (copy.prisma) { delete copy.prisma.seed; if (Object.keys(copy.prisma).length === 0) delete copy.prisma; }
  return sha256(stableJson(copy));
}
export function assertPackageLock(packageFile, lock) {
  if (lock.lockfileVersion !== 3 || !lock.packages?.[""]) throw new Error("Formal build requires the existing v3 lockfile root.");
  for (const key of ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"]) {
    if (stableJson(packageFile[key] ?? {}) !== stableJson(lock.packages[""][key] ?? {})) throw new Error(`Package/lock mismatch: ${key}`);
    for (const name of Object.keys(packageFile[key] ?? {})) if (name.toLowerCase() === "hypit" || name.toLowerCase().startsWith("@hypit/")) throw new Error("Restricted package in formal dependencies.");
  }
  for (const [name, entry] of Object.entries(lock.packages)) {
    if (/(?:^|\/)node_modules\/(?:@hypit\/|hypit(?:\/|$))/i.test(name) || /^@hypit\//i.test(entry.name ?? "") || entry.name === "hypit") throw new Error("Restricted package in formal lockfile.");
    if (entry.link || /^(?:file:|link:|workspace:)/i.test(entry.resolved ?? "")) throw new Error("Local package link in formal lockfile.");
  }
}
export function projectPackage(packageFile) {
  const projected = structuredClone(packageFile);
  projected.scripts = { ...FORMAL_SCRIPTS };
  if (projected.prisma) { delete projected.prisma.seed; if (Object.keys(projected.prisma).length === 0) delete projected.prisma; }
  return projected;
}

function dockerPattern(value) { return value.replace(/[\[\]*?\\]/g, character => `\\${character}`); }
export function formalDockerignore(paths) {
  const parents = new Set();
  const exact = [...new Set([...paths, ...STAGE_SPECIAL_FILES])].sort();
  for (const item of exact) {
    assertFormalPath(item);
    const parts = item.split("/");
    for (let i = 1; i < parts.length; i++) parents.add(parts.slice(0, i).join("/"));
  }
  // A negated directory pattern also matches its descendants. Re-exclude those
  // descendants immediately, then grant only the exact files at the end.
  const traversal = [...parents].sort((a, b) => a.split("/").length - b.split("/").length || a.localeCompare(b))
    .flatMap(item => [`!${dockerPattern(item)}/`, `${dockerPattern(item)}/**`]);
  return ["# Generated from the exact formal stage manifest; no directory wildcard grants.", "**", ...traversal, ...exact.map(item => `!${dockerPattern(item)}`), ""].join("\n");
}

async function enumerateStage(root, allowBuildOutputs, expected) {
  const files = [];
  const directories = new Set();
  for (const file of expected) {
    const parts = file.split("/");
    for (let i = 1; i < parts.length; i++) directories.add(parts.slice(0, i).join("/"));
  }
  async function walk(relative) {
    const current = relative ? path.join(root, relative) : root;
    for (const entry of await readdir(current, { withFileTypes: true })) {
      const next = relative ? `${relative}/${entry.name}` : entry.name;
      const absolute = path.join(root, next);
      const info = await lstat(absolute);
      if (info.isSymbolicLink()) throw new Error(`Symlink or reparse point in formal stage: ${next}`);
      if (allowBuildOutputs && ["formal-input/apps/web/node_modules", "formal-input/apps/web/.next"].includes(next) && info.isDirectory()) continue;
      if (info.isDirectory()) {
        if (!directories.has(next)) throw new Error(`Unknown formal stage directory: ${next}`);
        await walk(next);
      }
      else if (info.isFile()) files.push(next);
      else throw new Error(`Non-file formal stage entry: ${next}`);
    }
  }
  await walk("");
  return files.sort();
}

export async function verifyFormalStage({ contextRoot, allowBuildOutputs = false, allowPreparing = false } = {}) {
  const root = await assertNoLinks(path.resolve(contextRoot));
  for (const special of [...STAGE_SPECIAL_FILES, "formal-input/policy.json"]) await assertNoLinks(root, special);
  const [manifest, policy, owner, status] = await Promise.all([
    readFile(path.join(root, "formal-input/manifest.json"), "utf8").then(JSON.parse),
    readFile(path.join(root, "formal-input/policy.json"), "utf8").then(JSON.parse),
    readFile(path.join(root, ".stage-owner.json"), "utf8").then(JSON.parse),
    readFile(path.join(root, "stage-status.json"), "utf8").then(JSON.parse),
  ]);
  const approved = validatePolicy(policy);
  if (manifest.version !== 1 || manifest.candidateOnly !== true || !Array.isArray(manifest.files) || !Array.isArray(manifest.sources) || !Array.isArray(manifest.derived) || !manifest.graph) throw new Error("Invalid formal stage manifest.");
  if (!owner.id || owner.id !== manifest.ownerId || status.ownerId !== owner.id) throw new Error("Formal stage ownership mismatch.");
  if (!(status.status === "ready" || (allowPreparing && status.status === "preparing"))) throw new Error("Formal stage is not ready.");
  const manifestSha256 = sha256(await readFile(path.join(root, "formal-input/manifest.json")));
  if (status.status === "ready" && status.manifestSha256 !== manifestSha256) throw new Error("Formal stage manifest hash changed.");
  const expectedSources = new Set([...approved, "infra/tencent/formal-input-policy.json", "infra/tencent/Dockerfile.formal"]);
  if (manifest.sources.length !== expectedSources.size || new Set(manifest.sources.map(file => file.path)).size !== expectedSources.size || manifest.sources.some(file => !expectedSources.has(file.path) || !/^[a-f0-9]{64}$/.test(file.sha256))) throw new Error("Formal manifest source inventory differs from policy.");
  const expected = new Set(STAGE_SPECIAL_FILES);
  const expectedData = new Set(["Dockerfile", ".dockerignore", "formal-input/policy.json", ...[...approved].map(item => `formal-input/${item}`)]);
  for (const file of manifest.files) {
    assertFormalPath(file.path);
    if (!expectedData.has(file.path) || expected.has(file.path)) throw new Error(`Unknown formal manifest path: ${file.path}`);
    if (!Number.isSafeInteger(file.size) || file.size < 0 || !/^[a-f0-9]{64}$/.test(file.sha256)) throw new Error(`Invalid formal manifest hash: ${file.path}`);
    expected.add(file.path);
  }
  if (expectedData.size !== manifest.files.length) throw new Error("Formal manifest does not cover the complete policy.");
  const actual = await enumerateStage(root, allowBuildOutputs, expected);
  for (const file of actual) if (!expected.has(file)) throw new Error(`Unknown formal stage file: ${file}`);
  for (const file of expected) if (!actual.includes(file)) throw new Error(`Missing formal stage file: ${file}`);
  await assertNoWindowsReparsePoints(actual.map(file => path.join(root, file)));
  for (const file of manifest.files) {
    const target = await assertNoLinks(root, file.path);
    const actualHash = await hashFile(target);
    if (actualHash.size !== file.size || actualHash.sha256 !== file.sha256) throw new Error(`Formal stage hash changed: ${file.path}`);
  }
  const packageFile = JSON.parse(await readFile(path.join(root, "formal-input/apps/web/package.json"), "utf8"));
  const lock = JSON.parse(await readFile(path.join(root, "formal-input/apps/web/package-lock.json"), "utf8"));
  if (stableJson(packageFile.scripts) !== stableJson(FORMAL_SCRIPTS) || packageFile.prisma?.seed) throw new Error("Formal package scripts were not projected safely.");
  if (packageMetadataDigest(packageFile) !== manifest.packageMetadataSha256) throw new Error("Formal package dependency/metadata projection changed.");
  assertPackageLock(packageFile, lock);
  const expectedIgnore = formalDockerignore([...expectedData]);
  if (await readFile(path.join(root, ".dockerignore"), "utf8") !== expectedIgnore) throw new Error("Formal Docker ignore allowlist mismatch.");
  for (const module of [...(manifest.graph.runtimeModules ?? []), ...(manifest.graph.typeModules ?? []), ...(manifest.graph.resources ?? [])]) {
    if (forbiddenWebPath(module) || !approved.has(`apps/web/${module}`)) throw new Error(`Unapproved formal graph module: ${module}`);
  }
  return { status: status.status, candidateOnly: true, files: manifest.files.length, ownerId: owner.id, manifestSha256 };
}

const ownFile = fileURLToPath(import.meta.url);
if (process.argv[1] && path.resolve(process.argv[1]) === ownFile) {
  try {
    const buildInput = process.argv.includes("--build-input");
    if (buildInput && (process.env.LAMP_FORMAL_STAGE !== "1" || process.env.VIDEO_EXECUTION_MODE !== "formal")) throw new Error("Formal stage build requires LAMP_FORMAL_STAGE=1 and VIDEO_EXECUTION_MODE=formal.");
    const at = process.argv.indexOf("--context-root");
    const cwd = process.cwd();
    const contextRoot = at >= 0 ? process.argv[at + 1]
      : cwd.endsWith(path.join("formal-input", "apps", "web")) ? path.resolve(cwd, "../../..") : path.resolve(cwd, "../..");
    if (!contextRoot) throw new Error("A formal context root is required.");
    if (buildInput) await generateFormalBuildInputs(contextRoot);
    console.log(JSON.stringify(await verifyFormalStage({ contextRoot, allowBuildOutputs: buildInput || process.argv.includes("--installed") })));
  } catch (error) { console.error(error instanceof Error ? error.message : "Formal stage verification failed."); process.exitCode = 1; }
}
