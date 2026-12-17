#!/usr/bin/env python3
"""Cut generation guide windows from a reference video according to edit/segment-plan.json.

For each segment: trim [start, end) of source time, optionally retime (slow-motion guide),
normalize to 30 fps H.264, and guarantee an AAC audio track (source audio when present,
48 kHz mono silence otherwise) so the six-reference app does not fail with KeyError 'waveform'.
Every window is hashed, probed and registered in records/assets.jsonl.

segment-plan.json minimum:
{
  "source": "inputs/reference.mp4",
  "segments": [
    {"id": "A", "source_window_s": [0.0, 1.6], "guide_retime": 2.5, "request_duration_s": 4},
    {"id": "B", "source_window_s": [1.2, 5.2], "guide_retime": 1.0, "request_duration_s": 6}
  ]
}
guide_retime > 1 slows the guide (setpts multiply; audio atempo chain). Existing outputs are refused.
"""

from __future__ import annotations

import argparse
from bisect import bisect_left
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import vrd_records as rec  # noqa: E402
import source_bindings as sb
import validate_plan
import review_contract as rc
from shot_timing import valid_guide_retime, valid_motion_counts, motion_frame_filter


def atempo_chain(factor: float) -> str:
    """Audio tempo filter for slowing by `factor` (atempo accepts 0.5-2.0 per stage)."""
    tempo = 1.0 / factor
    stages = []
    while tempo < 0.5:
        stages.append(0.5)
        tempo /= 0.5
    while tempo > 2.0:
        stages.append(2.0)
        tempo /= 2.0
    stages.append(tempo)
    return ",".join(f"atempo={s:.6f}" for s in stages)


def _motion_audio(start, duration, counts, fps):
    """相邻同速区只切一次。导引音轨分段对齐，交付仍直接使用源片原声。"""
    runs = []
    lo = 0
    for hi in range(1, len(counts)+1):
        if hi == len(counts) or counts[hi] != counts[lo]:
            runs.append((lo, hi))
            lo = hi
    graph = ['asplit=' + str(len(runs)) + ''.join(f'[a{i}]' for i in range(len(runs)))]
    for i, (lo, hi) in enumerate(runs):
        a, b = (start + n * duration / len(counts) for n in (lo, hi))
        seconds = (hi-lo) * counts[lo] / fps
        graph.append(f'[a{i}]atrim=start={a:.9f}:end={b:.9f},asetpts=PTS-STARTPTS,'
                     f'{atempo_chain(seconds/(b-a))},apad=whole_dur={seconds:.9f},'
                     f'atrim=duration={seconds:.9f},asetpts=PTS-STARTPTS[t{i}]')
    graph.append(''.join(f'[t{i}]' for i in range(len(runs))) + f'concat=n={len(runs)}:v=0:a=1')
    return ';'.join(graph)


def _motion_track(track, frame_count):
    """按截取后的原片帧号遮挡，重复高度合成一段，随后再变速和补帧。"""
    if len(track) != frame_count:
        raise ValueError('motion_mask_frame_count')
    filters = []
    start = 0
    for end in range(1, len(track) + 1):
        if end == len(track) or track[end] != track[start]:
            filters.append(f"drawbox=x=0:y=0:w=iw:h=2*ceil(ih*{track[start]}/2000):"
                           f"color=0x808080:t=fill:enable='between(n,{start},{end-1})',")
            start = end
    return ''.join(filters)


def encode_window(source: Path, segment: dict, out_dir: Path, fps: int) -> dict:
    if not sb.valid_motion_mask(segment):
        raise ValueError("invalid_motion_mask")
    sid = segment["id"]
    start, end = (float(x) for x in segment["source_window_s"])
    if end <= start:
        raise SystemExit(f"segment {sid}: end must be after start")
    retime = float(segment.get("guide_retime", 1.0))
    if retime <= 0:
        raise SystemExit(f"segment {sid}: guide_retime must be positive")
    mode = segment.get("short_shot_mode") or "slow_motion"
    if mode not in ("slow_motion", "tail_hold", "native_1x"):
        raise ValueError("invalid_short_shot_mode")
    req_dur = segment.get("request_duration_s")
    if req_dur is not None and not valid_guide_retime(end - start, req_dur, retime, mode=mode):
        raise ValueError("guide_binding_mismatch")
    dest = out_dir / f"guide_{sid}.mp4"
    if dest.exists():
        raise SystemExit(f"{dest} exists; refusing to overwrite (new inputs need a new file name)")

    source_has_audio = rec.has_audio(rec.probe(source))
    # 按实际 PTS 选择帧号；端点只容许六位小数序列化误差，不按输出 fps 裁掉源片末帧。
    from detect_shots import _probe_frame_times
    frame_times = _probe_frame_times(source)
    first_frame = bisect_left(frame_times, start - 0.00000051)
    end_frame = bisect_left(frame_times, end - 0.00000051)
    if first_frame >= end_frame:
        raise ValueError("empty_source_window")
    active_start = frame_times[first_frame]
    safe_end = min(end, frame_times[end_frame]) if end_frame < len(frame_times) else min(end, getattr(frame_times, "end_time_s", None) or end)
    duration = safe_end - active_start
    active_seconds = duration * retime
    frame_trim = f"trim=start_frame={first_frame}:end_frame={end_frame},"
    if 'motion_mask_top_permille' in segment:
        frame_trim += _motion_track(segment['motion_mask_top_permille'], end_frame - first_frame)
    if 'motion_frame_counts' in segment:
        counts = segment['motion_frame_counts']
        if (not valid_motion_counts(segment, req_dur) or fps != segment['fps']
                or len(counts) != end_frame-first_frame
                or any(abs(frame_times[first_frame+i] - active_start - duration*i/len(counts)) > 0.00001
                       for i in range(len(counts)))):
            raise ValueError('motion_frame_count_mismatch')
        out_seconds = float(req_dur)
        vfilter = frame_trim + motion_frame_filter(counts, fps)
    elif mode == "tail_hold":
        req_dur = segment.get("request_duration_s")
        if req_dur is None or float(req_dur) < active_seconds - 1e-6:
            raise ValueError("guide_binding_mismatch")
        out_seconds = float(req_dur)
        pad_seconds = max(0.0, out_seconds - active_seconds)
        vfilter = (
            frame_trim
            + f"setpts={retime:.15g}*(PTS-STARTPTS),fps={fps},"
            f"tpad=stop_mode=clone:stop_duration={pad_seconds + 0.15:.6f},"
            f"trim=duration={out_seconds:.6f},setpts=PTS-STARTPTS,format=yuv420p"
        )
    else:
        req_dur = segment.get("request_duration_s")
        out_seconds = float(req_dur) if req_dur is not None else (end - start) * retime
        vfilter = (
            frame_trim
            + f"setpts={retime:.15g}*(PTS-STARTPTS),fps={fps},"
            f"tpad=stop_mode=clone:stop_duration=0.25,"
            f"trim=duration={out_seconds:.6f},setpts=PTS-STARTPTS,format=yuv420p"
        )
    # 仅影响动作导引副本。按偶数行遮住原片顶部的服装装饰，保持构图、时序和原声。
    if 'motion_mask_top_pct' in segment:
        pct = segment['motion_mask_top_pct']
        vfilter += f",drawbox=x=0:y=0:w=iw:h=2*ceil(ih*{pct}/200):color=0x808080:t=fill"
    cmd = ["ffmpeg", "-v", "error", "-n", "-copyts", "-i", str(source)]
    if source_has_audio:
        afilter = (
            f"atrim=start={active_start:.6f}:end={safe_end:.6f},asetpts=PTS-STARTPTS"
            + ("" if retime == 1.0 else "," + atempo_chain(retime))
            + f",apad=whole_dur={out_seconds:.6f},atrim=duration={out_seconds:.6f}"
        )
        if 'motion_frame_counts' in segment:
            afilter = _motion_audio(active_start, duration, counts, fps)
        cmd += ["-filter_complex", f"[0:v:0]{vfilter}[v];[0:a:0]{afilter}[a]", "-map", "[v]", "-map", "[a]"]
    else:
        cmd += ["-f", "lavfi", "-t", f"{out_seconds:.6f}", "-i", "anullsrc=channel_layout=mono:sample_rate=48000",
                "-filter_complex", f"[0:v:0]{vfilter}[v]", "-map", "[v]", "-map", "1:a:0"]
    cmd += ["-c:v", "libx264", "-preset", "medium", "-crf", "17", "-c:a", "aac", "-b:a", "128k",
            "-t", f"{out_seconds:.6f}", "-movflags", "+faststart", str(dest)]
    if 'motion_mask_top_permille' in segment or 'motion_frame_counts' in segment:
        # 长轨迹通过标准输入传给 FFmpeg，避免 Windows 命令行长度限制。
        pos = cmd.index('-filter_complex')
        graph = cmd[pos + 1]
        cmd[pos:pos + 2] = ['-filter_complex_script', 'pipe:0']
        subprocess.run(cmd, input=graph.encode('utf-8'), check=True)
    else:
        subprocess.run(cmd, check=True)

    media = rec.probe(dest)
    if not rec.has_audio(media):
        raise SystemExit(f"{dest} has no audio after cutting; do not submit it")
    return {
        'file': dest,
        'media': media,
        'source_has_audio': source_has_audio,
        'active_duration_s': round(active_seconds, 6),
        'pad_hold_s': round(max(0.0, out_seconds - active_seconds), 6),
        'source_frame_range': [first_frame, end_frame],
        'effective_source_window_s': [active_start, safe_end],
    }


def cut(project: Path, source: Path, segment: dict, out_dir: Path, fps: int) -> dict:
    rec.require_research_profile(project)
    encoded = encode_window(source, segment, out_dir, fps)
    sid, dest, media = segment['id'], encoded['file'], encoded['media']
    start, end = segment['source_window_s']
    retime = segment.get('guide_retime', 1.0)
    source_has_audio = encoded['source_has_audio']
    source_asset = segment.get("source_asset_id", "asset-reference")
    asset = rec.register_asset(project, dest, asset_id=f"guide-{sid}", kind="video", role="motion",
                               origin="derived", parents=[source_asset], metadata={
                                   "source_window_s": [start, end], "guide_retime": retime,
                                   **{k: segment[k] for k in ('motion_mask_top_pct', 'motion_mask_top_permille') if k in segment},
                                   "audio": "source" if source_has_audio else "silent_aac_48k_mono", **media})
    rec.append(project, "jobs", {"job_id": f"cut-{sid}", "engine_step": "window_cutter", "state": "succeeded",
                                 "input_refs": [source_asset], "output_refs": [asset["path_or_source"]],
                                 "cost": {"amount": 0, "unit": "local_run", "kind": "internal",
                                          "evidence": "local ffmpeg"}})
    return {"segment": sid, "path": asset["path_or_source"], "sha256": asset["sha256"], "media": media}


def projection(plan):
    return {'source': plan['source']['file'], 'source_asset_id': plan['source']['asset_id'],
            'segments': [{'id': s['id'], 'request_duration_s': s['request_duration_s'],
                          **s['guide_spec']} for s in plan['segments']]}


def _is_initial_empty_segment_plan(existing: object, expected: dict) -> bool:
    """Allow syncing the initial empty segment-plan scaffold written by init_expert_project."""
    return (isinstance(existing, dict)
            and existing.get('segments') == []
            and existing.get('source') == expected.get('source')
            and existing.get('source_asset_id') == expected.get('source_asset_id')
            and set(existing) <= {'source', 'source_asset_id', 'segments', 'action_analysis_ref', 'deviation_from_analysis'})


def _json_file(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, allow_nan=False, indent=2), encoding='utf-8')


def _archive_existing_segment(project, revision, sid, entry):
    names = [
        f'inputs/guides/{revision}/guide_{sid}.mp4',
        f'inputs/guides/{revision}/guide_{sid}.probe.json',
        f'edit/guide-records/{revision}/{sid}.json',
    ]
    marker = 'old'
    for name in names:
        path = project / name
        if path.is_file():
            marker = rec.sha256_file(path)[:12]
            break
    root = project / 'edit/guide-history' / revision / f'{sid}-{marker}'
    suffix = 2
    while root.exists():
        root = project / 'edit/guide-history' / revision / f'{sid}-{marker}-{suffix}'
        suffix += 1
    root.mkdir(parents=True, exist_ok=True)
    for name in names:
        source = project / name
        if source.is_file():
            target = root / Path(name).name
            shutil.copy2(source, target)
    if entry is not None:
        (root / 'manifest-entry.json').write_text(
            json.dumps(entry, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def cut_expert(project, *, only=None, fps=None, out=None, plan=None, force_segment=None):
    """Publish immutable reviewed guides only after the entire selected batch verifies."""
    project = Path(project).resolve()
    with rec.project_lock(project), rc.evidence_read_session() as evidence_reads, sb.binding_read_session() as binding_reads:
        context_before = sb.context_files(project)
        current = rec.read_json_object(project / 'edit/production-plan.json')
        if current.get('schema') != 'vrd-production-plan@2':
            raise ValueError('legacy_plan_requires_revision')
        if rec.read_json_object(project / 'project.json').get('execution_profile') != 'lampstage_expert':
            raise ValueError('expert_project_required')
        outcome = validate_plan.validate(current, project)
        if not outcome['ok']:
            raise ValueError(outcome['errors'][0]['code'])
        expected = projection(current)
        projected_file = project / 'edit/segment-plan.json'
        sync_projected = False
        if projected_file.exists():
            existing_projected = rec.read_json_object(projected_file)
            if existing_projected != expected:
                if _is_initial_empty_segment_plan(existing_projected, expected):
                    sync_projected = True
                else:
                    raise ValueError('guide_binding_mismatch')
        else:
            sync_projected = True
        revision = current['revision_id']
        output_rel = 'inputs/guides/' + revision
        if (plan not in (None, 'edit/production-plan.json') or out not in (None, output_rel)):
            raise ValueError('guide_binding_mismatch')
        force_ids = set(force_segment or [])
        if force_ids and only is None:
            only = list(dict.fromkeys(force_segment))
        if force_ids and not force_ids <= set(only):
            raise ValueError('invalid_force_segment')
        segments = [s for s in current['segments'] if only is None or s['id'] in only]
        if (not segments or only is not None and (len(set(only)) != len(only)
                or set(only) != {s['id'] for s in segments})
                or any(s['id'] not in outcome['ready_for_review'] for s in segments)
                or fps is not None and any(fps != s['guide_spec']['fps'] for s in segments)):
            raise ValueError('guide_binding_mismatch')
        reviews = {s['id']: sb.latest_plan_review(project, current, s['id'])['event_id'] for s in segments}
        manifest_path = project / 'edit/guide-manifest.json'
        manifest = rec.read_json_object(manifest_path) if manifest_path.exists() else {
            'schema': 'vrd-guide-manifest@1', 'project_id': current['project_id'],
            'revision_id': revision, 'entries': []}
        if (manifest.get('schema') != 'vrd-guide-manifest@1'
                or manifest.get('project_id') != current['project_id'] or manifest.get('revision_id') != revision
                or not isinstance(manifest.get('entries'), list)):
            raise ValueError('guide_binding_mismatch')
        existing_entries = {e.get('segment_id'): e for e in manifest['entries'] if isinstance(e, dict)}
        for segment in segments:
            sid = segment['id']
            if sid in existing_entries and sid not in force_ids:
                raise ValueError('guide_already_exists')
            for name in (f'{output_rel}/guide_{sid}.mp4', f'{output_rel}/guide_{sid}.probe.json',
                         f'edit/guide-records/{revision}/{sid}.json'):
                path = (project / name).resolve()
                if not path.is_relative_to(project) or (path.exists() and sid not in force_ids):
                    raise ValueError('guide_already_exists')
        if force_ids:
            manifest['entries'] = [e for e in manifest['entries'] if e.get('segment_id') not in force_ids]
        source = sb.local(project, current['source']['file'])
        source_sha = current['source']['sha256']
        plan_sha = rec.canonical_hash(current)
        # Temporary outputs remain unusable unless the final manifest is atomically replaced.
        with tempfile.TemporaryDirectory(prefix='.guide-', dir=project) as temporary:
            staging = Path(temporary)
            frozen_source = staging / source.name
            shutil.copyfile(source, frozen_source)
            if rec.sha256_file(frozen_source) != source_sha or rec.sha256_file(source) != source_sha:
                raise ValueError('source_binding_mismatch')
            staged = []
            entries = []
            for segment in segments:
                sid, spec = segment['id'], segment['guide_spec']
                encoded = encode_window(
                    frozen_source,
                    {'id': sid, 'request_duration_s': segment['request_duration_s'], **spec},
                    staging,
                    spec['fps'],
                )
                dest = encoded['file']
                sha = rec.sha256_file(dest)
                media = sb.validate_guide_media(dest, segment)
                report = {'schema': 'vrd-guide-probe@1', 'sha256': sha, 'media': media, 'full_decode': 'pass'}
                probe = staging / f'guide_{sid}.probe.json'
                _json_file(probe, report)
                entry = {'schema': 'vrd-guide-entry@1', 'project_id': current['project_id'],
                         'revision_id': revision, 'segment_id': sid,
                         'file': f'{output_rel}/guide_{sid}.mp4', 'sha256': sha,
                         'source_sha256': source_sha, 'guide_spec_sha256': rec.canonical_hash(spec),
                         **spec, 'source_has_audio': encoded['source_has_audio'], 'guide_has_audio': True,
                         'active_duration_s': encoded['active_duration_s'], 'pad_hold_s': encoded['pad_hold_s'],
                         'source_frame_range': encoded['source_frame_range'],
                         'effective_source_window_s': encoded['effective_source_window_s'],
                         'probe_evidence': {'file': f'{output_rel}/{probe.name}', 'sha256': rec.sha256_file(probe)}}
                entry_file = staging / f'{sid}.json'
                entries.append(entry)
                _json_file(entry_file, entry)
                record_name = f'edit/guide-records/{revision}/{sid}.json'
                manifest['entries'].append({'segment_id': sid, 'record': {
                    'file': record_name, 'sha256': rec.sha256_file(entry_file)}})
                staged.extend([(dest, entry['file'], sha), (probe, entry['probe_evidence']['file'], rec.sha256_file(probe)),
                               (entry_file, record_name, rec.sha256_file(entry_file))])
            live_projected = rec.read_json_object(projected_file) if projected_file.exists() else None
            projected_ok = (live_projected == expected) or (
                sync_projected and (live_projected is None or _is_initial_empty_segment_plan(live_projected, expected))
            )
            if (rec.sha256_file(source) != source_sha or rec.sha256_file(frozen_source) != source_sha
                    or rec.canonical_hash(rec.read_json_object(project / 'edit/production-plan.json')) != plan_sha
                    or not projected_ok
                    or any(rec.sha256_file(src) != sha for src, _, sha in staged)):
                raise ValueError('guide_binding_mismatch')
            final_outcome = validate_plan.validate(current, project)
            if not final_outcome['ok'] or any(sb.latest_plan_review(project, current, sid)['event_id'] != event
                                            for sid, event in reviews.items()):
                raise ValueError('plan_review_missing_or_stale')
            for sid in force_ids:
                _archive_existing_segment(project, revision, sid, existing_entries.get(sid))
            for src, name, sha in staged:
                target = project / name
                target.parent.mkdir(parents=True, exist_ok=True)
                if not target.resolve().is_relative_to(project):
                    raise ValueError('invalid_local_path')
                basename = Path(name).name
                force_target = any(basename in (f'guide_{forced}.mp4',
                                                f'guide_{forced}.probe.json',
                                                f'{forced}.json') for forced in force_ids)
                if target.exists() and force_target:
                    os.replace(src, target)
                else:
                    # Exclusive creation is portable and refuses races with unrelated writers.
                    with target.open('xb') as output:
                        output.write(src.read_bytes())
                if rec.sha256_file(target) != sha:
                    raise ValueError('guide_binding_mismatch')
            if (rec.sha256_file(source) != source_sha
                    or rec.canonical_hash(rec.read_json_object(project / 'edit/production-plan.json')) != plan_sha
                    or any(rec.sha256_file(project / name) != sha for _, name, sha in staged)
                    or not rc.snapshots_current(evidence_reads) or not sb.bindings_current(binding_reads)
                    or sb.context_files(project) != context_before):
                raise ValueError('source_binding_mismatch')
            if sync_projected:
                projected_file.parent.mkdir(parents=True, exist_ok=True)
                with rec.staging_file(projected_file.parent, prefix='.segment-plan-', suffix='.json') as (staged_proj, pstream):
                    json.dump(expected, pstream, ensure_ascii=False, allow_nan=False, indent=2)
                    pstream.close()
                    os.replace(staged_proj, projected_file)
            with rec.staging_file(manifest_path.parent, prefix='.guide-', suffix='.json') as (staged_manifest, stream):
                json.dump(manifest, stream, ensure_ascii=False, allow_nan=False, indent=2)
                stream.close()
                os.replace(staged_manifest, manifest_path)
        return entries


def render_static_segment(
    project: Path,
    segment_id: str,
    *,
    motion: str = "still",
    width: int = 720,
    height: int = 1280,
    fps: int = 30,
) -> dict:
    """Render a zero-drift local candidate directly from a static shot's verified start_state frame."""
    if motion not in ("still", "subtle_zoom_in") or width <= 0 or width % 2 or height <= 0 or height % 2 or fps <= 0:
        raise ValueError("invalid_static_render_args")
    project = Path(project).resolve()
    with rec.project_lock(project):
        config = rec.read_json_object(project / 'project.json')
        if config.get('execution_profile') != 'lampstage_expert':
            raise ValueError('expert_project_required')
        plan = rec.read_json_object(project / 'edit/production-plan.json')
        outcome = validate_plan.validate(plan, project)
        if not outcome['ok']:
            raise ValueError(outcome['errors'][0]['code'])
        segment = next((s for s in plan.get('segments', []) if s.get('id') == segment_id), None)
        if not isinstance(segment, dict):
            raise ValueError('unknown_segment')
        if segment.get('method') != 'display':
            raise ValueError('static_requires_display')
        sb.latest_plan_review(project, plan, segment_id)
        refs = segment.get('references') or []
        if not refs or not isinstance(refs[0], dict) or refs[0].get('role') != 'start_state':
            raise ValueError('start_state_role')
        start_ref = refs[0]
        img_path = sb.bound_file(project, start_ref)
        w0, w1 = segment['source_window_s']
        duration_s = round(float(w1) - float(w0), 6)
        if duration_s <= 0:
            raise ValueError('invalid_duration')
        total_frames = max(1, int(round(duration_s * fps)))
        dest = project / 'candidates' / segment_id / f'static_{segment_id}_{motion}_{start_ref["sha256"][:12]}.mp4'
        if dest.exists():
            raise ValueError('static_output_exists')
        dest.parent.mkdir(parents=True, exist_ok=True)
        with rec.staging_directory(dest.parent, prefix='.static-') as staging:
            tmp_out = staging / dest.name
            if motion == 'still':
                vf = (
                    f"scale={width}:{height}:force_original_aspect_ratio=increase,"
                    f"crop={width}:{height},setsar=1,format=yuv420p,setparams=range=limited"
                )
                cmd = [
                    "ffmpeg", "-v", "error", "-y", "-loop", "1", "-framerate", str(fps), "-i", str(img_path),
                    "-f", "lavfi", "-t", f"{duration_s:.6f}", "-i", "anullsrc=channel_layout=mono:sample_rate=48000",
                    "-vf", vf, "-map", "0:v:0", "-map", "1:a:0",
                    "-c:v", "libx264", "-preset", "medium", "-crf", "17", "-c:a", "aac", "-b:a", "128k",
                    "-t", f"{duration_s:.6f}", "-movflags", "+faststart", str(tmp_out),
                ]
            else:
                den = max(1, total_frames - 1)
                vf = (
                    f"scale={width * 2}:{height * 2}:force_original_aspect_ratio=increase,"
                    f"crop={width * 2}:{height * 2},"
                    f"zoompan=z='1+0.03*on/{den}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':"
                    f"d={total_frames}:s={width}x{height}:fps={fps},"
                    "setsar=1,format=yuv420p,setparams=range=limited"
                )
                cmd = [
                    "ffmpeg", "-v", "error", "-y", "-i", str(img_path),
                    "-f", "lavfi", "-t", f"{duration_s:.6f}", "-i", "anullsrc=channel_layout=mono:sample_rate=48000",
                    "-vf", vf, "-map", "0:v:0", "-map", "1:a:0",
                    "-c:v", "libx264", "-preset", "medium", "-crf", "17", "-c:a", "aac", "-b:a", "128k",
                    "-t", f"{duration_s:.6f}", "-movflags", "+faststart", str(tmp_out),
                ]
            subprocess.run(cmd, check=True, capture_output=True)
            media = rec.validate_media(tmp_out, 'video')
            tmp_out.rename(dest)
        sha = rec.sha256_file(dest)
        rec.register_asset(
            project,
            dest,
            asset_id=f'static-{segment_id}-{sha[:12]}',
            kind='video',
            role='segment_candidate',
            origin='derived_static',
            parents=[start_ref['asset_id']],
            metadata={'segment_id': segment_id, 'static_motion': motion, 'source_image_sha256': start_ref['sha256'], **media},
        )
        return {
            'ok': True,
            'segment_id': segment_id,
            'file': rec.relpath(project, dest),
            'sha256': sha,
            'duration_s': duration_s,
            'frames': total_frames,
            'motion': motion,
            'candidate_acceptance': 'pending_local_review',
            'generation_authorized': False,
        }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--project", required=True)
    parser.add_argument("--plan")
    parser.add_argument("--out")
    parser.add_argument("--only", nargs="*", help="segment IDs to cut (default: all)")
    parser.add_argument("--force-segment", action="append", default=[],
                        help="explicitly recut an existing segment and archive its prior files")
    parser.add_argument("--render-static", help="segment ID to render locally from verified start_state for truly static shots")
    parser.add_argument("--static-motion", choices=["still", "subtle_zoom_in"], default="still")
    parser.add_argument("--fps", type=int)
    args = parser.parse_args()

    project = Path(args.project)
    config = rec.read_json_object(project / 'project.json') if (project / 'project.json').exists() else {}
    if args.render_static:
        try:
            result = render_static_segment(project, args.render_static, motion=args.static_motion, fps=args.fps or 30)
        except (OSError, ValueError, subprocess.SubprocessError) as exc:
            code = str(exc) if isinstance(exc, ValueError) and re.fullmatch(r'[a-z][a-z0-9_]{0,79}', str(exc)) else 'static_render_failed'
            print(json.dumps({'ok': False, 'errors': [{'code': code, 'location': '$'}],
                              'generation_authorized': False}))
            return 2
        print(json.dumps(result, ensure_ascii=False, indent=2))
        return 0
    if config.get('execution_profile') == 'lampstage_expert':
        try:
            results = cut_expert(project, only=args.only, fps=args.fps, out=args.out,
                                 plan=args.plan, force_segment=args.force_segment)
        except (OSError, ValueError, subprocess.SubprocessError) as exc:
            code = str(exc) if isinstance(exc, ValueError) and re.fullmatch(r'[a-z][a-z0-9_]{0,79}', str(exc)) else 'guide_binding_mismatch'
            print(json.dumps({'ok': False, 'errors': [{'code': code, 'location': '$'}],
                              'generation_authorized': False}))
            return 2
        print(json.dumps(results, ensure_ascii=False, indent=2))
        return 0
    rec.require_research_profile(project)
    plan = rec.read_json_object(project / (args.plan or 'edit/segment-plan.json'))
    source = project / plan["source"]
    if not source.is_file():
        raise SystemExit(f"source not found: {source}")
    out_dir = project / (args.out or 'inputs/guides')
    out_dir.mkdir(parents=True, exist_ok=True)
    results = [cut(project, source, seg, out_dir, args.fps or 30)
               for seg in plan["segments"] if not args.only or seg["id"] in args.only]
    print(json.dumps(results, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
