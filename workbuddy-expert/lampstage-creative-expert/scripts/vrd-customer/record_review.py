#!/usr/bin/env python3
"""Record strict local vrd-plan-review@1 and vrd-segment-review@2 events after visual verification."""
from __future__ import annotations

import argparse
import json
import math
import os
import shutil
import subprocess
import sys
import uuid
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import action_matrix
import reference_review as rr
import sleeve_bridge
import review_contract as rc  # noqa: E402
import source_bindings as sb  # noqa: E402
import validate_plan  # noqa: E402
import vrd_records as rec  # noqa: E402


def _parse_evidence_spec(project: Path, spec: str) -> dict:
    if ':' not in spec:
        raise ValueError('invalid_evidence_spec')
    rel_file, kind = spec.rsplit(':', 1)
    if kind not in rc.EVIDENCE_KINDS:
        raise ValueError('invalid_evidence_kind')
    return rc.evidence_item(project, rel_file, kind)


def _parse_action_check(project: Path, spec: str) -> dict:
    parts = spec.split(':')
    if len(parts) != 6:
        raise ValueError('invalid_action_check_spec')
    action_id, start_s, end_s, result, ev_file, ev_kind = parts
    if not action_id.strip() or result not in ('pass', 'fail'):
        raise ValueError('invalid_action_check_spec')
    try:
        start_f = int(start_s)
        end_f = int(end_s)
    except ValueError as exc:
        raise ValueError('invalid_action_check_spec') from exc
    if not rc.frame_window([start_f, end_f]):
        raise ValueError('invalid_action_frame_window')
    if ev_kind not in rc.EVIDENCE_KINDS:
        raise ValueError('invalid_evidence_kind')
    return {
        'id': action_id,
        'result': result,
        'candidate_frames': [start_f, end_f],
        'evidence': [rc.evidence_item(project, ev_file, ev_kind)],
    }


def _fail_payload(errors, status=2):
    print(json.dumps({'ok': False, 'errors': errors, 'generation_authorized': False}, ensure_ascii=False))
    return status


def _lock_source_fact_if_present(project: Path, plan: dict, segment: dict, *, locked_by: dict) -> None:
    """Lock the segment's source_fact digest once on first verified plan review or human approval."""
    fact = segment.get('source_fact')
    if not isinstance(fact, str) or not fact.strip():
        return
    rows = sb.read_rows(project, 'source_facts')
    sid = segment.get('id')
    if any(
        isinstance(r, dict)
        and r.get('project_id') == plan.get('project_id')
        and r.get('revision_id') == plan.get('revision_id')
        and r.get('segment_id') == sid
        for r in rows
    ):
        return
    rec.append(project, 'source_facts', {
        'schema': 'vrd-source-fact-baseline@1',
        'project_id': plan['project_id'],
        'revision_id': plan['revision_id'],
        'segment_id': sid,
        'source_window_s': segment.get('source_window_s'),
        'observed_frames': segment.get('observed_frames', []),
        'source_fact_sha256': sb.source_fact_sha256(fact),
        'observation_sha256': rr.facts(plan, segment),
        'locked_at': rec.now_iso(),
        'locked_by': locked_by,
    })


def _drawtext_label(text: str) -> str:
    font = ''
    if sys.platform == 'win32':
        for cand in (r'C:\Windows\Fonts\arial.ttf', r'C:\Windows\Fonts\msyh.ttc', r'C:\Windows\Fonts\segoeui.ttf'):
            if Path(cand).is_file():
                font = "fontfile='" + cand.replace('\\', '/').replace(':', '\\:') + "':"
                break
    safe_text = text.replace('\\', '\\\\').replace(':', '\\:').replace("'", "\\'")
    return f"drawtext={font}text='{safe_text}':x=6:y=6:fontsize=18:fontcolor=yellow:box=1:boxcolor=black@0.65"


def record_plan_review(args) -> int:
    project = Path(args.project).resolve()
    with rec.project_lock(project):
        config = rec.read_json_object(sb.local(project, 'project.json'))
        if config.get('execution_profile') != 'lampstage_expert':
            return _fail_payload([{'code': 'expert_project_required', 'location': 'project.json'}])
        plan = rec.read_json_object(sb.local(project, 'edit/production-plan.json'))
        outcome = validate_plan.validate(plan, project)
        if not outcome['ok']:
            return _fail_payload(outcome['errors'])
        segments = [s for s in plan.get('segments', []) if isinstance(s, dict) and s.get('id') == args.segment_id]
        if len(segments) != 1:
            return _fail_payload([{'code': 'segment_not_found', 'location': 'segment_id'}])
        rows = sb.read_rows(project, 'plan_reviews')
        event_id = args.event_id or f"plan-review-{args.segment_id[:96]}-{uuid.uuid4().hex[:8]}"
        if not sb.identifier(event_id) or any(r.get('event_id') == event_id for r in rows):
            return _fail_payload([{'code': 'invalid_or_duplicate_event_id', 'location': 'event_id'}])
        evidence = [_parse_evidence_spec(project, spec) for spec in args.evidence]
        plan_ctx = validate_plan.plan_context_sha256(plan, args.segment_id)
        row = {
            'schema': 'vrd-plan-review@1',
            'event_id': event_id,
            'project_id': plan['project_id'],
            'revision_id': plan['revision_id'],
            'segment_id': args.segment_id,
            'plan_context_sha256': plan_ctx,
            'result': args.result,
            'reviewed_at': rec.now_iso(),
            'reviewer': {
                'kind': args.reviewer_kind,
                'id': args.reviewer_id.strip(),
                'method': args.reviewer_method.strip(),
            },
            'evidence': evidence,
        }
        if args.note:
            row['note'] = args.note
        if not rc.reviewer_valid(row, 'visual') or not sb.evidence_valid(project, row):
            return _fail_payload([{'code': 'plan_review_invalid', 'location': '$'}])
        if args.result == 'pass' and plan.get('plan_origin') == {'kind': 'reference_analysis'}:
            if args.observation:
                row['observation'] = rc.evidence_item(project, args.observation, 'observation')
            errors = []
            if not rr.independent(project, plan, segments[0], row, errors=errors):
                return _fail_payload(errors or [{'code': 'independent_prompt_review_required', 'location': args.segment_id}])
            _lock_source_fact_if_present(project, plan, segments[0], locked_by=row['reviewer'])
            locks = [item for item in sb.read_rows(project, 'source_facts')
                     if item['segment_id'] == args.segment_id and item['project_id'] == plan['project_id']
                     and item['revision_id'] == plan['revision_id']]
            row['lock_sha256'] = rec.canonical_hash(locks[-1])
        rec.append(project, 'plan_reviews', row)
        if args.result == 'pass':
            verified = sb.latest_plan_review(project, plan, args.segment_id)
            if verified.get('event_id') != event_id:
                return _fail_payload([{'code': 'plan_review_missing_or_stale', 'location': '$'}])
        print(json.dumps({
            'ok': True,
            'schema': 'vrd-plan-review@1',
            'event_id': event_id,
            'segment_id': args.segment_id,
            'plan_context_sha256': plan_ctx,
            'result': args.result,
        }, ensure_ascii=False))
        return 0


def record_segment_review(args) -> int:
    project = Path(args.project).resolve()
    with rec.project_lock(project):
        config = rec.read_json_object(sb.local(project, 'project.json'))
        if config.get('execution_profile') != 'lampstage_expert':
            return _fail_payload([{'code': 'expert_project_required', 'location': 'project.json'}])
        plan = rec.read_json_object(sb.local(project, 'edit/production-plan.json'))
        outcome = validate_plan.validate(plan, project)
        if not outcome['ok']:
            return _fail_payload(outcome['errors'])
        segments = [s for s in plan.get('segments', []) if isinstance(s, dict) and s.get('id') == args.segment_id]
        if len(segments) != 1:
            return _fail_payload([{'code': 'segment_not_found', 'location': 'segment_id'}])
        video_path = sb.local(project, args.video)
        rel_video = rec.relpath(project, video_path)
        sha256 = rec.sha256_file(video_path)
        plan_ctx = validate_plan.plan_context_sha256(plan, args.segment_id)
        rows = sb.read_rows(project, 'qa')
        event_id = args.event_id or f"seg-review-{args.segment_id[:96]}-{uuid.uuid4().hex[:8]}"
        if not sb.identifier(event_id) or any(r.get('event_id') == event_id for r in rows):
            return _fail_payload([{'code': 'invalid_or_duplicate_event_id', 'location': 'event_id'}])
        evidence = [rc.evidence_item(project, args.technical_report, 'technical_report')]
        for spec in (args.evidence or []):
            evidence.append(_parse_evidence_spec(project, spec))
        action_checks = [_parse_action_check(project, spec) for spec in args.action_check]
        row = {
            'schema': rc.SEGMENT_CONTRACT,
            'scope': 'segment_acceptance',
            'event_id': event_id,
            'segment_id': args.segment_id,
            'file': rel_video,
            'sha256': sha256,
            'plan_context_sha256': plan_ctx,
            'result': args.result,
            'reviewed_at': rec.now_iso(),
            'reviewer': {
                'kind': args.reviewer_kind,
                'id': args.reviewer_id.strip(),
                'method': args.reviewer_method.strip(),
            },
            'evidence': evidence,
            'action_checks': action_checks,
        }
        if args.note:
            row['note'] = args.note
        if args.result == 'pass':
            if action_matrix.reference(plan):
                if not args.observation:
                    raise ValueError('independent_candidate_review_required')
                row['observation'] = rc.evidence_item(project, args.observation, 'observation')
                row['evidence'].append(row['observation'])
                observation = rec.strict_json_loads(sb.bound_bytes(project, row['observation']))
                if not isinstance(observation, dict) or not isinstance(observation.get('steps'), list) or len(observation['steps']) != len(action_checks):
                    raise ValueError('action_steps_invalid')
                for check, steps in zip(action_checks, observation['steps']):
                    check['steps'] = steps
                    row['evidence'].extend(check['evidence'])
            errors = rc.segment_errors(project, plan, args.segment_id, rel_video, row, recording=True)
            if errors:
                return _fail_payload([{'code': code, 'location': '$'} for code in errors])
        elif not rc.reviewer_valid(row, 'segment_acceptance') or not rc.evidence_paths(project, row):
            return _fail_payload([{'code': 'segment_review_evidence', 'location': '$'}])
        if args.result == 'fail' and action_matrix.reference(plan) and not rr.text(args.note):
            raise ValueError('failure_reason_required')
        rec.append(project, 'qa', row)
        if action_matrix.reference(plan):
            action_matrix.write(project, plan, sb.read_rows(project, 'qa'))
        print(json.dumps({
            'ok': True,
            'schema': rc.SEGMENT_CONTRACT,
            'scope': 'segment_acceptance',
            'event_id': event_id,
            'segment_id': args.segment_id,
            'file': rel_video,
            'sha256': sha256,
            'result': args.result,
        }, ensure_ascii=False))
        return 0


def record_keyframe_grid(args) -> int:
    project = Path(args.project).resolve()
    config = rec.read_json_object(sb.local(project, 'project.json'))
    if config.get('execution_profile') != 'lampstage_expert':
        return _fail_payload([{'code': 'expert_project_required', 'location': 'project.json'}])
    plan = rec.read_json_object(sb.local(project, 'edit/production-plan.json'))
    if plan.get('schema') != 'vrd-production-plan@2' or plan.get('plan_origin') != {'kind': 'reference_analysis'}:
        return _fail_payload([{'code': 'unsupported_origin', 'location': 'edit/production-plan.json'}])
    source_video = sb.bound_file(project, plan['source'])
    bad = rr.observation_errors(project, plan)
    if bad:
        return _fail_payload(bad)
    shots = rr.load_shots(project, plan)
    out_dir = (project / args.out_dir).resolve()
    if not out_dir.is_relative_to(project):
        return _fail_payload([{'code': 'invalid_out_dir', 'location': 'out_dir'}])
    out_dir = out_dir / uuid.uuid4().hex[:12]
    out_dir.mkdir(parents=True, exist_ok=False)

    import sleeve_motion
    comparisons = []
    skipped_unresolved = []
    compare_paths = []
    for seg in plan.get('segments', []):
        if not isinstance(seg, dict) or not isinstance(seg.get('id'), str):
            continue
        sid = seg['id']
        refs = sleeve_bridge.review_refs(seg) or []
        if not refs or not isinstance(refs[0], dict):
            return _fail_payload([{'code': 'start_state_role', 'location': f'segments[{sid}].references[0]'}])
        start_ref = refs[0]
        if 'from_segment' in start_ref and not start_ref.get('file'):
            skipped_unresolved.append(sid)
            continue
        if not sb.identifier(sid):
            raise ValueError('segment_id')
        frames = rr.frame_range(shots, seg)
        error = sleeve_motion.plan_error(seg,sb.prompt_text(project,seg) if 'prompt' in seg else '')
        if error:
            return _fail_payload([{'code':error,'location':sid}])
        if sleeve_bridge.bridge(seg) is not None:
            try:
                if sleeve_bridge.spread(sleeve_bridge.anchors(project,seg))>24:
                    return _fail_payload([{'code':'bridge_camera_mismatch','location':sid}])
            except (KeyError, TypeError, ValueError, OSError, subprocess.SubprocessError):
                return _fail_payload([{'code':'bridge_images_unverified','location':sid}])
        for ref in refs:
            if ref.get('role') not in ('start_state', 'end_state') and not rr.worn_reference(seg, ref) and not sleeve_bridge.middle(seg,ref):
                continue
            target = sb.bound_file(project, ref)
            rec.validate_media(target, 'image')
            pair = rr.image_identity(plan, seg, ref, frames)
            frame, role = pair['source_frame'], pair['role']
            compare_path = out_dir / f'compare_{sid}_{role}.jpg'
            scale = 'scale=360:640:force_original_aspect_ratio=decrease,pad=360:640:(ow-iw)/2:(oh-ih)/2:color=black'
            markers = sleeve_motion.marks(seg,role)
            filters = (
                f"[0:v]select=eq(n\\,{frame}),setpts=PTS-STARTPTS,{scale},{_drawtext_label(f'{sid} Src f{frame}')}[left];"
                f"[1:v]{markers}{scale},{_drawtext_label(f'{sid} {role}')}[right];"
                f"[left][right]hstack=inputs=2,format=yuvj420p[out]"
            )
            subprocess.run(['ffmpeg', '-v', 'error', '-nostdin', '-i', str(source_video),
                            '-i', str(target), '-filter_complex', filters, '-map', '[out]',
                            '-frames:v', '1', str(compare_path)], check=True, capture_output=True)
            rec.validate_media(compare_path, 'image')
            sb.bound_file(project, ref)
            compare_paths.append(compare_path)
            comparisons.append({**pair, 'file': rec.relpath(project, compare_path),
                                'sha256': rec.sha256_file(compare_path)})

    if not compare_paths:
        return _fail_payload([{'code': 'no_keyframes_to_compare', 'location': 'segments'}])

    grid_path = out_dir / 'keyframes_grid.jpg'
    if len(compare_paths) == 1:
        shutil.copy2(compare_paths[0], grid_path)
    else:
        n = len(compare_paths)
        cols = 1 if n <= 2 or (n==3 and any(c['role']=='product_detail' for c in comparisons)) else 2
        rows = math.ceil(n / cols)
        tile_cmd = ['ffmpeg', '-v', 'error', '-y']
        for path in compare_paths:
            tile_cmd += ['-i', str(path)]
        concat_in = ''.join(f'[{idx}:v]' for idx in range(n))
        tile_cmd += [
            '-filter_complex',
            f'{concat_in}concat=n={n}:v=1:a=0,tile={cols}x{rows}:padding=4:color=black,format=yuvj420p[out]',
            '-map', '[out]', '-frames:v', '1', str(grid_path),
        ]
        subprocess.run(tile_cmd, check=True, capture_output=True)
    rec.validate_media(grid_path, 'image')
    sb.bound_file(project, plan['source'])
    with rec.project_lock(project):
        rec.append(project, 'keyframe_comparisons', {
            'project_id': plan['project_id'], 'revision_id': plan['revision_id'],
            'grid': rc.evidence_item(project, rec.relpath(project, grid_path), 'frames'),
            'pairs': comparisons,
        })

    print(json.dumps({
        'ok': True,
        'grid_file': rec.relpath(project, grid_path),
        'grid_sha256': rec.sha256_file(grid_path),
        'comparisons': comparisons,
        'skipped_unresolved': skipped_unresolved,
        'next_step': 'show grid_file to the human user and wait for explicit confirmation before running approve-keyframes',
    }, ensure_ascii=False))
    return 0


def record_approve_keyframes(args) -> int:
    reviewer_id = args.reviewer_id.strip()
    note = args.approval_note.strip()
    if not reviewer_id or not 2 <= len(note) <= 2000:
        return _fail_payload([{'code': 'invalid_approval_note', 'location': 'approval_note'}])
    project = Path(args.project).resolve()
    with rec.project_lock(project):
        config = rec.read_json_object(sb.local(project, 'project.json'))
        if config.get('execution_profile') != 'lampstage_expert':
            return _fail_payload([{'code': 'expert_project_required', 'location': 'project.json'}])
        plan_path = sb.local(project, 'edit/production-plan.json')
        plan = rec.read_json_object(plan_path)
        if plan.get('schema') != 'vrd-production-plan@2':
            return _fail_payload([{'code': 'unsupported_schema', 'location': 'schema'}])
        grid_path = sb.local(project, args.grid)
        rec.validate_media(grid_path, 'image')
        grid_item = rc.evidence_item(project, args.grid, 'frames')

        segments_by_id = {s.get('id'): s for s in plan.get('segments', []) if isinstance(s, dict) and s.get('id')}
        if args.segment_id:
            missing = [sid for sid in args.segment_id if sid not in segments_by_id]
            if missing:
                return _fail_payload([{'code': 'segment_not_found', 'location': 'segment_id'}])
            target_ids = list(dict.fromkeys(args.segment_id))
        else:
            target_ids = [
                s['id'] for s in plan.get('segments', [])
                if isinstance(s, dict) and s.get('id')
                and isinstance(s.get('references'), list) and s['references']
                and isinstance(s['references'][0], dict) and s['references'][0].get('file')
            ]
        if not target_ids:
            return _fail_payload([{'code': 'no_materialized_keyframes', 'location': 'segments'}])

        now = rec.now_iso()
        reviewer = {'kind': 'human', 'id': reviewer_id, 'method': 'human_keyframe_grid_visual_check'}
        approved = []
        for sid in target_ids:
            seg = segments_by_id[sid]
            refs = sleeve_bridge.review_refs(seg) or []
            targets = [r for r in refs if isinstance(r, dict) and r.get('role') == 'start_state']
            if getattr(args, 'include_worn_state', False):
                worn = [r for r in refs if isinstance(r, dict) and rr.worn_reference(seg, r)]
                if len(worn) != 1:
                    return _fail_payload([{'code': 'worn_reference_required', 'location': sid}])
                targets.extend(worn)
            if sleeve_bridge.bridge(seg) is not None:
                mids=[r for r in refs if isinstance(r,dict) and sleeve_bridge.middle(seg,r)]
                if len(mids)!=1 or not getattr(args,'include_middle',False) or not args.include_end_state:
                    return _fail_payload([{'code':'bridge_three_frame_approval_required','location':sid}])
                targets.extend(mids)
            if args.include_end_state:
                targets.extend(r for r in refs if isinstance(r, dict) and r.get('role') == 'end_state' and r.get('file'))
            if not targets:
                return _fail_payload([{'code': 'start_state_role', 'location': f'segments[{sid}].references'}])
            for ref in targets:
                ref_path = sb.local(project, ref.get('file'))
                ref_sha = rec.sha256_file(ref_path)
                if ref_path == grid_path or ref_sha == grid_item['sha256']:
                    return _fail_payload([{'code': 'keyframe_comparison_evidence_required', 'location': f'segments[{sid}]'}])
                evidence = rr.image_evidence(project, plan, seg, ref, grid_item)
                ref['review'] = {
                    'schema': 'vrd-reference-review@1',
                    'verdict': 'pass',
                    'sha256': ref_sha,
                    'reviewed_at': now,
                    'reviewer': reviewer,
                    'evidence': evidence,
                    'note': note,
                }
            approved.append({'segment_id': sid, 'sha256': targets[0]['sha256'],
                             'images': [{'role': r['role'], 'sha256': r['sha256']} for r in targets]})
        for sid in target_ids:
            _lock_source_fact_if_present(project, plan, segments_by_id[sid], locked_by=reviewer)

        with rec.staging_file(plan_path.parent, prefix='.plan-', suffix='.json') as (staged, out):
            json.dump(plan, out, ensure_ascii=False, allow_nan=False, indent=2)
            out.flush()
            os.fsync(out.fileno())
            out.close()
            os.replace(staged, plan_path)

        event_id = f'kf-approve-{uuid.uuid4().hex[:12]}'
        rec.append(project, 'keyframe_approvals', {
            'schema': 'vrd-keyframe-approval@1',
            'event_id': event_id,
            'project_id': plan['project_id'],
            'revision_id': plan['revision_id'],
            'approved_at': now,
            'reviewer': reviewer,
            'note': note,
            'grid': grid_item,
            'segments': approved,
        })
        print(json.dumps({
            'ok': True,
            'schema': 'vrd-keyframe-approval@1',
            'event_id': event_id,
            'approved_segments': [item['segment_id'] for item in approved],
            'grid_file': grid_item['file'],
            'grid_sha256': grid_item['sha256'],
        }, ensure_ascii=False))
        return 0


def record_update_source_fact(args) -> int:
    reviewer_id = args.reviewer_id.strip()
    reason = args.reason.strip()
    if not reviewer_id or not reason:
        return _fail_payload([{'code': 'invalid_arguments', 'location': '$'}])
    project = Path(args.project).resolve()
    evidence = [_parse_evidence_spec(project, spec) for spec in args.evidence]
    with rec.project_lock(project):
        config = rec.read_json_object(sb.local(project, 'project.json'))
        if config.get('execution_profile') != 'lampstage_expert':
            return _fail_payload([{'code': 'expert_project_required', 'location': 'project.json'}])
        plan = rec.read_json_object(sb.local(project, 'edit/production-plan.json'))
        if plan.get('schema') != 'vrd-production-plan@2':
            return _fail_payload([{'code': 'unsupported_schema', 'location': 'schema'}])
        segments = [s for s in plan.get('segments', []) if isinstance(s, dict) and s.get('id') == args.segment_id]
        if len(segments) != 1:
            return _fail_payload([{'code': 'segment_not_found', 'location': 'segment_id'}])
        fact = segments[0].get('source_fact')
        if not isinstance(fact, str) or not fact.strip():
            return _fail_payload([{'code': 'missing_source_fact', 'location': f'segments[{args.segment_id}].source_fact'}])
        new_sha = sb.source_fact_sha256(fact)
        prior_sha = prior_observation = None
        for row in sb.read_rows(project, 'source_facts'):
            if (isinstance(row, dict)
                    and row.get('project_id') == plan.get('project_id')
                    and row.get('revision_id') == plan.get('revision_id')
                    and row.get('segment_id') == args.segment_id):
                prior_sha = row.get('source_fact_sha256')
                prior_observation = row.get('observation_sha256')
        bad = rr.observation_errors(project, plan)
        if bad:
            return _fail_payload(bad)
        sb.source_media(project, plan)
        if not prior_observation or not any(e['kind'] == 'frames' for e in evidence):
            raise ValueError('source_reobservation_required')
        affected = [args.segment_id]
        for seg in plan['segments']:
            if seg.get('start_from_segment') in affected:
                affected.append(seg['id'])
        rec.append(project, 'source_facts', {
            'schema': 'vrd-source-fact-override@1',
            'project_id': plan['project_id'],
            'revision_id': plan['revision_id'],
            'segment_id': args.segment_id,
            'prior_source_fact_sha256': prior_sha,
            'prior_observation_sha256': prior_observation,
            'observation_sha256': rr.facts(plan, segments[0]),
            'affected_segments': affected,
            'source_fact_sha256': new_sha,
            'reason': reason,
            'reviewer': {'kind': 'human', 'id': reviewer_id, 'method': 'human_source_reobservation'},
            'evidence': evidence,
            'updated_at': rec.now_iso(),
        })
        print(json.dumps({
            'ok': True,
            'schema': 'vrd-source-fact-override@1',
            'segment_id': args.segment_id,
            'source_fact_sha256': new_sha,
            'prior_source_fact_sha256': prior_sha, 'affected_segments': affected,
        }, ensure_ascii=False))
        return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest='command', required=True)

    plan_cmd = sub.add_parser('plan-review', help='Append a vrd-plan-review@1 event to records/plan_reviews.jsonl')
    plan_cmd.add_argument('--project', required=True)
    plan_cmd.add_argument('--segment-id', required=True)
    plan_cmd.add_argument('--result', required=True, choices=('pass', 'fail'))
    plan_cmd.add_argument('--reviewer-kind', required=True, choices=('human', 'agent'))
    plan_cmd.add_argument('--reviewer-id', required=True)
    plan_cmd.add_argument('--reviewer-method', required=True)
    plan_cmd.add_argument('--evidence', action='append', required=True,
                          help='Project-relative file:kind (repeatable)')
    plan_cmd.add_argument('--event-id')
    plan_cmd.add_argument('--observation')
    plan_cmd.add_argument('--note')

    seg_cmd = sub.add_parser('segment-review', help='Append a vrd-segment-review@2 acceptance event to records/qa.jsonl')
    seg_cmd.add_argument('--project', required=True)
    seg_cmd.add_argument('--segment-id', required=True)
    seg_cmd.add_argument('--video', required=True, help='Project-relative candidate video file')
    seg_cmd.add_argument('--result', required=True, choices=('pass', 'fail'))
    seg_cmd.add_argument('--reviewer-kind', required=True, choices=('human', 'agent'))
    seg_cmd.add_argument('--reviewer-id', required=True)
    seg_cmd.add_argument('--reviewer-method', required=True)
    seg_cmd.add_argument('--technical-report', required=True,
                         help='Project-relative qa_media.py report.json path')
    seg_cmd.add_argument('--evidence', action='append', default=[],
                         help='Additional project-relative file:kind (repeatable)')
    seg_cmd.add_argument('--action-check', action='append', required=True,
                         help='action_id:start_frame:end_frame:pass|fail:evidence_file:kind (repeatable)')
    seg_cmd.add_argument('--event-id')
    seg_cmd.add_argument('--observation')
    seg_cmd.add_argument('--note')

    grid_cmd = sub.add_parser('keyframe-grid', help='Build side-by-side source vs start_state/end_state comparison grid for human visual check')
    grid_cmd.add_argument('--project', required=True)
    grid_cmd.add_argument('--out-dir', default='evidence/keyframe_review')

    kf_cmd = sub.add_parser('approve-keyframes', help='Record explicit human approval for start_state/end_state keyframes after visual check')
    kf_cmd.add_argument('--project', required=True)
    kf_cmd.add_argument('--reviewer-id', required=True)
    kf_cmd.add_argument('--approval-note', required=True)
    kf_cmd.add_argument('--grid', required=True, help='Project-relative comparison grid image returned by keyframe-grid')
    kf_cmd.add_argument('--segment-id', action='append', default=[])
    kf_cmd.add_argument('--include-end-state', action='store_true')
    kf_cmd.add_argument('--include-middle',action='store_true',help='明确确认穿袖中间参考图时连同首尾图一起使用')
    kf_cmd.add_argument('--include-worn-state', action='store_true', help='已明确确认起拉前穿着参考图时使用')

    fact_cmd = sub.add_parser('update-source-fact', help='Record a human-verified source_fact override after genuine source re-observation')
    fact_cmd.add_argument('--project', required=True)
    fact_cmd.add_argument('--segment-id', required=True)
    fact_cmd.add_argument('--reviewer-id', required=True)
    fact_cmd.add_argument('--reason', required=True)
    fact_cmd.add_argument('--evidence', action='append', required=True)
    return parser


def main() -> int:
    parser = build_parser()
    args = parser.parse_args()
    try:
        if args.command == 'plan-review':
            return record_plan_review(args)
        if args.command == 'segment-review':
            return record_segment_review(args)
        if args.command == 'keyframe-grid':
            return record_keyframe_grid(args)
        if args.command == 'approve-keyframes':
            return record_approve_keyframes(args)
        if args.command == 'update-source-fact':
            return record_update_source_fact(args)
    except (OSError, ValueError, KeyError, TypeError, IndexError, subprocess.SubprocessError) as exc:
        code = str(exc) if isinstance(exc, ValueError) and str(exc) else 'record_review_failed'
        return _fail_payload([{'code': code, 'location': '$'}])
    return 2


if __name__ == '__main__':
    raise SystemExit(main())
