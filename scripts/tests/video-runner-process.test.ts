import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { H3_ENDPOINT, HypitProcessError, runHypitProcess } from '../../apps/web/lib/video/hypit-runner';

const failedStatus = () => ({ format: 'hypit.cli-status@1', build: {
  id: 'failed-build-001', work: { state: 'done', outcome: 'failed' }, result: { state: 'failed' },
  operations: [{ endpoint: H3_ENDPOINT, state: 'failed', receipt: { id: 'task-001' },
    failure: { code: 'RUNNINGHUB_TERMINAL_FAILURE', message: 'private-provider-diagnostic' } }],
} });

async function child(body: unknown, ending = 'process.exitCode = 1;') {
  const root = await mkdtemp(path.join(os.tmpdir(), 'video-status-process-'));
  const cli = path.join(root, 'fixture.mjs');
  await writeFile(cli, `process.stdout.write(${JSON.stringify(JSON.stringify(body))});\n${ending}`);
  return { root, cli };
}
const rejected = (error: unknown) => error instanceof HypitProcessError && !error.message.includes('private-provider');

test('status exit 1 preserves a matching proven terminal failure from a real child process', async () => {
  const status = failedStatus();
  const f = await child(status);
  assert.deepEqual(await runHypitProcess(f.cli, ['status', status.build.id, '--verbose'], f.root, 5000), status);
});

test('nonzero exit remains an error for build and all other commands', async () => {
  const f = await child(failedStatus());
  for (const args of [['build', 'failed-build-001'], ['inspect', 'failed-build-001'], ['runtime', 'status'], ['auth', 'status']]) {
    await assert.rejects(runHypitProcess(f.cli, args, f.root, 5000), rejected);
  }
});

test('status exit 1 rejects mismatched IDs, formats, and incomplete terminal evidence', async () => {
  const variants = [
    { ...failedStatus(), format: 'hypit.cli-build@1' },
    { ...failedStatus(), build: { ...failedStatus().build, id: 'other-build' } },
    { ...failedStatus(), build: { ...failedStatus().build, operations: [] } },
    { ...failedStatus(), build: { ...failedStatus().build, operations: [{ ...failedStatus().build.operations[0], receipt: { id: '' } }] } },
    { ...failedStatus(), build: { ...failedStatus().build, operations: [{ ...failedStatus().build.operations[0], endpoint: 'runninghub.other' }] } },
    { ...failedStatus(), build: { ...failedStatus().build, operations: [{ ...failedStatus().build.operations[0], failure: { code: 'RUNNINGHUB_OUTCOME_UNKNOWN' } }] } },
    { ...failedStatus(), build: { ...failedStatus().build, operations: [failedStatus().build.operations[0], failedStatus().build.operations[0]] } },
    { ...failedStatus(), build: { ...failedStatus().build, work: { state: 'working' }, result: { state: 'open' } } },
    { ...failedStatus(), build: { ...failedStatus().build, work: { state: 'done', outcome: 'complete' }, result: { state: 'complete' } } },
  ];
  for (const status of variants) {
    const f = await child(status);
    await assert.rejects(runHypitProcess(f.cli, ['status', 'failed-build-001'], f.root, 5000), rejected);
  }
});

test('status exit 1 rejects malformed JSON and invalid requested build IDs', async () => {
  const f = await child(failedStatus());
  await assert.rejects(runHypitProcess(f.cli, ['status', ''], f.root, 5000), rejected);
  await writeFile(f.cli, 'process.stdout.write("private-provider-not-json"); process.exitCode = 1;');
  await assert.rejects(runHypitProcess(f.cli, ['status', 'failed-build-001'], f.root, 5000), rejected);
});

test('status exit 2 and timeout reject even complete failure JSON', async () => {
  for (const ending of ['process.exitCode = 2;', 'setInterval(() => {}, 1000);']) {
    const f = await child(failedStatus(), ending);
    await assert.rejects(runHypitProcess(f.cli, ['status', 'failed-build-001'], f.root, ending.startsWith('setInterval') ? 500 : 5000), rejected);
  }
});

// Windows 自身 SIGTERM 仅报告 code=1/signal=null/killed=false，系统无法区分正常退出 1。
test('POSIX signal termination rejects even complete failure JSON', { skip: process.platform === 'win32' }, async () => {
  const f = await child(failedStatus(), 'process.kill(process.pid, "SIGTERM");');
  await assert.rejects(runHypitProcess(f.cli, ['status', 'failed-build-001'], f.root, 5000), rejected);
});
