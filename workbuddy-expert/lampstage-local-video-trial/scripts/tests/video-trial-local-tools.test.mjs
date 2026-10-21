import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, symlink, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createLocalTools, toolCatalog } from '../local-tools.mjs';
import { createMcpDispatcher } from '../local-mcp.mjs';
import { defaultRunProcess } from '../local-tools.mjs';

test('project creation, import, containment and overwrite protection', async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'trial-tools-'));
  try {
    const project = path.join(temp, 'project');
    const source = path.join(temp, 'source.mp4');
    await writeFile(source, 'fake-video');
    const tools = createLocalTools();
    assert.ok(toolCatalog.some(x => x.name === 'trial_compose_video'));
    const created = await tools.call('trial_init_project', { project_dir: project });
    assert.equal(created.project_dir, project);
    await assert.rejects(tools.call('trial_init_project', { project_dir: project }), /exists/i);
    const imported = await tools.call('trial_import_media', { project_dir: project, file_path: source });
    assert.match(imported.sha256, /^[a-f0-9]{64}$/);
    assert.match(imported.file_path, /assets/);
    await assert.rejects(tools.call('trial_import_media', { project_dir: project, file_path: source }), /exists/i);
    const chinese = path.join(temp, '原片.mp4'); await writeFile(chinese, 'fake-video-2');
    const chineseImported = await tools.call('trial_import_media', { project_dir: project, file_path: chinese });
    assert.match(path.basename(chineseImported.file_path), /^media-[a-f0-9]{12}\.mp4$/);
    await writeFile(path.join(temp, '.env'), 'secret');
    await assert.rejects(tools.call('trial_import_media', { project_dir: project, file_path: path.join(temp, '.env') }), /not allowed/i);
    const outside = path.join(temp, 'outside');
    await mkdir(outside);
    await symlink(outside, path.join(project, 'frames', 'escape'), 'junction');
    await assert.rejects(tools.call('trial_extract_frames', { project_dir: project, file_path: imported.file_path, output_name: 'escape/x', at_seconds: [0] }), /invalid|contain|symlink|name/i);
  } finally { await rm(temp, { recursive: true, force: true }); }
});

test('334-frame source follows exact floor mapping and motion has a saved manifest', async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'trial-floor-'));
  try {
    const framesDir = path.join(temp, 'source-frames'); await mkdir(framesDir);
    const w = 16, h = 24;
    for (let n = 0; n < 334; n++) {
      const pixel = Buffer.from([n % 256, Math.floor(n / 256) * 128, 0]);
      const ppm = Buffer.concat([Buffer.from(`P6\n${w} ${h}\n255\n`), Buffer.concat(Array(w * h).fill(pixel))]);
      await writeFile(path.join(framesDir, `f${String(n).padStart(3, '0')}.ppm`), ppm);
    }
    const source = path.join(temp, 'source.mkv');
    assert.equal((await defaultRunProcess('ffmpeg', ['-hide_banner','-loglevel','error','-framerate','30','-i',path.join(framesDir,'f%03d.ppm'),'-c:v','ffv1','-y',source])).code, 0);
    const project = path.join(temp, 'project'); const tools = createLocalTools();
    await tools.call('trial_init_project', { project_dir: project });
    const imported = await tools.call('trial_import_media', { project_dir: project, file_path: source });
    const composed = await tools.call('trial_compose_video', { project_dir: project, output_name: 'mapped.mp4', fps: 30, width: 720, height: 1280, segments: [{ file_path: imported.file_path, start_frame: 0, end_frame: 334, output_frames: 60 }] });
    const saved = JSON.parse(await readFile(composed.manifest_file, 'utf8'));
    assert.equal(saved.frame_mapping.length, 60);
    for (const j of [0,1,10,29,59]) assert.equal(saved.frame_mapping[j].source_frame, Math.floor(j * 334 / 60));
    assert.equal(composed.actual.video.frames, 60);
    assert.equal(composed.actual.audio, null);
    assert.equal(saved.audio_alignment.strategy, 'none');
    const selected = [0,1,10,29,59];
    const checked = await defaultRunProcess('ffmpeg', ['-hide_banner','-loglevel','error','-i',composed.output_file,'-vf',`select=${selected.map(j => `eq(n\\,${j})`).join('+')}`,'-fps_mode','passthrough','-y',path.join(temp,'checked-%d.ppm')]);
    assert.equal(checked.code, 0);
    for (let i = 0; i < selected.length; i++) {
      const ppm = await readFile(path.join(temp, `checked-${i+1}.ppm`));
      const headerEnd = ppm.indexOf(Buffer.from('255\n')) + 4;
      const offset = headerEnd + ((640 * 720 + 360) * 3);
      const expected = Math.floor(selected[i] * 334 / 60);
      assert.ok(Math.abs(ppm[offset] - expected % 256) <= 8, `frame ${selected[i]} red channel maps to source ${expected}`);
      assert.ok(Math.abs(ppm[offset+1] - Math.floor(expected / 256) * 128) <= 8, `frame ${selected[i]} green channel maps to source ${expected}`);
    }
    const motion = await tools.call('trial_prepare_motion', { project_dir: project, file_path: imported.file_path, output_name: 'motion.mp4', start_frame: 0, end_frame: 334, target_seconds: 4, fps: 30 });
    assert.equal(motion.actual.video.frames, 120);
    assert.equal(motion.actual.video.width, 16);
    assert.equal(motion.actual.video.height, 24);
    assert.equal(motion.actual.audio.codec, 'aac');
    assert.equal(motion.actual.audio.sample_rate, 48000);
    assert.ok(Math.abs(motion.actual.duration - 4) < 0.05);
    const decodedAudio = path.join(temp, 'motion-audio.f32');
    assert.equal((await defaultRunProcess('ffmpeg', ['-hide_banner','-loglevel','error','-i',motion.output_file,'-map','0:a:0','-f','f32le','-ac','2','-ar','48000','-y',decodedAudio])).code, 0);
    const pcm = await readFile(decodedAudio);
    assert.ok(pcm.length >= 4 * 48000 * 2 * 4 * 0.99);
    assert.ok(pcm.length <= 4 * 48000 * 2 * 4 * 1.01);
    for (let i = 0; i < pcm.length; i += 4) assert.ok(Math.abs(pcm.readFloatLE(i)) < 0.0001, `sample ${i / 4} is silent`);
    const motionManifest = JSON.parse(await readFile(motion.manifest_file, 'utf8'));
    assert.equal(motionManifest.frame_mapping[119].source_frame, Math.floor(119 * 334 / 120));
    assert.equal(motionManifest.source.sha256, imported.sha256);
    assert.equal(motionManifest.visual_review, 'required');
    assert.equal(motionManifest.audio_alignment.strategy, 'synthetic_silence');
    assert.equal(motionManifest.audio_alignment.sample_rate, 48000);
    assert.equal(motionManifest.audio_alignment.channels, 2);
    assert.equal(motionManifest.audio_alignment.content_sync_verified, false);
  } finally { await rm(temp, { recursive: true, force: true }); }
});

test('probe validates real media and runs argv without shell', async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'trial-probe-'));
  try {
    const project = path.join(temp, 'project');
    const source = path.join(temp, 'source.mp4');
    await writeFile(source, 'fake-video');
    const calls = [];
    const tools = createLocalTools({ hypitCommand: 'fake-hypit', runProcess: async (command, args) => {
      calls.push({ command, args });
      return { code: 0, stdout: JSON.stringify({ streams: [{ codec_type: 'video', width: 720, height: 1280 }], format: { duration: '1' } }) };
    } });
    await tools.call('trial_init_project', { project_dir: project });
    const imported = await tools.call('trial_import_media', { project_dir: project, file_path: source });
    const probe = await tools.call('trial_probe_media', { project_dir: project, file_path: imported.file_path });
    assert.equal(probe.media_kind, 'video');
    assert.equal(probe.duration, 1);
    assert.equal(probe.video.width, 720);
    assert.ok(calls.some(call => call.args.includes('media') && call.args.includes('probe')));
    const missingDuration = createLocalTools({ runProcess: async () => ({ code: 0, stdout: JSON.stringify({ streams: [{ codec_type: 'video', codec_name: 'h264', width: 720, height: 1280 }], format: { format_name: 'mov,mp4,m4a,3gp,3g2,mj2' } }) }) });
    await assert.rejects(missingDuration.call('trial_probe_media', { project_dir: project, file_path: imported.file_path }), /media probe failed/);
  } finally { await rm(temp, { recursive: true, force: true }); }
});

test('real still images probe without invented duration and cannot become motion sources', async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'trial-still-probe-'));
  try {
    const project = path.join(temp, 'project');
    const tools = createLocalTools({ hypitCommand: 'fake-hypit', runProcess: async (command, args, options) =>
      command === 'fake-hypit' ? { code: 0, stdout: '{}' } : defaultRunProcess(command, args, options) });
    await tools.call('trial_init_project', { project_dir: project });
    for (const ext of ['png', 'jpg', 'webp']) {
      const source = path.join(temp, `still.${ext}`);
      assert.equal((await defaultRunProcess('ffmpeg', ['-hide_banner','-loglevel','error','-f','lavfi','-i','color=c=red:s=16x16','-frames:v','1','-y',source])).code, 0);
      const imported = await tools.call('trial_import_media', { project_dir: project, file_path: source });
      const probed = await tools.call('trial_probe_media', { project_dir: project, file_path: imported.file_path });
      assert.equal(probed.media_kind, 'image', ext);
      assert.equal(probed.duration, null, ext);
      assert.equal(probed.video.width, 16, ext);
      await assert.rejects(tools.call('trial_prepare_motion', { project_dir: project, file_path: imported.file_path, output_name: `motion-${ext}.mp4`, start_frame: 0, end_frame: 1, target_seconds: 4, fps: 30 }), /source has no video/);
      await assert.rejects(tools.call('trial_compose_video', { project_dir: project, output_name: `compose-${ext}.mp4`, fps: 30, width: 720, height: 1280, segments: [{ file_path: imported.file_path, start_frame: 0, end_frame: 1, output_frames: 30 }] }), /source has no video/);
    }
  } finally { await rm(temp, { recursive: true, force: true }); }
});

test('MCP lists fixed tools and rejects arbitrary names', async () => {
  const dispatch = createMcpDispatcher();
  const init = await dispatch({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
  assert.equal(init.result.serverInfo.name, 'lampstage-local-video-trial');
  const metadata = JSON.parse(await readFile(new URL('../../.codebuddy-plugin/plugin.json', import.meta.url), 'utf8'));
  assert.equal(init.result.serverInfo.version, metadata.version);
  const listed = await dispatch({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  assert.ok(listed.result.tools.some(x => x.name === 'trial_extract_frames'));
  assert.equal(listed.result.tools.find(x => x.name === 'trial_extract_frames').inputSchema.properties.output_name.pattern, '^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$');
  assert.equal(listed.result.tools.find(x => x.name === 'trial_compose_video').inputSchema.properties.output_name.pattern, '^[A-Za-z0-9][A-Za-z0-9._-]{0,59}\\.mp4$');
  const unknown = await dispatch({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'shell', arguments: { command: 'whoami' } } });
  assert.equal(unknown.result.isError, true);
});

test('managed Hypit prefix launches public bin through Node without cmd shell', async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'trial-managed-'));
  const oldLocal = process.env.LOCALAPPDATA, oldApp = process.env.APPDATA;
  try {
    process.env.LOCALAPPDATA = temp; process.env.APPDATA = path.join(temp, 'empty');
    const modules = path.join(temp, 'LampstageTrial', 'runtime', 'hypit-0.2.17', 'node_modules');
    const binDir = path.join(modules, '.bin');
    const pkgDir = path.join(modules, '@hypit', 'hypit');
    await mkdir(binDir, { recursive: true }); await mkdir(path.join(pkgDir, 'bin'), { recursive: true });
    await writeFile(path.join(binDir, 'hypit.cmd'), 'shim');
    await writeFile(path.join(pkgDir, 'package.json'), JSON.stringify({ name: '@hypit/hypit', version: '0.2.17', bin: { hypit: './bin/hypit.mjs' } }));
    await writeFile(path.join(pkgDir, 'bin', 'hypit.mjs'), '');
    const calls = [];
    const tools = createLocalTools({ runProcess: async (command, args, options) => {
      calls.push({ command, args, options });
      if (args.includes('--version')) return { code: 0, stdout: command.includes('ffmpeg') ? 'ffmpeg version 7.0' : command.includes('ffprobe') ? 'ffprobe version 7.0' : 'v22.20.0 0.2.17' };
      return { code: 1, stdout: '' };
    } });
    const result = await tools.call('trial_check_runtime', {});
    assert.equal(result.hypit_ok, true);
    const metadata = JSON.parse(await readFile(new URL('../../.codebuddy-plugin/plugin.json', import.meta.url), 'utf8'));
    assert.equal(result.expert_version, metadata.version);
    assert.ok(calls.some(c => c.command === process.execPath && c.args.some(a => a.endsWith('hypit.mjs'))));
    assert.ok(calls.every(c => !/cmd\.exe$/i.test(c.command)));
  } finally {
    if (oldLocal === undefined) delete process.env.LOCALAPPDATA; else process.env.LOCALAPPDATA = oldLocal;
    if (oldApp === undefined) delete process.env.APPDATA; else process.env.APPDATA = oldApp;
    await rm(temp, { recursive: true, force: true });
  }
});

test('integer-frame EDL yields exact 720x1280 video with audio', async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'trial-compose-'));
  try {
    const source = path.join(temp, 'source.mp4');
    const made = await defaultRunProcess('ffmpeg', ['-hide_banner','-loglevel','error','-f','lavfi','-i','testsrc2=size=64x96:rate=24:duration=2','-f','lavfi','-i','sine=frequency=440:duration=2','-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac','-shortest','-y',source]);
    assert.equal(made.code, 0);
    const project = path.join(temp, 'project'); const tools = createLocalTools();
    await tools.call('trial_init_project', { project_dir: project });
    const imported = await tools.call('trial_import_media', { project_dir: project, file_path: source });
    const probed = await tools.call('trial_probe_media', { project_dir: project, file_path: imported.file_path });
    assert.equal(probed.video.height, 96);
    const frames = await tools.call('trial_extract_frames', { project_dir: project, file_path: imported.file_path, output_name: 'sample', at_seconds: [0.25, 0.75] });
    assert.ok(frames.images.length >= 1);
    assert.equal(frames.source_sha256, imported.sha256);
    const out = await tools.call('trial_compose_video', { project_dir: project, output_name: 'edit.mp4', fps: 30, width: 720, height: 1280, segments: [{ file_path: imported.file_path, start_frame: 2, end_frame: 26, output_frames: 30 }], audio_file: imported.file_path });
    assert.equal(out.frames, 30);
    assert.equal(out.actual.video.frames, 30);
    assert.equal(out.actual.video.width, 720);
    assert.ok(out.actual.audio);
    assert.equal(out.visual_review, 'required');
    const manifest = JSON.parse(await readFile(out.manifest_file, 'utf8'));
    assert.equal(manifest.audio_alignment.strategy, 'full_track_from_zero');
    assert.equal(manifest.audio_alignment.content_sync_verified, false);
    const motion = await tools.call('trial_prepare_motion', { project_dir: project, file_path: imported.file_path, output_name: 'from-audible-source.mp4', start_frame: 0, end_frame: 24, target_seconds: 4, fps: 30 });
    assert.equal(motion.actual.audio.codec, 'aac');
    const motionManifest = JSON.parse(await readFile(motion.manifest_file, 'utf8'));
    assert.equal(motionManifest.audio_alignment.strategy, 'synthetic_silence');
    assert.equal(motionManifest.audio, null);
    const audioPcm = path.join(temp, 'audible-source-motion.f32');
    assert.equal((await defaultRunProcess('ffmpeg', ['-hide_banner','-loglevel','error','-i',motion.output_file,'-map','0:a:0','-f','f32le','-ac','2','-ar','48000','-y',audioPcm])).code, 0);
    const samples = await readFile(audioPcm);
    assert.ok(samples.length >= 4 * 48000 * 2 * 4 * 0.99);
    assert.ok(samples.length <= 4 * 48000 * 2 * 4 * 1.01);
    for (let i = 0; i < samples.length; i += 4) assert.ok(Math.abs(samples.readFloatLE(i)) < 0.0001, 'original sine audio was not copied');
    const before = await readFile(out.output_file);
    await assert.rejects(tools.call('trial_compose_video', { project_dir: project, output_name: 'edit.mp4', fps: 30, width: 720, height: 1280, segments: [{ file_path: imported.file_path, start_frame: 2, end_frame: 26, output_frames: 30 }] }), /exists/i);
    assert.deepEqual(await readFile(out.output_file), before);
  } finally { await rm(temp, { recursive: true, force: true }); }
});

test('failed encode leaves no published output; short audio is rejected', async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'trial-publish-'));
  try {
    const project = path.join(temp, 'project');
    const source = path.join(temp, 'source.mp4');
    const shortAudio = path.join(temp, 'short.wav');
    assert.equal((await defaultRunProcess('ffmpeg', ['-hide_banner','-loglevel','error','-f','lavfi','-i','testsrc2=size=32x48:rate=30:duration=1','-c:v','libx264','-y',source])).code, 0);
    assert.equal((await defaultRunProcess('ffmpeg', ['-hide_banner','-loglevel','error','-f','lavfi','-i','sine=frequency=440:duration=0.2','-y',shortAudio])).code, 0);
    const calls = [];
    const tools = createLocalTools({ runProcess: async (command, args, options) => {
      calls.push({ command, args, options });
      if (command === 'ffmpeg' && args.includes('-framerate')) return { code: 1, stdout: '', stderr: 'Bearer secret-token-value' };
      return defaultRunProcess(command, args, options);
    } });
    await tools.call('trial_init_project', { project_dir: project });
    const imported = await tools.call('trial_import_media', { project_dir: project, file_path: source });
    const importedAudio = await tools.call('trial_import_media', { project_dir: project, file_path: shortAudio });
    const base = { project_dir: project, output_name: 'failed.mp4', fps: 30, width: 720, height: 1280, segments: [{ file_path: imported.file_path, start_frame: 0, end_frame: 30, output_frames: 30 }] };
    await assert.rejects(tools.call('trial_compose_video', base), /command failed/);
    await assert.rejects(readFile(path.join(project, 'outputs', 'failed.mp4')));
    await assert.rejects(readFile(path.join(project, 'outputs', 'failed.mp4.edl.json')));
    await assert.rejects(tools.call('trial_compose_video', { ...base, output_name: 'short.mp4', audio_file: importedAudio.file_path }), /audio.*short/i);
    await assert.rejects(readFile(path.join(project, 'outputs', 'short.mp4')));
    const validationTools = createLocalTools({ runProcess: async (command, args, options) => {
      if (command === 'ffprobe' && args.at(-1).endsWith('candidate.mp4')) return { code: 0, stdout: JSON.stringify({ streams: [{ codec_type: 'video', width: 1, height: 1, nb_read_frames: '120' }], format: { duration: '4' } }) };
      return defaultRunProcess(command, args, options);
    } });
    await assert.rejects(validationTools.call('trial_prepare_motion', { project_dir: project, file_path: imported.file_path, output_name: 'bad-probe.mp4', start_frame: 0, end_frame: 30, target_seconds: 4, fps: 30 }), /output validation/i);
    await assert.rejects(readFile(path.join(project, 'outputs', 'bad-probe.mp4')));
    await assert.rejects(readFile(path.join(project, 'outputs', 'bad-probe.mp4.motion.json')));
    assert.ok(calls.some(c => c.command === 'ffmpeg' && c.options.cwd === project));
  } finally { await rm(temp, { recursive: true, force: true }); }
});
