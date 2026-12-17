#!/usr/bin/env python3
"""Validate a local vrd-production-plan@1 before API review; never submits or authorizes spend.

This is an expert planning artifact, NOT a Lampstage request payload. Reported observations
still require a reviewer; structural validation cannot judge a garment or prove playback.
"""
from __future__ import annotations

import argparse
import copy
import json
import math
from pathlib import Path
import re

import vrd_records as rec
import review_contract
import source_bindings

ROLES = {'product', 'character', 'scene', 'product_detail', 'start_state', 'end_state'}
TAIL_BINDING_FIELDS = {'asset_id', 'file', 'sha256', 'review', 'tail_source'}
OUTPUT_DURATIONS = frozenset(range(3, 16))
MAX_SEGMENTS = 24
MAX_LEADING_FLASH_SKIP_S = 0.25
STATIC_IMAGE_PROMPT_RE = re.compile(
    r'(?:方图首帧|单张完整场景图|生成一张.{0,24}(?:首帧|方图|静帧|图片)|'
    r'static\s+first[- ]frame\s+image)',
    re.IGNORECASE,
)
NEGATIVE_PROMPT_RE = re.compile(
    r'(?i)\b(?:no|never|without|don\'t|do\s+not|cannot|can\'t|rather\s+than)\b'
    r'|不要|禁止|不得|切勿|严禁|不出现|没有'
)
PICTURE_SLOT_RE = re.compile(r'<Picture\s+(\d+)>', re.IGNORECASE)


def number(value):
    return source_bindings.number(value)


def valid_output_duration(value, *, legacy=False):
    """Accept each platform-contract integer (3-15s), including JSON numbers such as 3.0."""
    allowed = OUTPUT_DURATIONS | ({4} if legacy else set())
    return number(value) and int(value) == value and int(value) in allowed


def nonempty(value):
    return isinstance(value, str) and bool(value.strip())


def normalized_boilerplate(value):
    if not isinstance(value, str):
        return None
    return re.sub(r'\s+', ' ', source_bindings.normalize_prompt(value))


def _observed_frames_valid(value):
    return (
        isinstance(value, list)
        and len(value) >= 4
        and all(type(frame) is int and frame >= 0 for frame in value)
        and all(left < right for left, right in zip(value, value[1:]))
    )


def _reference_plan_segment_errors(segment, prompt):
    errors = []
    location = None

    def add(code, field):
        errors.append({'code': code, 'location': f'{location}.{field}'})

    if not isinstance(segment, dict):
        return errors
    location = segment.get('_validation_location', 'segments[0]')
    if 'uncertainties' in segment and segment.get('uncertainties') != []:
        add('unresolved_segment_uncertainties', 'uncertainties')
    if 'observed_frames' in segment and not _observed_frames_valid(segment.get('observed_frames')):
        add('invalid_observed_frames', 'observed_frames')
    if prompt is None:
        return errors
    import reference_review
    issue = reference_review.scope_error(segment,prompt)
    if issue:
        add(issue,'product_scope')
    import wear_review
    guard_error = wear_review.plan_error(segment, prompt)
    if guard_error:
        add(guard_error, 'wear_guard')
    if NEGATIVE_PROMPT_RE.search(prompt):
        add('negative_prompt_forbidden', 'prompt')

    references = segment.get('references')
    references = references if isinstance(references, list) else []
    tags = [int(value) for value in PICTURE_SLOT_RE.findall(prompt)]
    if any(slot < 1 or slot > len(references) for slot in tags):
        add('picture_slot_mismatch', 'prompt')

    roles = {
        ref.get('role')
        for ref in references
        if isinstance(ref, dict)
    }
    full_restyle = (
        segment.get('replication_style') == 'full_restyle'
        or (
            len(references) >= 2
            and roles.intersection({'character', 'product'})
            and segment.get('replication_style') != 'preserve_scene'
        )
    )
    if full_restyle:
        if len(references) not in (3, 4):
            add('full_restyle_three_slots_required', 'references')
        elif len(references) == 4 and (not isinstance(references[3], dict) or references[3].get('role') != 'end_state'):
            add('full_restyle_end_state_fourth_slot', 'references')
        required_slots = (1, 2, 3, 4) if len(references) == 4 else (1, 2, 3)
        if not all(slot in tags for slot in required_slots):
            add('missing_picture_slot_tag', 'prompt')
    return errors


def reference_plan_prompt_errors(plan, base_dir):
    if (plan.get('schema') != 'vrd-production-plan@2'
            or plan.get('plan_origin') != {'kind': 'reference_analysis'}):
        return []
    errors = []
    segments = plan.get('segments')
    actions = plan.get('required_actions')
    if not isinstance(segments, list):
        return errors

    def add(code, location):
        errors.append({'code': code, 'location': location})

    if len(segments) >= 2:
        seen_actions = {}
        for index, segment in enumerate(segments):
            if not isinstance(segment, dict):
                continue
            value = normalized_boilerplate(segment.get('action'))
            if value is not None:
                previous = seen_actions.get(value)
                if previous is not None:
                    add('duplicate_segment_boilerplate', f'segments[{index}].action')
                else:
                    seen_actions[value] = index

        seen_descriptions = {}
        if isinstance(actions, list):
            for index, action in enumerate(actions):
                if not isinstance(action, dict):
                    continue
                value = normalized_boilerplate(action.get('description'))
                if value is not None:
                    previous = seen_descriptions.get(value)
                    if previous is not None:
                        add('duplicate_segment_boilerplate', f'required_actions[{index}]')
                    else:
                        seen_descriptions[value] = index

    import sleeve_motion
    seen_prompts = {}
    for index, segment in enumerate(segments):
        if not isinstance(segment, dict):
            continue
        if index and isinstance(segments[index-1],dict):
            conflict = sleeve_motion.join_error(segments[index-1],segment)
            if conflict:
                add(conflict,f'segments[{index}].wear_guard.sleeve')
        segment = dict(segment)
        segment['_validation_location'] = f'segments[{index}]'
        try:
            prompt = source_bindings.prompt_text(base_dir, segment)
        except ValueError:
            prompt = None
        errors.extend(_reference_plan_segment_errors(segment, prompt))
        if prompt is None:
            continue
        if STATIC_IMAGE_PROMPT_RE.search(prompt):
            add('static_image_prompt_in_video_plan', f'segments[{index}].prompt')
        if len(segments) >= 2:
            value = normalized_boilerplate(prompt)
            previous = seen_prompts.get(value)
            if previous is not None:
                add('duplicate_segment_boilerplate', f'segments[{index}].prompt')
            else:
                seen_prompts[value] = index
    return errors


def evidence(value):
    return isinstance(value, list) and bool(value) and all(nonempty(x) for x in value)


def window(value):
    return (isinstance(value, list) and len(value) == 2 and all(number(x) for x in value)
            and 0 <= value[0] < value[1])


def plan_context_sha256(plan, segment_id):
    """Binding later segments' tail frames does not revise an earlier segment's plan.

    All semantic fields and this segment's own references remain bound. Only the
    materialized tail fields of later dependency references are normalized away.
    """
    context = copy.deepcopy(plan)
    if context.get('plan_origin') == {'kind': 'reference_analysis'} and 'brief' in context:
        # 独立镜头返修只影响该镜及引用它尾帧的后续镜头。全片交付另校验完整计划。
        index = {s['id']: s for s in context['segments']}
        if segment_id not in index:
            return None
        related = set()
        current = segment_id
        while current in index and current not in related:
            related.add(current)
            current = index[current].get('start_from_segment')
        context['segments'] = [s for s in context['segments'] if s['id'] in related]
        required = {key for s in context['segments'] for key in s['required_action_ids']}
        context['required_actions'] = [a for a in context['required_actions'] if a['id'] in required]
        return rec.canonical_hash(context)
    found = False
    for segment in context.get('segments', []):
        if not isinstance(segment, dict):
            continue
        if found and segment.get('start_from_segment') is not None:
            refs = segment.get('references')
            if (isinstance(refs, list) and refs and isinstance(refs[0], dict)
                    and refs[0].get('from_segment') == segment['start_from_segment']):
                refs[0] = {key: value for key, value in refs[0].items() if key not in TAIL_BINDING_FIELDS}
        if segment.get('id') == segment_id:
            found = True
    return rec.canonical_hash(context) if found else None


def request_matches_plan(plan, request):
    current = plan_context_sha256(plan, request.get('segment_id'))
    if current is None:
        return False
    context = request.get('plan_context_sha256')
    if request.get('schema') == 'vrd-lampstage-call@2':
        return (plan.get('schema') == 'vrd-production-plan@2' and context == current
                and request.get('project_id') == plan.get('project_id')
                and request.get('revision_id') == plan.get('revision_id'))
    if context is not None:
        return context == current
    # Legacy snapshots can predate completion of the later placeholders.
    return request.get('plan_sha256') in (rec.canonical_hash(plan), current)


def _local_file(base, value):
    if not nonempty(value):
        return None
    base = Path(base).resolve()
    path = (base / value).resolve()
    return path if path.is_relative_to(base) and path.is_file() else None


def _records(base, name):
    return source_bindings.read_rows(base, name)


def tail_binding_error(plan, segment, base_dir):
    """Check a resolved tail against the selected parent, current QA and inspection bytes."""
    ref = segment['references'][0]
    source = ref.get('tail_source')
    if (not isinstance(source, dict) or not nonempty(source.get('candidate_asset_id'))
            or not isinstance(source.get('candidate_sha256'), str)
            or not re.fullmatch(r'[0-9a-f]{64}', source['candidate_sha256'])
            or not isinstance(source.get('inspection_sha256'), str)
            or not re.fullmatch(r'[0-9a-f]{64}', source['inspection_sha256'])
            or type(source.get('decoded_frame_index')) is not int or source['decoded_frame_index'] < 0
            or not nonempty(ref.get('asset_id')) or not nonempty(ref.get('file'))):
        return 'dependency_tail_binding'
    parent = segment['start_from_segment']
    try:
        v2 = plan.get('schema') == 'vrd-production-plan@2'
        if v2:
            source_bindings.bound_file(base_dir, ref)
        tail_file = _local_file(base_dir, ref.get('file'))
        if tail_file is None or rec.sha256_file(tail_file) != ref.get('sha256'):
            return 'dependency_tail_changed'
        selections = [row for row in _records(base_dir, 'selections') if row.get('segment_id') == parent]
        if not selections or selections[-1].get('candidate_asset_id') != source['candidate_asset_id']:
            return 'dependency_parent_selection'
        assets = [row for row in _records(base_dir, 'assets') if row.get('id') == source['candidate_asset_id']]
        if len(assets) != 1:
            return 'dependency_parent_candidate'
        asset = assets[0]
        meta = asset.get('observed_metadata')
        reused = asset.get('role') == 'reused_segment_candidate'
        if (asset.get('role') not in ('segment_candidate', 'reused_segment_candidate') or not isinstance(meta, dict)
                or meta.get('segment_id') != parent or not reused and (
                    not isinstance(meta.get('request_sha256'), str)
                    or not re.fullmatch(r'[0-9a-f]{64}', meta['request_sha256']))
                or asset.get('sha256') != source['candidate_sha256']):
            return 'dependency_parent_candidate'
        if reused:
            import revision_creation
            if revision_creation.reuse_candidate_error(base_dir, plan, asset):
                return 'dependency_parent_candidate'
        parent_file = _local_file(base_dir, asset.get('path_or_source'))
        if parent_file is None or rec.sha256_file(parent_file) != source['candidate_sha256']:
            return 'dependency_parent_changed'
        if v2:
            source_bindings.bound_file(base_dir, {'file': asset.get('path_or_source'), 'sha256': source['candidate_sha256']})
        jobs = _records(base_dir, 'jobs')
        matched = []
        known_attempts = set()
        for path in (Path(base_dir) / 'requests/lampstage').glob('*.json'):
            request = rec.read_json_object(path)
            if not isinstance(request, dict):
                return 'dependency_parent_record'
            if request.get('segment_id') != parent:
                continue
            if not nonempty(request.get('attempt_id')):
                return 'dependency_parent_record'
            known_attempts.add(request['attempt_id'])
            events = [row for row in jobs if row.get('engine_step') == 'lampstage_single_call'
                      and row.get('attempt_id') == request.get('attempt_id')]
            latest = events[-1] if events else request
            state = latest.get('state')
            remote = latest.get('remote_status') or request.get('remote_status')
            if state == 'prepared' and rec.submission_intent_unresolved(request, events):
                state = 'submission_unknown'
            if (state in ('submitting', 'submission_unknown', 'unknown')
                    or state == 'remote_observed' and remote not in ('completed', 'failed', 'cancelled')):
                return 'dependency_parent_unresolved'
            if request.get('request_sha256') != meta.get('request_sha256'):
                continue
            if (request.get('schema') not in ('vrd-lampstage-call@1', 'vrd-lampstage-call@2') or request.get('request_id') != path.stem
                    or not nonempty(request.get('attempt_id')) or not isinstance(request.get('body'), dict)
                    or rec.canonical_hash(request['body']) != meta['request_sha256']
                    or state != 'remote_observed' or remote != 'completed'
                    or request.get('output_sha256') != source['candidate_sha256']):
                return 'dependency_parent_record'
            if not request_matches_plan(plan, request):
                return 'dependency_parent_plan'
            matched.append(request)
        orphan_latest = {}
        for event in jobs:
            if event.get('engine_step') != 'lampstage_single_call' or event.get('segment_id') != parent:
                continue
            attempt = event.get('attempt_id')
            if not nonempty(attempt):
                return 'dependency_parent_record'
            if attempt not in known_attempts:
                orphan_latest[attempt] = event
        if any(event.get('event') == 'submission_recovered_unaccepted'
               or event.get('state') in ('submitting', 'submission_unknown', 'unknown')
               or (event.get('state') == 'remote_observed'
                   and event.get('remote_status') not in ('completed', 'failed', 'cancelled'))
               for event in orphan_latest.values()):
            return 'dependency_parent_unresolved'
        if not reused and len(matched) != 1:
            return 'dependency_parent_record'

        review = review_contract.latest_segment(base_dir, _records(base_dir, 'qa'), asset['path_or_source'])
        if v2 and isinstance(review, dict):
            source_bindings.local(base_dir, review.get('file'))
        if v2 and (not isinstance(review, dict) or not source_bindings.evidence_valid(base_dir, review)
                or not isinstance(review.get('action_checks'), list)
                or any(not isinstance(c, dict) or not source_bindings.evidence_valid(base_dir, c)
                       for c in review['action_checks'])):
            return 'dependency_parent_review'
        if review_contract.segment_errors(base_dir, plan, parent, asset['path_or_source'], review):
            return 'dependency_parent_review'

        if v2:
            source_bindings.bound_file(base_dir, {'file': source.get('inspection_file'), 'sha256': source['inspection_sha256']})
        report_snapshot = review_contract.evidence_snapshot(base_dir, {
            'file': source.get('inspection_file'), 'sha256': source['inspection_sha256'], 'kind': 'technical_report'})
        if report_snapshot is None:
            return 'dependency_frame_evidence'
        report_file = report_snapshot.path
        report = review_contract.snapshot_report(report_snapshot)
        if (not isinstance(report, dict) or report.get('status') != 'complete'
                or report.get('sha256') != source['candidate_sha256']
                or not isinstance(report.get('review_status'), dict)
                or report['review_status'].get('technical') != 'passed'
                or type(report.get('frame_count_decoded')) is not int or report['frame_count_decoded'] <= 0
                or source['decoded_frame_index'] != report['frame_count_decoded'] - 1
                or not isinstance(report.get('frames'), list)):
            return 'dependency_frame_evidence'
        frames = [frame for frame in report['frames'] if isinstance(frame, dict)
                  and type(frame.get('decoded_frame_index')) is int
                  and frame['decoded_frame_index'] == source['decoded_frame_index']]
        if len(frames) != 1:
            return 'dependency_frame_evidence'
        extracted = _local_file(report_file.parent, frames[0].get('file'))
        if v2:
            extracted = source_bindings.bound_file(report_file.parent, {'file': frames[0].get('file'), 'sha256': ref.get('sha256')})
        if extracted is None or rec.sha256_file(extracted) != ref.get('sha256'):
            return 'dependency_frame_evidence'
        if not review_contract.snapshots_current([report_snapshot]):
            return 'dependency_frame_evidence'
    except (OSError, ValueError, TypeError):
        return 'dependency_local_record'
    return None


def validate(plan, base_dir: Path):
    with source_bindings.binding_read_session() as snapshots:
        result = _validate(plan, base_dir)
        if not source_bindings.bindings_current(snapshots):
            result['ok'] = False
            result['ready_for_review'] = []
            result['errors'].append({'code': 'input_binding_changed', 'location': '$'})
        return result


def _validate(plan, base_dir: Path):
    errors, ready, waiting = [], [], []
    def fail(code, location):
        errors.append({'code': code, 'location': location})
    def result():
        return {'ok': not errors, 'errors': errors, 'ready_for_review': ready if not errors else [],
                'waiting_for_candidate': waiting, 'generation_authorized': False,
                'legacy_read_only': isinstance(plan, dict) and plan.get('schema') == 'vrd-production-plan@1',
                'scope': 'local structure and declared evidence only; not visual or API acceptance'}
    if not isinstance(plan, dict):
        fail('plan_object_required', '$')
        return result()
    v2 = plan.get('schema') == 'vrd-production-plan@2'
    if plan.get('schema') not in ('vrd-production-plan@1', 'vrd-production-plan@2'):
        fail('unsupported_schema', 'schema')
    if v2 and plan.get('plan_origin') == {'kind': 'original_script'}:
        import original_bindings
        errors.extend(original_bindings.plan_errors(base_dir, plan))
        if not errors:
            ready.extend(s['id'] for s in plan['segments'])
        return result()
    if v2:
        errors.extend(source_bindings.plan_errors(base_dir, plan))
    duration = plan.get('source_duration_s')
    if not number(duration) or duration <= 0:
        fail('invalid_duration', 'source_duration_s')
        duration = None
    review = plan.get('source_review')
    if not v2 and (not isinstance(review, dict) or review.get('status') != 'complete' or not evidence(review.get('evidence'))):
        fail('source_review', 'source_review')
    if plan.get('unresolved_conflicts') != []:
        fail('unresolved_conflicts', 'unresolved_conflicts')
    actions, segments = plan.get('required_actions'), plan.get('segments')
    if not isinstance(actions, list) or not actions or not isinstance(segments, list) or not 1 <= len(segments) <= MAX_SEGMENTS:
        fail('actions_and_segments_required', '$')
        return result()
    errors.extend(reference_plan_prompt_errors(plan, base_dir))
    indexed, coverage, seen_segments = {}, {}, set()
    for i, action in enumerate(actions):
        loc = f'required_actions[{i}]'
        if (not isinstance(action, dict) or not nonempty(action.get('id'))
                or not nonempty(action.get('description')) or not window(action.get('source_window_s'))):
            fail('action_definition', loc)
            continue
        aid = action['id']
        if aid in indexed:
            fail('duplicate_action', loc)
        indexed[aid] = action
        coverage[aid] = 0
    cursor = 0
    for i, seg in enumerate(segments):
        loc = f'segments[{i}]'
        if not isinstance(seg, dict):
            fail('segment_object_required', loc)
            continue
        sid = seg.get('id')
        if not nonempty(sid) or sid in seen_segments:
            fail('segment_id', loc)
            continue
        source = seg.get('source_window_s')
        if not window(source):
            fail('source_window', loc)
        else:
            if i == 0:
                if source[0] < -1e-6 or source[0] > MAX_LEADING_FLASH_SKIP_S + 1e-6:
                    fail('source_coverage', loc)
            elif abs(source[0] - cursor) > 1e-6:
                fail('source_coverage', loc)
            cursor = source[1]
            output = seg.get('request_duration_s')
            spec = seg.get('guide_spec') if isinstance(seg.get('guide_spec'), dict) else {}
            if not valid_output_duration(output, legacy=not v2):
                fail('output_duration', loc)
            elif not source_bindings.valid_guide_retime(
                source[1] - source[0],
                output,
                spec.get('guide_retime') if v2 and 'guide_retime' in spec else None,
                mode=spec.get('short_shot_mode') if v2 else None,
            ):
                fail('retiming_ratio', loc)
        if any(not nonempty(seg.get(key)) for key in ('before_state', 'action', 'after_state', 'camera')):
            fail('semantic_states', loc)
        ids = seg.get('required_action_ids')
        if not isinstance(ids, list) or any(not nonempty(aid) for aid in ids):
            fail('action_mapping', loc)
        else:
            for aid in ids:
                if aid not in indexed:
                    fail('unknown_action', loc)
                    continue
                coverage[aid] += 1
                required = indexed[aid]['source_window_s']
                if window(source) and (required[0] < source[0] - 1e-6 or required[1] > source[1] + 1e-6):
                    fail('split_required_action', loc)
        dependency = seg.get('start_from_segment')
        dependency_resolved = dependency is None
        if dependency is not None and (not nonempty(dependency) or dependency not in seen_segments):
            fail('dependency_order', loc)
        refs = seg.get('references')
        if not isinstance(refs, list) or not 1 <= len(refs) <= 6 or any(not isinstance(r, dict) for r in refs):
            fail('references', loc)
        else:
            if refs[0].get('role') != 'start_state' or sum(r.get('role') == 'start_state' for r in refs) != 1:
                fail('start_state_role', loc)
            identities = set()
            for j, ref in enumerate(refs):
                ref_loc = f'{loc}.references[{j}]'
                if not isinstance(ref.get('role'), str) or ref['role'] not in ROLES:
                    fail('reference_role', ref_loc)
                if 'from_segment' in ref:
                    if j != 0 or dependency is None or ref['from_segment'] != dependency:
                        fail('dependency_reference', ref_loc)
                    if not any(key in ref for key in TAIL_BINDING_FIELDS):
                        continue
                    if j == 0 and dependency is not None and ref['from_segment'] == dependency:
                        binding_error = (tail_binding_error(plan, seg, base_dir) if dependency in ready
                                         else 'dependency_parent_unresolved')
                        if binding_error:
                            fail(binding_error, ref_loc)
                        else:
                            dependency_resolved = True
                elif dependency is not None and j == 0:
                    fail('dependency_reference', ref_loc)
                identity = ref.get('asset_id') or ref.get('file')
                sha = ref.get('sha256')
                if not nonempty(identity) or identity in identities:
                    fail('reference_identity', ref_loc)
                else:
                    identities.add(identity)
                if not isinstance(sha, str) or not re.fullmatch(r'[0-9a-f]{64}', sha):
                    fail('reference_hash', ref_loc)
                if ref.get('file'):
                    try:
                        path = source_bindings.local(base_dir, ref['file']) if v2 else base_dir / ref['file']
                        if rec.sha256_file(path) != sha:
                            fail('local_reference_changed', ref_loc)
                    except (OSError, TypeError, ValueError):
                        fail('local_reference_unavailable', ref_loc)
                rr = ref.get('review')
                if (not isinstance(rr, dict) or rr.get('verdict') != 'pass'
                        or rr.get('sha256') != sha or not (source_bindings.evidence_valid(base_dir, rr)
                            if v2 else evidence(rr.get('evidence')))):
                    fail('reference_review', ref_loc)
        (ready if dependency_resolved else waiting).append(sid)
        seen_segments.add(sid)
    # 容器与解码帧时间分别取整到微秒。只消除浮点相减在边界上的误差。
    if duration is not None and abs(cursor - duration) > 1e-6 + 1e-12:
        fail('source_coverage', 'segments')
    if any(count != 1 for count in coverage.values()):
        fail('action_coverage', 'required_actions')
    return result()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--plan', required=True)
    parser.add_argument('--project', help='Base directory for local reference files; defaults to plan parent')
    args = parser.parse_args()
    path = Path(args.plan)
    try:
        plan = rec.read_json_object(path)
        output = validate(plan, Path(args.project) if args.project else path.parent)
    except (OSError, ValueError):
        output = {'ok': False, 'errors': [{'code': 'unreadable_plan', 'location': '$'}],
                  'generation_authorized': False}
    print(json.dumps(output, ensure_ascii=False, indent=2))
    return 0 if output['ok'] else 2


if __name__ == '__main__':
    raise SystemExit(main())
