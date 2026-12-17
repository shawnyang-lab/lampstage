"""仅用于离线合约测试的模拟观察与复核记录。"""
import json
from argparse import Namespace

import detect_shots
import record_review
import reference_review as rr
import review_contract as rc
import vrd_records as rec


def fill(project, plan, *, fps=30, shots=None, approved=True, observer='codex'):
    n = round(plan['source_duration_s'] * fps)
    if shots is None:
        shots = detect_shots.build_shots(n, fps, [])
    profile = dict(schema='vrd-shot-cuts@1', video_sha256=plan['source']['sha256'], shots=shots,
                   time_basis='decoded_frame_pts', total_frames=n, interval_convention='[start,end)')
    (project / 'evidence/shots.json').write_text(json.dumps(profile))
    plan['source']['shots'] = rc.evidence_item(project, 'evidence/shots.json', 'technical_report')
    plan.update(creator_id='maker', brief=dict(mode='strict', keep='motion', protected='subject', changes=[],
                aspect='9:16', audio='follow brief', delivery='mp4', approved_lead_trim='test fixture'))
    grid = project / 'evidence/obs.jpg'
    if not grid.exists():
        grid.write_bytes(b'mock frames')
    ev = rc.evidence_item(project, 'evidence/obs.jpg', 'frames')
    plan['source_review'].update(access='playback', audio_played=True)
    if ev not in plan['source_review']['evidence']:
        plan['source_review']['evidence'].append(ev)
    pairs = []
    for seg in plan['segments']:
        frames = rr.frame_range(shots, seg)
        mid = len(frames) // 2
        steps = frames[mid-2:mid+2]
        seg.update(method='motion', reason='test motion', changes=[], uncertainties=[],
                   observed_frames=sorted(set([frames[0], frames[-1], *steps])))
        seg.setdefault('source_fact', 'hand lifts front panel')
        if len(seg['references']) <= 2:
            seg.update(replication_style='preserve_scene', target_subject='front panel')
        else:
            seg.update(replication_style='full_restyle')
            seg.pop('target_subject', None)
        for action in rr.actions(plan, seg):
            action.update(source_steps=steps, source_window_s=seg['source_window_s'],
                          observation=dict(actor='hand', object='front panel', before='flat', contact='edge',
                                           direction='up', after='raised', support='hand', occlusion='clear'))
        if approved:
            for ref in seg['references']:
                if ref['role'] in ('start_state', 'end_state'):
                    pairs.append({**rr.image_identity(plan, seg, ref, frames), **ev})
                    ref['review']['evidence'] = [ev, ev]
        independent(project, plan, seg, observer)
    if approved:
        rec.append(project, 'keyframe_comparisons', dict(project_id=plan['project_id'], revision_id=plan['revision_id'],
                                                        grid=ev, pairs=pairs))
    (project / 'edit/production-plan.json').write_text(json.dumps(plan), encoding='utf-8')


def independent(project, plan, seg, observer, candidate=None):
    events = rr.event_signature(plan, seg)
    obj = dict(observer=observer, segment_id=seg['id'], source_sha256=plan['source']['sha256'], isolated=True,
               changes=seg['changes'], uncertainties=[], access='frames', source_events=events,
               observed_events=events, additional_events=[], prompt_sha256=seg['prompt']['sha256'],
               instruction_excerpts=[(project / seg['prompt']['file']).read_text(encoding='utf-8').strip()],
               reference_sha256=[r['sha256'] for r in seg['references']], start_matches=True,
               product_matches=True, support_matches=True)
    name = 'evidence/independent.json'
    if candidate:
        obj.update(blind_first=True, candidate_sha256=candidate, visual=dict.fromkeys(rr.VISUAL, 'pass'),
                   steps=[[12, 18, 23, 29]])
        name = 'evidence/candidate.json'
    (project / name).write_text(json.dumps(obj), encoding='utf-8')
    return obj


def review(project, observer='codex'):
    return record_review.record_plan_review(Namespace(project=project, segment_id='A', reviewer_id=observer,
        reviewer_kind='agent', reviewer_method='mock', observation='evidence/independent.json',
        evidence=['evidence/obs.jpg:frames'], note=None, event_id=None, result='pass'))
