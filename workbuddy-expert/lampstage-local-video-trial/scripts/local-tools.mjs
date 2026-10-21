import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, lstat, readFile, writeFile, copyFile, readdir, stat } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { link, rm } from 'node:fs/promises';
import { detectRuntime } from './trial-runtime.mjs';

const MAX_MEDIA = 2 * 1024 ** 3;
const MAX_OUTPUT_FRAMES = 30 * 60 * 5;
const mediaExt = new Set(['.mp4', '.mov', '.m4v', '.webm', '.mkv', '.wav', '.mp3', '.m4a', '.png', '.jpg', '.jpeg', '.webp']);
const schemas = {
  trial_check_runtime: { type: 'object', properties: {}, additionalProperties: false },
  trial_init_project: { type: 'object', properties: { project_dir: { type: 'string' } }, required: ['project_dir'], additionalProperties: false },
  trial_import_media: { type: 'object', properties: { project_dir: { type: 'string' }, file_path: { type: 'string' } }, required: ['project_dir', 'file_path'], additionalProperties: false },
  trial_probe_media: { type: 'object', properties: { project_dir: { type: 'string' }, file_path: { type: 'string' } }, required: ['project_dir', 'file_path'], additionalProperties: false },
  trial_extract_frames: { type: 'object', properties: { project_dir: { type: 'string' }, file_path: { type: 'string' }, output_name: { type: 'string', description: '项目 frames 下的新目录名；只填名称，不含路径、模板或扩展名', pattern: '^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$' }, at_seconds: { type: 'array', items: { type: 'number', minimum: 0 }, minItems: 1, maxItems: 12 }, start_seconds: { type: 'number', minimum: 0 }, end_seconds: { type: 'number', minimum: 0 }, every_seconds: { type: 'number', exclusiveMinimum: 0 }, contact_sheet: { type: 'boolean' } }, required: ['project_dir', 'file_path', 'output_name'], additionalProperties: false },
  trial_compose_video: { type: 'object', properties: { project_dir: { type: 'string' }, output_name: { type: 'string', description: '项目 outputs 下的新文件名，必须以 .mp4 结尾，例如 final.mp4', pattern: '^[A-Za-z0-9][A-Za-z0-9._-]{0,59}\\.mp4$' }, fps: { type: 'integer', const: 30 }, width: { type: 'integer', const: 720 }, height: { type: 'integer', const: 1280 }, segments: { type: 'array', minItems: 1, maxItems: 24, items: { type: 'object', properties: { file_path: { type: 'string' }, start_frame: { type: 'integer', minimum: 0 }, end_frame: { type: 'integer', minimum: 1 }, output_frames: { type: 'integer', minimum: 1 } }, required: ['file_path', 'start_frame', 'end_frame', 'output_frames'], additionalProperties: false } }, audio_file: { type: 'string', description: '项目内已对齐最终时间线的完整音轨，从0秒播放；不会随片段EDL自动剪裁或重排，内容同步需人工验收' } }, required: ['project_dir', 'output_name', 'segments', 'fps', 'width', 'height'], additionalProperties: false },
  trial_prepare_motion: { type: 'object', description: '生成动作参考视频，附带合成 AAC 静音参考轨；不会复制原片音频，也不是交付音轨。', properties: { project_dir: { type: 'string' }, file_path: { type: 'string' }, output_name: { type: 'string', description: '项目 outputs 下的新文件名，必须以 .mp4 结尾，例如 motion.mp4', pattern: '^[A-Za-z0-9][A-Za-z0-9._-]{0,59}\\.mp4$' }, start_frame: { type: 'integer', minimum: 0 }, end_frame: { type: 'integer', minimum: 1 }, target_seconds: { type: 'integer', enum: [4,5,6,8] }, fps: { type: 'integer', const: 30 } }, required: ['project_dir', 'file_path', 'output_name', 'start_frame', 'end_frame', 'target_seconds', 'fps'], additionalProperties: false },
  trial_hypit_plan: { type: 'object', properties: { project_dir: { type: 'string' }, run_file: { type: 'string' }, runtime_dir: { type: 'string' } }, required: ['project_dir', 'run_file', 'runtime_dir'], additionalProperties: false },
  trial_hypit_status: { type: 'object', properties: { project_dir: { type: 'string' }, build_id: { type: 'string' }, runtime_dir: { type: 'string' } }, required: ['project_dir', 'build_id', 'runtime_dir'], additionalProperties: false },
};
export const toolCatalog = Object.entries(schemas).map(([name, inputSchema]) => ({ name, description: ({ trial_check_runtime: '检查本机 Node、FFmpeg 和 Hypit 可用性', trial_init_project: '在指定绝对路径新建试用项目', trial_import_media: '把明确指定的媒体复制进项目并记录哈希', trial_probe_media: '检查项目媒体的真实流和 Hypit 媒体报告', trial_extract_frames: '抽取原片帧或接触表并回传图片', trial_compose_video: '按整数帧 EDL 合成本地候选视频', trial_prepare_motion: '按整数帧映射制作动作引导视频，附合成 AAC 静音轨供模型参考；非原音或交付音轨', trial_hypit_plan: '只读预检 Hypit 运行声明', trial_hypit_status: '只读查询既有 Hypit Build 状态' })[name], inputSchema }));

function fail(message) { throw new Error(message); }
function exact(args, schema) {
  if (!args || typeof args !== 'object' || Array.isArray(args)) fail('invalid arguments');
  for (const key of Object.keys(args)) if (!Object.hasOwn(schema.properties, key)) fail('invalid argument');
  for (const key of schema.required || []) if (args[key] === undefined) fail('missing argument');
}
function absolute(value) { if (typeof value !== 'string' || !path.isAbsolute(value) || value.includes('\0')) fail('absolute path required'); return path.resolve(value); }
function safeName(value) { if (typeof value !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(value) || value === '.' || value === '..') fail('invalid name'); return value; }
export async function readExpertVersion() {
  const file = fileURLToPath(new URL('../.codebuddy-plugin/plugin.json', import.meta.url));
  const metadata = JSON.parse(await readFile(file, 'utf8'));
  if (metadata?.name !== 'lampstage-local-video-trial' || !/^\d+\.\d+\.\d+$/.test(metadata.version)) fail('invalid expert metadata');
  return metadata.version;
}
function inside(root, value) { const rel = path.relative(root, value); if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) fail('file must be inside project'); return value; }
async function noSymlink(p) { let cur = path.parse(p).root; for (const part of p.slice(cur.length).split(path.sep).filter(Boolean)) { cur = path.join(cur, part); try { if ((await lstat(cur)).isSymbolicLink()) fail('symlink not allowed'); } catch (e) { if (e.code !== 'ENOENT') throw e; } } }
async function projectRoot(value) { const root = absolute(value); const markerPath = path.join(root, '.lampstage-trial', 'project.json'); await noSymlink(markerPath); const marker = JSON.parse(await readFile(markerPath, 'utf8').catch(() => fail('trial project marker missing'))); if (marker.format !== 1) fail('invalid project marker'); return root; }
async function projectFile(root, value) { const file = inside(root, absolute(value)); await noSymlink(file); const info = await stat(file).catch(() => fail('file missing')); if (!info.isFile() || info.size > MAX_MEDIA) fail('invalid media file'); if (!mediaExt.has(path.extname(file).toLowerCase())) fail('media type not allowed'); return file; }
async function digest(file) { const hash = createHash('sha256'); for await (const chunk of createReadStream(file)) hash.update(chunk); return hash.digest('hex'); }
function parseJson(stdout) { try { return JSON.parse(stdout); } catch { fail('media command returned invalid JSON'); } }
function redactExternal(value, depth = 0) {
  if (depth > 12) return '[truncated]';
  if (Array.isArray(value)) return value.slice(0, 1000).map(item => redactExternal(item, depth + 1));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).slice(0, 1000).map(([key, item]) => [key, /(?:api.?key|secret|token|password|authorization|cookie|credential)/i.test(key) ? '[redacted]' : redactExternal(item, depth + 1)]));
  if (typeof value === 'string') return value.replace(/https?:\/\/[^\s"']+/g, text => text.split('?')[0]).replace(/\bBearer\s+\S+/gi, 'Bearer [redacted]');
  return value;
}
function publicError(e) { if (e?.code === 'EEXIST') return 'output or project already exists'; const m = String(e?.message || e); return /^(invalid|missing|absolute|file |media |trial |project |symlink|output |runtime |Hypit |FFmpeg |Node |source |audio |too many|duration |command )/i.test(m) ? m : 'local tool failed'; }
export async function defaultRunProcess(command, args, { timeoutMs = 120000, cwd } = {}) {
  if (typeof command !== 'string' || !Array.isArray(args)) fail('invalid command');
  return await new Promise((resolve, reject) => {
    const child = spawn(command, args, { shell: false, cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, NO_COLOR: '1' } });
    let stdout = ''; let stderr = '';
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.stdout.on('data', b => { stdout += b; if (stdout.length > 8_000_000) child.kill(); });
    child.stderr.on('data', b => { stderr += b; if (stderr.length > 1_000_000) child.kill(); });
    child.on('error', e => { clearTimeout(timer); reject(e); });
    child.on('close', code => { clearTimeout(timer); resolve({ code, stdout, stderr }); });
  });
}
async function resolveHypitBin(launcher) {
  const shims = path.isAbsolute(launcher) ? [launcher] : (process.env.PATH || '').split(path.delimiter).map(dir => path.join(dir, launcher));
  for (const shim of shims) {
    for (const pkgPath of [path.join(path.dirname(shim), 'node_modules', '@hypit', 'hypit', 'package.json'), path.join(path.dirname(shim), '..', '@hypit', 'hypit', 'package.json')]) {
      try {
        await stat(shim); await noSymlink(pkgPath);
        const pkg = JSON.parse(await readFile(pkgPath, 'utf8'));
        const bin = typeof pkg.bin === 'string' ? pkg.bin : pkg.bin?.hypit;
        if (pkg.name !== '@hypit/hypit' || pkg.version !== '0.2.17' || typeof bin !== 'string') continue;
        const entry = path.resolve(path.dirname(pkgPath), bin);
        inside(path.dirname(pkgPath), entry); await noSymlink(entry); await stat(entry);
        return { command: process.execPath, prefix: [entry] };
      } catch { /* 下一个公开包声明 */ }
    }
  }
  fail('Hypit unavailable');
}
async function locateHypit(runProcess) {
  const runtime = await detectRuntime({ execute: async (file, args, opts) => {
    if (/\bhypit(?:\.cmd)?$/i.test(file)) {
      try { const target = await resolveHypitBin(file); return runProcess(target.command, [...target.prefix, ...args], { timeoutMs: opts.timeout, cwd: opts.cwd }); } catch { return { code: 1, stdout: '', stderr: '' }; }
    }
    return runProcess(file, args, { timeoutMs: opts.timeout, cwd: opts.cwd });
  } });
  if (!runtime.hypit.ok) fail('Hypit unavailable');
  return resolveHypitBin(runtime.hypit.path);
}
function streamsFromProbe(data) {
  const streams = Array.isArray(data.streams) ? data.streams : [];
  const video = streams.find(s => s.codec_type === 'video');
  const audio = streams.find(s => s.codec_type === 'audio');
  const stillFormats = { png_pipe: 'png', jpeg_pipe: 'mjpeg', webp_pipe: 'webp' };
  const stillCodec = stillFormats[data.format?.format_name];
  const isStillImage = Boolean(video && !audio && stillCodec && stillCodec === video.codec_name);
  const duration = Number(data.format?.duration ?? video?.duration ?? audio?.duration);
  if (!isStillImage && (!Number.isFinite(duration) || duration <= 0 || !video && !audio)) fail('media probe failed');
  if (video && (!Number.isInteger(video.width) || !Number.isInteger(video.height) || video.width < 1 || video.height < 1)) fail('media video stream invalid');
  return { media_kind: isStillImage ? 'image' : video ? 'video' : 'audio', duration: isStillImage ? null : duration, video: video ? { width: video.width, height: video.height, codec: video.codec_name ?? null, frame_rate: video.avg_frame_rate ?? video.r_frame_rate ?? null, frames: Number(video.nb_read_frames ?? video.nb_frames) || null } : null, audio: audio ? { codec: audio.codec_name ?? null, sample_rate: Number(audio.sample_rate) || null, channels: Number(audio.channels) || null } : null };
}
export function createLocalTools({ runProcess = defaultRunProcess, hypitCommand, hypitArgs = [], ffmpegCommand = 'ffmpeg', ffprobeCommand = 'ffprobe' } = {}) {
  async function execute(command, args, timeoutMs, cwd = process.cwd()) { const r = await runProcess(command, args, { timeoutMs, cwd }); if (r.code !== 0) fail('command failed'); return r; }
  async function hypit(args, cwd) { const target = hypitCommand ? { command: hypitCommand, prefix: hypitArgs } : await locateHypit(runProcess); return execute(target.command, [...target.prefix, ...args], 120000, cwd); }
  async function ffprobe(file, count = false) { const args = ['-v', 'error', ...(count ? ['-count_frames'] : []), '-show_streams', '-show_format', '-of', 'json', file]; return streamsFromProbe(parseJson((await execute(ffprobeCommand, args, 120000, path.dirname(file))).stdout)); }
  async function renderMapped({ root, output, segments, audio, width, height, kind }) {
    const manifestFile = `${output}.${kind === 'motion' ? 'motion' : 'edl'}.json`;
    for (const p of [output, manifestFile]) { await noSymlink(p); try { await lstat(p); fail('output exists'); } catch (e) { if (e.code !== 'ENOENT') throw e; } }
    const sourceInfo = []; let total = 0, decodedPixels = 0;
    for (const s of segments) {
      if (!s || Object.keys(s).some(k => !['file_path','start_frame','end_frame','output_frames'].includes(k))) fail('invalid segment');
      const file = await projectFile(root, s.file_path); const media = await ffprobe(file, true);
      if (media.media_kind !== 'video') fail('source has no video');
      const frameRateParts = String(media.video.frame_rate || '').split('/').map(Number);
      const sourceFps = frameRateParts.length === 2 && frameRateParts[1] > 0 ? frameRateParts[0] / frameRateParts[1] : Number(media.video.frame_rate);
      if (!(sourceFps > 0 && sourceFps <= 240) || ![s.start_frame,s.end_frame,s.output_frames].every(Number.isInteger) || s.start_frame < 0 || s.end_frame <= s.start_frame || s.output_frames < 1 || s.output_frames > MAX_OUTPUT_FRAMES) fail('invalid segment frames');
      if (media.video.frames !== null && s.end_frame > media.video.frames) fail('source frame range exceeds media');
      if (s.end_frame - s.start_frame > MAX_OUTPUT_FRAMES) fail('too many source frames');
      if (media.video.width > 4096 || media.video.height > 4096) fail('source resolution exceeds limit');
      decodedPixels += (s.end_frame - s.start_frame) * media.video.width * media.video.height;
      if (decodedPixels > 1_000_000_000) fail('source decode budget exceeded');
      total += s.output_frames; if (total > MAX_OUTPUT_FRAMES) fail('too many output frames');
      sourceInfo.push({ file_path: file, sha256: await digest(file), start_frame: s.start_frame, end_frame: s.end_frame, output_frames: s.output_frames, source_fps: sourceFps, source_media: media });
    }
    if (total * width * height > 1_000_000_000) fail('output pixel budget exceeded');
    if (audio && audio.duration_seconds + 0.15 < total / 30) fail('audio track too short for final timeline');
    if (kind === 'motion' && (sourceInfo[0].source_media.video.width !== width || sourceInfo[0].source_media.video.height !== height)) fail('invalid motion size');
    const temp = path.join(root, '.lampstage-trial', `work-${randomUUID()}`);
    await mkdir(temp);
    const tempVideo = path.join(temp, 'candidate.mp4');
    const tempManifest = path.join(temp, 'manifest.json');
    const mapping = []; let destIndex = 0;
    try {
      for (let i = 0; i < sourceInfo.length; i++) {
        const s = sourceInfo[i]; const count = s.end_frame - s.start_frame;
        const sourcePattern = path.join(temp, `source-${i}-%06d.png`);
        await execute(ffmpegCommand, ['-hide_banner','-loglevel','error','-nostdin','-n','-i',s.file_path,'-vf',`trim=start_frame=${s.start_frame}:end_frame=${s.end_frame},setpts=N/(30*TB)`,'-fps_mode','passthrough','-frames:v',String(count),'-start_number','0',sourcePattern], 600000, root);
        const extracted = (await readdir(temp)).filter(name => name.startsWith(`source-${i}-`) && name.endsWith('.png'));
        if (extracted.length !== count) fail('source frame extraction mismatch');
        for (let j = 0; j < s.output_frames; j++) {
          const selected = Math.floor(j * count / s.output_frames);
          const sourceFrameFile = path.join(temp, `source-${i}-${String(selected).padStart(6,'0')}.png`);
          const targetFrameFile = path.join(temp, `output-${String(destIndex).padStart(6,'0')}.png`);
          await link(sourceFrameFile, targetFrameFile);
          mapping.push({ output_frame: destIndex, segment_index: i, source_frame: s.start_frame + selected });
          destIndex++;
        }
      }
      const ffargs = ['-hide_banner','-loglevel','error','-nostdin','-n','-framerate','30','-start_number','0','-i',path.join(temp,'output-%06d.png')];
      if (audio) ffargs.push('-i', audio.file_path);
      else if (kind === 'motion') ffargs.push('-f','lavfi','-i','anullsrc=r=48000:cl=stereo');
      if (kind === 'compose') ffargs.push('-vf',`scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,setsar=1`);
      ffargs.push('-map','0:v:0');
      if (audio) ffargs.push('-map','1:a:0','-c:a',audio.codec === 'aac' ? 'copy' : 'aac','-t',String(total/30));
      else if (kind === 'motion') ffargs.push('-map','1:a:0','-c:a','aac','-ar','48000','-ac','2','-t',String(total/30));
      else ffargs.push('-an');
      ffargs.push('-c:v','libx264','-pix_fmt','yuv420p','-r','30','-frames:v',String(total),'-movflags','+faststart',tempVideo);
      await execute(ffmpegCommand, ffargs, 600000, root);
      const actual = await ffprobe(tempVideo, true);
      if (!actual.video || actual.video.width !== width || actual.video.height !== height || actual.video.frames !== total || Boolean(audio || kind === 'motion') !== Boolean(actual.audio)) fail('output validation failed');
      if (kind === 'motion' && (actual.audio.codec !== 'aac' || actual.audio.sample_rate !== 48000 || actual.audio.channels !== 2)) fail('output validation failed');
      if (Math.abs(actual.duration - total/30) > 0.15) fail('output duration mismatch');
      const sha256 = await digest(tempVideo);
      const audioAlignment = kind === 'motion' ? { strategy: 'synthetic_silence', sample_rate: 48000, channels: 2, content_sync_verified: false, purpose: '仅供动作模型参考；合成静音并非原片声音，也不是交付音轨。' } : audio ? { strategy: 'full_track_from_zero', edl_audio_retiming: false, content_sync_verified: false, note: '音轨应由用户预先对齐最终时间线；仅检查长度，内容同步需人工验收。' } : { strategy: 'none', content_sync_verified: false };
      const manifest = { format: 1, kind, sampling: 'floor(j * (end_frame - start_frame) / output_frames); end_frame exclusive', output_file: output, output_sha256: sha256, fps: 30, width, height, frames: total, duration_seconds: total/30, sources: sourceInfo, source: kind === 'motion' ? sourceInfo[0] : undefined, frame_mapping: mapping, audio, audio_alignment: audioAlignment, actual, visual_review: 'required' };
      await writeFile(tempManifest, JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' });
      // 最终路径只通过硬链接发布；先发布清单，视频最后发布，失败时不会留下半成品视频。
      await link(tempManifest, manifestFile);
      try { await link(tempVideo, output); }
      catch (e) {
        const [created, current] = await Promise.all([stat(tempManifest), stat(manifestFile).catch(() => null)]);
        if (current && current.dev === created.dev && current.ino === created.ino) await rm(manifestFile, { force: true });
        throw e;
      }
      return { output_file: output, manifest_file: manifestFile, sha256, frames: total, actual, edl: sourceInfo, audio, visual_review: 'required' };
    } finally { inside(path.join(root, '.lampstage-trial'), temp); await noSymlink(temp); await rm(temp, { recursive: true, force: true }); }
  }
  async function call(name, args = {}) {
    const schema = schemas[name]; if (!schema) fail('unknown tool'); exact(args, schema);
    if (name === 'trial_check_runtime') {
      let hypitVersion = null, ffmpegOk = false, ffprobeOk = false;
      try { const target = hypitCommand ? { command: hypitCommand, prefix: hypitArgs } : await locateHypit(runProcess); const r = await execute(target.command, [...target.prefix, '--version']); hypitVersion = (r.stdout || '').match(/\b0\.2\.17\b/) ? '0.2.17' : null; } catch {}
      try { await execute(ffmpegCommand, ['-version']); ffmpegOk = true; } catch {}
      try { await execute(ffprobeCommand, ['-version']); ffprobeOk = true; } catch {}
      const [major, minor] = process.versions.node.split('.').map(Number);
      return { expert_version: await readExpertVersion(), tool_contract_version: '0.1.7', motion_reference_audio: 'synthetic_silence_aac_48000_stereo', node: process.versions.node, node_ok: major > 22 || major === 22 && minor >= 15, hypit_version: hypitVersion, hypit_ok: hypitVersion === '0.2.17', ffmpeg_ok: ffmpegOk, ffprobe_ok: ffprobeOk };
    }
    if (name === 'trial_init_project') {
      const root = absolute(args.project_dir); await noSymlink(root);
      await mkdir(root); // 已有目录必须拒绝
      await mkdir(path.join(root, '.lampstage-trial'));
      for (const dir of ['assets', 'frames', 'outputs']) await mkdir(path.join(root, dir));
      await writeFile(path.join(root, '.lampstage-trial', 'project.json'), JSON.stringify({ format: 1, created_at: new Date().toISOString() }) + '\n', { flag: 'wx' });
      return { project_dir: root, marker: path.join(root, '.lampstage-trial', 'project.json') };
    }
    const root = await projectRoot(args.project_dir);
    if (name === 'trial_import_media') {
      const source = absolute(args.file_path); await noSymlink(source);
      const info = await stat(source).catch(() => fail('source file missing'));
      if (!info.isFile() || info.size < 1 || info.size > MAX_MEDIA) fail('invalid source media');
      const ext = path.extname(source).toLowerCase(); const base = path.basename(source).toLowerCase();
      if (!mediaExt.has(ext) || /(^|[._-])(env|key|secret|token|credential)([._-]|$)/i.test(base)) fail('media type not allowed');
      const sourceHash = await digest(source);
      const stem = path.basename(source, ext).normalize('NFKD').replace(/[^A-Za-z0-9_-]/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'media';
      const target = path.join(root, 'assets', safeName(`${stem}-${sourceHash.slice(0, 12)}${ext}`));
      await noSymlink(target); await copyFile(source, target, 1);
      const copiedHash = await digest(target); if (copiedHash !== sourceHash) fail('source changed during import');
      return { file_path: target, sha256: copiedHash, bytes: info.size, source_path: source };
    }
    if (name === 'trial_probe_media') {
      const file = await projectFile(root, args.file_path); const real = await ffprobe(file);
      const report = redactExternal(parseJson((await hypit(['media', 'probe', file, '--json'], root)).stdout));
      return { file_path: file, sha256: await digest(file), ...real, hypit: report };
    }
    if (name === 'trial_extract_frames') {
      const output = path.join(root, 'frames', safeName(args.output_name)); await noSymlink(output);
      const file = await projectFile(root, args.file_path); const probe = await ffprobe(file);
      if (probe.media_kind !== 'video') fail('media has no video');
      try { await lstat(output); fail('output exists'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
      let choice = [];
      if (Array.isArray(args.at_seconds)) { if (!args.at_seconds.length || args.at_seconds.length > 12 || !args.at_seconds.every(n => Number.isFinite(n) && n >= 0 && n < probe.duration)) fail('invalid frame times'); choice = ['--at', args.at_seconds.join(',')]; }
      else if (Number.isFinite(args.start_seconds) && Number.isFinite(args.end_seconds) && Number.isFinite(args.every_seconds) && args.start_seconds >= 0 && args.end_seconds > args.start_seconds && args.end_seconds <= probe.duration && args.every_seconds >= 0.25 && Math.ceil((args.end_seconds - args.start_seconds) / args.every_seconds) <= 12) choice = ['--start', String(args.start_seconds), '--end', String(args.end_seconds), '--every', String(args.every_seconds)];
      else fail('invalid frame selection');
      const mode = args.contact_sheet ? 'tiles' : 'frames';
      const command = ['media', mode, file, ...choice, '--to', output, '--json'];
      const report = redactExternal(parseJson((await hypit(command, root)).stdout));
      const names = await readdir(output); const images = []; let total = 0;
      for (const filename of names.sort()) {
        if (!/\.(png|jpe?g|webp)$/i.test(filename)) continue;
        const imagePath = path.join(output, filename); await noSymlink(imagePath); const bytes = await readFile(imagePath);
        if (bytes.length > 5_000_000 || total + bytes.length > 10_000_000) fail('output images exceed MCP limit');
        total += bytes.length; images.push({ type: 'image', data: bytes.toString('base64'), mimeType: /\.png$/i.test(filename) ? 'image/png' : /\.webp$/i.test(filename) ? 'image/webp' : 'image/jpeg' });
      }
      if (!images.length) fail('output images missing');
      return { output_dir: output, source_sha256: await digest(file), command: command.map((v,i) => i === 2 ? '[project media]' : v), report, image_count: images.length, images };
    }
    if (name === 'trial_hypit_plan' || name === 'trial_hypit_status') {
      const runtime = absolute(args.runtime_dir); await noSymlink(runtime);
      if (name === 'trial_hypit_plan') {
        const run = inside(root, absolute(args.run_file)); await noSymlink(run);
        if (path.extname(run).toLowerCase() !== '.svrun') fail('invalid run file'); await stat(run);
        return { report: redactExternal(parseJson((await hypit(['plan', run, '--runtime', runtime, '--workspace', root, '--json'], root)).stdout)) };
      }
      if (typeof args.build_id !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(args.build_id)) fail('invalid build id');
      return { report: redactExternal(parseJson((await hypit(['status', args.build_id, '--runtime', runtime, '--workspace', root, '--json'], root)).stdout)) };
    }
    if (name === 'trial_compose_video') {
      if (args.fps !== 30 || args.width !== 720 || args.height !== 1280) fail('invalid output specification');
      const segments = args.segments; if (!Array.isArray(segments) || !segments.length || segments.length > 24) fail('invalid segments');
      const output = path.join(root, 'outputs', safeName(args.output_name)); if (path.extname(output).toLowerCase() !== '.mp4') fail('invalid output name');
      let audio = null;
      if (args.audio_file !== undefined) { const file = await projectFile(root, args.audio_file); const p = await ffprobe(file); if (!p.audio) fail('audio file has no audio'); audio = { file_path: file, sha256: await digest(file), codec: p.audio.codec, duration_seconds: p.duration }; }
      return renderMapped({ root, output, segments, audio, width: 720, height: 1280, kind: 'compose' });
    }
    if (name === 'trial_prepare_motion') {
      if (args.fps !== 30 || ![4,5,6,8].includes(args.target_seconds)) fail('invalid motion specification');
      const file = await projectFile(root, args.file_path); const probe = await ffprobe(file, true);
      if (probe.media_kind !== 'video') fail('source has no video');
      const output = path.join(root, 'outputs', safeName(args.output_name)); if (path.extname(output).toLowerCase() !== '.mp4') fail('invalid output name');
      return renderMapped({ root, output, segments: [{ file_path: file, start_frame: args.start_frame, end_frame: args.end_frame, output_frames: args.target_seconds * 30 }], audio: null, width: probe.video.width, height: probe.video.height, kind: 'motion' });
    }
    fail('unknown tool');
  }
  return { call: async (name, args) => { try { return await call(name, args); } catch (e) { throw new Error(publicError(e)); } } };
}
