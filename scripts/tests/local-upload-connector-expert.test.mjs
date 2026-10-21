import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import test from 'node:test';

const bridge = fileURLToPath(new URL('../../workbuddy-expert/lampstage-creative-expert/scripts/lampstage-http.mjs', import.meta.url));
const token = 'synthetic-test-token';

async function fixture(t, { local = true, configured = true, injectedFileError, injectedFileOperation = 'lstat', responseStatus = 200 } = {}) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'lampstage-connector-test-'));
  const privatePath = path.join(directory, 'private-sentinel.png');
  let preload;
  if (injectedFileError) {
    preload = path.join(directory, 'synthetic-permission.mjs');
    await writeFile(preload, `import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
const originalLstat = fs.promises.lstat;
const fail = () => { const error = new Error(${JSON.stringify(privatePath + ' ' + token)}); error.code = ${JSON.stringify(injectedFileError)}; throw error; };
fs.promises.lstat = async (file, ...args) => { if (String(file) === ${JSON.stringify(privatePath)}) { process.stderr.write('synthetic-lstat\\n'); if (${JSON.stringify(injectedFileOperation)} === 'lstat') fail(); } return originalLstat(file, ...args); };
const originalReadFile = fs.promises.readFile;
fs.promises.readFile = async (file, ...args) => { if (String(file) === ${JSON.stringify(privatePath)}) { process.stderr.write('synthetic-readFile\\n'); if (${JSON.stringify(injectedFileOperation)} === 'readFile') fail(); } return originalReadFile(file, ...args); };
syncBuiltinESMExports();
`);
  }
  const requests = [];
  const server = createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    requests.push({ method: request.method, url: request.url, auth: request.headers.authorization,
      contentType: request.headers['content-type'], body: Buffer.concat(chunks) });
    response.setHeader('Content-Type', 'application/json');
    response.statusCode = responseStatus;
    response.end(JSON.stringify(responseStatus === 401 ? { error: 'unauthorized', message: `${privatePath} ${token}` } :
      request.url === '/api/v1/account/usage' ? { draft: 1, active: 2 } : { id: 'synthetic-asset' }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const child = spawn(process.execPath, [...(preload ? ['--import', pathToFileURL(preload).href] : []), bridge, ...(local ? ['--local-upload-only'] : [])], {
    env: { LAMPSTAGE_API_BASE_URL: `http://127.0.0.1:${server.address().port}/api/v1`,
      ...(configured ? { LAMPSTAGE_API_KEY: token } : {}) },
    stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true,
  });
  t.after(async () => {
    child.kill();
    await new Promise(resolve => server.close(resolve));
    const resolved = path.resolve(directory), temp = path.resolve(os.tmpdir());
    assert.ok(resolved.startsWith(temp + path.sep));
    await rm(resolved, { recursive: true, force: true });
  });
  let buffer = '', nextId = 0;
  let stderr = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', chunk => { stderr += chunk; });
  const pending = new Map();
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', chunk => {
    buffer += chunk;
    for (;;) {
      const end = buffer.indexOf('\n');
      if (end < 0) break;
      const reply = JSON.parse(buffer.slice(0, end));
      buffer = buffer.slice(end + 1);
      const waiter = pending.get(reply.id);
      if (waiter) { pending.delete(reply.id); clearTimeout(waiter.timeout); waiter.resolve(reply); }
    }
  });
  child.on('error', error => { for (const waiter of pending.values()) waiter.reject(error); pending.clear(); });
  child.on('exit', code => { for (const waiter of pending.values()) waiter.reject(new Error(`Bridge exited: ${code}`)); pending.clear(); });
  const rpc = (method, params) => new Promise((resolve, reject) => {
    const id = ++nextId;
    const timeout = setTimeout(() => { pending.delete(id); reject(new Error('Bridge response timeout')); }, 5000);
    pending.set(id, { resolve, reject, timeout });
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  });
  return { directory, privatePath, requests, stderr: () => stderr, rpc, call: (name, args = {}) => rpc('tools/call', { name, arguments: args }) };
}

function multipartFile(request) {
  const boundary = request.contentType.match(/^multipart\/form-data; boundary=(.+)$/)?.[1];
  assert.ok(boundary);
  const start = Buffer.from(`--${boundary}\r\n`);
  const headersEnd = Buffer.from('\r\n\r\n');
  const end = Buffer.from(`\r\n--${boundary}--`);
  assert.equal(request.body.subarray(0, start.length).compare(start), 0);
  const headerEndAt = request.body.indexOf(headersEnd, start.length);
  assert.ok(headerEndAt > start.length);
  const endAt = request.body.indexOf(end, headerEndAt + headersEnd.length);
  assert.ok(endAt > headerEndAt);
  assert.ok([endAt + end.length, endAt + end.length + 2].includes(request.body.length));
  return { headers: request.body.subarray(start.length, headerEndAt).toString('utf8'),
    bytes: request.body.subarray(headerEndAt + headersEnd.length, endAt) };
}

test('local connector exposes exactly two tools while default catalog retains 28', async t => {
  const local = await fixture(t);
  const init = (await local.rpc('initialize', {})).result;
  assert.deepEqual(init.serverInfo, { name: 'lampstage-local-upload', version: '0.11.4' });
  const listed = (await local.rpc('tools/list', {})).result.tools;
  assert.deepEqual(listed.map(tool => tool.name), ['upload_local_asset', 'check_local_upload_connection']);
  assert.deepEqual(listed[1].inputSchema, { type: 'object', properties: {}, additionalProperties: false });
  const regular = await fixture(t, { local: false });
  assert.deepEqual((await regular.rpc('initialize', {})).result.serverInfo, { name: 'lampstage-http', version: '0.11.4' });
  assert.equal((await regular.rpc('tools/list', {})).result.tools.length, 28);
});

test('hidden tools are rejected at dispatch with no network request', async t => {
  const f = await fixture(t);
  for (const name of ['create_image_job', 'create_video_job', 'cancel_video_job', 'get_account_usage', 'health', 'capabilities', 'upload_asset', 'unknown_tool']) {
    assert.ok((await f.call(name, {})).error, name);
  }
  assert.equal(f.requests.length, 0);
});

test('connection check validates empty arguments and performs authenticated read only', async t => {
  const f = await fixture(t);
  for (const args of [{ extra: true }, [], null, 'bad']) assert.ok((await f.call('check_local_upload_connection', args)).error);
  assert.ok((await f.rpc('tools/call', { name: 'check_local_upload_connection' })).error);
  assert.equal(f.requests.length, 0);
  const response = await f.call('check_local_upload_connection', {});
  assert.equal(response.error, undefined);
  assert.deepEqual(response.result.structuredContent, { draft: 1, active: 2 });
  assert.deepEqual(f.requests.map(({ method, url, auth }) => [method, url, auth]),
    [['GET', '/api/v1/account/usage', `Bearer ${token}`]]);
});

test('missing key rejects upload before file IO and check before network', async t => {
  const f = await fixture(t, { configured: false });
  const absent = path.join(f.directory, 'absent-private-file.png');
  const upload = await f.call('upload_local_asset', { file_path: absent, kind: 'image' });
  assert.match(upload.error?.message ?? '', /LAMPSTAGE_API_KEY/);
  assert.doesNotMatch(upload.error.message, /absent-private-file|ENOENT/);
  assert.match((await f.call('check_local_upload_connection', {})).error?.message ?? '', /LAMPSTAGE_API_KEY/);
  assert.equal(f.requests.length, 0);
});

test('exact image and video fixture bytes use original multipart endpoints and only named files', async t => {
  const f = await fixture(t);
  const image = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4]);
  const video = Buffer.from([0, 0, 0, 12, ...Buffer.from('ftypisom', 'ascii'), 7, 8, 9, 10]);
  const files = [['image', 'selected.png', image, '/api/v1/assets'], ['video', 'selected.mp4', video, '/api/v1/video-assets']];
  await writeFile(path.join(f.directory, 'unselected.jpg'), Buffer.from([0xff, 0xd8, 0xff, 0, 0, 0, 0, 0, 0, 0, 0, 0]));
  for (const [kind, filename, bytes] of files) {
    const file_path = path.join(f.directory, filename);
    await writeFile(file_path, bytes);
    assert.equal((await f.call('upload_local_asset', { file_path, kind })).error, undefined);
  }
  assert.equal(f.requests.length, 2);
  for (let i = 0; i < files.length; i++) {
    const [, filename, bytes, endpoint] = files[i], request = f.requests[i];
    assert.equal(request.method, 'POST');
    assert.equal(request.url, endpoint);
    assert.equal(request.auth, `Bearer ${token}`);
    const part = multipartFile(request);
    assert.match(part.headers, /name="file"/);
    assert.ok(part.headers.includes(`filename="${filename}"`));
    assert.deepEqual(part.bytes, bytes);
    assert.equal(request.body.includes(Buffer.from('unselected.jpg')), false);
  }
});

test('bad parameters, paths and files never upload or reveal private path or key', async t => {
  const f = await fixture(t);
  const bad = path.join(f.directory, 'private-bad.png');
  await writeFile(bad, Buffer.from('wrong-header!'));
  for (const args of [
    { file_path: 'relative.png', kind: 'image' },
    { file_path: path.join(f.directory, '..', 'bad.png'), kind: 'image' },
    { file_path: f.directory, kind: 'image' },
    { file_path: bad, kind: 'image' },
    { file_path: path.join(f.directory, 'missing-private.png'), kind: 'image' },
    { file_path: bad, kind: 'video' },
    { file_path: bad, kind: 'image', extra: true },
  ]) {
    const reply = await f.call('upload_local_asset', args);
    assert.ok(reply.error);
    assert.equal(reply.error.message.includes(token), false);
    assert.equal(reply.error.message.includes(f.directory), false);
  }
  assert.equal(f.requests.length, 0);
});

test('host file access denial has a fixed stop signal and never reads or uploads', async t => {
  for (const code of ['EACCES', 'EPERM']) {
    const f = await fixture(t, { injectedFileError: code });
    const reply = await f.call('upload_local_asset', { file_path: f.privatePath, kind: 'image' });
    assert.equal(reply.error?.data?.error, 'local_asset_access_denied');
    assert.equal(reply.error.data.retryable, false);
    assert.match(reply.error.data.message, /Stop.*native permission flow.*do not retry with another tool/i);
    assert.equal(reply.error.message.includes(f.privatePath), false);
    assert.equal(reply.error.message.includes(token), false);
    assert.equal(JSON.stringify(reply.error.data).includes(f.privatePath), false);
    assert.equal(JSON.stringify(reply.error.data).includes(token), false);
    assert.equal(f.requests.length, 0);
    assert.equal((f.stderr().match(/synthetic-lstat/g) || []).length, 1);
    assert.equal(f.stderr().includes('synthetic-readFile'), false);
  }
});

test('missing local file has a fixed safe code', async t => {
  for (const code of ['ENOENT', 'ENOTDIR']) {
    const f = await fixture(t, { injectedFileError: code });
    const reply = await f.call('upload_local_asset', { file_path: f.privatePath, kind: 'image' });
    assert.equal(reply.error?.data?.error, 'local_asset_not_found');
    assert.equal(reply.error.message.includes(f.privatePath), false);
    assert.equal(reply.error.message.includes(token), false);
    assert.equal(f.requests.length, 0);
  }
});

test('401 echo of synthetic key and path is not reflected to caller', async t => {
  const f = await fixture(t, { responseStatus: 401 });
  const file_path = path.join(f.directory, 'selected.png');
  await writeFile(file_path, Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4]));
  const reply = await f.call('upload_local_asset', { file_path, kind: 'image' });
  assert.equal(reply.error?.data?.status, 401);
  assert.equal(reply.error.message.includes(token), false);
  assert.equal(reply.error.message.includes(f.directory), false);
  assert.equal(JSON.stringify(reply.error.data).includes(token), false);
  assert.equal(JSON.stringify(reply.error.data).includes(f.directory), false);
  assert.equal(f.requests.length, 1);
});

test('Windows slash variants upload the same synthetic file once per explicit call', { skip: process.platform !== 'win32' }, async t => {
  const f = await fixture(t);
  const bytes = Buffer.from([0, 0, 0, 12, ...Buffer.from('ftypisom', 'ascii'), 1, 2, 3, 4]);
  const original = path.join(f.directory, 'selected-video.mp4');
  await writeFile(original, bytes);
  const forward = original.replaceAll('\\', '/');
  const mixed = forward.slice(0, forward.lastIndexOf('/')) + '\\selected-video.mp4';
  for (const file_path of [original, forward, mixed]) {
    const reply = await f.call('upload_local_asset', { file_path, kind: 'video' });
    assert.equal(reply.error, undefined);
  }
  assert.equal(f.requests.length, 3);
  for (const request of f.requests) {
    assert.equal(request.url, '/api/v1/video-assets');
    assert.deepEqual(multipartFile(request).bytes, bytes);
  }
});

test('local preflight reports safe specific reasons instead of a connection failure', async t => {
  const f = await fixture(t);
  const invalidImage = path.join(f.directory, 'private-invalid.png');
  await writeFile(invalidImage, Buffer.from('wrong-header!'));
  const tiny = path.join(f.directory, 'private-tiny.png');
  await writeFile(tiny, Buffer.from('tiny'));
  const directoryImage = path.join(f.directory, 'private-directory.png');
  const { mkdir } = await import('node:fs/promises');
  await mkdir(directoryImage);
  for (const [args, reason] of [
    [{ file_path: invalidImage, kind: 'image', extra: true }, 'invalid_arguments'],
    [{ file_path: 'private-relative.png', kind: 'image' }, 'invalid_path'],
    [{ file_path: f.directory + path.sep + '.' + path.sep + 'private-invalid.png', kind: 'image' }, 'invalid_path'],
    [{ file_path: f.directory + path.sep + '..' + path.sep + 'private-invalid.png', kind: 'image' }, 'invalid_path'],
    [{ file_path: invalidImage, kind: 'video' }, 'unsupported_format'],
    [{ file_path: directoryImage, kind: 'image' }, 'not_regular_file'],
    [{ file_path: tiny, kind: 'image' }, 'size_out_of_range'],
    [{ file_path: invalidImage, kind: 'image' }, 'format_mismatch'],
  ]) {
    const reply = await f.call('upload_local_asset', args);
    assert.equal(reply.error?.data?.error, 'local_asset_preflight_failed');
    assert.equal(reply.error.data.reason, reason);
    assert.equal(reply.error.data.stage, 'local_preflight');
    assert.equal(reply.error.data.upload_attempted, false);
    assert.equal(reply.error.data.retryable, false);
    assert.equal(JSON.stringify(reply).includes(f.directory), false);
    assert.equal(JSON.stringify(reply).includes(token), false);
    assert.doesNotMatch(reply.error.message, /API connection/);
  }
  assert.equal(f.requests.length, 0);
});

test('readFile permission denial stops both bridge modes without retry, fallback or private diagnostics', async t => {
  for (const local of [true, false]) {
    for (const code of ['EACCES', 'EPERM']) {
      const f = await fixture(t, { local, injectedFileError: code, injectedFileOperation: 'readFile' });
      await writeFile(f.privatePath, Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4]));
      const reply = await f.call('upload_local_asset', { file_path: f.privatePath, kind: 'image' });
      assert.equal(reply.error?.data?.error, 'local_asset_access_denied');
      assert.equal(reply.error.data.retryable, false);
      assert.match(reply.error.data.message, /Stop.*native permission flow.*do not retry with another tool/i);
      assert.equal(reply.error.message.includes(f.privatePath), false);
      assert.equal(reply.error.message.includes(token), false);
      assert.equal(JSON.stringify(reply.error.data).includes(f.privatePath), false);
      assert.equal(JSON.stringify(reply.error.data).includes(token), false);
      assert.equal((f.stderr().match(/synthetic-lstat/g) || []).length, 1);
      assert.equal((f.stderr().match(/synthetic-readFile/g) || []).length, 1);
      assert.equal(f.requests.length, 0);
    }
  }
});
