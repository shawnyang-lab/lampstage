"""Local @2 input bindings. Observation records are declarations, never inferred reviews."""
from __future__ import annotations

import hashlib
import math
import re
import subprocess
from datetime import datetime
from contextlib import contextmanager
from contextvars import ContextVar
from pathlib import Path, PureWindowsPath
from dataclasses import dataclass

import reference_review as rr
from shot_timing import MAX_SHORT_SHOT_RETIME, SHORT_SHOT_MODES, valid_guide_retime, valid_motion_counts
import review_contract as rc
import vrd_records as rec

IDENTIFIER = re.compile(r'^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$')
HASH = re.compile(r'^[0-9a-f]{64}$')
MIN_PRODUCT_REFERENCE_EDGE = 512
_BINDING_READS = ContextVar('input_binding_reads', default=None)


def _image_dimensions(media):
    if not isinstance(media, dict):
        return None
    visual = next((s for s in media.get('streams', []) if isinstance(s, dict) and s.get('codec_type') == 'video'), None)
    if not isinstance(visual, dict):
        return None
    width, height = visual.get('width'), visual.get('height')
    if not number(width) or not number(height) or width <= 0 or height <= 0:
        return None
    return int(width), int(height)


@dataclass(frozen=True)
class _ContextSnapshot:
    project: Path
    files: dict


@contextmanager
def binding_read_session():
    existing = _BINDING_READS.get()
    if existing is not None:
        yield existing
        return
    snapshots = []
    token = _BINDING_READS.set(snapshots)
    try:
        yield snapshots
    finally:
        _BINDING_READS.reset(token)


def _remember(project, name, path, sha):
    if _BINDING_READS.get() is not None:
        _BINDING_READS.get().append((Path(project).resolve(), name, path, sha))


def bindings_current(snapshots):
    try:
        for item in snapshots:
            if isinstance(item, _ContextSnapshot):
                if context_files(item.project) != item.files:
                    return False
            else:
                project, name, path, sha = item
                if local(project, name) != path or rec.sha256_file(path) != sha:
                    return False
        return True
    except (OSError, ValueError):
        return False


def number(value):
    try:
        return not isinstance(value, bool) and isinstance(value, (int, float)) and math.isfinite(value)
    except OverflowError:
        return False


def identifier(value):
    return isinstance(value, str) and bool(IDENTIFIER.fullmatch(value))


def timestamp(value):
    if not isinstance(value, str) or not 0 < len(value) <= 128:
        return False
    try:
        return datetime.fromisoformat(value).utcoffset() is not None
    except (ValueError, OverflowError):
        return False


def local(project, name):
    if (not isinstance(name, str) or not name or '\x00' in name
            or Path(name).is_absolute() or PureWindowsPath(name).drive
            or PureWindowsPath(name).root or '..' in name.replace('\\', '/').split('/')):
        raise ValueError('invalid_local_path')
    root = Path(project).resolve()
    path = (root / name).resolve()
    if not path.is_relative_to(root) or not path.is_file():
        raise ValueError('invalid_local_path')
    return path


def bound_bytes(project, item):
    if not isinstance(item, dict) or not HASH.fullmatch(str(item.get('sha256', ''))):
        raise ValueError('invalid_binding')
    path = local(project, item.get('file'))
    data = path.read_bytes()
    if not data or hashlib.sha256(data).hexdigest() != item['sha256']:
        raise ValueError('invalid_binding')
    _remember(project, item['file'], path, item['sha256'])
    return data


def bound_file(project, item):
    """Hash large media without retaining the whole file in memory."""
    if not isinstance(item, dict) or not HASH.fullmatch(str(item.get('sha256', ''))):
        raise ValueError('invalid_binding')
    path = local(project, item.get('file'))
    if path.stat().st_size == 0 or rec.sha256_file(path) != item['sha256']:
        raise ValueError('invalid_binding')
    _remember(project, item['file'], path, item['sha256'])
    return path


def evidence_valid(project, event):
    items = event.get('evidence')
    if not isinstance(items, list) or not items:
        return False
    try:
        for item in items:
            if not isinstance(item, dict) or item.get('kind') not in rc.EVIDENCE_KINDS:
                return False
            local(project, item.get('file'))
        snapshots = rc.evidence_snapshots(project, event)
        for snapshot in snapshots:
            _remember(project, snapshot.name, snapshot.path, snapshot.sha256)
        return bool(snapshots)
    except (OSError, ValueError, TypeError):
        return False


def normalize_prompt(text: str) -> str:
    return text.replace('\r\n', '\n').replace('\r', '\n').replace('\u00a0', ' ').strip()


class PromptMismatchError(ValueError):
    def __init__(self, expected: str, actual: str):
        self.details = {'mode': 'exact_and_folded', **prompt_difference(expected, actual)}
        super().__init__('prompt_review_mismatch')


def fold_prompt_whitespace(text: str) -> str:
    """兼容宿主把多行文本折叠成空格后的安全比较形式。"""
    return re.sub(r'\s+', ' ', normalize_prompt(text))


def source_fact_sha256(text: str) -> str:
    """Return a whitespace-folded SHA-256 digest for locking verified source_fact text."""
    return hashlib.sha256(fold_prompt_whitespace(text).encode('utf-8')).hexdigest()


def _prompt_excerpt(text: str, offset: int) -> str:
    start = max(0, offset - 24)
    end = min(len(text), offset + 24)
    return text[start:end].replace('\r', '\\r').replace('\n', '\\n')


def prompt_difference(expected: str, actual: str) -> dict:
    """返回规范化文本的首个差异位置和有限长度上下文。"""
    left, right = normalize_prompt(expected), normalize_prompt(actual)
    offset = 0
    limit = min(len(left), len(right))
    while offset < limit and left[offset] == right[offset]:
        offset += 1
    return {
        'offset': offset,
        'expected_excerpt': _prompt_excerpt(left, offset),
        'actual_excerpt': _prompt_excerpt(right, offset),
    }


def prompts_equal(expected: str, actual: str) -> bool:
    left, right = normalize_prompt(expected), normalize_prompt(actual)
    return left == right or fold_prompt_whitespace(left) == fold_prompt_whitespace(right)


def prompt_text(project, segment):
    try:
        raw = bound_bytes(project, segment.get('prompt'))
        if raw.startswith(b'\xef\xbb\xbf'):
            raise ValueError('prompt_review_mismatch')
        text = raw.decode('utf-8')
        if not text.strip() or len(text.encode('utf-16-le')) // 2 > 12000:
            raise ValueError('prompt_review_mismatch')
        return text
    except (OSError, ValueError, TypeError, UnicodeError) as exc:
        raise ValueError('prompt_review_mismatch') from exc


def read_rows(project, name):
    path = Path(project) / 'records' / (name + '.jsonl')
    return [rec.strict_json_loads(line) for line in local(project, f'records/{name}.jsonl').read_bytes().splitlines()
            if line.strip()] if path.exists() else []


def context_files(project):
    """Snapshot mutable local identity/review/dependency records around expensive decoding."""
    project = Path(project).resolve()
    names = ['project.json', 'edit/production-plan.json', 'edit/segment-plan.json', 'edit/guide-manifest.json']
    names += [f'records/{name}.jsonl' for name in (
        'assets', 'plan_reviews', 'selections', 'qa', 'jobs', 'keyframe_approvals', 'keyframe_comparisons', 'source_facts',
    )]
    names += ['records/revision.json', 'records/parent-snapshot.json', 'records/parent-locator.json',
              'records/analysis-use.json', 'records/analysis-record.json', 'records/revision_recovery.jsonl', 'records/revision_adaptations.jsonl',
              'records/analysis_rechecks.jsonl']
    # Original creation assets and their evidence may live anywhere inside the project.
    # Snapshot all authored inputs, not only the conventional filenames.
    plan_path = project / 'edit/production-plan.json'
    if plan_path.is_file():
        plan = rec.read_json_object(local(project, 'edit/production-plan.json'))
        if plan.get('plan_origin') == {'kind': 'original_script'}:
            for folder_name in ('edit', 'inputs', 'references', 'prompts', 'evidence'):
                folder = project / folder_name
                if not folder.resolve().is_relative_to(project):
                    raise ValueError('invalid_local_path')
                names += [p.relative_to(project).as_posix() for p in folder.rglob('*') if p.is_file()]
    folder = project / 'requests/lampstage'
    if not folder.resolve().is_relative_to(project):
        raise ValueError('invalid_local_path')
    names += [path.relative_to(project).as_posix() for path in folder.glob('*.json')]
    result = {}
    for name in names:
        path = project / name
        result[name] = rec.sha256_file(local(project, name)) if path.exists() else None
    return result


def watch_context(project):
    """将父工程调用集合也放入当前读取会话，新增unknown文件不能漏过末次复核。"""
    project = Path(project).resolve()
    snapshot = context_files(project)
    if _BINDING_READS.get() is not None:
        _BINDING_READS.get().append(_ContextSnapshot(project, snapshot))
    return snapshot


def source_media(project, plan):
    """Verify report and real media against one reviewed source identity."""
    source = plan.get('source')
    if not isinstance(source, dict) or not identifier(source.get('asset_id')):
        raise ValueError('source_binding_mismatch')
    path = bound_file(project, source)
    report = rec.strict_json_loads(bound_bytes(project, source.get('probe_evidence')))
    media = rec.probe(path)
    assets = [a for a in read_rows(project, 'assets') if a.get('id') == source['asset_id']]
    if (report.get('schema') != 'vrd-source-probe@1' or report.get('source_sha256') != source['sha256']
            or rec.canonical_hash(report.get('media')) != rec.canonical_hash(media) or report.get('full_decode') != 'pass'
            or rec.sha256_file(path) != source['sha256'] or len(assets) != 1
            or assets[0].get('sha256') != source['sha256']
            or local(project, assets[0].get('path_or_source')) != path
            or assets[0].get('role') != 'reference_source'):
        raise ValueError('source_binding_mismatch')
    duration = float(media.get('format_duration'))
    if (not number(plan.get('source_duration_s')) or not math.isfinite(duration) or duration <= 0
            or abs(duration - plan['source_duration_s']) > 1e-6):
        raise ValueError('source_binding_mismatch')
    bound_bytes(project, source['probe_evidence'])
    return media


def source_review_valid(project, plan, media):
    review = plan.get('source_review')
    if (not isinstance(review, dict) or review.get('status') != 'complete'
            or not rc.reviewer_valid(review, 'visual') or not timestamp(review.get('reviewed_at'))
            or review.get('visual_method') != 'normal_playback' or not evidence_valid(project, review)):
        return False
    ranges = review.get('observed_ranges_s')
    cursor = 0
    if not isinstance(ranges, list) or not ranges:
        return False
    for span in ranges:
        if (not isinstance(span, list) or len(span) != 2 or not all(number(x) for x in span)
                or abs(span[0] - cursor) > 1e-6 or span[1] <= span[0]):
            return False
        cursor = span[1]
    if abs(cursor - plan['source_duration_s']) > 1e-6:
        return False
    if 'audio_requirement' in review or 'audio_scope' in review:
        import source_audio_scope
        return source_audio_scope.valid(project, plan, media)
    if not rec.has_audio(media):
        return review.get('audio_result') == 'no_audio_track'
    audio_result = review.get('audio_result')
    if audio_result == 'heard':
        return True
    if audio_result == 'source_copy_technical_verified':
        return any(isinstance(item, dict) and item.get('kind') in ('technical_report', 'audio_review')
                   for item in review.get('evidence', []))
    return False


def valid_motion_mask(spec):
    """只允许显式限定导引片上沿；不接受外部滤镜或隐式数值转换。"""
    if 'motion_mask_top_permille' in spec:
        track = spec['motion_mask_top_permille']
        return ('motion_mask_top_pct' not in spec and isinstance(track, list) and bool(track)
                and all(type(v) is int and 10 <= v <= 350 for v in track))
    if 'motion_mask_top_pct' not in spec:
        return True
    pct = spec['motion_mask_top_pct']
    return type(pct) is int and 1 <= pct <= 35


def guide_spec_valid(plan, segment):
    spec, source = segment.get('guide_spec'), plan.get('source')
    if not isinstance(spec, dict) or not isinstance(source, dict):
        return False
    window = spec.get('source_window_s')
    rate, fps, output = spec.get('guide_retime'), spec.get('fps'), segment.get('request_duration_s')
    mode = spec.get('short_shot_mode')
    if mode is not None and mode not in SHORT_SHOT_MODES:
        return False
    return (valid_motion_mask(spec) and valid_motion_counts(spec, output)
            and spec.get('source_asset_id') == source.get('asset_id')
            and spec.get('source_sha256') == source.get('sha256')
            and isinstance(window, list) and len(window) == 2 and all(number(x) for x in window)
            and window == segment.get('source_window_s') and 0 <= window[0] < window[1]
            and number(plan.get('source_duration_s')) and window[1] <= plan['source_duration_s']
            and valid_guide_retime(window[1] - window[0], output, rate, mode=mode)
            and number(fps) and 1 <= fps <= 120
            and spec.get('audio_policy') == 'source_or_silence')


def plan_errors(project, plan):
    if plan.get('plan_origin') == {'kind': 'original_script'}:
        import original_bindings
        return original_bindings.plan_errors(project, plan)
    errors = []
    config = None
    def fail(code, location):
        errors.append({'code': code, 'location': location})
    if plan.get('plan_origin') != {'kind': 'reference_analysis'}:
        fail('unsupported_origin', 'plan_origin')
    try:
        config = rec.read_json_object(local(project, 'project.json'))
        if (config.get('execution_profile') != 'lampstage_expert'
                or any(not identifier(plan.get(k)) or config.get(k) != plan[k] for k in ('project_id', 'revision_id'))):
            fail('project_identity_mismatch', 'project_id')
    except (OSError, ValueError):
        fail('project_identity_mismatch', 'project_id')
    try:
        media = source_media(project, plan)
        if not source_review_valid(project, plan, media):
            fail('source_review_incomplete', 'source_review')
    except (OSError, ValueError, TypeError, subprocess.SubprocessError):
        fail('source_binding_mismatch', 'source')
    segments = plan.get('segments')
    if not isinstance(segments, list):
        return errors
    ids = [s.get('id') for s in segments if isinstance(s, dict)]
    if (plan.get('delivery_plan') != {'ordered_segment_ids': ids, 'omitted_segments': []}
            or len(ids) != len(segments)):
        fail('delivery_plan_mismatch', 'delivery_plan')
    if 'revision_manifest' not in plan:
        fail('revision_manifest_required', 'revision_manifest')
    elif plan['revision_manifest'] is not None:
        try:
            bound_bytes(project, plan['revision_manifest'])
            import revision_creation
            errors.extend(revision_creation.revision_errors(project, plan))
        except (OSError, ValueError, TypeError):
            fail('parent_snapshot_mismatch', 'revision_manifest')
    elif isinstance(config, dict) and config.get('mode') == 'revision':
        fail('parent_snapshot_mismatch', 'revision_manifest')
    if plan.get('analysis_use') is not None or isinstance(config, dict) and config.get('analysis_use') is not None:
        import analysis_reuse
        errors.extend(analysis_reuse.analysis_use_errors(project, plan))
    errors.extend(rr.observation_errors(project, plan))
    locked_facts = {}
    try:
        for row in read_rows(project, 'source_facts'):
            if (not isinstance(row, dict) or row.get('schema') not in
                    ('vrd-source-fact-baseline@1', 'vrd-source-fact-override@1')
                    or not identifier(row.get('segment_id'))
                    or not HASH.fullmatch(str(row.get('observation_sha256', '')))
                    or not HASH.fullmatch(str(row.get('source_fact_sha256', '')))
                    or not identifier(row.get('revision_id')) or not identifier(row.get('project_id'))):
                raise ValueError('source_fact_record_invalid')
            if row['project_id'] == plan.get('project_id') and row['revision_id'] == plan.get('revision_id'):
                old = locked_facts.get(row['segment_id'])
                if row['schema'].endswith('override@1'):
                    if (not old or row.get('prior_observation_sha256') != old['observation_sha256']
                            or not rc.reviewer_valid(row, 'source_fact_override') or not evidence_valid(project, row)
                            or not rr.text(row.get('reason')) or not timestamp(row.get('updated_at'))):
                        raise ValueError('source_fact_record_invalid')
                elif old or not timestamp(row.get('locked_at')):
                    raise ValueError('source_fact_record_invalid')
                locked_facts[row['segment_id']] = row
        for row in read_rows(project, 'plan_reviews'):
            if (row.get('result') == 'pass' and row.get('project_id') == plan.get('project_id')
                    and row.get('revision_id') == plan.get('revision_id') and row.get('segment_id') not in locked_facts):
                raise ValueError('source_fact_record_invalid')
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        fail('source_fact_record_invalid', 'records/source_facts.jsonl')
    for i, segment in enumerate(segments):
        loc = f'segments[{i}]'
        if not isinstance(segment, dict):
            continue
        if segment.get('id') in locked_facts:
            locked = locked_facts[segment['id']]
            expected_sha = locked.get('source_fact_sha256')
            try:
                if locked['observation_sha256'] != rr.facts(plan, segment):
                    fail('source_fact_tampered', f'{loc}.source_fact')
            except (KeyError, TypeError, ValueError):
                fail('source_fact_tampered', f'{loc}.source_fact')
            current_fact = segment.get('source_fact')
            if (not isinstance(current_fact, str) or not current_fact.strip()
                    or source_fact_sha256(current_fact) != expected_sha):
                fail('source_fact_tampered', f'{loc}.source_fact')
        if not identifier(segment.get('id')):
            fail('segment_id', loc)
        if not guide_spec_valid(plan, segment):
            fail('guide_binding_mismatch', loc + '.guide_spec')
        if 'structure_regions' in segment and not rc.valid_structure_regions(segment['structure_regions']):
            fail('invalid_structure_regions', loc + '.structure_regions')
        spec = segment.get('guide_spec')
        if isinstance(spec, dict) and any(k in spec for k in ('fit', 'dimensions', 'encoder_version')):
            try:
                import revision_creation
                revision_creation.guide_key(plan, segment, source_media(project, plan))
            except (OSError, ValueError, TypeError, KeyError, subprocess.SubprocessError):
                fail('guide_binding_mismatch', loc + '.guide_spec')
        try:
            actual_prompt = prompt_text(project, segment)
            if 'action_cues' in segment and not rr.valid_cues(segment, actual_prompt):
                fail('invalid_action_cues', loc + '.action_cues')
            if 'part_states' in segment and not rc.valid_part_states(segment, actual_prompt):
                fail('invalid_part_states', loc + '.part_states')
        except ValueError:
            fail('prompt_review_mismatch', loc + '.prompt')
        refs = segment.get('references')
        if not isinstance(refs, list):
            continue
        import sleeve_bridge
        if sleeve_bridge.bridge(segment) is not None:
            try:
                if sleeve_bridge.spread(sleeve_bridge.anchors(project,segment))>24:
                    fail('bridge_camera_mismatch',loc+'.references')
            except (KeyError,TypeError,AttributeError,ValueError,OSError,subprocess.SubprocessError):
                fail('bridge_images_unverified',loc+'.references')
        for j, ref in enumerate(sleeve_bridge.review_refs(segment)):
            if not isinstance(ref, dict):
                continue
            if not isinstance(ref.get('label'), str) or not 0 < len(ref['label'].strip()) <= 80:
                fail('reference_binding_mismatch', f'{loc}.references[{j}]')
            if 'from_segment' in ref and not any(k in ref for k in ('asset_id', 'file', 'sha256', 'review', 'tail_source')):
                continue
            try:
                bound_bytes(project, ref)
                image = local(project, ref.get('file'))
                if (image.suffix.lower() not in ('.jpg', '.jpeg', '.png', '.webp')
                        or image.stat().st_size > 5*1024*1024):
                    raise ValueError('reference_review')
                media = rec.validate_media(image, 'image')
                dims = _image_dimensions(media)
                if (ref.get('role') in ('product', 'product_detail')
                        and (dims is None or min(dims) < MIN_PRODUCT_REFERENCE_EDGE)):
                    fail('product_reference_too_small', f'{loc}.references[{j}]')
                bound_bytes(project, ref)
                review = ref.get('review')
                if (not identifier(ref.get('asset_id')) or not isinstance(ref.get('label'), str)
                        or not ref['label'].strip() or not isinstance(review, dict)
                        or not timestamp(review.get('reviewed_at'))
                        or not rc.reviewer_valid(review, 'visual') or not evidence_valid(project, review)):
                    raise ValueError('reference_review')
                if ref.get('role') in ('start_state', 'end_state') or rr.worn_reference(segment, ref) or sleeve_bridge.middle(segment,ref):
                    if not rc.reviewer_valid(review, 'keyframe_approval'):
                        fail('keyframe_human_approval_required', f'{loc}.references[{j}]')
                    else:
                        has_comparison_evidence = False
                        for ev in review.get('evidence', []):
                            if not isinstance(ev, dict):
                                continue
                            try:
                                ev_path = local(project, ev.get('file'))
                            except (OSError, ValueError, TypeError):
                                continue
                            if ev_path != image and ev.get('sha256') != ref.get('sha256'):
                                has_comparison_evidence = True
                                break
                        if not has_comparison_evidence or not rr.approved_image(project, plan, segment, ref):
                            fail('keyframe_comparison_evidence_required', f'{loc}.references[{j}]')
            except (OSError, ValueError, TypeError):
                fail('reference_binding_mismatch', f'{loc}.references[{j}]')
    return errors


def latest_plan_review(project, plan, segment_id):
    from validate_plan import plan_context_sha256
    try:
        # A newer incomplete target event revokes the earlier pass too.
        rows = read_rows(project, 'plan_reviews')
        targets = [r for r in rows if r.get('segment_id') == segment_id
                   and r.get('project_id') in (None, plan['project_id'])
                   and r.get('revision_id') in (None, plan['revision_id'])]
        row = targets[-1] if targets else {}
        if (row.get('schema') != 'vrd-plan-review@1' or row.get('result') != 'pass'
                or not identifier(row.get('event_id')) or sum(r.get('event_id') == row.get('event_id') for r in rows) != 1
                or row.get('project_id') != plan['project_id']
                or row.get('revision_id') != plan['revision_id'] or not timestamp(row.get('reviewed_at'))
                or row.get('plan_context_sha256') != plan_context_sha256(plan, segment_id)
                or not rc.reviewer_valid(row, 'visual') or not evidence_valid(project, row)):
            raise ValueError('plan_review_missing_or_stale')
        if plan.get('plan_origin') == {'kind': 'reference_analysis'}:
            segment = next(s for s in plan['segments'] if s['id'] == segment_id)
            locks = [item for item in read_rows(project, 'source_facts')
                     if item.get('segment_id') == segment_id and item.get('project_id') == plan['project_id']
                     and item.get('revision_id') == plan['revision_id']]
            if (not locks or locks[-1]['observation_sha256'] != rr.facts(plan, segment)
                    or row.get('lock_sha256') != rec.canonical_hash(locks[-1])
                    or not rr.independent(project, plan, segment, row)):
                raise ValueError('plan_review_missing_or_stale')
        return row
    except (OSError, ValueError, KeyError, TypeError, AttributeError, StopIteration) as exc:
        raise ValueError('plan_review_missing_or_stale') from exc


def validate_guide_media(path, segment):
    """Probe and decode both tracks of the exact service motion input."""
    from fractions import Fraction
    before = rec.sha256_file(path)
    try:
        media = rec.probe(path)
        video = next(s for s in media['streams'] if s.get('codec_type') == 'video')
        audio = next(s for s in media['streams'] if s.get('codec_type') == 'audio')
        duration = float(media['format_duration'])
        expected = segment['request_duration_s']
        if (Path(path).stat().st_size > 150*1024*1024 or not 2.85 <= duration <= 30.1
                or abs(duration - expected) > 0.15 or video['width'] < 144 or video['height'] > 8192
                or abs(video['width']/video['height'] - 9/16) > 0.025
                or abs(float(Fraction(video['avg_frame_rate'])) - segment['guide_spec']['fps']) > 0.001
                or abs(float(video['duration']) - expected) > 0.15
                or abs(float(audio['duration']) - expected) > 0.15):
            raise ValueError('guide_binding_mismatch')
        subprocess.run(['ffmpeg', '-v', 'error', '-xerror', '-i', str(path), '-map', '0:v:0',
                        '-map', '0:a:0', '-f', 'null', '-'], check=True, capture_output=True)
        if rec.sha256_file(path) != before:
            raise ValueError('guide_binding_mismatch')
        return media
    except (OSError, ValueError, TypeError, KeyError, StopIteration, ZeroDivisionError,
            subprocess.SubprocessError) as exc:
        raise ValueError('guide_binding_mismatch') from exc


def guide_entry(project, plan, segment, motion_file=None):
    try:
        manifest = rec.read_json_object(local(project, 'edit/guide-manifest.json'))
        if (manifest.get('schema') != 'vrd-guide-manifest@1' or manifest.get('project_id') != plan['project_id']
                or manifest.get('revision_id') != plan['revision_id'] or not isinstance(manifest.get('entries'), list)
                or any(not isinstance(e, dict) for e in manifest['entries'])):
            raise ValueError('guide_binding_mismatch')
        items = [e for e in manifest['entries'] if e.get('segment_id') == segment['id']]
        if len(items) != 1:
            raise ValueError('guide_binding_mismatch')
        record = items[0].get('record')
        entry = rec.strict_json_loads(bound_bytes(project, record))
        spec = segment['guide_spec']
        prefix = f"inputs/guides/{plan['revision_id']}/"
        if (entry.get('schema') != 'vrd-guide-entry@1' or entry.get('project_id') != plan['project_id']
                or entry.get('revision_id') != plan['revision_id'] or entry.get('segment_id') != segment['id']
                or record.get('file') != f"edit/guide-records/{plan['revision_id']}/{segment['id']}.json"
                or entry.get('file') != prefix + f"guide_{segment['id']}.mp4"
                or entry.get('source_sha256') != plan['source']['sha256']
                or entry.get('guide_spec_sha256') != rec.canonical_hash(spec)
                or entry.get('motion_mask_top_pct') != spec.get('motion_mask_top_pct')
                or entry.get('motion_mask_top_permille') != spec.get('motion_mask_top_permille')
                or entry.get('motion_frame_counts') != spec.get('motion_frame_counts')
                or not guide_spec_valid(plan, {'guide_spec': entry, 'source_window_s': segment['source_window_s'],
                                               'request_duration_s': segment['request_duration_s']})
                or any(entry.get(k) != v for k, v in spec.items())
                or type(entry.get('source_has_audio')) is not bool or entry.get('guide_has_audio') is not True):
            raise ValueError('guide_binding_mismatch')
        frames = rr.frame_range(rr.load_shots(project, plan), segment)
        start, end = segment['source_window_s']
        active = (end - start) * spec['guide_retime']
        if (entry.get('source_frame_range') != [frames[0], frames[-1] + 1]
                or ('motion_mask_top_permille' in spec and len(spec['motion_mask_top_permille']) != len(frames))
                or ('motion_frame_counts' in spec and len(spec['motion_frame_counts']) != len(frames))
                or not isinstance(entry.get('effective_source_window_s'), list) or len(entry['effective_source_window_s']) != 2
                or any(abs(a-b) > 1e-6 for a, b in zip(entry['effective_source_window_s'], [start, end]))
                or abs(entry['active_duration_s'] - active) > .00001
                or abs(entry['pad_hold_s'] - max(0, segment['request_duration_s'] - active)) > .00001):
            raise ValueError('guide_binding_mismatch')
        path = local(project, entry['file'])
        if motion_file is not None and local(project, motion_file) != path:
            raise ValueError('guide_binding_mismatch')
        bound_file(project, entry)
        report = rec.strict_json_loads(bound_bytes(project, entry.get('probe_evidence')))
        media = validate_guide_media(path, segment)
        source = source_media(project, plan)
        if (report.get('schema') != 'vrd-guide-probe@1' or report.get('sha256') != entry['sha256']
                or rec.canonical_hash(report.get('media')) != rec.canonical_hash(media) or report.get('full_decode') != 'pass'
                or entry['source_has_audio'] != rec.has_audio(source)):
            raise ValueError('guide_binding_mismatch')
        # Re-check all records used during the probe/decode before handing the binding onward.
        bound_file(project, entry)
        bound_bytes(project, record)
        bound_bytes(project, entry['probe_evidence'])
        return entry
    except (OSError, ValueError, TypeError, KeyError, subprocess.SubprocessError) as exc:
        raise ValueError('guide_binding_mismatch') from exc


def prepare_binding(project, plan, segment_id, prompt, motion_file, references):
    """All checks precede the first remote preview; callers freeze the returned context."""
    from validate_plan import validate, plan_context_sha256
    if plan.get('plan_origin') == {'kind': 'original_script'}:
        if motion_file is not None:
            raise ValueError('original_source_fields_forbidden')
        import original_bindings
        return original_bindings.prepare_binding(project, plan, segment_id, prompt, references)
    if plan.get('schema') != 'vrd-production-plan@2':
        raise ValueError('legacy_plan_requires_revision')
    with rc.evidence_read_session() as snapshots, binding_read_session() as binding_reads:
        context_before = context_files(project)
        outcome = validate(plan, Path(project))
        if not outcome['ok']:
            raise ValueError(outcome['errors'][0]['code'])
        if segment_id not in outcome['ready_for_review']:
            raise ValueError('dependency_not_ready')
        segment = next(s for s in plan['segments'] if s['id'] == segment_id)
        reviewed_prompt = prompt_text(project, segment)
        if not prompts_equal(prompt, reviewed_prompt):
            raise PromptMismatchError(reviewed_prompt, prompt)
        if not isinstance(references, list) or len(references) != len(segment['references']):
            raise ValueError('plan_reference_mismatch')
        for ref, expected in zip(references, segment['references']):
            if (not isinstance(ref, dict) or set(ref) != {'asset_id', 'role', 'label', 'file'}
                    or any(ref.get(k) != expected.get(k) for k in ('asset_id', 'role', 'label'))
                    or local(project, ref.get('file')) != local(project, expected.get('file'))):
                raise ValueError('plan_reference_mismatch')
        row = latest_plan_review(project, plan, segment_id)
        entry = guide_entry(project, plan, segment, motion_file)
        # The decode can be long. Recheck the complete consumed binding before any preview.
        current_prompt = prompt_text(project, segment)
        if (not prompts_equal(prompt, current_prompt)
                or latest_plan_review(project, plan, segment_id) != row
                or plan_context_sha256(rec.read_json_object(local(project, 'edit/production-plan.json')), segment_id)
                    != plan_context_sha256(plan, segment_id)):
            if not prompts_equal(prompt, current_prompt):
                raise PromptMismatchError(current_prompt, prompt)
            raise ValueError('plan_review_missing_or_stale')
        bound_file(project, plan['source'])
        bound_bytes(project, plan['source']['probe_evidence'])
        import sleeve_bridge
        for ref in sleeve_bridge.review_refs(segment):
            bound_bytes(project, ref)
        if (not rc.snapshots_current(snapshots) or context_files(project) != context_before
                or not bindings_current(binding_reads)):
            raise ValueError('plan_review_missing_or_stale')
        return {'project_id': plan['project_id'], 'revision_id': plan['revision_id'],
                'source_sha256': plan['source']['sha256'], 'guide_manifest_entry_sha256': rec.canonical_hash(entry),
                'plan_review_event_id': row['event_id'], 'plan_context_sha256': plan_context_sha256(plan, segment_id)}
