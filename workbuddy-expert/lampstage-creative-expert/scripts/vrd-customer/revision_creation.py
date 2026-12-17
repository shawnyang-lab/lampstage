"""只读父工程、原子创建子修订。候选复用仅登记待审来源，不继承授权。"""
from __future__ import annotations

import argparse
import copy
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import shutil
import subprocess
import uuid

import review_contract as rc
import source_bindings as sb
import validate_plan
import variant_impact
import vrd_records as rec

CHANGE_SCHEMA = 'vrd-revision-change@1'
REVISION_SCHEMA = 'vrd-revision@1'
ENCODER_VERSION = 'vrd-window@1-libx264-medium-crf17-yuv420p-aac128k'
SEGMENT_FIELDS = {'source_window_s', 'request_duration_s', 'before_state', 'action', 'after_state',
    'camera', 'required_action_ids', 'references', 'prompt', 'guide_spec', 'start_from_segment',
    'continuity_from', 'product_fact_ids', 'parameter_refs', 'constraints'}
PLAN_FIELDS = {'required_actions', 'delivery_plan', 'unresolved_conflicts'}
ORIGINAL_PLAN_FIELDS = PLAN_FIELDS | {'creation_assets', 'creation_reviews', 'target_duration_s',
    'selling_points', 'voiceover', 'subtitles', 'cta', 'audio_policy'}
ORIGINAL_SEGMENT_FIELDS = (SEGMENT_FIELDS - {'source_window_s', 'guide_spec', 'product_fact_ids'}) | {
    'script_window_s', 'target_duration_s', 'character', 'scene', 'product_locks', 'fact_ids',
    'selling_point_ids', 'voiceover_ids', 'subtitle_ids', 'cta_ids'}
TAIL_FIELDS = validate_plan.TAIL_BINDING_FIELDS
TERMINAL = {'completed', 'failed', 'cancelled'}


class RevisionError(ValueError):
    def __init__(self, code, *, impact=None):
        super().__init__(code)
        self.code = code
        self.impact = impact


def _fail(code, **details):
    raise RevisionError(code, **details)


def _text(value):
    return isinstance(value, str) and 0 < len(value.strip()) <= 4096


def _sha(value):
    return isinstance(value, str) and bool(sb.HASH.fullmatch(value))


def _original(plan):
    return plan.get('plan_origin') == {'kind': 'original_script'}


def _name(value):
    if (not isinstance(value, str) or not value or '\\' in value or ':' in value
            or value.startswith('/') or any(part in ('', '.', '..') for part in value.split('/'))):
        _fail('invalid_local_path')
    return PurePosixPath(value)


def _local(root, name, *, existing=True):
    root = rec.safe_absolute_path(root)
    path = rec.safe_absolute_path(root / _name(name))
    if not path.is_relative_to(root) or existing and not path.is_file():
        _fail('invalid_local_path')
    return path


def _read(path):
    path = rec.safe_absolute_path(path)
    if path.stat().st_size > 16 * 1024 * 1024:
        _fail('revision_input_invalid')
    raw = path.read_bytes()
    return rec.strict_json_loads(raw), hashlib.sha256(raw).hexdigest()


def _write(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    raw = json.dumps(value, ensure_ascii=False, sort_keys=True, allow_nan=False, indent=2).encode('utf-8')
    with path.open('xb') as output:
        output.write(raw)
        output.flush()
        os.fsync(output.fileno())
    return {'file': path, 'sha256': hashlib.sha256(raw).hexdigest()}


def _tree(root):
    root = rec.safe_absolute_path(root)
    result = {}
    for path in sorted(root.rglob('*')):
        checked = rec.safe_absolute_path(path)
        if checked.is_dir():
            continue
        if not checked.is_file():
            _fail('parent_snapshot_mismatch')
        result[checked.relative_to(root).as_posix()] = rec.sha256_file(checked)
    return result


def _rows(project, name):
    rows = sb.read_rows(project, name)
    if any(not isinstance(row, dict) for row in rows):
        _fail('parent_snapshot_mismatch')
    return rows


def _job_history(project, baseline=None):
    """仅从真实JSONL字节推导边界；旧快照不回填、不猜测创建时间。"""
    path = _local(project, 'records/jobs.jsonl', existing=False)
    exists = path.is_file()
    raw = path.read_bytes() if exists else b''
    if raw and not raw.endswith(b'\n'):
        _fail('parent_jobs_baseline_mismatch')
    boundary = 0
    if baseline is not None:
        if (not isinstance(baseline, dict)
                or set(baseline) != {'schema', 'exists', 'size', 'sha256'}
                or baseline.get('schema') != 'vrd-jobs-baseline@1'
                or type(baseline.get('exists')) is not bool
                or type(baseline.get('size')) is not int or baseline['size'] < 0
                or not _sha(baseline.get('sha256'))):
            _fail('parent_jobs_baseline_mismatch')
        size = baseline['size']
        prefix = raw[:size]
        if (baseline['exists'] and not exists or not baseline['exists'] and size != 0
                or len(prefix) != size or size and not prefix.endswith(b'\n')
                or hashlib.sha256(prefix).hexdigest() != baseline['sha256']):
            _fail('parent_jobs_baseline_mismatch')
        boundary = len(prefix.splitlines(keepends=True))
    lines = raw.splitlines(keepends=True)
    rows = []
    for index, line in enumerate(lines):
        if not line.strip():
            continue
        row = rec.strict_json_loads(line)
        if not isinstance(row, dict):
            _fail('parent_snapshot_mismatch')
        rows.append((index >= boundary, row, hashlib.sha256(line).hexdigest()))
    return rows, {'schema': 'vrd-jobs-baseline@1', 'exists': exists,
                  'size': len(raw), 'sha256': hashlib.sha256(raw).hexdigest()}


def _job_fact(event):
    """记录时间不是调用新事实；其余原始字段均保留在风险摘要中。"""
    return {key: value for key, value in event.items() if key != 'occurred_at'}


def _recovery_risks(parent, snapshot):
    """风险留在追加历史中，终态不抹除；同原身份再次风险会改变审核摘要。"""
    baseline = snapshot.get('jobs_baseline')
    history, _ = _job_history(parent, baseline)
    identities, risks = {}, {}
    request_ids = {}
    keys = ('request_id', 'attempt_id', 'request_sha256', 'segment_id')

    def identity(value):
        if not isinstance(value, dict):
            _fail('parent_call_identity_conflict')
        call = {k: value.get(k) for k in keys}
        # Calls._record 的原生日志使用job_id保存request_id，兼容其真实格式。
        if 'request_id' not in value:
            call['request_id'] = value.get('job_id')
        elif value.get('job_id') is not None and value['job_id'] != call['request_id']:
            _fail('parent_call_identity_conflict')
        aid, rid = call['attempt_id'], call['request_id']
        if (not sb.identifier(aid) or not _sha(call['request_sha256'])
                or rid is not None and not sb.identifier(rid)
                or not sb.identifier(call['segment_id'])
                or aid in identities and identities[aid] != call
                or rid is not None and rid in request_ids and request_ids[rid] != aid):
            _fail('parent_call_identity_conflict')
        identities[aid] = call
        if rid is not None:
            request_ids[rid] = aid
        return aid

    for path in sorted((parent / 'requests/lampstage').glob('*.json')):
        request, _ = _read(_local(parent, path.relative_to(parent).as_posix()))
        aid = identity(request)
        if request['request_id'] != path.stem:
            _fail('parent_call_identity_conflict')
        # 创建后才出现的已提交请求也属于新风险，即使没有留下unknown日志。
        if (path.relative_to(parent).as_posix() not in snapshot['materials']
                and request.get('state') in ('submitting', 'submission_unknown', 'unknown', 'remote_observed')):
            risks[aid] = identities[aid]
    for call in snapshot['unresolved_calls']:
        risks[identity(call)] = call
    previous_facts, meaningful_history = {}, {}
    for after, event, _ in history:
        if event.get('engine_step') != 'lampstage_single_call':
            continue
        aid = identity(event)
        state, remote = event.get('state'), event.get('remote_status')
        fact_sha = rec.canonical_hash(_job_fact(event))
        duplicate_terminal = (state == 'remote_observed' and remote in TERMINAL
                              and previous_facts.get(aid) == fact_sha)
        previous_facts[aid] = fact_sha
        if duplicate_terminal:
            continue
        meaningful_history.setdefault(aid, []).append(fact_sha)
        unresolved = state in ('submitting', 'submission_unknown', 'unknown') or (
            state == 'remote_observed' and remote not in TERMINAL)
        # 旧快照只能保守纳入实际未决历史，不能把普通成功调用全部重审。
        if after and (unresolved or baseline is not None and state == 'remote_observed'):
            risks[aid] = identities[aid]
    for call in _unresolved_calls(parent):
        risks[identity(call)] = call
    result = []
    for aid in sorted(risks):
        call = dict(identities[aid])
        call['history_sha256'] = rec.canonical_hash(meaningful_history.get(aid, []))
        result.append(call)
    return result


def _unresolved_calls(project):
    """按原请求/追加日志恢复状态，只输出有限身份，不把旧调用变成子请求。"""
    context = sb.watch_context(project)
    jobs = _rows(project, 'jobs')
    calls, known = [], set()
    for path in sorted((project / 'requests/lampstage').glob('*.json')):
        request, _ = _read(_local(project, path.relative_to(project).as_posix()))
        rid, aid, sha = (request.get(k) for k in ('request_id', 'attempt_id', 'request_sha256'))
        if not sb.identifier(rid) or rid != path.stem or not sb.identifier(aid) or not _sha(sha):
            _fail('parent_snapshot_mismatch')
        known.add(aid)
        events = [r for r in jobs if r.get('engine_step') == 'lampstage_single_call'
                  and r.get('attempt_id') == aid]
        latest = events[-1] if events else request
        state = latest.get('state')
        remote = latest.get('remote_status') or request.get('remote_status')
        if state == 'prepared' and rec.submission_intent_unresolved(request, events):
            state = 'submission_unknown'
        if state in ('submitting', 'submission_unknown', 'unknown') or state == 'remote_observed' and remote not in TERMINAL:
            calls.append({'request_id': rid, 'attempt_id': aid, 'request_sha256': sha,
                'segment_id': request.get('segment_id'), 'state': state})
    orphan = {}
    for event in jobs:
        if event.get('engine_step') == 'lampstage_single_call' and event.get('attempt_id') not in known:
            aid = event.get('attempt_id')
            if not sb.identifier(aid) or not _sha(event.get('request_sha256')):
                _fail('parent_snapshot_mismatch')
            orphan[aid] = event
    for event in orphan.values():
        if (event.get('event') == 'submission_recovered_unaccepted'
                or event.get('state') in ('submitting', 'submission_unknown', 'unknown')
                or event.get('state') == 'remote_observed' and event.get('remote_status') not in TERMINAL):
            rid = event.get('request_id')
            if rid is not None and not sb.identifier(rid):
                _fail('parent_snapshot_mismatch')
            calls.append({k: event.get(k) for k in ('request_id', 'attempt_id', 'request_sha256', 'segment_id', 'state')})
    if sb.context_files(project) != context:
        _fail('parent_snapshot_mismatch')
    return calls


def semantic_plan(plan):
    """审核声明可补齐；身份、素材与语义始终绑定，派生尾帧由独立合同验证。"""
    value = copy.deepcopy(plan)
    value.pop('revision_manifest', None)
    value.pop('source_review', None)
    for segment in value.get('segments', []):
        for ref in segment.get('references', []):
            ref.pop('review', None)
            if 'from_segment' in ref:
                for key in TAIL_FIELDS:
                    ref.pop(key, None)
    return value


def reuse_context(plan, sid):
    return validate_plan.plan_context_sha256(semantic_plan(plan), sid)


def _bindings(value):
    result = {}
    def visit(item):
        if isinstance(item, dict):
            if 'file' in item and 'sha256' in item:
                name, sha = item['file'], item['sha256']
                _name(name)
                if not _sha(sha) or name in result and result[name] != sha:
                    _fail('revision_input_invalid')
                result[name] = sha
            for child in item.values():
                visit(child)
        elif isinstance(item, list):
            for child in item:
                visit(child)
    visit(value)
    return result


def _parent_snapshot(parent, expected, before):
    plan, plan_sha = _read(_local(parent, 'edit/production-plan.json'))
    config, _ = _read(_local(parent, 'project.json'))
    if (plan.get('schema') != 'vrd-production-plan@2' or not isinstance(expected, dict)
            or expected.get('kind') not in ('accepted_segments', 'accepted_delivery')
            or expected.get('plan_sha256') != plan_sha
            or any(not sb.identifier(plan.get(k)) or config.get(k) != plan[k] or expected.get(k) != plan[k]
                   for k in ('project_id', 'revision_id'))):
        _fail('parent_snapshot_mismatch')
    unknown = _unresolved_calls(parent)
    checked = validate_plan.validate(plan, parent)
    if not checked['ok'] and not (unknown and all(e['code'] == 'dependency_parent_unresolved' for e in checked['errors'])):
        _fail('parent_snapshot_mismatch')
    if expected['kind'] == 'accepted_delivery':
        import delivery_status
        delivery = expected.get('delivery')
        if not isinstance(delivery, dict) or not _sha(delivery.get('sha256')):
            _fail('parent_snapshot_mismatch')
        file = _local(parent, delivery.get('file'))
        verdict = delivery_status.assess(parent, file.relative_to(parent).as_posix())
        if verdict['label'] != 'accepted' or not verdict['accepted_by_user'] or verdict['sha256'] != delivery['sha256']:
            _fail('parent_snapshot_mismatch')
    descriptors = expected.get('candidates')
    if not isinstance(descriptors, list) or not descriptors:
        _fail('parent_snapshot_mismatch')
    assets = _rows(parent, 'assets')
    selections = {r.get('segment_id'): r.get('candidate_asset_id') for r in _rows(parent, 'selections')}
    qa = _rows(parent, 'qa')
    segments = {s['id']: s for s in plan['segments']}
    selected, seen = [], set()
    for item in descriptors:
        if (not isinstance(item, dict) or set(item) != {'segment_id', 'asset_id', 'sha256'}
                or not sb.identifier(item.get('segment_id')) or item['segment_id'] not in segments
                or not sb.identifier(item.get('asset_id')) or item['asset_id'] in seen or not _sha(item.get('sha256'))):
            _fail('parent_snapshot_mismatch')
        seen.add(item['asset_id'])
        sid = item['segment_id']
        matches = [a for a in assets if a.get('id') == item['asset_id']]
        if (len(matches) != 1 or selections.get(sid) != item['asset_id']
                or matches[0].get('role') not in ('segment_candidate', 'reused_segment_candidate')
                or matches[0].get('sha256') != item['sha256']
                or not isinstance(matches[0].get('observed_metadata'), dict)
                or matches[0]['observed_metadata'].get('segment_id') != sid
                or sid in checked['waiting_for_candidate']):
            _fail('parent_snapshot_mismatch')
        asset = matches[0]
        file = _local(parent, asset.get('path_or_source'))
        if rec.sha256_file(file) != item['sha256']:
            _fail('parent_snapshot_mismatch')
        rec.validate_media(file, 'video')
        review = rc.latest_segment(parent, qa, asset['path_or_source'])
        if rc.segment_errors(parent, plan, sid, asset['path_or_source'], review):
            _fail('parent_snapshot_mismatch')
        if asset['role'] == 'reused_segment_candidate' and reuse_candidate_error(parent, plan, asset):
            _fail('parent_snapshot_mismatch')
        sb.latest_plan_review(parent, plan, sid)
        if not _original(plan):
            sb.guide_entry(parent, plan, segments[sid])
        selected.append({'segment_id': sid, 'asset_id': asset['id'], 'file': asset['path_or_source'],
            'sha256': item['sha256'], 'plan_context_sha256': validate_plan.plan_context_sha256(plan, sid),
            'review': review})
    # 调用日志可追加恢复；其余实际输入/候选/审核均在后续准入时继续核验。
    mutable_requests = {f"requests/lampstage/{item['request_id']}.json" for item in unknown if item['request_id']}
    materials = {name: sha for name, sha in before.items()
                 if name not in ('records/jobs.jsonl', 'records/cost.jsonl')
                 and name not in mutable_requests and not name.startswith('.vrd-locks/')}
    snapshot = {'schema': 'vrd-parent-snapshot@1', 'kind': expected['kind'],
        'project_id': plan['project_id'], 'revision_id': plan['revision_id'], 'plan_sha256': plan_sha,
        'selected_candidates': selected, 'materials': materials, 'unresolved_calls': unknown,
        'jobs_baseline': _job_history(parent)[1]}
    return plan, snapshot


def _lookup(value, path):
    parts = path.split('.')
    current = value
    for part in parts:
        if isinstance(current, dict):
            if part not in current:
                return False, None
            current = current[part]
        elif isinstance(current, list) and part.isdecimal() and str(int(part)) == part and int(part) < len(current):
            current = current[int(part)]
        else:
            return False, None
    return True, current


def _assign(value, path, exists, after):
    parts = path.split('.')
    current = value
    for part in parts[:-1]:
        if isinstance(current, dict) and part in current:
            current = current[part]
        elif isinstance(current, list) and part.isdecimal() and int(part) < len(current):
            current = current[int(part)]
        else:
            _fail('unlisted_change')
    key = parts[-1]
    if isinstance(current, dict):
        if exists:
            current[key] = copy.deepcopy(after)
        else:
            current.pop(key, None)
    elif isinstance(current, list) and key.isdecimal() and int(key) < len(current) and exists:
        current[int(key)] = copy.deepcopy(after)
    else:
        _fail('unlisted_change')


def _bundle_evidence(bundle, values):
    if not isinstance(values, list) or not values:
        _fail('change_evidence_required')
    for value in values:
        if not isinstance(value, dict) or value.get('kind') not in rc.EVIDENCE_KINDS:
            _fail('change_evidence_required')
        sb.bound_bytes(bundle, value)
        _local(bundle, value.get('file'))


def _selected_input(parent, bundle, copies, binding):
    """Resolve a declared child input, never fall back to an undeclared parent file."""
    if not isinstance(copies, list):
        _fail('input_selection_required')
    matches = [item for item in copies if isinstance(item, dict) and item.get('file') == binding.get('file')]
    if len(matches) != 1:
        _fail('input_selection_required')
    item = matches[0]
    if (set(item) != {'origin', 'source_file', 'file', 'sha256'}
            or item.get('origin') not in ('parent', 'change') or item.get('sha256') != binding.get('sha256')):
        _fail('input_binding_mismatch')
    path = _local(parent if item['origin'] == 'parent' else bundle, item['source_file'])
    if rec.sha256_file(path) != binding['sha256']:
        _fail('input_binding_mismatch')
    return path


def _original_inputs(plan, parent, bundle, copies):
    """Close creation JSON/evidence bindings before publishing the isolated child."""
    required = _bindings({key: plan[key] for key in ('creation_assets', 'creation_reviews', 'segments',
                                                   'audio_policy') if key in plan})
    pending = list(_bindings({key: plan[key] for key in ('creation_assets', 'creation_reviews')}))
    visited = set()
    while pending:
        name = pending.pop()
        if name in visited:
            continue
        visited.add(name)
        path = _selected_input(parent, bundle, copies, {'file': name, 'sha256': required[name]})
        if path.suffix.lower() != '.json':
            continue
        if path.stat().st_size > 16 * 1024 * 1024:
            _fail('revision_input_invalid')
        doc = rec.strict_json_loads(b'{"value":' + path.read_bytes() + b'}')['value']
        for nested, sha in _bindings(doc).items():
            if nested in required and required[nested] != sha:
                _fail('input_binding_mismatch')
            required[nested] = sha
            pending.append(nested)
    return required


def _creation_seeds(parent_plan, proposed, parent, bundle, copies):
    """Fact changes fan out; re-versioning an otherwise unchanged shot does not."""
    old_segments = {s['id']: s for s in parent_plan['segments']}
    new_segments = {s['id']: s for s in proposed['segments']}
    seeds = set()
    for kind in ('product_brief', 'concepts', 'script'):
        before_binding = parent_plan['creation_assets'][kind]
        after_binding = proposed['creation_assets'][kind]
        if before_binding == after_binding:
            continue
        if parent is None:
            _fail('original_creation_context_required')
        before = rec.strict_json_loads(sb.bound_bytes(parent, before_binding))
        after, _ = _read(_selected_input(parent, bundle, copies, after_binding))
        if not isinstance(before, dict) or not isinstance(after, dict):
            _fail('revision_input_invalid')
        if kind == 'product_brief':
            old_facts = {f['fact_id']: f for f in before['facts']}
            new_facts = {f['fact_id']: f for f in after['facts']}
            changed = {fid for fid in old_facts.keys() | new_facts.keys() if old_facts.get(fid) != new_facts.get(fid)}
            seeds.update(sid for sid in old_segments if changed.intersection(
                set(old_segments[sid].get('fact_ids', [])) | set(new_segments[sid].get('fact_ids', []))))
            ignored = {'version', 'facts'}
        elif kind == 'script':
            old_shots = {s['shot_id']: s for s in before['shots']}
            new_shots = {s['shot_id']: s for s in after['shots']}
            seeds.update(sid for sid in old_segments if old_shots.get(sid) != new_shots.get(sid))
            ignored = {'version', 'product_brief', 'concepts', 'authorship', 'shots'}
        else:
            ignored = {'version', 'product_brief', 'authorship'}
        if {k: v for k, v in before.items() if k not in ignored} != {k: v for k, v in after.items() if k not in ignored}:
            seeds.update(old_segments)
    return seeds


def _changes(parent_plan, change, bundle, *, parent=None):
    proposed = change.get('proposed_plan')
    records = change.get('change_set')
    locks = change.get('locked_set')
    if not isinstance(proposed, dict) or not isinstance(records, list) or not records or not isinstance(locks, list):
        _fail('revision_change_required')
    original = {s['id']: s for s in parent_plan['segments']}
    proposed_segments = proposed.get('segments')
    if (not isinstance(proposed_segments, list) or any(not isinstance(s, dict) for s in proposed_segments)
            or [s.get('id') for s in proposed_segments] != list(original)):
        _fail('unlisted_change')
    after_segments = {s['id']: s for s in proposed_segments}
    expected = copy.deepcopy(parent_plan)
    expected_segments = {s['id']: s for s in expected['segments']}
    original_origin = _original(parent_plan)
    plan_fields = ORIGINAL_PLAN_FIELDS if original_origin else PLAN_FIELDS
    segment_fields = ORIGINAL_SEGMENT_FIELDS if original_origin else SEGMENT_FIELDS
    targets, ids, seeds = [], set(), set()
    for item in records:
        allowed = {'change_id', 'segment_id', 'field_path', 'before_sha256', 'after_sha256', 'reason', 'evidence'}
        if not isinstance(item, dict) or set(item) != allowed or not sb.identifier(item.get('change_id')) or item['change_id'] in ids:
            _fail('invalid_change_set')
        ids.add(item['change_id'])
        sid, path = item.get('segment_id'), item.get('field_path')
        if (not isinstance(sid, str) or sid != '$' and sid not in original
                or not isinstance(path, str) or not path or any(not part for part in path.split('.'))
                or path.split('.')[0] not in (plan_fields if sid == '$' else segment_fields)
                or not _text(item.get('reason'))):
            _fail('forbidden_change_field')
        if any(s == sid and (p == path or p.startswith(path + '.') or path.startswith(p + '.')) for s, p in targets):
            _fail('invalid_change_set')
        targets.append((sid, path))
        old = parent_plan if sid == '$' else original[sid]
        new = proposed if sid == '$' else after_segments[sid]
        old_exists, before = _lookup(old, path)
        new_exists, after = _lookup(new, path)
        if (old_exists, before) == (new_exists, after):
            _fail('empty_change')
        if item['before_sha256'] != rec.canonical_hash(before) or item['after_sha256'] != rec.canonical_hash(after):
            _fail('change_digest_mismatch')
        _bundle_evidence(bundle, item['evidence'])
        _assign(expected if sid == '$' else expected_segments[sid], path, new_exists, after)
        if sid != '$':
            seeds.add(sid)
        elif not original_origin or path.split('.')[0] not in ('creation_assets', 'creation_reviews'):
            seeds.update(original)
    if expected != proposed:
        _fail('unlisted_change')
    if original_origin:
        seeds.update(_creation_seeds(parent_plan, proposed, parent, bundle, change.get('copy_inputs')))
    locked = []
    for item in locks:
        if (not isinstance(item, dict) or set(item) != {'segment_id', 'field_path', 'sha256', 'reason'}
                or not isinstance(item.get('segment_id'), str) or item['segment_id'] not in original
                or not _text(item.get('reason')) or not isinstance(item.get('field_path'), str)):
            _fail('invalid_locked_set')
        sid, path = item['segment_id'], item['field_path']
        if path == '*':
            before, after = original[sid], after_segments[sid]
        else:
            if path.split('.')[0] not in segment_fields:
                _fail('invalid_locked_set')
            exists, before = _lookup(original[sid], path)
            new_exists, after = _lookup(after_segments[sid], path)
            if not exists or not new_exists:
                _fail('locked_segment_conflict')
        if not _sha(item.get('sha256')) or rec.canonical_hash(before) != item['sha256']:
            _fail('locked_value_mismatch')
        if before != after:
            _fail('locked_segment_conflict')
        if sid not in locked:
            locked.append(sid)
    fit = copy.deepcopy(change.get('product_fit'))
    if change.get('kind') == 'product_swap':
        if not isinstance(fit, dict):
            _fail('product_fit_required')
        _bundle_evidence(bundle, fit.get('facts_evidence'))
        fit['facts_evidence'] = [e['sha256'] for e in fit['facts_evidence']]
        if not isinstance(fit.get('actions'), list):
            _fail('product_fit_required')
        for item in fit['actions']:
            if not isinstance(item, dict):
                _fail('product_fit_required')
            if item.get('disposition') != 'unknown':
                _bundle_evidence(bundle, item.get('evidence'))
                item['evidence'] = [e['sha256'] for e in item['evidence']]
    parent_ref = {key: change['parent'][key] for key in ('project_id', 'revision_id', 'plan_sha256')}
    parent_ref['kind'] = 'accepted_segments'
    fixed = variant_impact.fixed_reference_keys(parent_plan, proposed, change.get('kind'))
    impact = variant_impact.assess(parent_plan, {'parent': parent_ref,
        'kind': change.get('kind'), 'changed_segments': sorted(seeds), 'locked_segments': locked, 'product_fit': fit}, fixed_keys=fixed)
    if not impact['ok']:
        _fail(impact['errorcodes'][0], impact=impact)
    # 旧图和新图的边都保留到固定点；删除旧引用不能缩小实际影响。
    affected = impact['affected_segments']
    while True:
        old_graph = variant_impact.dependency_closure(parent_plan, affected, locked, fixed_keys=fixed)
        new_graph = variant_impact.dependency_closure(proposed, old_graph['affected_segments'], locked, fixed_keys=fixed)
        for graph in (old_graph, new_graph):
            if not graph['ok']:
                _fail(graph['errorcodes'][0], impact=graph)
        if affected == new_graph['affected_segments']:
            break
        affected = new_graph['affected_segments']
    impact.update(affected_segments=affected, reusable_segments=[s for s in original if s not in affected])
    impact['review_only_segments'] = variant_impact.neighbor_review(proposed, affected)
    return copy.deepcopy(proposed), impact


def _copy(source, target, expected):
    source = rec.safe_absolute_path(source)
    if not _sha(expected) or not source.is_file() or rec.sha256_file(source) != expected:
        _fail('parent_snapshot_mismatch')
    target.parent.mkdir(parents=True, exist_ok=True)
    with source.open('rb') as input_file, target.open('xb') as output:
        shutil.copyfileobj(input_file, output, 1024 * 1024)
        output.flush()
        os.fsync(output.fileno())
    if rec.sha256_file(source) != expected or rec.sha256_file(target) != expected:
        _fail('parent_snapshot_mismatch')


def _copy_evidence(stage, bundle, item):
    source = _local(bundle, item['file'])
    suffix = source.suffix.lower()
    if len(suffix) > 12 or not suffix.replace('.', '').isalnum():
        suffix = '.bin'
    name = f"evidence/revision/{item['sha256']}{suffix}"
    target = _local(stage, name, existing=False)
    if not target.exists():
        _copy(source, target, item['sha256'])
    return {**item, 'file': name}


def _adaptation_items(old_plan, proposed, change):
    items = []
    for old, new in zip(old_plan['segments'], proposed['segments']):
        def material(ref):
            return {k: ref.get(k) for k in ('role', 'asset_id', 'file', 'sha256', 'label')}
        if [material(r) for r in old['references']] == [material(r) for r in new['references']]:
            continue
        all_roles = {r.get('role') for r in old['references'] + new['references']}
        roles = {role for role in all_roles
                 if [material(r) for r in old['references'] if r.get('role') == role]
                 != [material(r) for r in new['references'] if r.get('role') == role]}
        if roles & {'product', 'product_detail'} and change['kind'] != 'product_swap':
            _fail('product_fit_required')
        categories = []
        if 'character' in roles:
            categories.append(('character', ['appearance', 'clothing_fit', 'body_contact', 'motion_feasibility']))
        if 'scene' in roles:
            categories.append(('scene', ['scale', 'contact_plane', 'occlusion', 'lighting', 'entry_exit']))
        if not categories and roles & {'start_state', 'end_state'}:
            categories.append(('composition', ['body_contact', 'scale', 'occlusion', 'motion_feasibility']))
        constraints = new.get('constraints', [])
        if not isinstance(constraints, list) or any(not _text(x) for x in constraints):
            _fail('dependency_mapping_unknown')
        for category, checks in categories:
            items.append({'id': f'adapt-{new["id"]}-{category}', 'segment_id': new['id'],
                          'category': category, 'checks': checks, 'constraints': constraints})
    return items


def guide_key(plan, segment, media):
    """完整guide键；当前切窗器仅支持native画幅及固定编码方法。"""
    spec = segment['guide_spec']
    video = next((s for s in media['streams'] if s.get('codec_type') == 'video'), {})
    dimensions = [video.get('width'), video.get('height')]
    if (not sb.valid_motion_mask(spec) or not sb.valid_motion_counts(spec, segment.get('request_duration_s'))
            or spec.get('fit', 'native') != 'native' or spec.get('dimensions', dimensions) != dimensions
            or spec.get('encoder_version', ENCODER_VERSION) != ENCODER_VERSION):
        _fail('guide_reuse_key_mismatch')
    return {'source_sha256': plan['source']['sha256'], 'source_window_s': spec['source_window_s'],
        'retime': spec['guide_retime'], 'fps': spec['fps'], 'fit': 'native', 'dimensions': dimensions,
        'audio_policy': spec['audio_policy'], 'encoder_version': ENCODER_VERSION,
        **({'motion_mask_top_pct': spec['motion_mask_top_pct']} if 'motion_mask_top_pct' in spec else {}),
        **({'motion_frame_counts': list(spec['motion_frame_counts'])} if 'motion_frame_counts' in spec else {}),
        **({'motion_mask_top_permille': list(spec['motion_mask_top_permille'])}
           if 'motion_mask_top_permille' in spec else {}),
        **({'short_shot_mode': 'tail_hold'} if spec.get('short_shot_mode') == 'tail_hold' else {})}


def _copy_guides(stage, parent, old_plan, new_plan, wanted):
    if not isinstance(wanted, list) or any(not sb.identifier(s) for s in wanted) or len(set(wanted)) != len(wanted):
        _fail('invalid_reuse_selection')
    old = {s['id']: s for s in old_plan['segments']}
    new = {s['id']: s for s in new_plan['segments']}
    media = sb.source_media(parent, old_plan)
    manifest = {'schema': 'vrd-guide-manifest@1', 'project_id': new_plan['project_id'],
        'revision_id': new_plan['revision_id'], 'entries': []}
    records = []
    for sid in wanted:
        if sid not in old or sid not in new:
            _fail('invalid_reuse_selection')
        key = guide_key(old_plan, old[sid], media)
        if key != guide_key(new_plan, new[sid], media):
            _fail('guide_reuse_key_mismatch')
        entry = sb.guide_entry(parent, old_plan, old[sid])
        prefix = f"inputs/guides/{new_plan['revision_id']}"
        relative = f'{prefix}/guide_{sid}.mp4'
        probe = f'{prefix}/guide_{sid}.probe.json'
        _copy(_local(parent, entry['file']), _local(stage, relative, existing=False), entry['sha256'])
        _copy(_local(parent, entry['probe_evidence']['file']), _local(stage, probe, existing=False), entry['probe_evidence']['sha256'])
        rebound = {**entry, **new[sid]['guide_spec'], 'project_id': new_plan['project_id'],
            'revision_id': new_plan['revision_id'], 'file': relative,
            'guide_spec_sha256': rec.canonical_hash(new[sid]['guide_spec']),
            'probe_evidence': {'file': probe, 'sha256': entry['probe_evidence']['sha256']}, 'reuse_key': key}
        name = f"edit/guide-records/{new_plan['revision_id']}/{sid}.json"
        bound = _write(_local(stage, name, existing=False), rebound)
        manifest['entries'].append({'segment_id': sid, 'record': {'file': name, 'sha256': bound['sha256']}})
        records.append({'segment_id': sid, 'key': key, 'sha256': entry['sha256']})
    if wanted:
        _write(stage / 'edit/guide-manifest.json', manifest)
    return records


def _validate_original_draft(stage, proposed, adaptations):
    import original_bindings
    errors = original_bindings.plan_errors(stage, proposed)
    # 适配审核必须在子工程有了身份和素材后进行。这里只创建待审稿，
    # 不继承父审核，后续 validate / prepare 仍逐项检查适配证据。
    if adaptations and not _rows(stage, 'revision_adaptations'):
        errors = [issue for issue in errors if issue != {
            'code': 'revision_adaptation_required', 'location': 'revision_manifest'}]
    if errors:
        _fail(errors[0]['code'])


def initialize_revision(dest, parent_project, change_file):
    return _initialize_revision(dest, parent_project, change_file)


def _legacy_source_import(dest, parent, change, bundle, before, bundle_before):
    """@1仅导入明确选定的源媒体，生成全新待分析计划，不授予严格revision身份。"""
    import init_expert_project
    if set(change) != {'schema', 'parent', 'source', 'feedback'}:
        _fail('invalid_legacy_source_import')
    descriptor = change.get('parent')
    old_plan, plan_sha = _read(_local(parent, 'edit/production-plan.json'))
    if (old_plan.get('schema') != 'vrd-production-plan@1'
            or not isinstance(descriptor, dict)
            or descriptor != {'kind': 'legacy_source', 'plan_sha256': plan_sha}):
        _fail('invalid_legacy_source_import')
    source = change.get('source')
    if not isinstance(source, dict) or set(source) != {'file', 'sha256'} or not _sha(source.get('sha256')):
        _fail('invalid_legacy_source_import')
    original = _local(parent, source['file'])
    if rec.sha256_file(original) != source['sha256']:
        _fail('input_binding_mismatch')
    _bundle_evidence(bundle, [change.get('feedback')])
    def finalize(stage):
        plan = rec.read_json_object(stage / 'edit/production-plan.json')
        config = rec.read_json_object(stage / 'project.json')
        if plan['source']['sha256'] != source['sha256']:
            _fail('input_binding_mismatch')
        trace = {'schema': 'vrd-legacy-source-trace@1', 'strict_revision_proof': False,
                 'parent_plan_sha256': plan_sha, 'source_sha256': source['sha256'],
                 'feedback': _copy_evidence(stage, bundle, change['feedback']),
                 'generation_authorized': False}
        bound = _write(stage / 'records/legacy-source.json', trace)
        pointer = {'file': 'records/legacy-source.json', 'sha256': bound['sha256']}
        plan['plan_origin'] = {'kind': 'legacy_source_import', 'strict_revision_proof': False,
                               'legacy_source': pointer}
        config['legacy_source'] = pointer
        init_expert_project._write_json(stage / 'edit/production-plan.json', plan)
        init_expert_project._write_json(stage / 'project.json', config)
        if _tree(parent) != before or _tree(bundle) != bundle_before:
            _fail('parent_snapshot_mismatch')
    init_expert_project.initialize(dest, original, [], [], _prepublish=finalize)
    config = rec.read_json_object(dest / 'project.json')
    return {'ok': True, 'project_id': config['project_id'], 'revision_id': config['revision_id'],
            'strict_revision_proof': False, 'generation_authorized': False,
            'status': 'legacy_source_import_pending_analysis'}


def _initialize_revision(dest, parent_project, change_file, *, enrichment=None, identity=None):
    """enrichment仅供本模块调用者的受信分析接线；CLI不暴露owner或trusted参数。"""
    try:
        dest, parent, change_file = (rec.safe_absolute_path(p) for p in (dest, parent_project, change_file))
        if dest.exists():
            _fail('destination_exists')
        if dest.is_relative_to(parent) or parent.is_relative_to(dest):
            _fail('destination_overlaps_parent')
        bundle = change_file.parent
        if dest.is_relative_to(bundle) or bundle.is_relative_to(dest):
            _fail('destination_overlaps_change_bundle')
        before = _tree(parent)
        bundle_before = _tree(bundle)
        change, _ = _read(change_file)
        if change.get('schema') == 'vrd-legacy-source-import@1':
            if enrichment is not None or identity is not None:
                _fail('invalid_legacy_source_import')
            return _legacy_source_import(dest, parent, change, bundle, before, bundle_before)
        allowed = {'schema', 'kind', 'parent', 'feedback', 'proposed_plan', 'change_set', 'locked_set',
                   'copy_inputs', 'reuse_candidates', 'reuse_guides', 'product_fit'}
        if change.get('schema') != CHANGE_SCHEMA or set(change) - allowed:
            _fail('invalid_change_set')
        _bundle_evidence(bundle, [change.get('feedback')])
        old_plan, snapshot = _parent_snapshot(parent, change.get('parent'), before)
        proposed, impact = _changes(old_plan, change, bundle, parent=parent)
        original_origin = _original(old_plan)
        adaptations = _adaptation_items(old_plan, proposed, change)
        if proposed.get('source') != old_plan.get('source'):
            _fail('source_change_requires_new_analysis')
        with rec.initialization_workspace(dest) as stage:
            for folder in ('inputs', 'references', 'prompts', 'requests', 'edit', 'candidates', 'evidence', 'final', 'records'):
                (stage / folder).mkdir()
            identity = identity or {'project_id': 'project-' + uuid.uuid4().hex, 'revision_id': 'revision-' + uuid.uuid4().hex}
            if (not isinstance(identity, dict) or set(identity) != {'project_id', 'revision_id'}
                    or any(not sb.identifier(identity[k]) or identity[k] == old_plan[k] for k in identity)):
                _fail('invalid_revision_identity')
            proposed.update(identity)
            proposed['revision_manifest'] = None
            # 子工程没有父选择或QA，所有依赖尾帧必须在子上下文重新材料化。
            for segment in proposed['segments']:
                for ref in segment['references']:
                    if 'from_segment' in ref:
                        for field in TAIL_FIELDS:
                            ref.pop(field, None)
            copies = change.get('copy_inputs')
            required = (_original_inputs(proposed, parent, bundle, copies) if original_origin
                        else _bindings({k: proposed[k] for k in ('source', 'source_review', 'segments')}))
            if not isinstance(copies, list):
                _fail('input_selection_required')
            selected = {}
            for item in copies:
                if (not isinstance(item, dict) or set(item) != {'origin', 'source_file', 'file', 'sha256'}
                        or item.get('origin') not in ('parent', 'change')):
                    _fail('invalid_input_selection')
                name = str(_name(item.get('file')))
                input_location = name.split('/')[0] in ('inputs', 'references', 'prompts', 'evidence')
                if original_origin and name.startswith('edit/creation/'):
                    input_location = True
                if not input_location or name in selected:
                    _fail('invalid_input_selection')
                # 已失效父尾帧不复制；其余必须恰为新计划明确绑定的输入。
                if name not in required:
                    old_tail = any(ref.get('file') == name and 'from_segment' in ref
                                   for s in old_plan['segments'] for ref in s['references'])
                    if old_tail:
                        continue
                    _fail('unselected_input')
                if required[name] != item.get('sha256'):
                    _fail('input_binding_mismatch')
                root = parent if item['origin'] == 'parent' else bundle
                source = _local(root, item.get('source_file'))
                target = _local(stage, name, existing=False)
                _copy(source, target, item['sha256'])
                selected[name] = item['sha256']
            if selected != required:
                _fail('input_selection_required')
            if not original_origin:
                source = _local(stage, proposed['source']['file'])
                rec.register_asset(stage, source, asset_id=proposed['source']['asset_id'], kind='video',
                    role='reference_source', origin='revision_copy', metadata={'parent_project_id': old_plan['project_id']})
            config = {'id': dest.name, 'project_id': proposed['project_id'], 'revision_id': proposed['revision_id'],
                'schema_version': '0.1', 'mode': 'revision', 'execution_profile': 'lampstage_expert',
                'engine': 'lampstage', 'engine_version': '0.5.0-dev', 'status': 'revision_pending_review',
                'parent_project_id': old_plan['project_id'], 'parent_revision_id': old_plan['revision_id'],
                'budget': {'amount': None, 'unit': None, 'basis': 'platform_quote_pending'}, 'updated_at': rec.now_iso()}
            feedback = _copy_evidence(stage, bundle, change['feedback'])
            change_set = copy.deepcopy(change['change_set'])
            for item in change_set:
                item['evidence'] = [_copy_evidence(stage, bundle, e) for e in item['evidence']]
            product_fit = copy.deepcopy(change.get('product_fit'))
            if product_fit is not None:
                product_fit['facts_evidence'] = [_copy_evidence(stage, bundle, e) for e in product_fit['facts_evidence']]
                for item in product_fit['actions']:
                    item['evidence'] = [_copy_evidence(stage, bundle, e) for e in item['evidence']]
            snapshot_ref = _write(stage / 'records/parent-snapshot.json', snapshot)
            locator = _write(stage / 'records/parent-locator.json', {'root': str(parent)})
            if original_origin:
                if change.get('reuse_guides', []) != []:
                    _fail('original_guide_forbidden')
                guide_reuse = []
            else:
                guide_reuse = _copy_guides(stage, parent, old_plan, proposed, change.get('reuse_guides', []))
            wanted = change.get('reuse_candidates', [])
            if (not isinstance(wanted, list) or any(not sb.identifier(x) for x in wanted) or len(set(wanted)) != len(wanted)):
                _fail('invalid_reuse_selection')
            candidates = {c['asset_id']: c for c in snapshot['selected_candidates']}
            reuse = []
            for asset_id in wanted:
                item = candidates.get(asset_id)
                if item is None or item['segment_id'] not in impact['reusable_segments']:
                    _fail('reuse_context_mismatch')
                sid = item['segment_id']
                child_asset = 'reuse-' + uuid.uuid4().hex
                relative = f'candidates/reused/{sid}/{child_asset}{Path(item["file"]).suffix.lower()}'
                _copy(_local(parent, item['file']), _local(stage, relative, existing=False), item['sha256'])
                rec.register_asset(stage, stage / relative, asset_id=child_asset, kind='video',
                    role='reused_segment_candidate', origin='revision_copy', metadata={'segment_id': sid})
                old_segment = next(s for s in old_plan['segments'] if s['id'] == sid)
                tails = [r['tail_source']['candidate_sha256'] for r in old_segment['references'] if isinstance(r.get('tail_source'), dict)]
                reuse.append({'asset_id': child_asset, 'file': relative, 'sha256': item['sha256'],
                    'parent_asset_id': asset_id, 'segment_id': sid, 'state': 'pending_review',
                    'old_plan_context_sha256': item['plan_context_sha256'],
                    'new_plan_context_sha256': reuse_context(proposed, sid), 'parent_tail_sha256s': tails})
            verify_enrichment = None
            if enrichment is not None:
                verify_enrichment = enrichment(stage, proposed, config)
                for item in reuse:
                    item['new_plan_context_sha256'] = reuse_context(proposed, item['segment_id'])
            manifest = {'schema': REVISION_SCHEMA, 'project_id': proposed['project_id'], 'revision_id': proposed['revision_id'],
                'parent_project_id': old_plan['project_id'], 'parent_revision_id': old_plan['revision_id'],
                'parent_plan_sha256': snapshot['plan_sha256'], 'parent_snapshot_sha256': snapshot_ref['sha256'],
                'parent_snapshot': {'file': 'records/parent-snapshot.json', 'sha256': snapshot_ref['sha256']},
                'parent_locator': {'file': 'records/parent-locator.json', 'sha256': locator['sha256']},
                'feedback': feedback, 'change_set': change_set, 'locked_set': change['locked_set'],
                'product_fit': product_fit, 'adaptation_checks': adaptations,
                'affected_segments': impact['affected_segments'], 'reuse_manifest': reuse,
                'guide_reuse': guide_reuse, 'parent_materials': snapshot['materials'],
                'parent_recovery': snapshot['unresolved_calls'], 'child_semantics_sha256': rec.canonical_hash(semantic_plan(proposed)),
                'created_at': rec.now_iso(), 'generation_authorized': False}
            bound = _write(stage / 'records/revision.json', manifest)
            proposed['revision_manifest'] = {'file': 'records/revision.json', 'sha256': bound['sha256']}
            config['revision_manifest'] = proposed['revision_manifest']
            _write(stage / 'project.json', config)
            _write(stage / 'edit/production-plan.json', proposed)
            import cut_windows
            projection = ({'plan_origin': proposed['plan_origin'], 'segments': [
                {key: s[key] for key in ('id', 'script_window_s', 'target_duration_s', 'request_duration_s')}
                for s in proposed['segments']]} if original_origin else cut_windows.projection(proposed))
            _write(stage / 'edit/segment-plan.json', projection)
            _write(stage / 'edit/action-matrix.json', {'schema': 'action-acceptance@2', 'items': [],
                'layers': {k: 'unverified' for k in ('technical', 'visual', 'action', 'audio', 'playback')}
                | {'user_acceptance': 'pending'}})
            (stage / 'BRIEF.md').write_text('# 子修订\n\n原子建立的待审计划；预算未授权；父审核只作历史来源。\n', encoding='utf-8')
            (stage / 'PROGRESS.md').write_text('# Progress\n\n子修订已建立，输入、计划与复用候选需要本次审核。\n', encoding='utf-8')
            (stage / 'ACTION-ANALYSIS.md').write_text('# 分析来源\n\n见 records/revision.json；来源观察不等于新片QA。\n', encoding='utf-8')
            copied_before = _tree(stage)
            if _tree(parent) != before or _tree(bundle) != bundle_before:
                _fail('parent_snapshot_mismatch')
            for name, sha in selected.items():
                if rec.sha256_file(_local(stage, name)) != sha:
                    _fail('input_binding_mismatch')
            if original_origin:
                _validate_original_draft(stage, proposed, adaptations)
            else:
                sb.source_media(stage, proposed)
            for sid in change.get('reuse_guides', []):
                sb.guide_entry(stage, proposed, next(s for s in proposed['segments'] if s['id'] == sid))
            if _tree(stage) != copied_before or _tree(parent) != before or _tree(bundle) != bundle_before:
                _fail('parent_snapshot_mismatch')
            if verify_enrichment is not None:
                verify_enrichment()
            if _tree(stage) != copied_before or _tree(parent) != before or _tree(bundle) != bundle_before:
                _fail('parent_snapshot_mismatch')
            rec.publish_initialization(stage, dest)
        return {'ok': True, 'project_id': proposed['project_id'], 'revision_id': proposed['revision_id'],
            'affected_segments': impact['affected_segments'], 'reused_candidates': len(reuse),
            'review_only_segments': impact['review_only_segments'],
            'pending_adaptations': [item['id'] for item in adaptations],
            'parent_recovery_required': bool(snapshot['unresolved_calls']), 'generation_authorized': False}
    except RevisionError:
        raise
    except rec.ProjectBusy:
        raise RevisionError('destination_busy') from None
    except ValueError as exc:
        raise RevisionError('destination_exists' if str(exc) == 'destination_exists' else 'revision_input_invalid') from None
    except (OSError, TypeError, KeyError, AttributeError, subprocess.SubprocessError):
        raise RevisionError('revision_input_invalid') from None


def _revision(project, plan, _ancestors=None):
    ancestors = set() if _ancestors is None else set(_ancestors)
    current = rec.safe_absolute_path(project)
    if current in ancestors or len(ancestors) >= 64:
        _fail('parent_snapshot_mismatch')
    ancestors.add(current)
    config = rec.read_json_object(sb.local(project, 'project.json'))
    binding = plan.get('revision_manifest')
    if config.get('mode') != 'revision' or config.get('revision_manifest') != binding:
        _fail('parent_snapshot_mismatch')
    manifest = rec.strict_json_loads(sb.bound_bytes(project, binding))
    if (manifest.get('schema') != REVISION_SCHEMA
            or any(manifest.get(k) != plan.get(k) for k in ('project_id', 'revision_id'))
            or manifest.get('child_semantics_sha256') != rec.canonical_hash(semantic_plan(plan))
            or manifest.get('generation_authorized') is not False):
        _fail('parent_snapshot_mismatch')
    snapshot = rec.strict_json_loads(sb.bound_bytes(project, manifest.get('parent_snapshot')))
    locator = rec.strict_json_loads(sb.bound_bytes(project, manifest.get('parent_locator')))
    if (snapshot.get('schema') != 'vrd-parent-snapshot@1'
            or snapshot.get('project_id') != manifest.get('parent_project_id')
            or snapshot.get('revision_id') != manifest.get('parent_revision_id')
            or snapshot.get('plan_sha256') != manifest.get('parent_plan_sha256')
            or manifest.get('parent_snapshot_sha256') != manifest['parent_snapshot']['sha256']
            or snapshot.get('materials') != manifest.get('parent_materials')
            or snapshot.get('unresolved_calls') != manifest.get('parent_recovery')):
        _fail('parent_snapshot_mismatch')
    parent = rec.safe_absolute_path(locator.get('root'))
    if parent == Path(project).resolve() or not isinstance(snapshot.get('materials'), dict):
        _fail('parent_snapshot_mismatch')
    if 'jobs_baseline' in snapshot:
        if snapshot['jobs_baseline'] is None:
            _fail('parent_jobs_baseline_mismatch')
        _job_history(parent, snapshot['jobs_baseline'])
    for name, sha in snapshot['materials'].items():
        path = _local(parent, name)
        actual = rec.sha256_file(path)
        if not _sha(sha):
            _fail('parent_snapshot_mismatch')
        if actual != sha:
            # 风险复核是追加事实。保留快照时全部旧字节，仅允许此恢复账本
            # 在完整行边界追加；最新记录的身份/终态/人工证据仍由恢复门禁校验。
            if name != 'records/revision_recovery.jsonl':
                _fail('parent_snapshot_mismatch')
            data = path.read_bytes()
            if hashlib.sha256(data).hexdigest() != actual:
                _fail('parent_snapshot_mismatch')
            prefix = hashlib.sha256()
            # An existing empty ledger has a valid zero-byte prefix too.
            matched = prefix.hexdigest() == sha
            for line in data.splitlines(keepends=True):
                prefix.update(line)
                if prefix.hexdigest() == sha:
                    matched = True
                    break
            if not matched:
                _fail('parent_snapshot_mismatch')
        sb._remember(parent, name, path, actual)
    parent_plan = rec.read_json_object(_local(parent, 'edit/production-plan.json'))
    if parent_plan.get('revision_manifest') is not None:
        _revision(parent, parent_plan, ancestors)
    # 所有补查、反馈、复用媒体都绑定实际文件，不仅信manifest中字符串。
    for name, sha in _bindings(manifest).items():
        sb.bound_file(project, {'file': name, 'sha256': sha})
    return manifest, snapshot, parent


def _terminal_context(parent, calls):
    jobs = _rows(parent, 'jobs')
    facts = []
    for call in calls:
        request = None
        if call['request_id']:
            request = rec.read_json_object(_local(parent, f"requests/lampstage/{call['request_id']}.json"))
            if (any(request.get(k) != call.get(k) for k in ('request_id', 'attempt_id', 'request_sha256'))
                    or not isinstance(request.get('body'), dict)
                    or rec.canonical_hash(request['body']) != call['request_sha256']):
                _fail('parent_recovery_required')
        events = [e for e in jobs if e.get('engine_step') == 'lampstage_single_call'
                  and e.get('attempt_id') == call['attempt_id'] and e.get('request_sha256') == call['request_sha256']]
        latest = events[-1] if events else request
        if not latest or latest.get('state') != 'remote_observed' or latest.get('remote_status') not in TERMINAL:
            _fail('parent_recovery_required')
        facts.append({'request_id': call['request_id'], 'attempt_id': call['attempt_id'],
            'request_sha256': call['request_sha256'], 'terminal': latest.get('remote_status'),
            'history_sha256': call['history_sha256'],
            'receipt_sha256': rec.canonical_hash({'request': request, 'latest_event': _job_fact(latest)})})
    return rec.canonical_hash(facts), facts


def parent_recovery_status(project, plan, *, _ancestors=None):
    """只读提供原ID及本次风险审核摘要，不能自行把unknown改成终态。"""
    try:
        ancestors = set() if _ancestors is None else set(_ancestors)
        current = rec.safe_absolute_path(project)
        if current in ancestors or len(ancestors) >= 64:
            _fail('parent_snapshot_mismatch')
        ancestors.add(current)
        manifest, snapshot, parent = _revision(project, plan)
        context = sb.watch_context(parent)
        risks = _recovery_risks(parent, snapshot)
        def finish(result):
            if sb.context_files(parent) != context:
                _fail('parent_snapshot_mismatch')
            if 'jobs_baseline' not in snapshot:
                result = {**result, 'compatibility_reason': 'legacy_jobs_baseline_unavailable'}
            return result
        pending = _unresolved_calls(parent)
        if pending:
            return finish({'status': 'pending', 'calls': pending, 'terminal_context_sha256': None})
        parent_plan = rec.read_json_object(_local(parent, 'edit/production-plan.json'))
        if parent_plan.get('revision_manifest') is not None:
            inherited = parent_recovery_status(parent, parent_plan, _ancestors=ancestors)
            if inherited['status'] != 'clear':
                return finish({**inherited,
                    'blocking_project_id': inherited.get('blocking_project_id', parent_plan['project_id']),
                    'blocking_revision_id': inherited.get('blocking_revision_id', parent_plan['revision_id'])})
        if not risks:
            return finish({'status': 'clear', 'calls': [], 'terminal_context_sha256': None})
        digest, facts = _terminal_context(parent, risks)
        rows = _rows(project, 'revision_recovery')
        targets = [r for r in rows if r.get('revision_id') == plan['revision_id']]
        latest = targets[-1] if targets else {}
        if (latest.get('schema') == 'vrd-revision-recovery@1'
                and latest.get('project_id') == plan['project_id']
                and latest.get('parent_snapshot_sha256') == manifest['parent_snapshot_sha256']
                and latest.get('terminal_context_sha256') == digest
                and latest.get('decision') == 'continue_new_revision' and latest.get('result') == 'pass'
                and isinstance(latest.get('reviewer'), dict) and latest['reviewer'].get('kind') == 'human'
                and rc.reviewer_valid(latest, 'visual') and sb.timestamp(latest.get('reviewed_at'))
                and sb.evidence_valid(project, latest)):
            return finish({'status': 'clear', 'calls': facts, 'terminal_context_sha256': digest})
        return finish({'status': 'review_required', 'calls': facts, 'terminal_context_sha256': digest})
    except (OSError, ValueError, TypeError, KeyError) as exc:
        return {'status': 'pending', 'calls': [], 'terminal_context_sha256': None,
                'reason': exc.code if isinstance(exc, RevisionError) else 'parent_recovery_evidence_invalid'}


def revision_errors(project, plan):
    """每次新准入重验子语义、父实际文件、旧调用风险及显式适配材料。"""
    errors = []
    try:
        manifest, snapshot, parent = _revision(project, plan)
        if parent_recovery_status(project, plan)['status'] != 'clear':
            errors.append({'code': 'parent_recovery_required', 'location': 'revision_manifest'})
        rows = _rows(project, 'revision_adaptations')
        for check in manifest['adaptation_checks']:
            targets = [r for r in rows if r.get('check_id') == check['id']]
            latest = targets[-1] if targets else {}
            if (latest.get('schema') != 'vrd-revision-adaptation@1'
                    or latest.get('project_id') != plan['project_id'] or latest.get('revision_id') != plan['revision_id']
                    or latest.get('revision_manifest_sha256') != plan['revision_manifest']['sha256']
                    or latest.get('result') != 'pass' or latest.get('checks') != check['checks']
                    or not rc.reviewer_valid(latest, 'visual') or not sb.timestamp(latest.get('reviewed_at'))
                    or not sb.evidence_valid(project, latest)):
                errors.append({'code': 'revision_adaptation_required', 'location': 'revision_manifest'})
                break
    except (OSError, ValueError, TypeError, KeyError, AttributeError):
        errors.append({'code': 'parent_snapshot_mismatch', 'location': 'revision_manifest'})
    return errors


def reuse_candidate_error(project, plan, asset):
    try:
        manifest = rec.strict_json_loads(sb.bound_bytes(project, plan.get('revision_manifest')))
        entries = [e for e in manifest['reuse_manifest'] if e.get('asset_id') == asset.get('id')]
        if len(entries) != 1:
            return 'reuse_context_mismatch'
        item = entries[0]
        sid = item['segment_id']
        if (item['state'] != 'pending_review' or item['file'] != asset.get('path_or_source')
                or item['sha256'] != asset.get('sha256') or asset.get('observed_metadata', {}).get('segment_id') != sid
                or item['new_plan_context_sha256'] != reuse_context(plan, sid)):
            return 'reuse_context_mismatch'
        sb.bound_file(project, item)
        segment = next(s for s in plan['segments'] if s['id'] == sid)
        tails = [r['tail_source']['candidate_sha256'] for r in segment['references'] if isinstance(r.get('tail_source'), dict)]
        if tails != item['parent_tail_sha256s']:
            return 'reuse_context_mismatch'
        return None
    except (OSError, ValueError, TypeError, KeyError, StopIteration):
        return 'reuse_context_mismatch'


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dest', type=Path, required=True)
    parser.add_argument('--parent-project', type=Path, required=True)
    parser.add_argument('--change', type=Path, required=True)
    args = parser.parse_args()
    try:
        output = initialize_revision(args.dest, args.parent_project, args.change)
    except RevisionError as exc:
        output = {'ok': False, 'errors': [{'code': exc.code}], 'generation_authorized': False}
    print(json.dumps(output, ensure_ascii=False))
    return 0 if output['ok'] else 2


if __name__ == '__main__':
    raise SystemExit(main())
