"""片段审核事件派生的动作矩阵与成片帧映射。"""
from __future__ import annotations

import json
import os
import subprocess
from pathlib import Path

import reference_review as rr
import vrd_records as rec


def reference(plan):
    return plan.get('schema') == 'vrd-production-plan@2' and plan.get('plan_origin') == {'kind': 'reference_analysis'}


def build(plan, rows):
    latest = {r.get('segment_id'): r for r in rows if r.get('scope') == 'segment_acceptance'}
    items = []
    for seg in plan['segments']:
        review = latest.get(seg['id'])
        if review is None:
            continue
        checks = {c['id']: c for c in review['action_checks']}
        for action in rr.actions(plan, seg):
            check = checks.get(action['id'], {})
            items.append({'segment_id': seg['id'], 'id': action['id'], 'source_steps': action['source_steps'],
                          'candidate_steps': check.get('steps'), 'candidate_sha256': review['sha256'],
                          'event_id': review['event_id'], 'review_sha256': rec.canonical_hash(review),
                          'result': review['result'] if check.get('result') == 'pass' else 'fail'})
    return {'schema': 'action-acceptance@3', 'items': items}


def write(project, plan, rows):
    dest = Path(project) / 'edit/action-matrix.json'
    if not dest.resolve().is_relative_to(Path(project).resolve()):
        raise ValueError('invalid_local_path')
    with rec.staging_file(dest.parent, prefix='.matrix-', suffix='.json') as (tmp, out):
        json.dump(build(plan, rows), out, ensure_ascii=False, allow_nan=False, indent=2)
        out.flush()
        os.fsync(out.fileno())
        out.close()
        os.replace(tmp, dest)


def current(project, plan, rows, event):
    import source_bindings as sb
    try:
        saved = rec.read_json_object(sb.local(project, 'edit/action-matrix.json'))
        return (saved == build(plan, rows) and any(item['review_sha256'] == rec.canonical_hash(event)
                and item['result'] == 'pass' for item in saved['items']))
    except (KeyError, ValueError, TypeError, OSError, AttributeError):
        return False


def segment_errors(project, plan, seg, review, count):
    import source_bindings as sb
    errors = []
    try:
        sb.latest_plan_review(project, plan, seg['id'])
    except ValueError:
        errors.append('plan_review_missing_or_stale')
    if not rr.independent(project, plan, seg, review, candidate=True):
        errors.append('independent_candidate_review_required')
    checks = review['action_checks']
    if [c.get('id') for c in checks] != seg['required_action_ids'] or not checks:
        errors.append('action_order_mismatch')
    prior = -1
    for c in checks:
        steps = c.get('steps')
        if (not count or not rr.valid_steps(steps, range(count), seg.get('method') == 'display')
                or c.get('candidate_frames') != [steps[0], steps[-1] + 1] or steps[1] <= prior
                or not any(e.get('kind') == 'frames' for e in c.get('evidence', []) if isinstance(e, dict))):
            errors.append('action_steps_invalid')
            break
        prior = steps[1]
    return errors


def rendered(plan, rows, mapping):
    result = []
    frames = {m['segment']: m for m in mapping}
    for item in build(plan, rows)['items']:
        part = frames[item['segment_id']]
        trace = part['exact_source_frame_per_output']
        start = part['output_frames'][0]
        points = [start + min(range(len(trace)), key=lambda i: abs(trace[i] - step))
                  for step in item['candidate_steps']]
        result.append({**item, 'output_steps': points})
    return result


def travel_visible(spans, selected=None):
    """至少各有一处直接可见的前半程和后半程位移，原速片沿用同一标准。"""
    halves = set()
    for span in spans:
        if span['phase'] != 'moving':
            continue
        if selected is None or any(i in selected for i in range(*span['frame_range'])):
            halves.add(span['position_pct'] > 50)
    return len(halves) == 2


def check_visible_parts(planned, timeline, checks, trace):
    """审核片有局部展开或明确位移时，确认同一证据也进入原速片。"""
    selected = set(trace)
    actions = {c['id']: c['steps'] for c in checks}
    if any('opening' in r for r in planned.get('part_states', {}).values()):
        if not all(steps[-1] in selected for steps in actions.values()):
            return ['edit_drops_action_step']
    for name, rule in planned.get('part_states', {}).items():
        if rule.get('progressive'):
            if not any(s['phase'] == 'partial' and selected.intersection(range(*s['frame_range']))
                       for s in timeline[name]):
                return ['edit_drops_partial_reveal']
            if actions[rule['reveal_action_id']][-1] not in selected:
                return ['edit_drops_action_step']
        if 'travel' in rule and (not selected.issuperset(actions[rule['action_id']])
                                 or 'opening' in rule and not travel_visible(timeline[name], selected)):
            return ['edit_drops_part_travel']
    return []


def edit_errors(project, planned, seg, review, edl, snapshots, mapping):
    import review_contract as rc
    try:
        path = snapshots[seg['file']] if snapshots is not None else rc.local(project, seg['file'])
        fps = edl['output']['fps']
        trace = rc.visible_source_frames(path, seg, fps)
        start, end = planned['source_window_s']
        spec = planned['guide_spec']
        active = (end - start) * spec['guide_retime']
        count = rc.decoded_frames(project, review)
        if ('motion_frame_counts' in seg) != ('motion_frame_counts' in spec):
            return ['edit_motion_schedule_mismatch']
        if 'motion_frame_counts' in spec:
            counts = spec['motion_frame_counts']
            if (seg['motion_frame_counts'] != counts or seg['in_frame'] != 0
                    or seg['out_frame'] != sum(counts) or len(counts) != len(trace)
                    or abs(len(counts) - (end-start)*fps) > 0.001
                    or trace != [sum(counts[:i]) for i in range(len(counts))]):
                return ['edit_motion_schedule_mismatch']
        if (abs(len(trace) - (end - start) * fps) > 1.00001
                or abs(seg.get('speed', 1) - spec['guide_retime']) * (end - start) * fps > 1.00001):
            return ['edit_duration_mismatch']
        if (spec.get('short_shot_mode') == 'tail_hold'
                and seg['out_frame'] > round(count * active / planned['request_duration_s'] + 1e-6)):
            return ['edit_includes_tail_hold']
        if any(rule.get('progressive') or 'travel' in rule for rule in planned.get('part_states', {}).values()):
            observation = rc.evidence_snapshot(project, review['observation'])
            timeline = rec.strict_json_loads(observation.data)['part_timeline']
            missing = check_visible_parts(planned, timeline, review['action_checks'], trace)
            if missing:
                return missing
        if mapping is not None:
            part, = [m for m in mapping if m['segment'] == seg['id']]
            if (part['exact_source_frame_per_output'] != trace or part['temporal_filter'] != rc.temporal_filter(seg, fps)
                    or part['output_frames'][1] - part['output_frames'][0] != len(trace)):
                return ['edit_frame_trace_mismatch']
        import sleeve_motion
        sleeve = sleeve_motion.path(planned)
        for check in review['action_checks']:
            steps = check['steps']
            if sleeve and check['id']==sleeve['action_id'] and not set(steps).issubset(trace):
                return ['edit_drops_sleeve_step']
            indices = [min(range(len(trace)), key=lambda i: abs(trace[i]-s)) for s in steps]
            if (any(abs(trace[i]-s) > 1 for i, s in zip(indices, steps))
                    or not rr.valid_steps(indices, range(len(trace)), planned['method'] == 'display')):
                return ['edit_drops_action_step']
        return []
    except (KeyError, IndexError, OSError, ValueError, TypeError, subprocess.SubprocessError):
        return ['edit_frame_trace_mismatch']
