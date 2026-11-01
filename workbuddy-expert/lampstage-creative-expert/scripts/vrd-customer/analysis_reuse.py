"""同源观察复用。纯评估不读取文件；受信接线不提供owner自证CLI。"""
from __future__ import annotations

import argparse
import copy
import json
import math
from pathlib import Path
import time
import uuid
from contextlib import contextmanager

import analysis_store as store
import analysis_metrics as metrics
import review_contract as rc
import source_bindings as sb
import variant_impact
import vrd_records as rec

__all__ = ['assess_reuse', 'guide_key_digest']
CATEGORIES = ('product', 'character', 'scene', 'combination', 'duration', 'speed', 'crop', 'aspect_ratio', 'audio')
CHECKS = {
    'product': ['structure', 'closures', 'piece_count', 'scale', 'body_contact', 'use_action', 'claim_truth'],
    'character': ['appearance', 'clothing_fit', 'body_contact', 'motion_feasibility'],
    'scene': ['scale', 'contact_plane', 'occlusion', 'lighting', 'entry_exit'],
    'combination': ['cross_parameter_interactions'], 'duration': ['timing', 'action_truncation', 'speech_rhythm'],
    'speed': ['timing', 'action_truncation', 'speech_rhythm'], 'crop': ['composition', 'action_truncation', 'occlusion'],
    'aspect_ratio': ['composition', 'action_truncation'], 'audio': ['audio_facts', 'speech_rhythm', 'audio_match'],
}
ROLE_CATEGORIES = {'product': {'product', 'product_detail'}, 'character': {'character'}, 'scene': {'scene'}}


class AnalysisUseError(ValueError):
    def __init__(self, code, status='blocked'):
        self.code, self.status = code, status
        super().__init__(code)


def _text(value):
    return isinstance(value, str) and 0 < len(value.strip()) <= 4096


def _sha(value):
    return isinstance(value, str) and bool(sb.HASH.fullmatch(value))


def _json_value(value):
    """JSON数据边界，不允许NaN、超大整数或任意Python对象进入摘要。"""
    if value is None or isinstance(value, (str, bool)):
        return
    if type(value) in (int, float):
        if not sb.number(value):
            raise AnalysisUseError('invalid_parameters')
        return
    if isinstance(value, list):
        for item in value:
            _json_value(item)
        return
    if isinstance(value, dict) and all(isinstance(k, str) for k in value):
        for item in value.values():
            _json_value(item)
        return
    raise AnalysisUseError('invalid_parameters')


def _parameters(value):
    _json_value(value)
    if not isinstance(value, dict) or not _sha(value.get('source_sha256')):
        raise AnalysisUseError('invalid_parameters')
    versions = value.get('analysis_versions')
    if (not isinstance(versions, dict) or set(versions) != {'analyzer', 'host', 'method'}
            or not all(_text(v) for v in versions.values())):
        raise AnalysisUseError('analysis_method_unavailable')
    result = copy.deepcopy(value)
    for category in CATEGORIES:
        if category not in result:
            continue
        item = result[category]
        if not isinstance(item, dict):
            raise AnalysisUseError('invalid_parameters')
        if 'assets' in item:
            assets = item['assets']
            if (not isinstance(assets, list) or any(not isinstance(a, dict) or not _sha(a.get('sha256')) for a in assets)):
                raise AnalysisUseError('invalid_parameters')
            # 展示路径和外部资产ID不能改变同字节观察的身份。
            item['assets'] = [{'sha256': a['sha256']} for a in assets]
        if 'id' in item and not sb.identifier(item['id']):
            raise AnalysisUseError('invalid_parameters')
    return result


def guide_key_digest(key):
    required = {'source_sha256', 'source_window_s', 'retime', 'fps', 'fit', 'dimensions', 'audio_policy', 'encoder_version'}
    if not isinstance(key, dict) or set(key) != required or not _sha(key.get('source_sha256')):
        return None
    window, dimensions = key['source_window_s'], key['dimensions']
    if (not isinstance(window, list) or len(window) != 2 or not all(sb.number(x) for x in window)
            or not 0 <= window[0] < window[1]
            or not isinstance(dimensions, list) or len(dimensions) != 2
            or not all(type(x) is int and 0 < x <= 8192 for x in dimensions)
            or not sb.number(key['retime']) or key['retime'] <= 0
            or not sb.number(key['fps']) or not 0 < key['fps'] <= 120
            or not all(_text(key[k]) for k in ('fit', 'audio_policy', 'encoder_version'))):
        return None
    return rec.canonical_hash(key)


def _window(value, duration):
    return (isinstance(value, list) and len(value) == 2 and all(sb.number(x) for x in value)
            and 0 <= value[0] < value[1] <= duration)


def _category_segments(category, previous, current, segments):
    old, new = previous.get(category, {}), current.get(category, {})
    identities = {v['id'] for v in (old, new) if 'id' in v}
    shas = {a['sha256'] for v in (old, new) for a in v.get('assets', [])}
    direct, unknown = set(), False
    # 时间类可按真实计划段ID分别声明，未改变的段不因此失效。
    old_windows, new_windows = old.get('segments'), new.get('segments')
    if category in ('duration', 'speed', 'crop', 'aspect_ratio', 'audio') and (old_windows is not None or new_windows is not None):
        if not isinstance(old_windows, dict) or not isinstance(new_windows, dict):
            return set(segments), True
        names = set(old_windows) | set(new_windows)
        if not names <= set(segments):
            return set(segments), True
        direct.update(sid for sid in names if old_windows.get(sid) != new_windows.get(sid))
        # 段映射只说明局部时序差异，不能遮掉同时改变的全局事实或资产。
        if {k: v for k, v in old.items() if k != 'segments'} == {k: v for k, v in new.items() if k != 'segments'}:
            return direct, False
    for sid, segment in segments.items():
        refs = segment.get('parameter_refs')
        values = refs.get(category) if isinstance(refs, dict) else None
        mapped = isinstance(values, list) and all(sb.identifier(v) for v in values)
        if not mapped:
            unknown = True
        elif values and (not identities or set(values) & identities):
            direct.add(sid)
        for ref in segment.get('references', []):
            if isinstance(ref, dict) and ref.get('role') in ROLE_CATEGORIES.get(category, set()) and ref.get('sha256') in shas:
                direct.add(sid)
    return direct, unknown


def assess_reuse(analysis, previous_parameters, current_parameters, plan):
    """纯函数：受影响观察列补查，未验证映射绝不宣称局部无影响。"""
    result = {'schema': 'vrd-analysis-reuse@1', 'status': 'blocked', 'reusable_observations': [],
        'recheck_items': [], 'affected_segments': [], 'blocked_reasons': [],
        'full_analysis_required': False, 'guide_decisions': [], 'generation_authorized': False}
    reasons = result['blocked_reasons']
    def block(code, full=False):
        if code not in reasons:
            reasons.append(code)
        if full:
            result['full_analysis_required'] = True
    try:
        old, current = _parameters(previous_parameters), _parameters(current_parameters)
        if not isinstance(analysis, dict) or analysis.get('schema') != 'vrd-analysis@1' or analysis.get('analysis_version') != 1:
            block('analysis_version_invalid', True)
            return result
        source, review = analysis.get('source'), analysis.get('review')
        if not isinstance(source, dict) or not isinstance(review, dict):
            block('analysis_invalid', True)
            return result
        if source.get('sha256') != current['source_sha256'] or old['source_sha256'] != source.get('sha256'):
            block('source_changed', True)
        if review.get('versions') != current['analysis_versions'] or review.get('versions') != old['analysis_versions']:
            block('analysis_method_changed', True)
        if analysis.get('parameters') is None:
            block('parameter_context_missing', True)
        elif _parameters(analysis['parameters']) != old:
            block('parameter_context_mismatch', True)
        if set(current) - (set(CATEGORIES) | {'source_sha256', 'analysis_versions', 'guides'}):
            block('unknown_parameters', True)
        if set(old) - (set(CATEGORIES) | {'source_sha256', 'analysis_versions', 'guides'}):
            block('unknown_parameters', True)
        duration = source.get('media_metadata', {}).get('duration_s')
        observations = analysis.get('observations')
        if not sb.number(duration) or duration <= 0 or not isinstance(observations, dict):
            block('analysis_invalid', True)
            return result
        if not isinstance(plan, dict) or not isinstance(plan.get('segments'), list) or not plan['segments']:
            block('plan_invalid')
            return result
        segments = {}
        for segment in plan['segments']:
            if (not isinstance(segment, dict) or not sb.identifier(segment.get('id')) or segment['id'] in segments
                    or not _window(segment.get('source_window_s'), duration)):
                block('plan_invalid')
                return result
            segments[segment['id']] = segment
        items = []
        seen = set()
        defaults = {'actions': set(CATEGORIES), 'shots': set(CATEGORIES) - {'audio'},
                    'rhythm': {'speed', 'duration', 'audio'}, 'audio_facts': {'audio', 'duration', 'speed', 'product', 'combination'}}
        for group in defaults:
            values = observations.get(group)
            if not isinstance(values, list) or not values:
                block('analysis_invalid', True)
                return result
            for item in values:
                if (not isinstance(item, dict) or not sb.identifier(item.get('id')) or item['id'] in seen
                        or not _window(item.get('range_s'), duration)
                        or item.get('classification') not in ('observed', 'inferred', 'unknown')):
                    block('analysis_invalid', True)
                    return result
                seen.add(item['id'])
                depends = item.get('depends_on', list(defaults[group]))
                if not isinstance(depends, list) or any(not isinstance(c, str) or c not in CATEGORIES for c in depends):
                    block('observation_mapping_unknown')
                    depends = list(CATEGORIES)
                items.append((item, set(depends)))
        changed = [category for category in CATEGORIES if old.get(category) != current.get(category)]
        direct = set()
        by_category = {}
        for category in changed:
            mapped, unknown = _category_segments(category, old, current, segments)
            if unknown:
                block('parameter_mapping_unknown')
                mapped = set(segments)
            by_category[category] = mapped
            direct.update(mapped)
        closure = variant_impact.dependency_closure(plan, sorted(direct), plan.get('locked_segments', []))
        for reason in closure['errorcodes']:
            block(reason)
        result['affected_segments'] = closure['affected_segments']
        affected = set(result['affected_segments'])
        if result['full_analysis_required']:
            result['affected_segments'] = list(segments)
            return result
        constraints = analysis.get('applicability', {}).get('constraints')
        unknowns = analysis.get('applicability', {}).get('unknowns')
        if (not isinstance(constraints, list) or not isinstance(unknowns, list)
                or any(not _text(v) for v in constraints + unknowns)):
            block('analysis_invalid', True)
            return result
        parameter_sha = rec.canonical_hash(current)
        def add_check(observation_id, span, sids, categories, codes):
            checks = sorted({c for category in categories for c in CHECKS[category]})
            if len(changed) > 1:
                checks.append('cross_parameter_interactions')
            identity = {'observation_id': observation_id, 'parameters_sha256': parameter_sha,
                        'segments': sids, 'checks': checks, 'range_s': span}
            result['recheck_items'].append({'id': 'recheck-' + rec.canonical_hash(identity)[:24],
                'observation_id': observation_id, 'range_s': span, 'segment_ids': sids,
                'required_checks': checks, 'constraints': list(constraints), 'unknowns': list(unknowns),
                'reason_codes': codes})
        for item, depends in items:
            start, end = item['range_s']
            sids = [sid for sid, s in segments.items() if s['source_window_s'][0] < end and s['source_window_s'][1] > start]
            categories = [c for c in changed if c in depends]
            invalid = item['classification'] == 'unknown'
            if invalid or categories and affected.intersection(sids):
                add_check(item['id'], item['range_s'], sids, categories or list(depends),
                          ['observation_unverified'] if invalid else [c + '_changed' for c in categories])
            else:
                result['reusable_observations'].append(item['id'])
        # 参数适配和原片事实不同：没有关联观察也必须检查新人物/场景/商品的实际限制。
        for category in changed:
            for sid in segments:
                if sid in by_category[category]:
                    add_check(None, segments[sid]['source_window_s'], [sid], [category], [category + '_adaptation'])
        previous_guides, current_guides = old.get('guides', {}), current.get('guides', {})
        if not isinstance(previous_guides, dict) or not isinstance(current_guides, dict):
            block('guide_key_invalid')
        else:
            for sid in segments:
                before, after = guide_key_digest(previous_guides.get(sid)), guide_key_digest(current_guides.get(sid))
                if (before and previous_guides[sid]['source_sha256'] != old['source_sha256']
                        or after and current_guides[sid]['source_sha256'] != current['source_sha256']):
                    before, after = None, None
                result['guide_decisions'].append({'segment_id': sid,
                    'key_matches': bool(before and before == after), 'requires_actual_byte_check': True,
                    'reason': None if before and before == after else 'guide_key_missing_or_changed'})
        result['status'] = 'blocked' if reasons else 'needs_review' if result['recheck_items'] else 'reusable'
        return result
    except (AnalysisUseError, ValueError, TypeError, KeyError, AttributeError, OverflowError) as exc:
        block(exc.code if isinstance(exc, AnalysisUseError) else 'analysis_invalid')
        result['reusable_observations'] = []
        return result


def _result(status, *reasons, **fields):
    return {'status': status, 'reasons': list(reasons), 'generation_authorized': False, **fields}


def _trusted_owner(owner_context):
    try:
        return store._owner(owner_context)
    except store._Invalid:
        raise AnalysisUseError('owner_context_unavailable') from None


def _event(project_id, run_id, phase, mode, origin, started, elapsed, outcome, analysis_id, ranges):
    event = {'event_id': 'event-' + uuid.uuid4().hex, 'operation_id': 'operation-' + uuid.uuid4().hex,
        'run_id': run_id, 'project_id': project_id, 'analysis_id': analysis_id,
        'phase': phase, 'started_at': started, 'elapsed_ms': elapsed, 'outcome': outcome,
        'observation_mode': mode, 'measurement_origin': origin, 'observed_ranges': ranges,
        'human_intervention': False}
    if outcome != 'success':
        event['failure_reason'] = 'operation_cancelled' if outcome == 'cancelled' else 'operation_failed'
    # 本地调度边界没有宿主签收的模型调用ID，始终不伪填model_call_id或零API数。
    return event


@contextmanager
def _operation(project, run_id, phase, mode, origin, analysis_id=None, ranges=None):
    config = rec.read_json_object(project / 'project.json')
    started, start = rec.now_iso(), time.perf_counter_ns()
    outcome, pending = 'success', None
    try:
        yield
    except BaseException as exc:
        pending = exc
        outcome = 'failure' if isinstance(exc, Exception) else 'cancelled'
        raise
    finally:
        event = _event(config['project_id'], run_id, phase, mode, origin, started,
            (time.perf_counter_ns() - start) / 1_000_000, outcome, analysis_id, ranges or [])
        try:
            recorded = metrics.record_analysis_event(project, event)
            if recorded['status'] not in ('recorded', 'duplicate') and pending is None:
                raise AnalysisUseError('metrics_record_failed')
        except BaseException:
            if pending is None:
                raise


def _copy_evidence_inputs(project, source, run_id, record, evidence_files):
    import revision_creation as revision
    refs = store._validate(record)
    if not isinstance(evidence_files, dict) or set(evidence_files) != set(refs):
        raise AnalysisUseError('analysis_evidence_invalid')
    directory = rec.safe_absolute_path(source.parent / 'analysis-evidence' / run_id)
    directory.mkdir(parents=True)
    packed = {}
    for name, expected in refs.items():
        path = rec.safe_absolute_path(evidence_files[name])
        if not path.is_relative_to(project):
            raise AnalysisUseError('analysis_evidence_invalid')
        suffix = path.suffix.lower()
        if len(suffix) > 12 or not suffix.replace('.', '').isalnum():
            suffix = '.bin'
        target = directory / (expected + suffix)
        if not target.exists():
            revision._copy(path, target, expected)
        elif rec.sha256_file(path) != expected or rec.sha256_file(target) != expected:
            raise AnalysisUseError('analysis_evidence_invalid')
        packed[name] = target
    return packed


def _analyze_project(project, library_root, owner_context, parameters, observer):
    """受信adapter内部入口；observer必须由宿主显式传入，没有自动观察实现。"""
    try:
        _trusted_owner(owner_context)
        project = rec.safe_absolute_path(project)
        normalized = _parameters(parameters)
        config = rec.read_json_object(project / 'project.json')
        plan = rec.read_json_object(project / 'edit/production-plan.json')
        if not sb.identifier(config.get('project_id')) or config.get('project_id') != plan.get('project_id'):
            raise AnalysisUseError('project_identity_mismatch')
        if observer is None or not callable(getattr(observer, 'full', None)):
            raise AnalysisUseError('observer_context_unavailable', 'needs_review')
        run_id = 'run-' + uuid.uuid4().hex
        origin = 'synthetic_fixture' if getattr(observer, 'synthetic', False) is True else 'local_monotonic'
        with _operation(project, run_id, 'total', 'first', origin):
            media = sb.source_media(project, plan)
            source = sb.local(project, plan['source']['file'])
            if normalized['source_sha256'] != rec.sha256_file(source):
                raise AnalysisUseError('source_changed', 'needs_review')
            with _operation(project, run_id, 'full_analysis', 'first', origin,
                            ranges=[[0, plan['source_duration_s']]]):
                try:
                    supplied = observer.full(source, project, copy.deepcopy(normalized))
                except Exception:
                    raise AnalysisUseError('observer_failed') from None
                if not isinstance(supplied, dict) or not isinstance(supplied.get('record'), dict):
                    raise AnalysisUseError('analysis_record_required', 'needs_review')
            record = copy.deepcopy(supplied['record'])
            if (record.get('origin_project_id') != config['project_id']
                    or record.get('source', {}).get('sha256') != normalized['source_sha256']
                    or record.get('review', {}).get('versions') != normalized['analysis_versions']
                    or bool(record.get('review', {}).get('synthetic')) != (origin == 'synthetic_fixture')):
                raise AnalysisUseError('analysis_context_mismatch', 'needs_review')
            record['parameters'] = normalized
            with _operation(project, run_id, 'material_prepare', 'first', origin):
                packed = _copy_evidence_inputs(project, source, run_id, record, supplied.get('evidence_files'))
                saved = store.save_analysis(library_root, owner_context, source, record, packed)
                if saved['status'] != 'hit':
                    raise AnalysisUseError(saved['reasons'][0] if saved['reasons'] else 'analysis_not_reusable', saved['status'])
        return _result('hit', analysis_id=saved['analysis_id'], record_sha256=saved['record_sha256'],
                       run_id=run_id, metrics=metrics.analysis_metrics_summary(project))
    except (AnalysisUseError, store._Invalid) as exc:
        return _result(exc.status if hasattr(exc, 'status') else 'blocked', exc.code)
    except (OSError, ValueError, TypeError, KeyError, AttributeError):
        return _result('blocked', 'analysis_operation_failed')


def _check_materials(root, rows, assessment, parameters, source_sha):
    if not isinstance(rows, list) or any(not isinstance(r, dict) for r in rows):
        raise AnalysisUseError('analysis_recheck_required', 'needs_review')
    expected = {item['id']: item for item in assessment['recheck_items']}
    actual = {}
    for row in rows:
        key = row.get('check_id')
        if not isinstance(key, str) or key not in expected or key in actual:
            raise AnalysisUseError('analysis_recheck_mismatch', 'needs_review')
        item = expected[key]
        if (row.get('schema') != 'vrd-analysis-recheck@1' or row.get('result') != 'pass'
                or row.get('source_sha256') != source_sha
                or row.get('parameters_sha256') != rec.canonical_hash(parameters)
                or row.get('checks') != item['required_checks'] or row.get('range_s') != item['range_s']
                or not rc.reviewer_valid(row, 'visual') or not sb.timestamp(row.get('reviewed_at'))
                or not sb.evidence_valid(root, row)):
            raise AnalysisUseError('analysis_recheck_mismatch', 'needs_review')
        actual[key] = row
    if set(actual) != set(expected):
        raise AnalysisUseError('analysis_recheck_required', 'needs_review')
    return [copy.deepcopy(actual[item['id']]) for item in assessment['recheck_items']]


def _archive_paths(library_root, owner_context, found):
    base, namespace = store._base(library_root, owner_context)
    record = found['record']
    original, record_sha, directory = store._meta(base, namespace, record['source']['sha256'], found['analysis_id'])
    if record_sha != found['record_sha256'] or original != record:
        raise AnalysisUseError('analysis_changed', 'needs_review')
    return directory, {name: store._local(directory, item['file']) for name, item in record['evidence_files'].items()}


def _parameter_materials(plan, category, parameter):
    """按参数ID、所属段和实际角色取素材；无专属角色时才使用该段通用参考。"""
    identity = parameter.get('id')
    entity_roles = set().union(*ROLE_CATEGORIES.values())
    result = {}
    for segment in plan['segments']:
        values = segment.get('parameter_refs', {}).get(category)
        if not isinstance(values, list) or any(not sb.identifier(value) for value in values):
            raise AnalysisUseError('parameter_input_mismatch', 'needs_review')
        if identity is None and values:
            raise AnalysisUseError('parameter_input_mismatch', 'needs_review')
        refs = [ref for ref in segment.get('references', []) if 'from_segment' not in ref]
        specific = [ref for ref in refs if ref.get('role') in ROLE_CATEGORIES[category]]
        mapped = identity in values if identity is not None else bool(specific) and not values
        if not mapped:
            if specific and not values:
                raise AnalysisUseError('parameter_input_mismatch', 'needs_review')
            continue
        if len(values) > 1:
            raise AnalysisUseError('parameter_input_mismatch', 'needs_review')
        chosen = specific or [ref for ref in refs if ref.get('role') not in entity_roles]
        if any(not _sha(ref.get('sha256')) for ref in chosen):
            raise AnalysisUseError('parameter_input_mismatch', 'needs_review')
        result[segment['id']] = {'generic': not bool(specific),
            'references': [(ref.get('role'), ref['sha256']) for ref in chosen]}
    return result


def _parameter_inputs_match(previous, current, plan, previous_plan):
    """参数未变也核父子实际素材；缺资料、错角色或错段时要求宿主更新参数。"""
    for category in ('product', 'character', 'scene'):
        old, new = previous.get(category, {}), current.get(category, {})
        old_id, new_id = old.get('id'), new.get('id')
        declared = {asset['sha256'] for asset in new.get('assets', [])}
        before = _parameter_materials(previous_plan, category, old)
        after = _parameter_materials(plan, category, new)
        actual = {sha for item in after.values() for _, sha in item['references']}
        for segment in plan['segments']:
            values = segment['parameter_refs'][category]
            if old_id != new_id and old_id is not None and old_id in values:
                return False
        if declared and declared != actual or old_id != new_id and new_id is not None and not after:
            return False
        for sid in set(before) | set(after):
            prior, present = before.get(sid), after.get(sid)
            if prior == present:
                continue
            if old != new and declared and present:
                continue
            # 通用起态图可承载多个参数；明确更新且实际覆盖新图的那个参数负责补查，
            # 不能因此要求未变的商品/场景空assets也伪造变化。
            if declared or not prior or not present or not prior['generic'] or not present['generic']:
                return False
            segment = next(s for s in plan['segments'] if s['id'] == sid)
            covered = set()
            for other in ('product', 'character', 'scene'):
                candidate = current.get(other, {})
                if previous.get(other, {}) != candidate and candidate.get('id') in segment['parameter_refs'][other]:
                    covered.update(asset['sha256'] for asset in candidate.get('assets', []))
            added = set(present['references']) - set(prior['references'])
            if not covered or any(sha not in covered for _, sha in added):
                return False
    return True


def _initialize_reuse_revision(dest, parent_project, change_file, library_root, owner_context, source,
                               previous_parameters, current_parameters, *, run_directory,
                               observer=None, recheck_materials=None, material_root=None, analysis_id=None):
    """仅供受信host adapter调用。失败/取消指标保留在显式run_directory，父工程不写。"""
    import revision_creation as revision
    created = False
    run = None
    try:
        _trusted_owner(owner_context)
        dest, parent, change_file, source, run = (rec.safe_absolute_path(p) for p in
                                                (dest, parent_project, change_file, source, run_directory))
        if any(run.is_relative_to(p) or p.is_relative_to(run) for p in (dest, parent, change_file.parent)):
            raise AnalysisUseError('invalid_measurement_directory')
        normalized = _parameters(current_parameters)
        identity = {'project_id': 'project-' + uuid.uuid4().hex, 'revision_id': 'revision-' + uuid.uuid4().hex}
        run.mkdir(parents=True, exist_ok=False)
        (run / 'records').mkdir()
        revision._write(run / 'project.json', {**identity, 'mode': 'analysis_measurement_only'})
        run_id = 'run-' + uuid.uuid4().hex
        # 先取得档案的synthetic声明；lookup计时仍从真实调用开始，不把hit当零分析证据。
        started, lookup_start = rec.now_iso(), time.perf_counter_ns()
        try:
            found = store.find_analysis(library_root, owner_context, source)
        except BaseException as exc:
            origin = 'synthetic_fixture' if getattr(observer, 'synthetic', False) is True else 'local_monotonic'
            outcome = 'failure' if isinstance(exc, Exception) else 'cancelled'
            try:
                elapsed = (time.perf_counter_ns() - lookup_start) / 1_000_000
                for phase in ('lookup', 'total'):
                    metrics.record_analysis_event(run, _event(identity['project_id'], run_id, phase, 'reuse',
                        origin, started, elapsed, outcome, None, []))
            except BaseException:
                pass
            raise
        origin = 'synthetic_fixture' if (getattr(observer, 'synthetic', False) is True
                 or found.get('record', {}).get('review', {}).get('synthetic') is True) else 'local_monotonic'
        lookup = _event(identity['project_id'], run_id, 'lookup', 'reuse', origin, started,
            (time.perf_counter_ns() - lookup_start) / 1_000_000,
            'success' if found['status'] in ('hit', 'miss') else 'failure', found.get('analysis_id'), [])
        if metrics.record_analysis_event(run, lookup)['status'] != 'recorded':
            raise AnalysisUseError('metrics_record_failed')
        total_started, total_start = started, lookup_start
        outcome, pending = 'success', None
        try:
            if found['status'] != 'hit':
                raise AnalysisUseError(found['reasons'][0] if found['reasons'] else 'full_analysis_required',
                                       'needs_review' if found['status'] == 'miss' else found['status'])
            if analysis_id is not None and found['analysis_id'] != analysis_id:
                raise AnalysisUseError('analysis_head_changed', 'needs_review')
            if rec.sha256_file(source) != normalized['source_sha256']:
                raise AnalysisUseError('source_changed', 'needs_review')
            change, _ = revision._read(change_file)
            proposed = change.get('proposed_plan')
            if not isinstance(proposed, dict) or proposed.get('source', {}).get('sha256') != normalized['source_sha256']:
                raise AnalysisUseError('source_changed', 'needs_review')
            assessed_plan = copy.deepcopy(proposed)
            assessed_plan['locked_segments'] = list(dict.fromkeys(item['segment_id'] for item in change.get('locked_set', [])))
            assessment = assess_reuse(found['record'], previous_parameters, normalized, assessed_plan)
            if assessment['blocked_reasons']:
                raise AnalysisUseError(assessment['blocked_reasons'][0], 'needs_review')
            previous = _parameters(previous_parameters)
            if previous.get('product') != normalized.get('product') and change.get('kind') != 'product_swap':
                raise AnalysisUseError('product_fit_required', 'needs_review')
            parent_plan = rec.strict_json_loads(sb.bound_bytes(parent, {
                'file': 'edit/production-plan.json', 'sha256': change.get('parent', {}).get('plan_sha256')}))
            if not _parameter_inputs_match(previous, normalized, proposed, parent_plan):
                raise AnalysisUseError('parameter_input_mismatch', 'needs_review')
            selected = {item.get('asset_id'): item.get('segment_id')
                        for item in change.get('parent', {}).get('candidates', [])}
            if any(selected.get(asset_id) in assessment['affected_segments']
                   for asset_id in change.get('reuse_candidates', [])):
                raise AnalysisUseError('reuse_context_mismatch', 'needs_review')
            rows = recheck_materials
            supplied_root = rec.safe_absolute_path(material_root) if material_root is not None else run
            if assessment['recheck_items'] and rows is None:
                if observer is None or not callable(getattr(observer, 'partial', None)):
                    raise AnalysisUseError('analysis_recheck_required', 'needs_review')
                with _operation(run, run_id, 'partial_analysis', 'reuse', origin, found['analysis_id'],
                                [r['range_s'] for r in assessment['recheck_items']]):
                    try:
                        rows = observer.partial(source, copy.deepcopy(assessment['recheck_items']), run, copy.deepcopy(normalized))
                    except Exception:
                        raise AnalysisUseError('observer_failed') from None
                    supplied_root = run
                    rows = _check_materials(supplied_root, rows, assessment, normalized, normalized['source_sha256'])
            else:
                with _operation(run, run_id, 'review', 'reuse', origin, found['analysis_id']):
                    rows = _check_materials(supplied_root, rows or [], assessment, normalized, normalized['source_sha256'])
            directory, paths = _archive_paths(library_root, owner_context, found)
            def enrich(stage, new_plan, config):
                with _operation(run, run_id, 'material_prepare', 'reuse', origin, found['analysis_id']):
                    evidence = {}
                    for name, path in paths.items():
                        entry = found['record']['evidence_files'][name]
                        suffix = path.suffix.lower()
                        target_name = f"evidence/analysis/{found['analysis_id']}/{entry['sha256']}{suffix}"
                        target = revision._local(stage, target_name, existing=False)
                        if not target.exists():
                            revision._copy(path, target, entry['sha256'])
                        evidence[name] = {'file': target_name, 'sha256': entry['sha256']}
                    record_name = 'records/analysis-record.json'
                    revision._copy(directory / 'record.json', stage / record_name, found['record_sha256'])
                    rechecks = copy.deepcopy(rows)
                    for row in rechecks:
                        row['evidence'] = [revision._copy_evidence(stage, supplied_root, item) for item in row['evidence']]
                    use = {'schema': 'vrd-analysis-use@1', 'analysis_id': found['analysis_id'],
                        'record_sha256': found['record_sha256'], 'source_sha256': normalized['source_sha256'],
                        'analysis_record': {'file': record_name, 'sha256': found['record_sha256']},
                        'evidence_files': evidence, 'inherited_observation_ids': assessment['reusable_observations'],
                        'recheck_ids': [item['id'] for item in assessment['recheck_items']], 'rechecks': rechecks,
                        'invalidations': assessment['recheck_items'], 'parameters': normalized,
                        'parameters_sha256': rec.canonical_hash(normalized),
                        'previous_parameters_sha256': rec.canonical_hash(_parameters(previous_parameters)),
                        'created_at': rec.now_iso(), 'generation_authorized': False}
                    bound = revision._write(stage / 'records/analysis-use.json', use)
                    pointer = {'file': 'records/analysis-use.json', 'sha256': bound['sha256']}
                    new_plan['analysis_use'] = config['analysis_use'] = pointer
                def verify():
                    latest = store.find_analysis(library_root, owner_context, source)
                    if (latest['status'] != 'hit' or latest['analysis_id'] != found['analysis_id']
                            or latest['record_sha256'] != found['record_sha256']):
                        raise AnalysisUseError('analysis_changed', 'needs_review')
                    _check_materials(supplied_root, rows, assessment, normalized, normalized['source_sha256'])
                return verify
            with _operation(run, run_id, 'plan_prepare', 'reuse', origin, found['analysis_id']):
                output = revision._initialize_revision(dest, parent, change_file, enrichment=enrich, identity=identity)
                created = True
        except BaseException as exc:
            pending = exc
            outcome = 'failure' if isinstance(exc, Exception) else 'cancelled'
            raise
        finally:
            total = _event(identity['project_id'], run_id, 'total', 'reuse', origin, total_started,
                (time.perf_counter_ns() - total_start) / 1_000_000, outcome, found.get('analysis_id'), [])
            try:
                if metrics.record_analysis_event(run, total)['status'] != 'recorded' and pending is None:
                    raise AnalysisUseError('metrics_record_failed')
                if created:
                    # 指标不是输入审核或预算授权；已发布子工程追加本次实际操作事实。
                    for event in sb.read_rows(run, 'analysis-metrics'):
                        if metrics.record_analysis_event(dest, event)['status'] not in ('recorded', 'duplicate'):
                            raise AnalysisUseError('metrics_record_failed')
            except BaseException:
                if pending is None:
                    raise
        return _result('created', **output, analysis_id=found['analysis_id'], record_sha256=found['record_sha256'],
                       run_id=run_id, metrics=metrics.analysis_metrics_summary(dest))
    except (AnalysisUseError, store._Invalid, revision.RevisionError) as exc:
        if created:
            return _result('created', exc.code, metrics_status='incomplete')
        return _result(exc.status if hasattr(exc, 'status') else 'blocked', exc.code)
    except (OSError, ValueError, TypeError, KeyError, AttributeError):
        return _result('created' if created else 'blocked', 'analysis_operation_failed')


def analysis_use_errors(project, plan):
    """本地复制的观察和补查仍须对应实际字节；此回执不产生新视频QA。"""
    try:
        config = rec.read_json_object(sb.local(project, 'project.json'))
        if config.get('analysis_use') != plan.get('analysis_use') or not isinstance(plan.get('analysis_use'), dict):
            raise AnalysisUseError('analysis_use_mismatch')
        use = rec.strict_json_loads(sb.bound_bytes(project, plan['analysis_use']))
        if (use.get('schema') != 'vrd-analysis-use@1' or use.get('generation_authorized') is not False
                or use.get('source_sha256') != plan['source']['sha256']
                or use.get('record_sha256') != use.get('analysis_record', {}).get('sha256')):
            raise AnalysisUseError('analysis_use_mismatch')
        record = rec.strict_json_loads(sb.bound_bytes(project, use['analysis_record']))
        refs = store._validate(record)
        if (record.get('analysis_id') != use.get('analysis_id') or record['source']['sha256'] != use['source_sha256']
                or not isinstance(use.get('evidence_files'), dict) or set(use['evidence_files']) != set(refs)):
            raise AnalysisUseError('analysis_use_mismatch')
        for name, expected in refs.items():
            item = use['evidence_files'][name]
            if not isinstance(item, dict) or item.get('sha256') != expected:
                raise AnalysisUseError('analysis_use_mismatch')
            data = sb.bound_bytes(project, item)
            if name == record['source']['inspection_report']['file']:
                store._inspection(rec.strict_json_loads(data), record)
        current = _parameters(use['parameters'])
        if (rec.canonical_hash(current) != use['parameters_sha256']
                or rec.canonical_hash(_parameters(record['parameters'])) != use['previous_parameters_sha256']):
            raise AnalysisUseError('analysis_use_mismatch')
        import revision_creation as revision
        manifest, _, parent = revision._revision(project, plan)
        parent_plan = rec.strict_json_loads(sb.bound_bytes(parent, {
            'file': 'edit/production-plan.json', 'sha256': manifest['parent_plan_sha256']}))
        if not _parameter_inputs_match(_parameters(record['parameters']), current, plan, parent_plan):
            raise AnalysisUseError('parameter_input_mismatch')
        for segment in plan['segments']:
            for ref in segment.get('references', []):
                if 'from_segment' not in ref:
                    sb.bound_file(project, ref)
        assessment = assess_reuse(record, record['parameters'], current, plan)
        if (assessment['blocked_reasons'] or assessment['reusable_observations'] != use.get('inherited_observation_ids')
                or [r['id'] for r in assessment['recheck_items']] != use.get('recheck_ids')
                or assessment['recheck_items'] != use.get('invalidations')):
            raise AnalysisUseError('analysis_use_mismatch')
        _check_materials(project, use.get('rechecks'), assessment, current, use['source_sha256'])
        return []
    except (AnalysisUseError, store._Invalid, OSError, ValueError, TypeError, KeyError, AttributeError):
        return [{'code': 'analysis_recheck_required', 'location': 'analysis_use'}]


def main():
    parser = argparse.ArgumentParser(description='Authenticated host context is required for private analysis reuse')
    parser.add_argument('--library-root')
    parser.add_argument('--source')
    parser.add_argument('--analysis-id')
    parser.add_argument('--parameters')
    parser.parse_args()
    print(json.dumps({'status': 'blocked', 'reasons': ['owner_context_unavailable'], 'generation_authorized': False}))
    return 2


if __name__ == '__main__':
    raise SystemExit(main())
