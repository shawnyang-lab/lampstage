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
import json
import os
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


def encode_window(source: Path, segment: dict, out_dir: Path, fps: int) -> dict:
    sid = segment["id"]
    start, end = (float(x) for x in segment["source_window_s"])
    if end <= start:
        raise SystemExit(f"segment {sid}: end must be after start")
    retime = float(segment.get("guide_retime", 1.0))
    if retime <= 0:
        raise SystemExit(f"segment {sid}: guide_retime must be positive")
    dest = out_dir / f"guide_{sid}.mp4"
    if dest.exists():
        raise SystemExit(f"{dest} exists; refusing to overwrite (new inputs need a new file name)")

    source_has_audio = rec.has_audio(rec.probe(source))
    duration = end - start
    vfilter = f"setpts={retime:g}*(PTS-STARTPTS),fps={fps},format=yuv420p"
    cmd = ["ffmpeg", "-v", "error", "-n", "-ss", f"{start:.6f}", "-t", f"{duration:.6f}", "-i", str(source)]
    out_seconds = duration * retime
    if source_has_audio:
        afilter = ("asetpts=PTS-STARTPTS" + ("" if retime == 1.0 else "," + atempo_chain(retime))
                   + f",apad=whole_dur={out_seconds:.6f}")
        cmd += ["-filter_complex", f"[0:v:0]{vfilter}[v];[0:a:0]{afilter}[a]", "-map", "[v]", "-map", "[a]"]
    else:
        cmd += ["-f", "lavfi", "-t", f"{out_seconds:.6f}", "-i", "anullsrc=channel_layout=mono:sample_rate=48000",
                "-filter_complex", f"[0:v:0]{vfilter}[v]", "-map", "[v]", "-map", "1:a:0"]
    cmd += ["-c:v", "libx264", "-preset", "medium", "-crf", "17", "-c:a", "aac", "-b:a", "128k",
            "-t", f"{out_seconds:.6f}", "-movflags", "+faststart", str(dest)]
    subprocess.run(cmd, check=True)

    media = rec.probe(dest)
    if not rec.has_audio(media):
        raise SystemExit(f"{dest} has no audio after cutting; do not submit it")
    return {'file': dest, 'media': media, 'source_has_audio': source_has_audio}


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


def _json_file(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, allow_nan=False, indent=2), encoding='utf-8')


def cut_expert(project, *, only=None, fps=None, out=None, plan=None):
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
        if projected_file.exists() and rec.read_json_object(projected_file) != expected:
            raise ValueError('guide_binding_mismatch')
        revision = current['revision_id']
        output_rel = 'inputs/guides/' + revision
        if (plan not in (None, 'edit/production-plan.json') or out not in (None, output_rel)):
            raise ValueError('guide_binding_mismatch')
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
        for segment in segments:
            sid = segment['id']
            if any(not isinstance(e, dict) or e.get('segment_id') == sid for e in manifest['entries']):
                raise ValueError('guide_already_exists')
            for name in (f'{output_rel}/guide_{sid}.mp4', f'{output_rel}/guide_{sid}.probe.json',
                         f'edit/guide-records/{revision}/{sid}.json'):
                path = (project / name).resolve()
                if not path.is_relative_to(project) or path.exists():
                    raise ValueError('guide_already_exists')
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
                encoded = encode_window(frozen_source, {'id': sid, **spec}, staging, spec['fps'])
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
                         'probe_evidence': {'file': f'{output_rel}/{probe.name}', 'sha256': rec.sha256_file(probe)}}
                entry_file = staging / f'{sid}.json'
                entries.append(entry)
                _json_file(entry_file, entry)
                record_name = f'edit/guide-records/{revision}/{sid}.json'
                manifest['entries'].append({'segment_id': sid, 'record': {
                    'file': record_name, 'sha256': rec.sha256_file(entry_file)}})
                staged.extend([(dest, entry['file'], sha), (probe, entry['probe_evidence']['file'], rec.sha256_file(probe)),
                               (entry_file, record_name, rec.sha256_file(entry_file))])
            if (rec.sha256_file(source) != source_sha or rec.sha256_file(frozen_source) != source_sha
                    or rec.canonical_hash(rec.read_json_object(project / 'edit/production-plan.json')) != plan_sha
                    or projected_file.exists() and rec.read_json_object(projected_file) != expected
                    or any(rec.sha256_file(src) != sha for src, _, sha in staged)):
                raise ValueError('guide_binding_mismatch')
            final_outcome = validate_plan.validate(current, project)
            if not final_outcome['ok'] or any(sb.latest_plan_review(project, current, sid)['event_id'] != event
                                            for sid, event in reviews.items()):
                raise ValueError('plan_review_missing_or_stale')
            for src, name, sha in staged:
                target = project / name
                target.parent.mkdir(parents=True, exist_ok=True)
                if not target.resolve().is_relative_to(project):
                    raise ValueError('invalid_local_path')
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
            staged_manifest = staging / 'manifest.json'
            _json_file(staged_manifest, manifest)
            os.replace(staged_manifest, manifest_path)
        return entries


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--project", required=True)
    parser.add_argument("--plan")
    parser.add_argument("--out")
    parser.add_argument("--only", nargs="*", help="segment IDs to cut (default: all)")
    parser.add_argument("--fps", type=int)
    args = parser.parse_args()

    project = Path(args.project)
    config = rec.read_json_object(project / 'project.json') if (project / 'project.json').exists() else {}
    if config.get('execution_profile') == 'lampstage_expert':
        try:
            results = cut_expert(project, only=args.only, fps=args.fps, out=args.out, plan=args.plan)
        except (OSError, ValueError, subprocess.SubprocessError):
            print(json.dumps({'ok': False, 'errors': [{'code': 'guide_binding_mismatch', 'location': '$'}],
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
