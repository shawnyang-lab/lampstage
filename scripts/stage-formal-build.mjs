import { constants } from "node:fs";
import { mkdir, open, readFile, writeFile, lstat } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  assertFormalPath, assertNoLinks, assertNoWindowsReparsePoints, assertPackageLock,
  fingerprint, formalDockerignore, hashFile, normalizeSlashes, packageMetadataDigest,
  projectPackage, sha256, stableJson, validatePolicy, verifyFormalStage,
} from "../apps/web/scripts/check-formal-stage.mjs";
import { formalEntries, formalSourceGraph } from "../apps/web/scripts/check-video-execution-mode.mjs";

export { verifyFormalStage };
const ownFile = fileURLToPath(import.meta.url);
const defaultRoot = path.resolve(path.dirname(ownFile), "..");
const policyRelative = "infra/tencent/formal-input-policy.json";
const dockerRelative = "infra/tencent/Dockerfile.formal";
const generatedFormalInputs = new Map([["apps/web/next-env.d.ts", "export {};\n"]]);
const jsonBytes = value => Buffer.from(JSON.stringify(value, null, 2) + "\n");

async function generateMissingFormalInputs(sourceRoot, policy) {
  for (const input of policy.files) {
    const content = generatedFormalInputs.get(input.path);
    if (content === undefined) continue;
    const file = path.join(sourceRoot, input.path);
    try { await lstat(file); }
    catch (error) {
      if (error?.code !== "ENOENT") throw error;
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, content, { flag: "wx" });
    }
  }
}

function safeRelative(root, file) {
  const relative = normalizeSlashes(path.relative(root, path.resolve(file)));
  assertFormalPath(relative);
  return relative;
}
async function readApprovedJson(root, relative, expectedHash) {
  const file = await assertNoLinks(root, relative);
  const bytes = await readFile(file);
  if (expectedHash && sha256(bytes) !== expectedHash) throw new Error(`Formal input changed: ${relative}`);
  return JSON.parse(bytes.toString("utf8"));
}

/**
 * 第一阶段只给出可执行的依赖提示。真正的图校验仍由 formalSourceGraph 决定，
 * 这里不吞掉错误，也不新增拦截条件。
 */
async function warnFormalDependency({ sourceRoot, policy, error }) {
  const message = error instanceof Error ? error.message : String(error);
  const match = message.match(/Unresolved formal (module|resource):\s*(\S+)/i);
  if (!match) return;
  const kind = match[1].toLowerCase();
  const specifier = match[2];
  const webRoot = path.join(sourceRoot, "apps/web");
  const references = [];
  for (const input of policy.files) {
    if (!input.path.startsWith("apps/web/") || !/\.[cm]?[jt]sx?$|\.css$/i.test(input.path)) continue;
    const file = path.join(sourceRoot, input.path);
    let source;
    try { source = await readFile(file, "utf8"); } catch { continue; }
    if (!source.includes(specifier)) continue;
    const importer = path.resolve(file);
    const clean = specifier.split(/[?#]/)[0];
    const candidate = kind === "resource" && clean.startsWith("/")
      ? path.join(webRoot, "public", clean.slice(1))
      : clean.startsWith("@/")
        ? path.join(webRoot, clean.slice(2))
        : path.resolve(path.dirname(importer), clean);
    const missing = kind === "module" && !path.extname(candidate) ? `${candidate}.ts` : candidate;
    references.push({ importer: normalizeSlashes(path.relative(sourceRoot, importer)), missing: normalizeSlashes(path.relative(sourceRoot, missing)) });
  }
  const missingPath = references[0]?.missing ?? `apps/web/${specifier.replace(/^\//, "public/").replace(/^\.\//, "")}`;
  const sources = references.length ? references.map(item => `${item.importer} -> ${item.missing}`).join(", ") : "unknown";
  console.warn(`[WARNING] formal dependency missing path=${missingPath} referenced_by=${sources} owner=website-maintainer`);
}

/** Planning reads only explicit allowed inputs, never a glob of the repository. */
export async function planFormalBuild({ sourceRoot = defaultRoot, policyPath = path.join(sourceRoot, policyRelative) } = {}) {
  const startedAt = new Date().toISOString();
  sourceRoot = await assertNoLinks(path.resolve(sourceRoot));
  if (safeRelative(sourceRoot, policyPath) !== policyRelative) throw new Error("Unexpected formal policy location.");
  const policyFile = await assertNoLinks(sourceRoot, policyRelative);
  await assertNoWindowsReparsePoints([policyFile]);
  const policyBytes = await readFile(policyFile);
  const policy = JSON.parse(policyBytes.toString("utf8"));
  const approved = validatePolicy(policy);
  await generateMissingFormalInputs(sourceRoot, policy);
  const inputs = [...policy.files.map(file => ({ ...file })),
    { path: policyRelative, category: "configuration", basis: "Exact versioned input policy." },
    { path: dockerRelative, category: "configuration", basis: "Dedicated Dockerfile; existing default remains unchanged." }].sort((a, b) => a.path.localeCompare(b.path));
  // Inspect all path components before opening any listed source file.
  const absoluteInputs = [];
  for (const input of inputs) absoluteInputs.push(await assertNoLinks(sourceRoot, input.path));
  await assertNoWindowsReparsePoints(absoluteInputs);
  const sources = [];
  for (const input of inputs) sources.push({ ...input, ...await hashFile(path.join(sourceRoot, input.path)) });
  if (sources.find(file => file.path === policyRelative).sha256 !== sha256(policyBytes)) throw new Error("Formal policy changed while planning.");
  const sourceMap = new Map(sources.map(file => [file.path, file]));
  const packageFile = await readApprovedJson(sourceRoot, "apps/web/package.json", sourceMap.get("apps/web/package.json").sha256);
  const lock = await readApprovedJson(sourceRoot, "apps/web/package-lock.json", sourceMap.get("apps/web/package-lock.json").sha256);
  assertPackageLock(packageFile, lock);
  const webRoot = path.join(sourceRoot, "apps/web");
  const roots = await formalEntries(webRoot);
  const allowedFiles = [...approved].map(file => file.slice(9));
  const runtimeResources = policy.runtimeResources.map(file => file.path.slice(9));
  let graph;
  try {
    graph = await formalSourceGraph(roots.entries, webRoot, { typeEntries: roots.typeEntries, allowedFiles, runtimeResources });
  } catch (error) {
    await warnFormalDependency({ sourceRoot, policy, error });
    throw error;
  }
  // A source changing during graph analysis invalidates the entire plan.
  for (const input of sources) {
    await assertNoLinks(sourceRoot, input.path);
    const current = await hashFile(path.join(sourceRoot, input.path));
    if (current.sha256 !== input.sha256 || current.fingerprint !== input.fingerprint) throw new Error(`Formal input changed while planning: ${input.path}`);
  }
  return { version: 1, sourceRoot, policy, sources, graph, packageMetadataSha256: packageMetadataDigest(packageFile),
    startedAt, plannedAt: new Date().toISOString(), toolSha256: (await hashFile(ownFile)).sha256 };
}

async function createOwnedContext(outputRoot, owner) {
  if (!outputRoot || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(owner)) throw new Error("An explicit output path and bounded owner name are required.");
  outputRoot = path.resolve(outputRoot);
  await assertNoLinks(path.dirname(outputRoot));
  await assertNoWindowsReparsePoints([path.dirname(outputRoot)]);
  try { await mkdir(outputRoot); }
  catch (error) { if (error.code === "EEXIST") throw new Error("Formal output already exists; refusing to overwrite it."); throw error; }
  const marker = { version: 1, owner, id: randomUUID(), createdAt: new Date().toISOString() };
  await writeFile(path.join(outputRoot, ".stage-owner.json"), jsonBytes(marker), { flag: "wx" });
  await writeFile(path.join(outputRoot, "stage-status.json"), jsonBytes({ ownerId: marker.id, status: "preparing" }), { flag: "wx" });
  return { outputRoot, marker };
}
async function failContext(context, error) {
  if (!context) return;
  await writeFile(path.join(context.outputRoot, "stage-status.json"), jsonBytes({ ownerId: context.marker.id, status: "failed",
    failedAt: new Date().toISOString(), reason: error instanceof Error ? error.message : "Formal staging failed." }));
}
async function destinationFile(root, relative) {
  assertFormalPath(relative);
  const target = path.join(root, relative);
  await mkdir(path.dirname(target), { recursive: true });
  await assertNoLinks(path.dirname(target));
  return target;
}
async function writeDerived(root, relative, bytes, rule, inputs) {
  const target = await destinationFile(root, relative);
  await writeFile(target, bytes, { flag: "wx" });
  const digest = await hashFile(target);
  if (digest.sha256 !== sha256(bytes) || digest.size !== bytes.length) throw new Error(`Derived formal input changed: ${relative}`);
  return { path: relative, size: digest.size, sha256: digest.sha256, origin: "derived", rule, inputs };
}
async function copyApproved(plan, input, outputRoot, destination) {
  const source = await assertNoLinks(plan.sourceRoot, input.path);
  const target = await destinationFile(outputRoot, destination);
  const reader = await open(source, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  let writer;
  try {
    const before = await reader.stat({ bigint: true });
    if (fingerprint(before) !== input.fingerprint) throw new Error(`Formal input changed before copy: ${input.path}`);
    writer = await open(target, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW ?? 0), 0o644);
    const hash = createHash("sha256");
    let size = 0;
    for await (const chunk of reader.createReadStream({ autoClose: false })) {
      hash.update(chunk); size += chunk.length;
      await writer.writeFile(chunk);
    }
    await writer.sync();
    const after = await reader.stat({ bigint: true });
    if (fingerprint(before) !== fingerprint(after) || hash.digest("hex") !== input.sha256 || size !== input.size) throw new Error(`Formal input changed during copy: ${input.path}`);
  } finally { await reader.close(); if (writer) await writer.close(); }
  await assertNoLinks(plan.sourceRoot, input.path);
  const afterPath = await hashFile(source), copied = await hashFile(target);
  if (afterPath.fingerprint !== input.fingerprint || afterPath.sha256 !== input.sha256 || copied.sha256 !== input.sha256 || copied.size !== input.size) throw new Error(`Formal input changed after copy: ${input.path}`);
  return { path: destination, size: copied.size, sha256: copied.sha256, origin: "source", source: input.path };
}

async function materializeInto(plan, context) {
  if (plan?.version !== 1) throw new Error("Invalid formal plan.");
  const approved = validatePolicy(plan.policy);
  const expectedInputs = new Set([...approved, policyRelative, dockerRelative]);
  if (plan.sources.length !== expectedInputs.size || new Set(plan.sources.map(file => file.path)).size !== expectedInputs.size || plan.sources.some(file => !expectedInputs.has(file.path))) throw new Error("Formal plan input set differs from policy.");
  const policyOnDisk = await readApprovedJson(plan.sourceRoot, policyRelative, plan.sources.find(file => file.path === policyRelative).sha256);
  if (stableJson(policyOnDisk) !== stableJson(plan.policy)) throw new Error("Formal policy changed after planning.");
  const { outputRoot, marker } = context;
  await assertNoWindowsReparsePoints(plan.sources.map(file => path.join(plan.sourceRoot, file.path)));
  const files = [], derived = [];
  for (const input of plan.sources) {
    if (input.path === "apps/web/package.json") {
      const original = await readApprovedJson(plan.sourceRoot, input.path, input.sha256);
      const file = await writeDerived(outputRoot, `formal-input/${input.path}`, jsonBytes(projectPackage(original)), "formal-package-scripts-v1", [input.path]);
      files.push(file); derived.push(file);
    } else {
      const destination = input.path === policyRelative ? "formal-input/policy.json" : input.path === dockerRelative ? "Dockerfile" : `formal-input/${input.path}`;
      const file = await copyApproved(plan, input, outputRoot, destination);
      if (input.path === policyRelative || input.path === dockerRelative) {
        file.origin = "derived"; file.rule = input.path === policyRelative ? "policy-byte-preserving-relocation-v1" : "dockerfile-byte-preserving-relocation-v1"; file.inputs = [input.path];
        derived.push(file);
      }
      files.push(file);
    }
  }
  const ignore = await writeDerived(outputRoot, ".dockerignore", Buffer.from(formalDockerignore([...files.map(file => file.path), ".dockerignore"])), "exact-path-dockerignore-v1", [policyRelative]);
  files.push(ignore); derived.push(ignore);
  const stagedWebRoot = path.join(outputRoot, "formal-input/apps/web");
  const stagedRoots = await formalEntries(stagedWebRoot);
  const graph = await formalSourceGraph(stagedRoots.entries, stagedWebRoot, { typeEntries: stagedRoots.typeEntries,
    allowedFiles: [...approved].map(file => file.slice(9)), runtimeResources: plan.policy.runtimeResources.map(file => file.path.slice(9)) });
  if (stableJson(graph) !== stableJson(plan.graph)) throw new Error("Formal staged module graph changed from planned inputs.");
  for (const input of plan.sources) {
    await assertNoLinks(plan.sourceRoot, input.path);
    const now = await hashFile(path.join(plan.sourceRoot, input.path));
    if (now.fingerprint !== input.fingerprint || now.sha256 !== input.sha256) throw new Error(`Formal input changed before finalization: ${input.path}`);
  }
  await assertNoWindowsReparsePoints(plan.sources.map(file => path.join(plan.sourceRoot, file.path)));
  const manifest = { version: 1, candidateOnly: true, ownerId: marker.id, owner: marker.owner,
    sourceSnapshot: { startedAt: plan.startedAt, plannedAt: plan.plannedAt, copiedAt: new Date().toISOString(), finalReleaseFreeze: false },
    tool: { path: "scripts/stage-formal-build.mjs", sha256: plan.toolSha256 },
    packageMetadataSha256: plan.packageMetadataSha256,
    sources: plan.sources.map(({ fingerprint: ignored, ...input }) => input), derived: derived.sort((a, b) => a.path.localeCompare(b.path)),
    files: files.sort((a, b) => a.path.localeCompare(b.path)), graph,
    specialFiles: { manifest: "The manifest does not hash itself; its SHA is returned separately.",
      ownershipAndStatus: "Only .stage-owner.json and stage-status.json are excluded from payload hashes; ownership and ready status are checked separately." },
    unverified: ["Linux npm lifecycle/native dependencies", "Prisma Linux generation", "Next build and generated types", "Docker ignore behavior and every image layer", "Real Web/worker startup", "Distribution source approval"] };
  await writeFile(await destinationFile(outputRoot, "formal-input/manifest.json"), jsonBytes(manifest), { flag: "wx" });
  const result = await verifyFormalStage({ contextRoot: outputRoot, allowPreparing: true });
  await writeFile(path.join(outputRoot, "stage-status.json"), jsonBytes({ ownerId: marker.id, status: "ready", candidateOnly: true,
    readyAt: new Date().toISOString(), manifestSha256: result.manifestSha256 }));
  return { ...result, status: "ready", contextRoot: outputRoot };
}

export async function materializeFormalBuild(plan, { outputRoot, owner = "formal-stage" } = {}) {
  let context;
  try { context = await createOwnedContext(outputRoot, owner); return await materializeInto(plan, context); }
  catch (error) { await failContext(context, error); throw error; }
}
export async function stageFormalBuild({ outputRoot, owner = "formal-stage", ...options } = {}) {
  let context;
  try {
    context = await createOwnedContext(outputRoot, owner);
    const plan = await planFormalBuild(options);
    return await materializeInto(plan, context);
  } catch (error) { await failContext(context, error); throw error; }
}

/** Offline type evidence only. No symlinked node_modules and no source-tree fallback. */
export async function typecheckFormalStage({ contextRoot, dependencyRoot = path.join(defaultRoot, "apps/web/node_modules") } = {}) {
  const verification = await verifyFormalStage({ contextRoot });
  const manifest = JSON.parse(await readFile(path.join(contextRoot, "formal-input/manifest.json"), "utf8"));
  const webRoot = path.resolve(contextRoot, "formal-input/apps/web");
  dependencyRoot = path.resolve(dependencyRoot);
  const dependencyRequire = createRequire(path.join(dependencyRoot, "../package.json"));
  const ts = dependencyRequire("typescript");
  const approved = new Set(manifest.files.filter(file => file.path.startsWith("formal-input/apps/web/")).map(file => path.resolve(contextRoot, file.path)));
  const firstPartyReads = new Set(), deniedFirstParty = new Set();
  const canonical = value => path.resolve(value);
  const insideDependencies = value => {
    const relative = path.relative(dependencyRoot, value);
    return relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative) && !/(?:^|[\\/])@hypit(?:[\\/]|$)/i.test(relative);
  };
  const readable = file => {
    const full = canonical(file);
    if (approved.has(full) || insideDependencies(full)) return true;
    if (/\.[cm]?[jt]sx?$|\.json$/i.test(full)) deniedFirstParty.add(normalizeSlashes(path.relative(webRoot, full)));
    return false;
  };
  const directories = new Set([webRoot]);
  for (const file of approved) { let parent = path.dirname(file); while (parent !== webRoot && parent.startsWith(webRoot + path.sep)) { directories.add(parent); parent = path.dirname(parent); } }
  const sys = {
    ...ts.sys,
    fileExists: file => readable(file) && ts.sys.fileExists(file),
    readFile: file => { if (!readable(file)) return undefined; const full = canonical(file); if (approved.has(full)) firstPartyReads.add(normalizeSlashes(path.relative(webRoot, full))); return ts.sys.readFile(full); },
    directoryExists: directory => directories.has(canonical(directory)) || (insideDependencies(canonical(directory)) && ts.sys.directoryExists(directory)),
    getDirectories: directory => insideDependencies(canonical(directory)) ? ts.sys.getDirectories(directory) : [...directories].filter(item => path.dirname(item) === canonical(directory)).map(item => path.basename(item)),
    readDirectory: (directory, extensions, excludes, includes, depth) => directories.has(canonical(directory))
      ? ts.sys.readDirectory(directory, extensions, excludes, includes, depth).filter(file => approved.has(canonical(file))) : [],
    writeFile: () => { throw new Error("Offline formal typecheck must not write files."); },
  };
  const configPath = path.join(webRoot, "tsconfig.production.json");
  const config = ts.readConfigFile(configPath, sys.readFile);
  if (config.error) throw new Error(ts.flattenDiagnosticMessageText(config.error.messageText, "\n"));
  const parsed = ts.parseJsonConfigFileContent(config.config, sys, webRoot, { incremental: false, noEmit: true, typeRoots: [path.join(dependencyRoot, "@types")] }, configPath);
  const host = ts.createCompilerHost(parsed.options);
  Object.assign(host, { fileExists: sys.fileExists, readFile: sys.readFile, directoryExists: sys.directoryExists, getDirectories: sys.getDirectories,
    getCurrentDirectory: () => webRoot, writeFile: sys.writeFile,
    getSourceFile: (fileName, languageVersion, onError) => { const text = sys.readFile(fileName); if (text === undefined) { onError?.(`File is outside the formal input allowlist or missing: ${normalizeSlashes(path.relative(webRoot, fileName))}`); return undefined; } return ts.createSourceFile(fileName, text, languageVersion); },
  });
  const syntheticDependencyFile = path.join(dependencyRoot, "../__formal_dependency_resolution__.ts");
  host.resolveModuleNames = (names, containingFile) => names.map(name => {
    const direct = ts.resolveModuleName(name, containingFile, parsed.options, host).resolvedModule;
    if (direct) return direct;
    if (name.startsWith(".") || name.startsWith("@/") || path.isAbsolute(name)) return undefined;
    return ts.resolveModuleName(name, syntheticDependencyFile, parsed.options, host).resolvedModule;
  });
  host.resolveTypeReferenceDirectives = (names, containingFile) => names.map(reference => {
    const name = typeof reference === "string" ? reference : reference.fileName;
    return ts.resolveTypeReferenceDirective(name, containingFile, parsed.options, host).resolvedTypeReferenceDirective
      ?? ts.resolveTypeReferenceDirective(name, syntheticDependencyFile, parsed.options, host).resolvedTypeReferenceDirective;
  });
  const program = ts.createProgram({ rootNames: parsed.fileNames, options: parsed.options, host });
  const diagnostics = [...parsed.errors, ...ts.getPreEmitDiagnostics(program)];
  const firstParty = program.getSourceFiles().map(file => path.resolve(file.fileName)).filter(file => !insideDependencies(file));
  for (const file of firstParty) if (!approved.has(file)) throw new Error("Typecheck escaped the formal first-party allowlist.");
  return { status: diagnostics.length === 0 ? "passed" : "failed", platform: process.platform, typescript: ts.version,
    manifestSha256: verification.manifestSha256, firstPartyFiles: firstParty.map(file => normalizeSlashes(path.relative(webRoot, file))).sort(),
    firstPartyReads: [...firstPartyReads].sort(), deniedFallbackRequests: [...deniedFirstParty].sort(), generatedNextTypes: false,
    diagnostics: diagnostics.map(item => ({ code: item.code, category: ts.DiagnosticCategory[item.category],
      file: item.file ? normalizeSlashes(path.relative(webRoot, item.file.fileName)) : null,
      line: item.file && item.start !== undefined ? item.file.getLineAndCharacterOfPosition(item.start).line + 1 : null,
      message: ts.flattenDiagnosticMessageText(item.messageText, "\n") })) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === ownFile) {
  try {
    const args = process.argv.slice(2);
    function value(name) { const index = args.indexOf(name); if (index < 0) return undefined; if (!args[index + 1] || args[index + 1].startsWith("--")) throw new Error(`Missing ${name} value.`); return args[index + 1]; }
    let result;
    if (args.includes("--verify")) result = await verifyFormalStage({ contextRoot: value("--verify") });
    else if (args.includes("--typecheck")) result = await typecheckFormalStage({ contextRoot: value("--typecheck"), dependencyRoot: value("--dependencies") });
    else result = await stageFormalBuild({ sourceRoot: value("--source-root") ?? defaultRoot, outputRoot: value("--output"), owner: value("--owner") ?? "formal-stage" });
    console.log(JSON.stringify(result, null, 2));
    if (result.status === "failed") process.exitCode = 1;
  } catch (error) { console.error(error instanceof Error ? error.message : "Formal staging failed."); process.exitCode = 1; }
}
