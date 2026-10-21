import { spawn } from 'node:child_process';
import { access, readFile } from 'node:fs/promises';
import path from 'node:path';

export const HYPIT_VERSION = '0.2.17';
const MIN_NODE = [22, 15, 0];

// cmd.exe 会解释这些字符；拒绝它们，避免批处理 shim 把路径或参数当命令执行。
function cmdArgument(value) {
  if (typeof value !== 'string' || /[&|<>^%!()"\r\n]/u.test(value)) throw new Error('unsafe Windows command argument');
  return `"${value}"`;
}

export async function executeProcess(file, args = [], { cwd, timeout = 15_000, platform = process.platform } = {}) {
  let actualFile = file;
  let actualArgs = args;
  if (platform === 'win32' && /\.cmd$/i.test(file)) {
    actualFile = process.env.ComSpec || 'cmd.exe';
    actualArgs = ['/d', '/v:off', '/s', '/c', `"${`${cmdArgument(file)} ${args.map(cmdArgument).join(' ')}`.trim()}"`];
  }
  return new Promise((resolve) => {
    const child = spawn(actualFile, actualArgs, { cwd, windowsHide: true, shell: false, windowsVerbatimArguments: platform === 'win32' && /(?:^|[\\/])cmd\.exe$/i.test(actualFile), env: process.env });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const timer = setTimeout(() => child.kill(), timeout);
    child.stdout?.on('data', (part) => { stdout = (stdout + part).slice(0, 1_000_000); });
    child.stderr?.on('data', (part) => { stderr = (stderr + part).slice(0, 1_000_000); });
    const finish = (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    };
    child.on('error', () => finish(1));
    child.on('close', (code) => finish(code ?? 1));
  });
}

const fileExists = async (file) => { try { await access(file); return true; } catch { return false; } };
const packageText = (file) => readFile(file, 'utf8');
async function officialHypitLauncher(shim, { exists = fileExists, readPackage = packageText, nodeCommand = process.execPath } = {}) {
  if (!path.isAbsolute(shim) || !/\.cmd$/i.test(shim)) return null;
  const shimDir = path.dirname(shim);
  const modulesDir = path.basename(shimDir).toLowerCase() === '.bin' ? path.dirname(shimDir) : path.join(shimDir, 'node_modules');
  const packageDir = path.join(modulesDir, '@hypit', 'hypit');
  let metadata;
  try { metadata = JSON.parse(await readPackage(path.join(packageDir, 'package.json'))); } catch { return null; }
  if (metadata?.name !== '@hypit/hypit' || metadata.version !== HYPIT_VERSION) return null;
  const declaredBin = typeof metadata.bin === 'string' ? metadata.bin : metadata.bin?.hypit;
  if (typeof declaredBin !== 'string' || !declaredBin || path.isAbsolute(declaredBin)) return null;
  const bin = path.resolve(packageDir, declaredBin);
  const relative = path.relative(packageDir, bin);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative) || !/\.[cm]?js$/i.test(bin) || !(await exists(bin))) return null;
  return { file: nodeCommand, args: [bin] };
}
const component = (version) => version.split('.').map(Number);
const suitableNode = (version) => {
  if (!/^v?\d+\.\d+\.\d+$/u.test(version)) return false;
  const parts = component(version.replace(/^v/u, ''));
  for (let i = 0; i < 3; i++) { if (parts[i] !== MIN_NODE[i]) return parts[i] > MIN_NODE[i]; }
  return true;
};

async function versionOf(file, args, matcher, execute, platform) {
  try {
    const result = await execute(file, args, { timeout: 10_000, platform });
    if (result.code !== 0) return null;
    return matcher.exec(result.stdout)?.[1] ?? null;
  } catch { return null; }
}

export async function detectRuntime({ execute = executeProcess, exists = fileExists, readPackage = packageText, env = process.env, platform = process.platform, nodeCommand = process.execPath, hypitPath, ffmpegCommand = 'ffmpeg', ffprobeCommand = 'ffprobe' } = {}) {
  const localRoot = env.LOCALAPPDATA || path.join(env.USERPROFILE || '', 'AppData', 'Local');
  const managed = path.join(localRoot, 'LampstageTrial', 'runtime', `hypit-${HYPIT_VERSION}`, 'node_modules', '.bin', platform === 'win32' ? 'hypit.cmd' : 'hypit');
  const roaming = env.APPDATA && path.join(env.APPDATA, 'npm', platform === 'win32' ? 'hypit.cmd' : 'hypit');
  const candidates = [...new Set([hypitPath, roaming, managed, platform === 'win32' ? 'hypit.cmd' : 'hypit'].filter(Boolean))];
  const nodeVersion = await versionOf(nodeCommand, ['--version'], /\b(v?\d+\.\d+\.\d+)\b/u, execute, platform);
  let hypit = { ok: false, version: null, path: null };
  for (const candidate of candidates) {
    if (path.isAbsolute(candidate) && !(await exists(candidate))) continue;
    const launcher = platform === 'win32' ? await officialHypitLauncher(candidate, { exists, readPackage, nodeCommand }) : null;
    const command = launcher?.file ?? candidate;
    const commandArgs = [...(launcher?.args ?? []), '--version'];
    const version = await versionOf(command, commandArgs, /\b(\d+\.\d+\.\d+)\b/u, execute, platform);
    if (version === HYPIT_VERSION) { hypit = { ok: true, version, path: candidate, ...(launcher ? { launcher } : {}) }; break; }
    if (version && !hypit.version) hypit = { ok: false, version, path: candidate };
  }
  const ffmpegVersion = await versionOf(ffmpegCommand, ['-version'], /ffmpeg version\s+([^\s]+)/u, execute, platform);
  const ffprobeVersion = await versionOf(ffprobeCommand, ['-version'], /ffprobe version\s+([^\s]+)/u, execute, platform);
  const node = { ok: Boolean(nodeVersion && suitableNode(nodeVersion)), version: nodeVersion, command: nodeCommand };
  const ffmpeg = { ok: Boolean(ffmpegVersion), version: ffmpegVersion, command: ffmpegCommand };
  const ffprobe = { ok: Boolean(ffprobeVersion), version: ffprobeVersion, command: ffprobeCommand };
  const guidance = [];
  if (!node.ok) guidance.push('安装 Node.js 22.15 或更高版本；WorkBuddy MCP 可使用其托管 Node 22，首次安装助手需本机 Node。');
  if (!hypit.ok) guidance.push(`运行首次安装.cmd --install-hypit，独立安装官方 @hypit/hypit@${HYPIT_VERSION}；或提供已安装的同版本 Hypit。`);
  if (!ffmpeg.ok || !ffprobe.ok) guidance.push('安装 FFmpeg（同时包含 ffmpeg 与 ffprobe），并将其 bin 目录加入 PATH 后重新检查。');
  return { ok: node.ok && hypit.ok && ffmpeg.ok && ffprobe.ok, node, hypit, ffmpeg, ffprobe, guidance };
}

export async function runHypit(args, { cwd, timeout = 120_000, runtime, execute = executeProcess, exists = fileExists, readPackage = packageText, nodeCommand = process.execPath, platform = process.platform } = {}) {
  if (!Array.isArray(args) || args.some((arg) => typeof arg !== 'string')) throw new TypeError('Hypit arguments must be a string array');
  if (!runtime?.hypit?.ok || !runtime.hypit.path) throw new Error('Hypit 0.2.17 unavailable');
  const file = runtime.hypit.path;
  const launcher = runtime.hypit.launcher ?? (platform === 'win32' ? await officialHypitLauncher(file, { exists, readPackage, nodeCommand }) : null);
  if (launcher) return execute(launcher.file, [...launcher.args, ...args], { cwd, timeout, platform });
  if (platform === 'win32' && /\.cmd$/i.test(file)) {
    const commandLine = `"${`${cmdArgument(file)} ${args.map(cmdArgument).join(' ')}`.trim()}"`;
    return execute(process.env.ComSpec || 'cmd.exe', ['/d', '/v:off', '/s', '/c', commandLine], { cwd, timeout, platform });
  }
  return execute(file, args, { cwd, timeout, platform });
}

export async function installTrial({ installHypit = false, execute = executeProcess, exists = fileExists, readPackage = packageText, env = process.env, platform = process.platform, nodeCommand = process.execPath, npmCommand = platform === 'win32' ? 'npm.cmd' : 'npm', ...rest } = {}) {
  let health = await detectRuntime({ execute, exists, readPackage, env, platform, nodeCommand, ...rest });
  if (!installHypit || health.hypit.ok || !health.node.ok) return { ...health, installed: false };
  const localRoot = env.LOCALAPPDATA || path.join(env.USERPROFILE || '', 'AppData', 'Local');
  if (!localRoot) return { ...health, installed: false, guidance: [...health.guidance, '找不到用户 LOCALAPPDATA；请手动指定本机用户运行目录。'] };
  const prefix = path.join(localRoot, 'LampstageTrial', 'runtime', `hypit-${HYPIT_VERSION}`);
  const args = ['install', '--prefix', prefix, '--no-audit', '--no-fund', `@hypit/hypit@${HYPIT_VERSION}`];
  const npmCliCandidates = [nodeCommand, npmCommand].filter(path.isAbsolute).map(command => path.join(path.dirname(command), 'node_modules', 'npm', 'bin', 'npm-cli.js'));
  let npmCli = null;
  for (const candidate of npmCliCandidates) { if (await exists(candidate)) { npmCli = candidate; break; } }
  const result = npmCli
    ? await execute(nodeCommand, [npmCli, ...args], { timeout: 300_000, platform })
    : await execute(npmCommand, args, { timeout: 300_000, platform });
  if (result.code !== 0) return { ...health, installed: false, guidance: [...health.guidance, '官方 npm 安装失败；请确认 npm 可用及网络连接后重试。'] };
  health = await detectRuntime({ execute, exists, readPackage, env, platform, nodeCommand, ...rest });
  return { ...health, installed: health.hypit.ok && health.hypit.path.startsWith(prefix) };
}
