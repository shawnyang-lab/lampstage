import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { detectRuntime, runHypit, installTrial } from '../trial-runtime.mjs';

const local = path.join('C:', 'Users', 'test', 'AppData', 'Local');
const roaming = path.join('C:', 'Users', 'test', 'AppData', 'Roaming');

function fixture(versions = {}, files = []) {
  const calls = [];
  const execute = async (file, args) => {
    calls.push({ file, args });
    const key = [file, ...args].join(' ');
    if (!(key in versions)) return { code: 1, stdout: '', stderr: 'missing' };
    return { code: 0, stdout: versions[key], stderr: '' };
  };
  const exists = async (file) => files.includes(file);
  return { calls, execute, exists };
}

test('detectRuntime accepts exact Hypit and suitable Node/media versions without disclosing environment', async () => {
  const hypit = path.join(roaming, 'npm', 'hypit.cmd');
  const f = fixture({
    'node --version': 'v22.20.0',
    [`${hypit} --version`]: '0.2.17',
    'ffmpeg -version': 'ffmpeg version 8.1-full_build',
    'ffprobe -version': 'ffprobe version 8.1-full_build',
  }, [hypit]);
  const result = await detectRuntime({ ...f, env: { LOCALAPPDATA: local, APPDATA: roaming, SECRET: 'do-not-echo' }, platform: 'win32', nodeCommand: 'node' });
  assert.equal(result.ok, true);
  assert.equal(result.hypit.path, hypit);
  assert.equal(result.hypit.version, '0.2.17');
  assert.equal(JSON.stringify(result).includes('do-not-echo'), false);
});

test('detectRuntime distinguishes missing Node, FFmpeg and mismatched Hypit', async () => {
  const hypit = path.join(roaming, 'npm', 'hypit.cmd');
  const f = fixture({ [`${hypit} --version`]: '0.2.18' }, [hypit]);
  const result = await detectRuntime({ ...f, env: { LOCALAPPDATA: local, APPDATA: roaming }, platform: 'win32', nodeCommand: 'node' });
  assert.equal(result.ok, false);
  assert.equal(result.node.ok, false);
  assert.equal(result.hypit.ok, false);
  assert.equal(result.ffmpeg.ok, false);
  assert.equal(result.ffprobe.ok, false);
  assert.match(result.guidance.join(' '), /Node.*22\.15/);
  assert.match(result.guidance.join(' '), /FFmpeg/);
});

test('runHypit passes argument arrays and rejects Windows shell metacharacters', async () => {
  const calls = [];
  const execute = async (file, args, options) => { calls.push({ file, args, options }); return { code: 0, stdout: 'ok', stderr: '' }; };
  const result = await runHypit(['media', 'probe', 'clip one.mp4'], { runtime: { hypit: { ok: true, path: 'C:\\Tools\\hypit.cmd' } }, execute, platform: 'win32', cwd: 'C:\\project', timeout: 1000 });
  assert.equal(result.code, 0);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].file.toLowerCase().endsWith('cmd.exe'), true);
  assert.match(calls[0].args.at(-1), /"clip one\.mp4"/);
  await assert.rejects(runHypit(['media', 'probe', 'x&whoami'], { runtime: { hypit: { ok: true, path: 'C:\\Tools\\hypit.cmd' } }, execute, platform: 'win32' }), /unsafe/i);
  assert.equal(calls.length, 1);
});

test('installTrial is read-only unless explicitly requested and uses fixed official npm package', async () => {
  const calls = [];
  const execute = async (file, args) => {
    calls.push({ file, args });
    if (args.includes('--version')) return file === 'node' ? { code: 0, stdout: 'v22.20.0', stderr: '' } : { code: 1, stdout: '', stderr: 'missing' };
    if (args.includes('-version')) return { code: 0, stdout: `${file} version 8.1`, stderr: '' };
    return { code: 0, stdout: '', stderr: '' };
  };
  const options = { execute, exists: async () => false, env: { LOCALAPPDATA: local }, platform: 'win32', nodeCommand: 'node' };
  const checked = await installTrial(options);
  assert.equal(checked.installed, false);
  assert.equal(calls.some(({ args }) => args.includes('install')), false);
  await installTrial({ ...options, installHypit: true, npmCommand: 'npm' });
  const command = calls.find(({ args }) => args.includes('install'));
  assert.deepEqual(command.args.slice(-1), ['@hypit/hypit@0.2.17']);
  assert.equal(command.args.includes('--prefix'), true);
});

test('official npm shim resolves adjacent public bin and preserves complex media arguments without shell', async () => {
  const shim=path.join(roaming,'npm','hypit.cmd');const pkg=path.join(roaming,'npm','node_modules','@hypit','hypit','package.json');
  const bin=path.join(path.dirname(pkg),'dist','cli.js');const calls=[];
  const execute=async(file,args)=>{calls.push({file,args});return {code:0,stdout:args.includes('--version')?'0.2.17':'ok',stderr:''};};
  const readPackage=async(file)=>{assert.equal(file,pkg);return JSON.stringify({name:'@hypit/hypit',version:'0.2.17',bin:{hypit:'dist/cli.js'}});};
  const health=await detectRuntime({execute,exists:async(file)=>[shim,bin].includes(file),readPackage,env:{LOCALAPPDATA:local,APPDATA:roaming},platform:'win32',nodeCommand:'node'});
  assert.deepEqual(health.hypit.launcher,{file:'node',args:[bin]});
  const input='C:\\中文 空格\\片段(1)&^%!名.mp4';await runHypit(['media','probe',input],{runtime:health,execute,platform:'win32'});
  assert.deepEqual(calls.at(-1),{file:'node',args:[bin,'media','probe',input]});
});

test('npm installation uses adjacent npm-cli.js directly when present', async () => {
  const node=path.join('C:','Program Files','nodejs','node.exe');const cli=path.join(path.dirname(node),'node_modules','npm','bin','npm-cli.js');const calls=[];
  const execute=async(file,args)=>{calls.push({file,args});return {code:args.includes('--version')?file===node?0:1:0,stdout:args.includes('--version')?'v22.20.0':'',stderr:''};};
  await installTrial({installHypit:true,execute,exists:async(file)=>file===cli,env:{LOCALAPPDATA:local},platform:'win32',nodeCommand:node});
  const install=calls.find(x=>x.args.includes('install'));assert.equal(install.file,node);assert.equal(install.args[0],cli);
});

test('Windows helper has fixed actions and does not forward arbitrary arguments', async () => {
  const cmd=await readFile(new URL('../../首次安装.cmd',import.meta.url),'utf8');
  assert.equal(cmd.includes('%*'),false);
  for(const action of ['--check','--install-hypit','--help'])assert.equal(cmd.includes(action),true);
});
