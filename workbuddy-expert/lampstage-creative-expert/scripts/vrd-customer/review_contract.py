"""Shared local review contract. Records are declarations, never inferred visual verdicts."""
from __future__ import annotations

import json
import hashlib
import math
import re
import subprocess
from dataclasses import dataclass
from contextlib import contextmanager
from contextvars import ContextVar
from pathlib import Path

import vrd_records as rec

CONTRACT = 'vrd-review@2'
SEGMENT_CONTRACT = 'vrd-segment-review@2'
HASH = re.compile(r'^[0-9a-f]{64}$')
EVIDENCE_KINDS = {'observation', 'frames', 'technical_report', 'action_review', 'playback_log', 'audio_review'}
_READ_SET = ContextVar('review_evidence_read_set', default=None)


@contextmanager
def evidence_read_session():
    snapshots = []
    token = _READ_SET.set(snapshots)
    try:
        yield snapshots
    finally:
        _READ_SET.reset(token)


@dataclass(frozen=True)
class EvidenceSnapshot:
    root: Path
    name: str
    path: Path
    sha256: str
    kind: str
    data: bytes


def evidence_snapshot(project, item):
    """Hash the same bytes that consumers parse; a pathname is not verified content."""
    if (not isinstance(item, dict) or not isinstance(item.get('kind'), str) or item['kind'] not in EVIDENCE_KINDS
            or not HASH.fullmatch(str(item.get('sha256', '')))):
        return None
    path = local(project, item.get('file'))
    if path is None:
        return None
    data = path.read_bytes()
    sha = hashlib.sha256(data).hexdigest()
    if not data or sha != item['sha256']:
        return None
    snapshot = EvidenceSnapshot(Path(project).resolve(), item['file'], path, sha, item['kind'], data)
    if _READ_SET.get() is not None:
        _READ_SET.get().append(snapshot)
    return snapshot


def snapshots_current(snapshots):
    try:
        return all(local(s.root, s.name) == s.path
                   and hashlib.sha256(s.path.read_bytes()).hexdigest() == s.sha256 for s in snapshots)
    except (OSError, ValueError):
        return False


def snapshot_report(snapshot):
    if snapshot is None or snapshot.kind != 'technical_report':
        return None
    try:
        value = rec.strict_json_loads(snapshot.data)
    except (ValueError, UnicodeError):
        return None
    return value if isinstance(value, dict) else None


def evidence_snapshots(project, event):
    items = event.get('evidence')
    if not isinstance(items, list) or not items:
        return []
    try:
        snapshots = [evidence_snapshot(project, item) for item in items]
        return snapshots if all(s is not None for s in snapshots) and snapshots_current(snapshots) else []
    except (OSError, ValueError):
        return []


def local(project, name):
    if not isinstance(name, str) or not name.strip():
        return None
    root = Path(project).resolve()
    path = (root / name).resolve()
    return path if path.is_relative_to(root) and path.is_file() else None


def read_plan(project):
    value = rec.read_json_object(Path(project) / 'edit/production-plan.json')
    if not isinstance(value, dict):
        raise ValueError('invalid_plan')
    return value


def reviewer_valid(event, scope):
    reviewer = event.get('reviewer')
    if not isinstance(reviewer, dict):
        return False
    kind = reviewer.get('kind')
    allowed = {'human'} if scope == 'user_acceptance' else {'human', 'agent'}
    if scope == 'technical':
        allowed.add('tool')
    return (isinstance(kind, str) and kind in allowed
            and all(isinstance(reviewer.get(k), str) and 0 < len(reviewer[k].strip()) <= limit
                    for k, limit in (('id', 256), ('method', 2048))))


def evidence_paths(project, event):
    return [s.path for s in evidence_snapshots(project, event)]


def evidence_item(project, file, kind):
    path = local(project, file)
    if path is None or path.stat().st_size == 0:
        raise ValueError('missing_evidence')
    return {'file': path.relative_to(Path(project).resolve()).as_posix(),
            'sha256': rec.sha256_file(path), 'kind': kind}


def latest_segment(project, rows, file):
    # Normalize aliases so a newer failure at ./clip.mp4 revokes clip.mp4 too.
    target = local(project, file)
    found = None
    for row in rows:
        if row.get('scope') == 'segment_acceptance' and (
                row.get('file') == file or target is not None and local(project, row.get('file')) == target):
            found = row
    return found


def frame_window(value):
    return (isinstance(value, list) and len(value) == 2
            and all(type(x) is int for x in value) and 0 <= value[0] < value[1])


def decoded_frames(project, review):
    """A hash-bound local decode report supplies the candidate's frame limit."""
    counts = []
    snapshots = evidence_snapshots(project, review)
    if not snapshots:
        return None
    for snapshot in snapshots:
        if snapshot.kind != 'technical_report':
            continue
        try:
            report = snapshot_report(snapshot)
            if not isinstance(report, dict) or report.get('sha256') != review.get('sha256'):
                return None
            if report.get('full_decode') == 'pass' and report.get('pts_irregular_deltas') == []:
                count = report.get('frames_decoded')
            elif (report.get('status') == 'complete' and isinstance(report.get('review_status'), dict)
                  and report['review_status'].get('technical') == 'passed'):
                count = report.get('frame_count_decoded')
            else:
                return None
            if type(count) is not int or count <= 0:
                return None
            counts.append(count)
        except (OSError, ValueError, TypeError):
            return None
    return counts[0] if counts and len(set(counts)) == 1 and snapshots_current(snapshots) else None


def segment_errors(project, plan, sid, file, review, snapshot=None):
    """Bind the latest review to this segment, exact bytes, plan context and every action."""
    from validate_plan import plan_context_sha256
    errors = []
    if (not isinstance(plan, dict) or not isinstance(plan.get('segments'), list)
            or any(not isinstance(s, dict) for s in plan['segments'])):
        return ['invalid_current_plan', 'segment_object_required']
    if not isinstance(review, dict):
        return ['missing_segment_review']
    if review.get('schema') != SEGMENT_CONTRACT or review.get('result') != 'pass':
        errors.append('segment_review_not_pass')
    if not reviewer_valid(review, 'segment_acceptance') or not evidence_paths(project, review):
        errors.append('segment_review_evidence')
    path = local(project, file)
    review_path = local(project, review.get('file'))
    observed = Path(snapshot) if snapshot is not None else path
    if (path is None or path != review_path or observed is None
            or not HASH.fullmatch(str(review.get('sha256', '')))
            or rec.sha256_file(observed) != review.get('sha256')):
        errors.append('segment_review_asset')
    segments = [s for s in plan.get('segments', []) if isinstance(s, dict) and s.get('id') == sid]
    if (len(segments) != 1 or review.get('segment_id') != sid
            or review.get('plan_context_sha256') != plan_context_sha256(plan, sid)):
        errors.append('segment_review_plan')
        return errors
    required = segments[0].get('required_action_ids')
    checks = review.get('action_checks')
    if (not isinstance(required, list) or any(not isinstance(a, str) for a in required)
            or len(set(required)) != len(required) or not isinstance(checks, list)
            or any(not isinstance(c, dict) for c in checks)):
        return errors + ['segment_review_actions']
    count = decoded_frames(project, review)
    ids = [c.get('id') for c in checks]
    if (len(ids) != len(required) or any(a not in ids for a in required)
            or any(c.get('result') != 'pass' or not frame_window(c.get('candidate_frames'))
                   or count is None or c['candidate_frames'][1] > count
                   or not evidence_paths(project, c) for c in checks)):
        errors.append('segment_review_actions')
    if count is None:
        errors.append('segment_decode_evidence')
    if plan.get('plan_origin') == {'kind': 'original_script'}:
        errors.extend(original_content_errors(project, plan, segments[0], review, count, observed))
    return errors


def original_content_ids(plan, segment):
    """Each required rendered claim or audio item needs its own declared observation."""
    result = ['product_structure']
    for field, prefix in (('fact_ids','fact'), ('selling_point_ids','selling_point'),
                          ('voiceover_ids','voiceover'), ('subtitle_ids','subtitle'), ('cta_ids','cta')):
        result.extend(prefix+':'+ident for ident in segment.get(field, []))
    if plan.get('audio_policy', {}).get('mode') == 'required':
        result.append('audio')
    return result


def original_content_errors(project, plan, segment, review, count, observed):
    if not HASH.fullmatch(str(review.get('sha256',''))):
        return ['original_content_review_incomplete']
    policy = plan.get('audio_policy')
    if (not isinstance(policy,dict) or policy.get('mode') not in ('none','required')
            or policy.get('mode')=='required' and policy.get('source') not in ('local_asset','candidate')
            or any(not isinstance(segment.get(field),list) or any(not isinstance(v,str) for v in segment[field])
                   for field in ('fact_ids','selling_point_ids','voiceover_ids','subtitle_ids','cta_ids'))):
        return ['original_content_review_incomplete']
    checks = review.get('content_checks')
    required = original_content_ids(plan, segment)
    if (not isinstance(checks, list) or any(not isinstance(c, dict) or not isinstance(c.get('id'),str) for c in checks)
            or len(checks) != len(required) or {c.get('id') for c in checks} != set(required)):
        return ['original_content_review_incomplete']
    for check in checks:
        listening = check['id'] == 'audio' or check['id'].startswith('voiceover:')
        if (check.get('result') != 'pass' or not frame_window(check.get('candidate_frames'))
                or count is None or check['candidate_frames'][1] > count
                or check.get('review_method') != ('listen_normal_playback' if listening else 'normal_playback')
                or not evidence_paths(project, check)
                or listening and not any(s.kind == 'audio_review' for s in evidence_snapshots(project, check))):
            return ['original_content_review_incomplete']
        if not listening and not original_frame_evidence(project, check, review['sha256']):
            return ['original_content_review_incomplete']
    if any(not original_frame_evidence(project, check, review['sha256']) for check in review.get('action_checks', [])):
        return ['original_action_frame_evidence']
    if policy['mode'] == 'required' and policy['source'] == 'candidate':
        try:
            if not rec.has_audio(rec.probe(observed)):
                return ['original_candidate_audio_missing']
            if not original_audio_timing_valid(observed, candidate=True):
                return ['original_candidate_audio_timing_unavailable']
        except (OSError, ValueError, TypeError, subprocess.SubprocessError):
            return ['original_candidate_audio_missing']
    return []


def original_frame_evidence(project, check, candidate_sha):
    """Require a real decodable frame artifact with an explicit candidate/frame binding."""
    interval = check.get('candidate_frames')
    if not frame_window(interval):
        return False
    items = check.get('evidence')
    if not isinstance(items,list):
        return False
    for item in items:
        if (not isinstance(item,dict) or item.get('kind') != 'frames'
                or item.get('candidate_sha256') != candidate_sha
                or type(item.get('decoded_frame_index')) is not int
                or not interval[0] <= item['decoded_frame_index'] < interval[1]):
            continue
        snapshot = evidence_snapshot(project,item)
        try:
            if snapshot is not None:
                rec.validate_media(snapshot.path,'image')
                if snapshots_current([snapshot]):
                    return True
        except (OSError, ValueError, TypeError, subprocess.SubprocessError):
            pass
    return False


def original_audio_timing_valid(path, *, candidate=False, minimum_duration=None):
    """Current single-track editing supports zero-based, aligned CFR inputs only.

    Reject unsupported timestamps explicitly; shifting the first sound to zero would
    change the reviewed relation between picture and sound. Compact rec.probe omits
    start_time, so this guard obtains the actual stream and frame timestamps.
    """
    try:
        from fractions import Fraction
        raw = subprocess.run(['ffprobe','-v','error','-show_entries',
            'stream=codec_type,start_time,duration,avg_frame_rate','-of','json',str(path)],
            check=True,capture_output=True,text=True,encoding='utf-8',errors='replace')
        streams = json.loads(raw.stdout)['streams']
        audio = next(s for s in streams if s.get('codec_type')=='audio')
        start, duration = float(audio['start_time']), float(audio['duration'])
        if not math.isfinite(start) or abs(start)>0.0001 or not math.isfinite(duration) or duration<=0:
            return False
        if minimum_duration is not None and duration+0.05 < minimum_duration:
            return False
        if candidate:
            video = next(s for s in streams if s.get('codec_type')=='video')
            vstart = float(video['start_time'])
            fps = float(Fraction(video['avg_frame_rate']))
            if not math.isfinite(vstart) or abs(vstart)>0.0001 or not math.isfinite(fps) or fps<=0:
                return False
            frames_raw = subprocess.run(['ffprobe','-v','error','-select_streams','v:0',
                '-show_entries','frame=best_effort_timestamp_time','-of','json',str(path)],
                check=True,capture_output=True,text=True,encoding='utf-8',errors='replace')
            frames = json.loads(frames_raw.stdout)['frames']
            times = [float(f['best_effort_timestamp_time']) for f in frames]
            if len(times)<2 or any(not math.isfinite(t) for t in times) or abs(times[0])>0.0001:
                return False
            if any(abs(t-i/fps)>0.0001 for i,t in enumerate(times)):
                return False
        return True
    except (OSError,ValueError,TypeError,KeyError,StopIteration,ZeroDivisionError,OverflowError,subprocess.SubprocessError):
        return False


def original_audio_errors(project, plan, edl, source_snapshots=None):
    """Bind the EDL audio mode and exact source interval to the reviewed script."""
    if plan.get('plan_origin') != {'kind':'original_script'}:
        return []
    policy, audio = plan.get('audio_policy'), edl.get('audio')
    if not isinstance(policy, dict) or not isinstance(audio, dict):
        return ['original_audio_policy_mismatch']
    if policy.get('mode') == 'none':
        return [] if audio == {'mode':'none'} else ['original_audio_policy_mismatch']
    if policy.get('mode') != 'required':
        return ['original_audio_policy_mismatch']
    if policy.get('source') == 'local_asset':
        asset = policy['asset']
        if (audio.get('mode') != 'source_copy' or audio.get('source') != asset['file']
                or audio.get('source_window_s') != policy['source_window_s']):
            return ['original_audio_policy_mismatch']
        path = source_snapshots.get(asset['file']) if source_snapshots is not None else local(project, asset['file'])
        try:
            if path is None or rec.sha256_file(path) != asset['sha256']:
                return ['original_audio_source_missing']
            media = rec.probe(path)
            tracks = [s for s in media['streams'] if s.get('codec_type') == 'audio']
            if not tracks or float(tracks[0].get('duration', media.get('format_duration'))) + 0.05 < policy['source_window_s'][1]:
                return ['original_audio_source_missing']
            if not original_audio_timing_valid(path, minimum_duration=policy['source_window_s'][1]):
                return ['original_local_audio_timing_unavailable']
        except (OSError, ValueError, TypeError, KeyError, subprocess.SubprocessError):
            return ['original_audio_source_missing']
    elif policy.get('source') == 'candidate':
        if audio != {'mode':'candidate_concat'}:
            return ['original_audio_policy_mismatch']
        for seg in edl['segments']:
            path = source_snapshots.get(seg['file']) if source_snapshots is not None else local(project, seg['file'])
            try:
                media = rec.probe(path)
                track = next(s for s in media['streams'] if s.get('codec_type') == 'audio')
                video = next(s for s in media['streams'] if s.get('codec_type') == 'video')
                from fractions import Fraction
                end_s = seg['out_frame']/float(Fraction(video['avg_frame_rate']))
                if float(track.get('duration',media.get('format_duration'))) + 0.05 < end_s:
                    return ['original_candidate_audio_missing']
                if not original_audio_timing_valid(path,candidate=True,minimum_duration=end_s):
                    return ['original_candidate_audio_timing_unavailable']
            except (OSError, ValueError, TypeError, KeyError, StopIteration, subprocess.SubprocessError):
                return ['original_candidate_audio_missing']
    else:
        return ['original_audio_policy_mismatch']
    return []


def temporal_filter(seg, fps):
    """Shared temporal operations for the encoder and decoded-index provenance pass."""
    a, b, speed = seg.get('in_frame'), seg.get('out_frame'), seg.get('speed', 1.0)
    if not frame_window([a, b]):
        raise ValueError('edl_frame_window')
    if (isinstance(speed, bool) or not isinstance(speed, (int, float)) or not math.isfinite(speed) or speed <= 0
            or isinstance(fps, bool) or not isinstance(fps, (int, float)) or not math.isfinite(fps) or fps <= 0):
        raise ValueError('invalid_speed_or_fps')
    return f'trim=start_frame={a}:end_frame={b},setpts=(PTS-STARTPTS)/{speed:g},fps={fps}'


def visible_source_frames(path, seg, fps):
    """Trace exact decoded ordinals through FFmpeg's actual timestamp resampling.

    A lossless three-byte ordinal replaces pixels before trim; spatial operations do
    not change timestamps. No inference from avg_frame_rate or rounded ratios.
    """
    timing = temporal_filter(seg, fps)
    if seg['out_frame'] > 2**24:
        raise ValueError('frame_trace_range')
    marker = ("scale=1:1,format=yuv444p,geq=lum='mod(N,256)':"
              "cb='mod(floor(N/256),256)':cr='mod(floor(N/65536),256)'")
    result = subprocess.run(['ffmpeg', '-v', 'error', '-nostdin', '-i', str(path), '-map', '0:v:0',
        '-an', '-vf', marker + ',' + timing, '-fps_mode', 'passthrough', '-c:v', 'rawvideo',
        '-pix_fmt', 'yuv444p', '-f', 'rawvideo', '-'], capture_output=True, check=True)
    data = result.stdout
    if not data or len(data) % 3:
        raise ValueError('invalid_frame_trace')
    frames = [int.from_bytes(data[i:i+3], 'little') for i in range(0, len(data), 3)]
    if any(i < seg['in_frame'] or i >= seg['out_frame'] for i in frames):
        raise ValueError('invalid_frame_trace')
    return frames


def dependency_edl_errors(project, plan, edl, source_snapshots=None, output_mapping=None):
    errors = []
    output = edl.get('output')
    fps = output.get('fps') if isinstance(output, dict) else None
    items = {s['id']: s for s in edl['segments']}
    assets = rec.read(project, 'assets')
    for child in plan['segments']:
        parent = child.get('start_from_segment')
        if parent is None:
            continue
        source = child['references'][0].get('tail_source', {})
        seg = items.get(parent)
        selected = [a for a in assets if isinstance(a, dict) and a.get('id') == source.get('candidate_asset_id')]
        if seg is None or len(selected) != 1:
            errors.append('edl_dependency_parent_identity')
            continue
        path = local(project, seg.get('file'))
        snapshot = source_snapshots.get(seg.get('file')) if source_snapshots is not None else path
        if (path is None or local(project, selected[0].get('path_or_source')) != path or snapshot is None
                or rec.sha256_file(snapshot) != source.get('candidate_sha256')):
            errors.append('edl_dependency_parent_identity')
            continue
        try:
            frames = visible_source_frames(snapshot, seg, fps)
        except (OSError, ValueError, subprocess.CalledProcessError):
            errors.append('edl_dependency_frame_trace')
            continue
        if frames[-1] != source.get('decoded_frame_index'):
            errors.append('edl_dependency_tail_not_visible')
        if output_mapping is not None:
            rendered = [m for m in output_mapping if isinstance(m, dict) and m.get('segment') == parent]
            if (len(rendered) != 1 or rendered[0].get('exact_source_frame_per_output') != frames
                    or rendered[0].get('temporal_filter') != temporal_filter(seg, fps)
                    or not frame_window(rendered[0].get('output_frames'))
                    or rendered[0]['output_frames'][1] - rendered[0]['output_frames'][0] != len(frames)):
                errors.append('edl_dependency_render_provenance')
    return errors


def coverage_errors(project, plan, edl, rows, source_snapshots=None, output_mapping=None):
    """Current @1 plans have no revision approval: require all segments in original order."""
    from validate_plan import validate
    errors = []
    checked = validate(plan, Path(project))
    if not checked['ok']:
        return list(dict.fromkeys(['invalid_current_plan'] + [e['code'] for e in checked['errors']]))
    if checked['waiting_for_candidate']:
        errors.append('unresolved_plan_dependency')
    segments = edl.get('segments') if isinstance(edl, dict) else None
    if (not isinstance(segments, list) or any(not isinstance(s, dict) for s in segments)
            or any(not isinstance(s.get('id'), str) for s in segments)):
        return errors + ['invalid_edl_segments']
    planned = plan.get('segments', [])
    if [s.get('id') for s in segments] != [s.get('id') for s in planned]:
        errors.append('incomplete_or_reordered_edl')
    expected = {s.get('id'): s for s in planned}
    for seg in segments:
        sid, file = seg.get('id'), seg.get('file')
        required = expected.get(sid, {}).get('required_action_ids', [])
        actions = seg.get('action_items')
        if (not isinstance(actions, list) or len(actions) != len(required)
                or any(a not in actions for a in required)):
            errors.append('edl_action_coverage')
        review = latest_segment(project, rows, file)
        review_errors = segment_errors(project, plan, sid, file, review)
        errors.extend(review_errors)
        interval = [seg.get('in_frame'), seg.get('out_frame')]
        if not frame_window(interval):
            errors.append('edl_frame_window')
        elif not review_errors:
            if any(c['candidate_frames'][0] < interval[0] or c['candidate_frames'][1] > interval[1]
                   for c in review['action_checks']):
                errors.append('edl_trims_required_action')
            if plan.get('plan_origin') == {'kind':'original_script'}:
                if any(c['candidate_frames'][0] < interval[0] or c['candidate_frames'][1] > interval[1]
                       for c in review['content_checks']):
                    errors.append('edl_trims_required_content')
                try:
                    path = source_snapshots.get(file) if source_snapshots is not None else local(project, file)
                    frame_count = len(visible_source_frames(path, seg, edl['output']['fps']))
                    if abs(frame_count/edl['output']['fps'] - expected[sid]['target_duration_s']) > 1/edl['output']['fps']+1e-6:
                        errors.append('original_edl_duration_mismatch')
                except (OSError, ValueError, TypeError, KeyError, subprocess.SubprocessError):
                    errors.append('original_edl_duration_mismatch')
    if plan.get('plan_origin') == {'kind':'original_script'}:
        errors.extend(original_audio_errors(project, plan, edl, source_snapshots))
    if not errors:
        errors.extend(dependency_edl_errors(project, plan, edl, source_snapshots, output_mapping))
    return list(dict.fromkeys(errors))


def review_bindings(project, edl, rows):
    """Freeze latest review declarations, including the hashes of all referenced evidence."""
    segments = edl.get('segments') if isinstance(edl, dict) else None
    if not isinstance(segments, list) or any(not isinstance(s, dict) for s in segments):
        return []
    return [{'segment_id': seg.get('id'), 'file': seg.get('file'),
             'review_sha256': rec.canonical_hash(latest_segment(project, rows, seg.get('file')))}
            for seg in segments]
