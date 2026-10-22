#!/usr/bin/env node
// 工单（Work Order）工具：给执行 agent 开草稿副本、自动验收、回退。只用 Node 内置模块。
//
//   node scripts/wo.mjs start  WO-001   执行者：从 master 开草稿副本 ../lamp-wo/WO-001（分支 wo/WO-001）
//   node scripts/wo.mjs check  WO-001   执行者/统管：在草稿副本里自动验收，输出 PASS / FAIL
//   node scripts/wo.mjs status WO-001   查看草稿副本位置、分支、提交和改动文件
//   node scripts/wo.mjs discard WO-001  仅统管：整本扔掉草稿副本和分支（回退）
//
// 工单文件 tasks/wo/WO-xxx.md 里有一段 ```json wo-spec``` 机读块，规定允许改动的文件和必跑检查。
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync, symlinkSync, rmSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";

const [, , command, id] = process.argv;
const ID = /^WO-\d{3}[a-z]?$/;
const fail = (message) => { console.error(`\n✖ ${message}`); process.exit(2); };
if (!["start", "check", "status", "discard"].includes(command) || !ID.test(id ?? "")) {
  fail("用法：node scripts/wo.mjs <start|check|status|discard> WO-001");
}
const BRANCH = `wo/${id}`;

function git(args, cwd = process.cwd(), allowFail = false) {
  try { return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim(); }
  catch (error) { if (allowFail) return null; fail(`git ${args.join(" ")} 失败：${error.stderr || error.message}`); }
}
// 主仓库根目录（不论当前在主仓库还是草稿副本里）
const commonDir = path.resolve(git(["rev-parse", "--git-common-dir"]));
const MAIN = path.dirname(commonDir);
const WORKTREE = path.resolve(MAIN, "..", "lamp-wo", id);
const STATE_DIR = path.join(MAIN, ".codex-tmp", "wo");
const STATE = path.join(STATE_DIR, `${id}.json`);

// 工单只从主仓库读取（统管写在这里，不需要先提交）；开单时记下哈希，防止执行中被改。
function readSpec() {
  const file = path.join(MAIN, "tasks", "wo", `${id}.md`);
  if (!existsSync(file)) fail(`找不到工单文件 tasks/wo/${id}.md`);
  const text = readFileSync(file, "utf8");
  const match = text.match(/```json wo-spec\s*\n([\s\S]*?)\n```/);
  if (!match) fail(`工单 ${id} 缺少 \`\`\`json wo-spec\`\`\` 机读块`);
  const spec = JSON.parse(match[1]);
  if (spec.id !== id || !Array.isArray(spec.allowed) || !Array.isArray(spec.checks)) fail("wo-spec 字段不完整（需要 id / allowed / checks）");
  spec.sha256 = createHash("sha256").update(text).digest("hex");
  return spec;
}

// 简单 glob：** 任意多层，* 单层内任意字符
function globToRegExp(glob) {
  const escaped = glob.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*\*\/?/g, "\u0000").replace(/\*/g, "[^/]*").replace(/\u0000/g, ".*");
  return new RegExp(`^${escaped}$`);
}
const matches = (file, globs) => globs.some((g) => globToRegExp(g).test(file));

// 全局禁区：任何工单都不得改动（工单 allowed 也不能放开）
const FORBIDDEN = [
  "apps/web/prisma/**", ".vercel/**", "**/.env", "**/.env.*", "infra/tencent/.env.prod*", "infra/tencent/runtime/**",
  "vendor/hypit/**", "apps/web/vendor/hypit/**", "AGENTS.md", "CLAUDE.md", "scripts/wo.mjs",
  "tasks/wo/EXECUTOR.md", "tasks/wo/BOARD.md", "tasks/wo/LESSONS.md", "tasks/wo/_TEMPLATE.md",
];
const ALWAYS_ALLOWED = [`tasks/wo/${id}.report.md`];
const SECRET = /lmp_live_[A-Za-z0-9]{16,}|\bsk-[A-Za-z0-9]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|(?:API_KEY|SECRET|PASSWORD)[A-Z0-9_]*\s*[=:]\s*["']?[A-Za-z0-9_\-]{16,}/;
const VENDOR = /hypit|runninghub|minimax|\bh3\b|openlux|nano.?banana|gemini|gpt.?image|RH ?币/i;
const CUSTOMER_FACING = ["workbuddy-expert/lampstage-creative-expert/**", "apps/web/app/**/page.tsx", "apps/web/components/**", "apps/web/lib/public-vocabulary.ts", "apps/web/lib/mcp-tools.ts"];

function linkNodeModules(worktree) {
  for (const rel of ["apps/web/node_modules", "node_modules"]) {
    const source = path.join(MAIN, rel), target = path.join(worktree, rel);
    if (existsSync(source) && !existsSync(target)) symlinkSync(source, target, process.platform === "win32" ? "junction" : "dir");
  }
}

if (command === "start") {
  if (existsSync(WORKTREE)) fail(`草稿副本已存在：${WORKTREE}\n  直接进入该目录继续工作，不要重新 start。`);
  const opened = readSpec();
  const base = git(["rev-parse", "master"], MAIN);
  mkdirSync(path.dirname(WORKTREE), { recursive: true });
  const existing = git(["rev-parse", "--verify", "--quiet", BRANCH], MAIN, true);
  git(existing ? ["worktree", "add", WORKTREE, BRANCH] : ["worktree", "add", "-b", BRANCH, WORKTREE, base], MAIN);
  linkNodeModules(WORKTREE);
  mkdirSync(STATE_DIR, { recursive: true });
  writeFileSync(STATE, JSON.stringify({ id, branch: BRANCH, base, worktree: WORKTREE, spec_sha256: opened.sha256, started_at: new Date().toISOString() }, null, 2));
  console.log(`✔ 已创建草稿副本\n  目录：${WORKTREE}\n  分支：${BRANCH}（起点 master ${base.slice(0, 7)}）\n\n下一步：进入上面的目录改代码、跑测试、commit。\n验收时回到主仓库目录运行：node scripts/wo.mjs check ${id}`);
  process.exit(0);
}

if (!existsSync(STATE)) fail(`没有 ${id} 的开单记录。先运行：node scripts/wo.mjs start ${id}`);
const state = JSON.parse(readFileSync(STATE, "utf8"));

if (command === "discard") {
  if (path.resolve(process.cwd()).startsWith(path.resolve(WORKTREE))) fail("请在主仓库目录运行 discard（这是统管操作）。");
  git(["worktree", "remove", "--force", WORKTREE], MAIN, true);
  rmSync(WORKTREE, { recursive: true, force: true });
  git(["worktree", "prune"], MAIN, true);
  git(["branch", "-D", BRANCH], MAIN, true);
  rmSync(STATE, { force: true });
  console.log(`✔ 已丢弃 ${id}：草稿副本和分支 ${BRANCH} 都已删除，master 未受影响。`);
  process.exit(0);
}

if (!existsSync(WORKTREE)) fail(`草稿副本不存在：${WORKTREE}`);
const commits = (git(["log", "--format=%h %s", `${state.base}..${BRANCH}`], WORKTREE) || "").split("\n").filter(Boolean);
const committed = (git(["diff", "--name-status", `${state.base}..${BRANCH}`], WORKTREE) || "").split("\n").filter(Boolean);
const dirty = (git(["status", "--porcelain", "--untracked-files=all"], WORKTREE) || "").split("\n").filter(Boolean)
  .filter((line) => !/node_modules$/.test(line.trim()));

if (command === "status") {
  console.log(`${id}  分支 ${BRANCH}  起点 ${state.base.slice(0, 7)}\n目录 ${WORKTREE}\n提交 ${commits.length} 个：\n  ${commits.join("\n  ") || "（无）"}\n已提交改动：\n  ${committed.join("\n  ") || "（无）"}\n未提交改动：\n  ${dirty.join("\n  ") || "（无）"}`);
  process.exit(0);
}

// ---- check ----
const spec = readSpec();
const results = [];
const add = (ok, item, detail = "") => results.push({ ok, item, detail });
add(spec.sha256 === state.spec_sha256, "工单文件自开单后未被改动", spec.sha256 === state.spec_sha256 ? "" : "tasks/wo 工单内容变了；执行者不得修改工单，请报告统管");

add(dirty.length === 0, "所有改动都已 commit", dirty.length ? `还有未提交：${dirty.join("; ")}` : "");
add(commits.length > 0, "至少有 1 个提交", commits.length ? `${commits.length} 个` : "没有任何提交");
const badMessages = commits.filter((c) => !c.slice(8).startsWith(`${id}:`));
add(badMessages.length === 0, `提交信息都以 "${id}:" 开头`, badMessages.join("; "));
const masterNow = git(["rev-parse", "master"], MAIN);
add(git(["merge-base", "--is-ancestor", state.base, BRANCH], WORKTREE, true) !== null, "分支从开单时的 master 起步");
add(git(["log", "--format=%s", `${state.base}..${masterNow}`], MAIN)?.split("\n").every((s) => !s.startsWith(`${id}:`)) ?? true,
  "执行者没有往 master 提交");

const files = committed.map((line) => { const [status, ...rest] = line.split("\t"); return { status, file: rest.at(-1) }; });
const outside = files.filter((f) => !matches(f.file, [...spec.allowed, ...ALWAYS_ALLOWED]));
add(outside.length === 0, "只改了工单允许的文件", outside.map((f) => `${f.status} ${f.file}`).join("; "));
const forbidden = files.filter((f) => matches(f.file, FORBIDDEN));
add(forbidden.length === 0, "没碰全局禁区", forbidden.map((f) => f.file).join("; "));
const frozen = files.filter((f) => /^workbuddy-expert\/releases\/.+\.(zip|sha256|manifest\.json|validation\.json)$/.test(f.file) && f.status !== "A");
add(frozen.length === 0, "没改动已发布的冻结包", frozen.map((f) => f.file).join("; "));
const deleted = files.filter((f) => f.status === "D" && !(spec.may_delete ?? []).includes(f.file));
add(deleted.length === 0, "没有删除文件（工单未授权）", deleted.map((f) => f.file).join("; "));

const diff = git(["diff", "-U0", `${state.base}..${BRANCH}`], WORKTREE) || "";
let current = "", secretHits = [], vendorHits = [], weakened = [];
const testStats = {};
for (const line of diff.split("\n")) {
  if (line.startsWith("+++ b/")) { current = line.slice(6); continue; }
  if (/\.test\.(ts|mjs|js|py)$|^.*test_.*\.py$/.test(current)) {
    testStats[current] ??= { added: 0, removed: 0 };
    if (/^\+(?!\+\+).*\bassert/.test(line)) testStats[current].added++;
    if (/^-(?!--).*\bassert/.test(line)) testStats[current].removed++;
  }
  if (!line.startsWith("+") || line.startsWith("+++")) continue;
  if (SECRET.test(line)) secretHits.push(`${current}: ${line.slice(1, 80)}`);
  if (matches(current, CUSTOMER_FACING) && VENDOR.test(line)) vendorHits.push(`${current}: ${line.slice(1, 80)}`);
}
for (const [file, s] of Object.entries(testStats)) if (s.removed > s.added) weakened.push(`${file}（删 ${s.removed} 条断言，增 ${s.added} 条）`);
add(secretHits.length === 0, "新增内容里没有疑似密钥", secretHits.join("; "));
add(vendorHits.length === 0, "客户可见文件里没有新增供应商名", vendorHits.join("; "));
add(weakened.length === 0 || spec.may_change_assertions === true, "没有削弱测试断言", weakened.join("; "));

for (const check of spec.checks) {
  const cwd = path.join(WORKTREE, check.cwd ?? ".");
  const started = Date.now();
  const run = spawnSync(check.cmd, { cwd, shell: true, encoding: "utf8", timeout: (check.timeout_s ?? 600) * 1000, maxBuffer: 64 * 1024 * 1024 });
  const output = `${run.stdout ?? ""}\n${run.stderr ?? ""}`;
  const expect = check.expect ?? "exit0";
  let ok = expect === "exit0" ? run.status === 0 : expect === "nonzero" ? run.status !== 0 && run.status !== null : false;
  if (check.must_contain) ok = ok && check.must_contain.every((s) => output.includes(s));
  const tail = output.trim().split("\n").filter((l) => /^# (pass|fail|tests)|error TS|not ok|✖|FAIL|Error/.test(l)).slice(-8).join(" | ");
  add(ok, `检查：${check.name ?? check.cmd}`, `退出码 ${run.status}${run.error ? `（${run.error.code}）` : ""}，${Math.round((Date.now() - started) / 1000)}s；${tail}`);
}

const passed = results.every((r) => r.ok);
const lines = [`# ${id} 自动验收：${passed ? "PASS" : "FAIL"}`, "", `时间 ${new Date().toISOString()}｜分支 ${BRANCH}｜起点 ${state.base.slice(0, 7)}｜提交 ${commits.length} 个｜改动 ${files.length} 个文件`, "",
  ...results.map((r) => `- ${r.ok ? "✔" : "✖"} ${r.item}${r.detail ? ` —— ${r.detail}` : ""}`), "", "## 改动文件", ...files.map((f) => `- ${f.status} ${f.file}`)];
mkdirSync(STATE_DIR, { recursive: true });
writeFileSync(path.join(STATE_DIR, `${id}.check.md`), lines.join("\n") + "\n");
console.log(lines.join("\n"));
console.log(passed ? `\n✔ 全部通过（结果已自动存到 .codex-tmp/wo/${id}.check.md）。现在告诉用户："${id} 完成，check PASS"。`
  : `\n✖ 有未通过项。按 ✖ 的提示修正后重新 check；同一项改两次仍不过，就停下，在报告里写明卡在哪里。`);
process.exit(passed ? 0 : 1);
