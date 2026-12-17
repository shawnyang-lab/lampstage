#!/usr/bin/env python3
"""Read-only status for a local expert project. Never infers visual acceptance."""
from __future__ import annotations

import argparse
import json
from pathlib import Path

import validate_plan
import vrd_records as rec
import runtime_mode
import review_contract
import source_bindings as sb


def _jsonl(project: Path, name: str) -> list[dict]:
    path = project/'records'/f'{name}.jsonl'
    if not path.exists():
        return []
    rows = []
    for line in path.read_text(encoding='utf-8').splitlines():
        if line.strip():
            value = rec.strict_json_loads(line)
            if not isinstance(value, dict):
                raise ValueError('invalid record')
            rows.append(value)
    return rows


def _local(project: Path, value: object) -> Path | None:
    if not isinstance(value, str) or not value:
        return None
    path = (project/value).resolve()
    return path if path.is_relative_to(project) and path.is_file() else None


def _error(code: str) -> dict:
    return {'ok': False, 'errors': [{'code': code}], 'segments': [],
            'generation_authorized': False}


def _guide_action(project: Path, plan: dict, sid: str) -> str:
    path = project/'edit/guide-manifest.json'
    if not path.exists():
        return 'prepare_guide'
    try:
        manifest = rec.read_json_object(path)
        entries = manifest.get('entries')
        if (manifest.get('schema') == 'vrd-guide-manifest@1'
                and manifest.get('project_id') == plan['project_id']
                and manifest.get('revision_id') == plan['revision_id']
                and isinstance(entries, list) and all(isinstance(e, dict) for e in entries)
                and not any(e.get('segment_id') == sid for e in entries)):
            return 'prepare_guide'
    except (OSError, ValueError, TypeError, KeyError):
        pass
    return 'review_guide'


def _action_command(project: Path, plan: dict, sid: str, action: str) -> str:
    root = project.as_posix()
    project_arg = f'--project "{root}"'
    if action == 'complete_source_review':
        source = (project / plan['source']['file']).as_posix()
        out = (project / f'evidence/inspection-{sid}').as_posix()
        return f'python scripts/vrd-customer/inspect_media.py --input "{source}" --out "{out}" --every 1'
    if action == 'review_plan':
        evidence = f'evidence/inspection-{sid}/frames_every1.jpg:frames'
        return (f'python scripts/vrd-customer/record_review.py plan-review {project_arg} '
                f'--segment-id {sid} --result pass --reviewer-kind agent '
                f'--reviewer-id reviewer_1 --reviewer-method "normal_playback+visual_check" '
                f'--evidence "{evidence}"')
    if action == 'prepare_guide':
        return f'python scripts/vrd-customer/cut_windows.py {project_arg} --only {sid}'
    if action == 'review_guide':
        guide = (project / f'inputs/guides/{plan["revision_id"]}/guide_{sid}.mp4').as_posix()
        return f'python scripts/vrd-customer/qa_media.py {project_arg} --video "{guide}"'
    if action == 'review_candidate':
        return f'python scripts/vrd-customer/expert_status.py {project_arg}'
    if action == 'segment_acceptance':
        return f'python scripts/vrd-customer/expert_status.py {project_arg}'
    return f'python scripts/vrd-customer/expert_status.py {project_arg}'


def summarize(project: Path) -> dict:
    """Return fixed action codes from local records, without network or mutation."""
    project = Path(project).resolve()
    try:
        plan = rec.read_json_object(project/'edit/production-plan.json')
    except (OSError, ValueError):
        return _error('unreadable_plan')
    try:
        checked = validate_plan.validate(plan, project)
    except (OSError, ValueError, TypeError):
        return _error('invalid_plan')
    v2 = plan.get('schema') == 'vrd-production-plan@2'
    original = v2 and plan.get('plan_origin') == {'kind':'original_script'}
    if not checked['ok'] and (not v2 or not isinstance(plan.get('segments'), list)
            or any(not isinstance(s, dict) or not sb.identifier(s.get('id')) for s in plan['segments'])):
        return {'ok': False, 'errors': checked['errors'], 'segments': [],
                'generation_authorized': False, 'legacy_read_only': not v2,
                'analysis_status': 'pending', 'input_status': []}
    try:
        jobs = _jsonl(project, 'jobs')
        assets = _jsonl(project, 'assets')
        qa = _jsonl(project, 'qa')
        selections = _jsonl(project, 'selections')
        request_dir = project/'requests/lampstage'
        requests = []
        if request_dir.exists():
            for path in sorted(request_dir.glob('*.json')):
                row = rec.read_json_object(path)
                if not isinstance(row, dict) or row.get('request_id') != path.stem:
                    raise ValueError('invalid request')
                requests.append(row)
    except (OSError, ValueError):
        return _error('invalid_local_record')

    by_segment: dict[str, list[dict]] = {}
    for row in requests:
        sid, aid, sha = row.get('segment_id'), row.get('attempt_id'), row.get('request_sha256')
        if not isinstance(sid, str) or not isinstance(aid, str) or not isinstance(sha, str):
            return _error('invalid_local_record')
        row = dict(row)
        row['_plan_changed'] = not validate_plan.request_matches_plan(plan, row)
        # The append-only ledger is authoritative when a crash leaves the snapshot behind.
        events = [j for j in jobs if j.get('engine_step') == 'lampstage_single_call'
                  and j.get('attempt_id') == aid]
        snapshot = dict(row)
        if events:
            row = dict(row)
            row['state'] = events[-1].get('state', row.get('state'))
            row['remote_status'] = events[-1].get('remote_status') or row.get('remote_status')
        if row['state'] == 'prepared' and rec.submission_intent_unresolved(snapshot, events):
            row['state'] = 'submission_unknown'
        by_segment.setdefault(sid, []).append(row)
    # A submitting event may outlive a missing snapshot; it still blocks a new call.
    known_attempts = {r.get('attempt_id') for r in requests}
    orphan_latest = {}
    for event in jobs:
        if (event.get('engine_step') == 'lampstage_single_call'
                and event.get('attempt_id') not in known_attempts):
            sid = event.get('segment_id')
            if isinstance(sid, str):
                orphan_latest[event.get('attempt_id')] = event
    for event in orphan_latest.values():
        orphan = dict(event, _plan_unbound=True)
        if event.get('event') == 'submission_recovered_unaccepted':
            orphan['state'] = 'submission_unknown'
        by_segment.setdefault(event['segment_id'], []).append(orphan)

    for asset in assets:
        if asset.get('role') in ('segment_candidate', 'reused_segment_candidate'):
            meta = asset.get('observed_metadata')
            if (not isinstance(meta, dict) or not isinstance(meta.get('segment_id'), str)
                    or asset['role'] == 'segment_candidate' and not isinstance(meta.get('request_sha256'), str)):
                return _error('invalid_local_record')

    def candidates(sid: str, request_hashes: set[str]):
        valid, changed, present = [], False, False
        for asset in assets:
            meta = asset.get('observed_metadata')
            reused = asset.get('role') == 'reused_segment_candidate'
            if (asset.get('role') not in ('segment_candidate', 'reused_segment_candidate') or not isinstance(meta, dict)
                    or meta.get('segment_id') != sid
                    or not reused and meta.get('request_sha256') not in request_hashes):
                continue
            present = True
            if reused:
                import revision_creation
                if revision_creation.reuse_candidate_error(project, plan, asset):
                    changed = True
                    continue
            file = asset.get('path_or_source')
            path = _local(project, file)
            if path is None or not isinstance(asset.get('sha256'), str):
                changed = True
                continue
            try:
                sha = rec.sha256_file(path)
            except OSError:
                changed = True
                continue
            if sha != asset['sha256']:
                changed = True
                continue
            review = review_contract.latest_segment(project, qa, file)
            if not review_contract.segment_errors(project, plan, sid, file, review):
                valid.append(asset)
        return valid, changed, present

    results = []
    input_status = []
    errors = list(checked['errors'])
    mode = runtime_mode.project_mode(project)
    warnings = [error for error in errors if mode == 'development' and error.get('code') in runtime_mode.SOFT_GATE_CODES]
    if warnings:
        errors = [error for error in errors if error not in warnings]
    analysis = 'pending' if any(e['code'] in ('source_binding_mismatch', 'source_review_incomplete',
        'unsupported_origin', 'project_identity_mismatch') for e in checked['errors']) else 'complete'
    accepted = set()
    for index, segment in enumerate(plan['segments']):
        sid = segment['id']
        plan_state, guide_state = 'pending', 'pending'
        guide_action = 'prepare_guide'
        if v2 and checked['ok']:
            try:
                sb.latest_plan_review(project, plan, sid)
                plan_state = 'reviewed'
            except (OSError, ValueError, TypeError, KeyError):
                errors.append({'code': 'plan_review_missing_or_stale',
                               'location': f'segments[{index}].plan_review'})
            if plan_state == 'reviewed':
                try:
                    if not original:
                        sb.guide_entry(project, plan, segment)
                    guide_state = 'verified'
                except (OSError, ValueError, TypeError, KeyError):
                    errors.append({'code': 'guide_binding_mismatch',
                                   'location': f'segments[{index}].guide'})
                    guide_action = _guide_action(project, plan, sid)
        calls = by_segment.get(sid, [])
        hashes = {r.get('request_sha256') for r in calls if isinstance(r.get('request_sha256'), str)}
        valid, changed, present = candidates(sid, hashes)
        current_hashes = {r.get('request_sha256') for r in calls
                          if not r.get('_plan_changed') and not r.get('_plan_unbound')
                          and isinstance(r.get('request_sha256'), str)}
        current_valid, current_changed, _ = candidates(sid, current_hashes)
        selected = None
        for event in selections:
            if event.get('segment_id') == sid:
                selected = event.get('candidate_asset_id')
        selected_current = (selected is not None and
                            sum(asset.get('id') == selected for asset in current_valid) == 1)
        old_plan_present = any(r.get('_plan_changed') for r in calls)
        unbound_candidate = present and any(r.get('_plan_unbound') for r in calls)
        # Any in-flight or uncertain call must be resolved before a new dispatch.
        if any(r.get('state') in ('submitting', 'submission_unknown', 'unknown') or
               (r.get('state') == 'remote_observed' and
                r.get('remote_status') in (None,'unknown','draft','accepted','queued','preparing',
                                           'running','processing','generating','assembling','attention'))
               for r in calls):
            action = 'query_existing_call'
        elif any(e['code'] == 'parent_recovery_required' for e in checked['errors']):
            action = 'resolve_parent_calls'
        elif any(e['code'] == 'revision_adaptation_required' for e in checked['errors']):
            action = 'complete_revision_adaptation'
        elif any(e['code'] == 'analysis_recheck_required' for e in checked['errors']):
            action = 'complete_analysis_recheck'
        elif old_plan_present and not selected_current:
            action = 'review_plan_change'
        elif unbound_candidate and not selected_current:
            action = 'review_plan_change'
        elif segment.get('start_from_segment') and segment['start_from_segment'] not in accepted:
            action = 'wait_for_parent'
        elif segment.get('start_from_segment') and sid in checked['waiting_for_candidate']:
            action = 'prepare_tail_reference'
        elif changed and (current_changed or not ((old_plan_present or unbound_candidate)
                                                  and selected_current)):
            action = 'review_candidate'
        elif len(valid) > 1 and selected not in {a.get('id') for a in valid}:
            action = 'resolve_selection'
        elif selected is not None and selected not in {a.get('id') for a in valid}:
            action = 'resolve_selection'
        elif valid and not checked['ok']:
            action = 'review_plan_change'
        elif valid and v2 and plan_state != 'reviewed':
            action = 'review_plan'
        elif valid and v2 and guide_state != 'verified':
            action = guide_action
        elif valid:
            action = 'accepted_for_edit'
            accepted.add(sid)
        elif any(r.get('state') == 'remote_observed' and
                 r.get('remote_status') == 'completed' for r in calls) and not present:
            action = 'download_existing'
        elif present:
            action = 'review_candidate'
        elif any(r.get('state') == 'prepared' for r in calls):
            action = 'review_prepared_request'
        elif any(r.get('state') == 'remote_observed' and
                 r.get('remote_status') in ('failed', 'cancelled') for r in calls):
            action = 'diagnose_failed_call'
        else:
            action = 'prepare_request'
        if v2:
            request_state = 'pending'
            if action == 'query_existing_call':
                request_state = 'recovery_required'
            elif any(r.get('state') == 'prepared' for r in calls):
                request_state = 'review_required'
            elif calls:
                request_state = 'existing'
            if action == 'prepare_request':
                if analysis == 'pending':
                    action = 'complete_source_review'
                elif plan_state != 'reviewed':
                    action = 'review_plan'
                elif guide_state != 'verified':
                    action = guide_action
            input_status.append({'segment_id': sid, 'plan': plan_state,
                                 'guide': 'not_applicable' if original else guide_state, 'request': request_state})
        elif action == 'prepare_request':
            action = 'revision_required'
        results.append({'segment_id': sid, 'next_action': action,
                        'next_action_command': _action_command(project, plan, sid, action)})
        if not original and v2:
            import wear_review
            try:
                text = sb.prompt_text(project,segment)
            except (KeyError,ValueError,OSError,TypeError):
                text = ''
            import reference_review as rr
            import sleeve_bridge
            if 'product_scope' in segment or sleeve_bridge.bridge(segment) is not None:
                issue = rr.scope_error(segment,text)
                info = dict(error=issue,check='只保留本镜可见部位，核对原商品和穿着参考图。')
                if not issue and isinstance(segment.get('changes'),list) and all(rr.text(c) for c in segment['changes']):
                    kept = rr.scoped_changes(segment)
                    info.update(omitted=[c for c in segment['changes'] if c not in kept],
                                regions=sorted(segment['structure_regions']))
                results[-1]['product_scope'] = info
            if wear_review.required(segment,text):
                results[-1]['wear_review'] = {
                    'planning_error': wear_review.plan_error(segment,text),
                    'qa_args': ['--wear-segment',sid],
                    'if_edge': wear_review.route('edge'), 'if_contact': wear_review.route('contact'),
                    'if_uncertain': wear_review.route('uncertain'), 'auto_resubmit': False}
                import sleeve_motion
                next_check = sleeve_motion.advice(segment,text)
                if next_check:
                    results[-1]['wear_review']['sleeve'] = next_check
    return {'ok': not errors, 'errors': errors, 'warnings': warnings, 'execution_mode': mode, 'segments': results,
            'legacy_read_only': not v2, 'analysis_status': analysis, 'input_status': input_status,
            'generation_authorized': False}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--project', required=True, type=Path)
    args = parser.parse_args()
    result = summarize(args.project)
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0 if result['ok'] else 2


if __name__ == '__main__':
    raise SystemExit(main())
