#!/usr/bin/env node

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const modulePath = join(dirname(fileURLToPath(import.meta.url)), 'lampstage_customer_mcp.py');
const diagnostic = (message) => process.stderr.write(`Customer MCP ${message}.\n`);

function childEnvironment() {
  const names = process.platform === 'win32'
    ? ['SystemRoot', 'WINDIR', 'PATH', 'PATHEXT', 'TEMP', 'TMP']
    : ['PATH', 'TMPDIR'];
  const env = {};
  for (const name of [...names, 'LAMPSTAGE_API_KEY', 'LAMPSTAGE_API_BASE_URL']) {
    if (process.env[name] !== undefined) env[name] = process.env[name];
  }
  return env;
}

if (!existsSync(modulePath)) {
  diagnostic('module unavailable');
  process.exitCode = 66;
} else {
  const command = process.env.LAMPSTAGE_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
  const child = spawn(command, ['-E', '-s', '-B', modulePath], {
    env: childEnvironment(),
    shell: false,
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'ignore'],
  });

  let spawnFailed = false;
  let requestedSignal = null;
  let shutdownReason = null;
  let closed = false;
  let graceTimer = null;
  let forceTimer = null;

  function terminateOwnedChild(signal = 'SIGTERM') {
    if (closed) return;
    child.kill(signal);
    forceTimer = setTimeout(() => {
      if (!closed) child.kill('SIGKILL');
    }, 1000);
  }

  function requestShutdown(reason, immediate = false) {
    if (closed) return;
    if (shutdownReason !== null && !immediate) return;
    if (immediate) {
      clearTimeout(graceTimer);
      clearTimeout(forceTimer);
    }
    shutdownReason = reason;
    if (immediate) {
      terminateOwnedChild(reason);
    } else {
      // 正常服务可以在 EOF 后完成手头响应；超时仅终止本次创建的子进程。
      graceTimer = setTimeout(() => terminateOwnedChild(), 1500);
    }
  }

  // pipe 保留字节及背压；进程退出时不关闭宿主的 stdout。
  process.stdin.pipe(child.stdin);
  child.stdout.pipe(process.stdout, { end: false });
  process.stdin.on('end', () => requestShutdown('input-closed'));
  child.stdin.on('error', () => {
    // 子进程提前退出时，宿主可能仍在写入。等待 close 统一设置退出码。
    process.stdin.unpipe(child.stdin);
    process.stdin.pause();
  });
  child.stdout.on('error', () => requestShutdown('output-closed'));
  process.stdout.on('error', () => {
    child.stdout.unpipe(process.stdout);
    requestShutdown('output-closed');
  });
  process.stdout.on('close', () => requestShutdown('output-closed'));

  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => {
      if (requestedSignal === null) {
        requestedSignal = signal;
        requestShutdown(signal, true);
      }
    });
  }

  child.on('error', () => {
    spawnFailed = true;
    process.stdin.unpipe(child.stdin);
    process.stdin.pause();
  });

  child.on('close', (code, signal) => {
    closed = true;
    clearTimeout(graceTimer);
    clearTimeout(forceTimer);
    process.stdin.unpipe(child.stdin);
    process.stdin.pause();
    if (spawnFailed) {
      diagnostic('interpreter unavailable');
      process.exitCode = 127;
    } else if (shutdownReason === 'output-closed') {
      diagnostic('process interrupted');
      process.exitCode = 74;
    } else if (requestedSignal || signal) {
      diagnostic('process interrupted');
      process.exitCode = (requestedSignal || signal) === 'SIGINT' ? 130 : 143;
    } else {
      process.exitCode = code ?? 1;
      if (process.exitCode !== 0) diagnostic('process exited');
    }
  });
}
