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

import review_contract as rc
import vrd_records as rec

IDENTIFIER = re.compile(r'^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$')
HASH = re.compile(r'^[0-9a-f]{64}$')
_BINDING_READS = ContextVar('input_binding_reads', default=None)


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
    names += [f'records/{name}.jsonl' for name in ('assets', 'plan_reviews', 'selections', 'qa', 'jobs')]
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
        return source_audio_scope.valid(project, plan)
    return review.get('audio_result') == ('heard' if rec.has_audio(media) else 'no_audio_track')


def guide_spec_valid(plan, segment):
    spec, source = segment.get('guide_spec'), plan.get('source')
    if not isinstance(spec, dict) or not isinstance(source, dict):
        return False
    window = spec.get('source_window_s')
    rate, fps, output = spec.get('guide_retime'), spec.get('fps'), segment.get('request_duration_s')
    return (spec.get('source_asset_id') == source.get('asset_id')
            and spec.get('source_sha256') == source.get('sha256')
            and isinstance(window, list) and len(window) == 2 and all(number(x) for x in window)
            and window == segment.get('source_window_s') and 0 <= window[0] < window[1]
            and number(plan.get('source_duration_s')) and window[1] <= plan['source_duration_s']
            and number(rate) and 1/1.15 <= rate <= 1.15
            and number(output) and abs((window[1]-window[0])*rate-output) <= 1e-6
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
    for i, segment in enumerate(segments):
        loc = f'segments[{i}]'
        if not isinstance(segment, dict):
            continue
        if not identifier(segment.get('id')):
            fail('segment_id', loc)
        if not guide_spec_valid(plan, segment):
            fail('guide_binding_mismatch', loc + '.guide_spec')
        spec = segment.get('guide_spec')
        if isinstance(spec, dict) and any(k in spec for k in ('fit', 'dimensions', 'encoder_version')):
            try:
                import revision_creation
                revision_creation.guide_key(plan, segment, source_media(project, plan))
            except (OSError, ValueError, TypeError, KeyError, subprocess.SubprocessError):
                fail('guide_binding_mismatch', loc + '.guide_spec')
        try:
            prompt_text(project, segment)
        except ValueError:
            fail('prompt_review_mismatch', loc + '.prompt')
        refs = segment.get('references')
        if not isinstance(refs, list):
            continue
        for j, ref in enumerate(refs):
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
                rec.validate_media(image, 'image')
                bound_bytes(project, ref)
                review = ref.get('review')
                if (not identifier(ref.get('asset_id')) or not isinstance(ref.get('label'), str)
                        or not ref['label'].strip() or not isinstance(review, dict)
                        or not timestamp(review.get('reviewed_at'))
                        or not rc.reviewer_valid(review, 'visual') or not evidence_valid(project, review)):
                    raise ValueError('reference_review')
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
        return row
    except (OSError, ValueError, KeyError, TypeError) as exc:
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
        if (Path(path).stat().st_size > 150*1024*1024 or not 4 <= duration <= 30.1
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
                or not guide_spec_valid(plan, {'guide_spec': entry, 'source_window_s': segment['source_window_s'],
                                               'request_duration_s': segment['request_duration_s']})
                or any(entry.get(k) != v for k, v in spec.items())
                or type(entry.get('source_has_audio')) is not bool or entry.get('guide_has_audio') is not True):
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
        if prompt != prompt_text(project, segment):
            raise ValueError('prompt_review_mismatch')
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
        if (prompt != prompt_text(project, segment)
                or latest_plan_review(project, plan, segment_id) != row
                or plan_context_sha256(rec.read_json_object(local(project, 'edit/production-plan.json')), segment_id)
                    != plan_context_sha256(plan, segment_id)):
            raise ValueError('plan_review_missing_or_stale')
        bound_file(project, plan['source'])
        bound_bytes(project, plan['source']['probe_evidence'])
        for ref in segment['references']:
            bound_bytes(project, ref)
        if (not rc.snapshots_current(snapshots) or context_files(project) != context_before
                or not bindings_current(binding_reads)):
            raise ValueError('plan_review_missing_or_stale')
        return {'project_id': plan['project_id'], 'revision_id': plan['revision_id'],
                'source_sha256': plan['source']['sha256'], 'guide_manifest_entry_sha256': rec.canonical_hash(entry),
                'plan_review_event_id': row['event_id'], 'plan_context_sha256': plan_context_sha256(plan, segment_id)}
