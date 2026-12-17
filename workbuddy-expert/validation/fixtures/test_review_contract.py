"""Synthetic declarations only; no network, credentials, or visual acceptance claims."""
import copy
import json
import sys
import tempfile
import unittest
from unittest.mock import patch
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import review_contract as rc
import vrd_records as rec
import validate_plan


def plan_fixture(project, ids=('A',)):
    (project / 'edit').mkdir(exist_ok=True)
    (project / 'evidence').mkdir(exist_ok=True)
    (project / 'evidence/start.txt').write_text('synthetic reference')
    sha = rec.sha256_file(project / 'evidence/start.txt')
    plan = {'schema': 'vrd-production-plan@1', 'source_duration_s': 4 * len(ids),
            'source_review': {'status': 'complete', 'evidence': ['evidence/start.txt']},
            'unresolved_conflicts': [], 'required_actions': [], 'segments': []}
    for i, sid in enumerate(ids):
        aid = sid + '_action'
        plan['required_actions'].append({'id': aid, 'description': 'synthetic action',
                                        'source_window_s': [4*i, 4*i+4]})
        plan['segments'].append({'id': sid, 'source_window_s': [4*i, 4*i+4],
            'request_duration_s': 4, 'before_state': 'before', 'action': 'act', 'after_state': 'after',
            'camera': 'fixed', 'required_action_ids': [aid], 'references': [{'role': 'start_state',
            'file': 'evidence/start.txt', 'sha256': sha,
            'review': {'verdict': 'pass', 'sha256': sha, 'evidence': ['evidence/start.txt']}}]})
    (project / 'edit/production-plan.json').write_text(json.dumps(plan))
    return plan


def review_fixture(project, plan, file, sid='A', frames=(0, 1), decoded_count=96):
    path = project / 'evidence' / ('review_' + sid + '.txt')
    path.parent.mkdir(parents=True, exist_ok=True)
    if not path.exists():
        path.write_text('synthetic reviewer observation')
    evidence = [rc.evidence_item(project, path.relative_to(project).as_posix(), 'action_review')]
    report = project / 'evidence' / (rec.canonical_hash(file)[:12] + '_decode.json')
    report.write_text(json.dumps({'video': file, 'sha256': rec.sha256_file(project / file),
        'full_decode': 'pass', 'pts_irregular_deltas': [], 'frames_decoded': decoded_count}))
    return {'schema': rc.SEGMENT_CONTRACT, 'scope': 'segment_acceptance', 'file': file,
        'segment_id': sid, 'sha256': rec.sha256_file(project / file), 'result': 'pass',
        'plan_context_sha256': validate_plan.plan_context_sha256(plan, sid),
        'reviewer': {'id': 'fixture-reviewer', 'kind': 'human', 'method': 'synthetic declaration'},
        'evidence': evidence + [rc.evidence_item(project, report.relative_to(project).as_posix(), 'technical_report')],
        'action_checks': [{'id': aid, 'result': 'pass',
            'candidate_frames': list(frames), 'evidence': evidence}
            for aid in next(s for s in plan['segments'] if s['id'] == sid)['required_action_ids']]}


def final_review_fixture(project, scope, evidence, **extra):
    return {'schema': rc.CONTRACT, 'scope': scope, 'result': 'pass',
        'reviewer': {'id': 'fixture-reviewer', 'kind': 'human', 'method': 'synthetic declaration'},
        'evidence': [rc.evidence_item(project, file, 'technical_report' if scope == 'technical' else 'observation')
                     for file in evidence], **extra}


def plan_v2_fixture(project, ids=('A',), audio=False):
    """Separate real-media fixture; historical @1 fixtures above stay unchanged."""
    import subprocess
    import uuid
    plan = plan_fixture(project, ids)
    plan['source_duration_s'] = 5 * len(ids)
    for index, segment in enumerate(plan['segments']):
        segment['source_window_s'] = [5 * index, 5 * index + 5]
        segment['request_duration_s'] = 5
    (project / 'inputs').mkdir(exist_ok=True)
    (project / 'prompts').mkdir(exist_ok=True)
    image = project / 'inputs/reference.png'
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=red:s=144x256',
                    '-frames:v', '1', str(image)], check=True, capture_output=True)
    image_sha = rec.sha256_file(image)
    file = project / 'inputs/source.mp4'
    cmd = ['ffmpeg', '-v', 'error', '-y', '-f', 'lavfi', '-i',
           f'testsrc2=s=144x256:r=12:d={5*len(ids)}']
    if audio:
        cmd += ['-f', 'lavfi', '-i', f'sine=frequency=440:duration={5*len(ids)}']
    subprocess.run(cmd + ['-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', str(file)],
                   check=True, capture_output=True)
    media = rec.validate_media(file, 'video')
    rec.register_asset(project, file, asset_id='asset-reference', kind='video',
                       role='reference_source', origin='synthetic')
    probe = project / 'evidence/source-probe.json'
    probe.write_text(json.dumps({'schema': 'vrd-source-probe@1', 'source_sha256': rec.sha256_file(file),
                                 'media': media, 'full_decode': 'pass'}))
    config_path = project / 'project.json'
    config = json.loads(config_path.read_text()) if config_path.exists() else {
        'execution_profile': 'lampstage_expert', 'engine': 'lampstage'}
    config.update(project_id='project-' + uuid.uuid4().hex, revision_id='revision-' + uuid.uuid4().hex)
    config_path.write_text(json.dumps(config))
    evidence = [rc.evidence_item(project, 'evidence/start.txt', 'observation')]
    reviewer = {'id': 'synthetic-reviewer', 'kind': 'human', 'method': 'synthetic declaration'}
    plan.update(schema='vrd-production-plan@2', project_id=config['project_id'], revision_id=config['revision_id'],
                plan_origin={'kind': 'reference_analysis'}, revision_manifest=None,
                delivery_plan={'ordered_segment_ids': list(ids), 'omitted_segments': []},
                source={'asset_id': 'asset-reference', 'file': 'inputs/source.mp4',
                        'sha256': rec.sha256_file(file), 'probe_evidence': {
                            'file': 'evidence/source-probe.json', 'sha256': rec.sha256_file(probe)}},
                source_review={'status': 'complete', 'reviewer': reviewer, 'reviewed_at': rec.now_iso(),
                                'observed_ranges_s': [[0, 5*len(ids)]], 'visual_method': 'normal_playback',
                               'audio_result': 'heard' if audio else 'no_audio_track', 'evidence': evidence})
    for segment in plan['segments']:
        sid = segment['id']
        prompt = project / 'prompts' / (sid + '.txt')
        prompt.write_bytes(b'open')
        segment['prompt'] = {'file': f'prompts/{sid}.txt', 'sha256': rec.sha256_file(prompt)}
        segment['guide_spec'] = {'source_asset_id': 'asset-reference', 'source_sha256': plan['source']['sha256'],
                                 'source_window_s': segment['source_window_s'], 'guide_retime': 1,
                                 'fps': 12, 'audio_policy': 'source_or_silence'}
        for i, ref in enumerate(segment['references']):
            ref.update(asset_id=f'asset-{sid}-{i}', label='start', file='inputs/reference.png', sha256=image_sha,
                       review={'verdict': 'pass', 'sha256': image_sha, 'reviewer': reviewer,
                               'reviewed_at': rec.now_iso(), 'evidence': evidence})
    (project / 'edit/production-plan.json').write_text(json.dumps(plan))
    return plan


def plan_review_v2(project, plan, sid):
    import uuid
    event = {'schema': 'vrd-plan-review@1', 'event_id': 'review-' + uuid.uuid4().hex,
             'project_id': plan['project_id'], 'revision_id': plan['revision_id'], 'segment_id': sid,
             'plan_context_sha256': validate_plan.plan_context_sha256(plan, sid), 'result': 'pass',
             'reviewer': {'id': 'fixture-reviewer', 'kind': 'human', 'method': 'synthetic declaration'},
             'reviewed_at': rec.now_iso(), 'evidence': [rc.evidence_item(project, 'evidence/start.txt', 'observation')]}
    return rec.append(project, 'plan_reviews', event)


def bind_tail_v2(project, plan, parent='A', child='B'):
    """Complete @2 synthetic parent record, actual guide and extracted final frame."""
    import subprocess
    import shutil
    import cut_windows
    import source_bindings
    parent_segment = next(s for s in plan['segments'] if s['id'] == parent)
    child_segment = next(s for s in plan['segments'] if s['id'] == child)
    child_segment['start_from_segment'] = parent
    child_segment['references'] = [{'role': 'start_state', 'from_segment': parent, 'label': 'opening'}]
    (project / 'edit/production-plan.json').write_text(json.dumps(plan))
    (project / 'edit/segment-plan.json').write_text(json.dumps(cut_windows.projection(plan)))
    plan_review_v2(project, plan, parent)
    entry = cut_windows.cut_expert(project, only=[parent])[0]
    refs = [{k: r[k] for k in ('asset_id', 'role', 'label', 'file')} for r in parent_segment['references']]
    prompt = source_bindings.prompt_text(project, parent_segment)
    binding = source_bindings.prepare_binding(project, plan, parent, prompt, entry['file'], refs)
    parent_file = project / f'candidates/{parent}/accepted.mp4'
    parent_file.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(project / entry['file'], parent_file)
    sha = rec.sha256_file(parent_file)
    request_id, candidate_id = f'parent-{parent}', f'candidate-{parent}'
    body = {'request_id': request_id, 'prompt': prompt, 'motion_asset_id': 'parent-motion',
            'reference_assets': [{k: r[k] for k in ('asset_id', 'role', 'label')} for r in refs],
            'duration': parent_segment['request_duration_s'], 'max_credits': 0}
    request_sha = rec.canonical_hash(body)
    request = {'schema': 'vrd-lampstage-call@2', 'request_id': request_id, 'segment_id': parent,
               'attempt_id': 'attempt-' + parent, 'body': body, 'request_sha256': request_sha,
               'state': 'remote_observed', 'remote_status': 'completed', 'output_sha256': sha,
               'budget_unit': 'RH', 'inputs': [{'file': entry['file'], 'sha256': entry['sha256']}] + [
                   {'file': r['file'], 'sha256': rec.sha256_file(project / r['file'])} for r in refs], **binding}
    request_path = project / f'requests/lampstage/{request_id}.json'
    request_path.parent.mkdir(parents=True, exist_ok=True)
    request_path.write_text(json.dumps(request))
    rec.register_asset(project, parent_file, asset_id=candidate_id, kind='video', role='segment_candidate',
                       origin='synthetic', metadata={'segment_id': parent, 'request_sha256': request_sha})
    count = int(next(s for s in rec.probe(parent_file)['streams'] if s['codec_type'] == 'video')['nb_frames'])
    rel_parent = parent_file.relative_to(project).as_posix()
    rec.append(project, 'qa', review_fixture(project, plan, rel_parent, parent, decoded_count=count))
    rec.append(project, 'selections', {'segment_id': parent, 'candidate_asset_id': candidate_id})
    frame = project / f'evidence/{parent}/frame.png'
    frame.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(['ffmpeg', '-v', 'error', '-i', str(parent_file), '-vf', f'select=eq(n\\,{count-1})',
                    '-frames:v', '1', str(frame)], check=True, capture_output=True)
    frame_sha = rec.sha256_file(frame)
    report = frame.parent / 'report.json'
    report.write_text(json.dumps({'status': 'complete', 'sha256': sha, 'review_status': {'technical': 'passed'},
                                 'frame_count_decoded': count, 'frames': [
                                     {'file': frame.name, 'decoded_frame_index': count-1}]}))
    tail = {'role': 'start_state', 'from_segment': parent, 'label': 'opening', 'asset_id': 'image',
            'file': frame.relative_to(project).as_posix(), 'sha256': frame_sha,
            'review': {'verdict': 'pass', 'sha256': frame_sha, 'reviewed_at': rec.now_iso(),
                       'reviewer': {'id': 'fixture-reviewer', 'kind': 'human', 'method': 'synthetic declaration'},
                       'evidence': [rc.evidence_item(project, 'evidence/start.txt', 'observation')]},
            'tail_source': {'candidate_asset_id': candidate_id, 'candidate_sha256': sha,
                            'inspection_file': report.relative_to(project).as_posix(),
                            'inspection_sha256': rec.sha256_file(report), 'decoded_frame_index': count-1}}
    child_segment['references'][0] = tail
    (project / 'edit/production-plan.json').write_text(json.dumps(plan))
    return {'parent_file': parent_file, 'tail_file': frame, 'report_file': report,
            'request_path': request_path, 'candidate_id': candidate_id, 'tail': tail}


class ReviewContractTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.p = Path(self.tmp.name)
        self.plan = plan_fixture(self.p)
        (self.p / 'clip.mp4').write_bytes(b'synthetic media')
        self.review = review_fixture(self.p, self.plan, 'clip.mp4')

    def errors(self, row=None):
        return rc.segment_errors(self.p, self.plan, 'A', 'clip.mp4', row or self.review)

    def test_complete_local_review(self):
        self.assertEqual(self.errors(), [])

    def test_legacy_reviewer_tool_missing_actions_and_stale_plan_fail(self):
        for field, value in [('schema', None), ('reviewer', 'someone'),
                             ('reviewer', {'id': 'ffmpeg', 'kind': 'tool', 'method': 'decode'}),
                             ('action_checks', []), ('segment_id', 'B'),
                             ('plan_context_sha256', '0'*64), ('sha256', '0'*64)]:
            with self.subTest(field=field, value=value):
                row = copy.deepcopy(self.review)
                row[field] = value
                self.assertTrue(self.errors(row))

    def test_evidence_must_be_local_nonempty_and_current(self):
        for value in [[], ['evidence/review_A.txt'],
                      [{'file': '../outside.txt', 'kind': 'review', 'sha256': '0'*64}],
                      [{'file': 'evidence/review_A.txt', 'kind': 'review', 'sha256': '0'*64}]]:
            row = copy.deepcopy(self.review)
            row['evidence'] = value
            self.assertTrue(self.errors(row))
        (self.p / 'evidence/review_A.txt').write_text('changed')
        self.assertTrue(self.errors())
        (self.p / 'evidence/review_A.txt').write_text('')
        self.assertTrue(self.errors())

    def test_latest_invalid_alias_never_falls_back(self):
        newer = {'scope': 'segment_acceptance', 'file': './clip.mp4', 'result': 'pass'}
        selected = rc.latest_segment(self.p, [self.review, newer], 'clip.mp4')
        self.assertIs(selected, newer)
        self.assertTrue(self.errors(selected))

    def test_action_evidence_and_frames_are_independently_required(self):
        for key, value in [('evidence', []), ('candidate_frames', [True, 2]),
                           ('candidate_frames', [2, 1]), ('candidate_frames', [0, 97]),
                           ('result', 'fail'), ('id', 'wrong')]:
            row = copy.deepcopy(self.review)
            row['action_checks'][0][key] = value
            self.assertTrue(self.errors(row))

    def test_plan_semantic_revision_invalidates_review(self):
        self.plan['segments'][0]['action'] = 'different action'
        self.assertTrue(self.errors())

    def test_report_hash_and_parse_use_same_bytes(self):
        item = self.review['evidence'][-1]
        snapshot = rc.evidence_snapshot(self.p, item)
        replacement = rc.snapshot_report(snapshot)
        replacement['frames_decoded'] = 12
        (self.p / item['file']).write_text(json.dumps(replacement))
        self.assertEqual(rc.snapshot_report(snapshot)['frames_decoded'], 96)
        self.assertFalse(rc.snapshots_current([snapshot]))

    def test_decoded_report_changed_during_consumption_is_invalid(self):
        actual = rc.snapshot_report
        def change_after_parse(snapshot):
            report = actual(snapshot)
            snapshot.path.write_text('{}')
            return report
        with patch.object(rc, 'snapshot_report', side_effect=change_after_parse):
            self.assertIsNone(rc.decoded_frames(self.p, self.review))

    def test_malformed_plan_shapes_return_specific_diagnostics(self):
        for segments in (None, 'bad', ['bad'], [None], [{'id': []}], []):
            with self.subTest(segments=segments):
                plan = copy.deepcopy(self.plan)
                plan['segments'] = segments
                errors = rc.coverage_errors(self.p, plan, {'segments': []}, [])
                self.assertIn('invalid_current_plan', errors)
                self.assertGreater(len(errors), 1)


if __name__ == '__main__':
    unittest.main()
