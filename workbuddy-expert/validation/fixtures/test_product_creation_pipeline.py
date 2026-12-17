"""Offline, synthetic original-production witnesses with real decoded media."""
import copy
import hashlib
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parent))
import assemble
import delivery_status
import init_expert_project
import lampstage_calls as api
import original_call_contract as contract
import qa_media
import review_contract as rc
import test_budget
import validate_plan
import vrd_records as rec
import test_product_creation_plan as creation_fixture

ACTOR, STAMP = creation_fixture.ACTOR, creation_fixture.STAMP


def _write(root, name, data):
    path = root / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    return {'file': name, 'sha256': hashlib.sha256(data).hexdigest()}


def _json(root, name, value):
    return _write(root, name, json.dumps(value, ensure_ascii=False, allow_nan=False).encode())


def _ffmpeg(*args):
    subprocess.run(['ffmpeg', '-v', 'error', '-nostdin', '-y', *map(str, args)],
                   check=True, capture_output=True)


def make_original_fixture(root, *, audio='none', voiceover=False):
    """Publish a reviewed two-shot, source-free project and current plan reviews."""
    root = Path(root)
    root.mkdir(parents=True, exist_ok=True)
    authored = root / 'authored'
    authored.mkdir()
    fixture = creation_fixture.CreationDraftTests('test_two_concepts_second_selected_multishot_draft')
    fixture.setUp()
    try:
        fixture.root = authored
        for name, data in [('fact', b'Synthetic model fact verification'),
                           ('author', b'Synthetic FakeAuthor declaration'),
                           ('select', b'Synthetic selection declaration'),
                           ('review', b'Synthetic external review declaration')]:
            _write(authored, f'evidence/{name}.txt', data)
        for fact in fixture.brief['facts']:
            if fact['status'] == 'verified':
                fact['evidence'] = [fixture.ev('evidence/fact.txt', 'product_document')]
        fixture.concepts['selection']['evidence'] = [fixture.ev('evidence/select.txt', 'selection_record')]
        for item in (fixture.concepts, fixture.script):
            item['authorship']['evidence'] = [fixture.ev('evidence/author.txt', 'authoring_record')]
        fixture.script['total_duration_s'] = 10
        fixture.script['shots'] = [fixture.shot('s1', [0, 5], ['a1'], ['p1']),
                                   fixture.shot('s2', [5, 10], ['a2'], [])]
        for shot in fixture.script['shots']:
            shot['target_duration_s'] = 5
        if audio == 'candidate':
            fixture.script['audio'] = {'mode': 'required', 'source': 'candidate', 'asset': None,
                                       'source_window_s': None, 'timeline_window_s': [0, 10]}
        elif audio == 'local_asset':
            sound = authored / 'inputs' / 'local_audio' / 'tone.m4a'
            sound.parent.mkdir(parents=True, exist_ok=True)
            _ffmpeg('-f', 'lavfi', '-i', 'sine=frequency=440:duration=10', '-c:a', 'aac', sound)
            fixture.script['audio'] = {'mode': 'required', 'source': 'local_asset',
                'asset': {'file': 'inputs/local_audio/tone.m4a', 'sha256': rec.sha256_file(sound)},
                'source_window_s': [0, 10], 'timeline_window_s': [0, 10]}
        elif audio != 'none':
            raise ValueError('unknown audio fixture')
        if voiceover:
            if audio == 'none':
                raise ValueError('voiceover fixture requires audio')
            fixture.script['voiceover'] = {'mode': 'present', 'reason': None, 'items': [
                {'id': 'v1', 'text': 'Two buttons', 'fact_ids': ['f1'],
                 'shot_id': 's1', 'window_s': [0, 5]}]}
            fixture.script['shots'][0]['voiceover_ids'] = ['v1']
        def save(name, data):
            return _json(authored, 'edit/creation/' + name, data)
        brief = save('product-brief.json', fixture.brief)
        fixture.concepts['product_brief'] = brief
        fixture.concepts['authorship']['inputs'] = {'product_brief': brief['sha256']}
        concepts = save('concepts.json', fixture.concepts)
        fixture.script['product_brief'] = brief
        fixture.script['concepts'] = concepts
        fixture.script['authorship']['inputs'] = {'product_brief': brief['sha256'],
                                                   'concepts': concepts['sha256']}
        script = save('script.json', fixture.script)
        checks = {'product_brief': ['facts', 'evidence', 'model_scope'],
                  'concepts': ['creative_hypotheses', 'fact_usage', 'selection'],
                  'script': ['factual_claims', 'action_coverage', 'voiceover', 'subtitles', 'cta', 'audio']}
        review_evidence = fixture.ev('evidence/review.txt', 'observation')
        reviews = [{'schema': 'vrd-creation-review@1', 'asset_kind': kind,
            'asset_sha256': binding['sha256'], 'result': 'pass', 'reviewer': copy.deepcopy(ACTOR),
            'reviewed_at': STAMP, 'evidence': [review_evidence], 'checks': checks[kind]}
            for kind, binding in [('product_brief', brief), ('concepts', concepts), ('script', script)]]
        review_binding = save('reviews.json', reviews)
        refs = []
        for i, color in enumerate(('red', 'green', 'blue'), 1):
            image = authored / 'references' / f'original-{i}.png'
            image.parent.mkdir(parents=True, exist_ok=True)
            _ffmpeg('-f', 'lavfi', '-i', f'color=c={color}:s=144x256', '-frames:v', '1', '-update', '1', image)
            sha = rec.sha256_file(image)
            refs.append({'asset_id': f'image-{i}', 'role': ('product', 'character', 'scene')[i-1],
                'label': f'Synthetic {color} reference', 'file': f'references/original-{i}.png',
                'sha256': sha, 'review': {'verdict': 'pass', 'authorized_for_generation': True,
                    'sha256': sha, 'reviewed_at': STAMP, 'reviewer': copy.deepcopy(ACTOR),
                    'evidence': [review_evidence]}})
        project = root / 'project'
        init_expert_project.initialize_original(project, authored,
            {kind: {**binding, 'version': 1} for kind, binding in
                [('product_brief', brief), ('concepts', concepts), ('script', script)]},
            review_binding, {'s1': copy.deepcopy(refs), 's2': copy.deepcopy(refs)},
            {'s1': 5, 's2': 5})
        plan = rec.read_json_object(project / 'edit/production-plan.json')
        evidence = rc.evidence_item(project, 'evidence/review.txt', 'observation')
        for sid in ('s1', 's2'):
            rec.append(project, 'plan_reviews', {'schema': 'vrd-plan-review@1',
                'event_id': f'fixture-plan-{sid}', 'project_id': plan['project_id'],
                'revision_id': plan['revision_id'], 'segment_id': sid,
                'plan_context_sha256': validate_plan.plan_context_sha256(plan, sid),
                'result': 'pass', 'reviewer': copy.deepcopy(ACTOR), 'reviewed_at': STAMP,
                'evidence': [evidence]})
        return project, plan
    finally:
        fixture.doCleanups()


def accept_fixture_segments(project, plan, *, candidates=None, allow_invalid_timing=False):
    """Create real five-second candidates, decode them, and declare synthetic reviews."""
    project = Path(project)
    accepted = {}
    for index, segment in enumerate(plan['segments']):
        sid = segment['id']
        rel = candidates[sid]['file'] if candidates is not None else f'candidates/{sid}/synthetic-{sid}.mp4'
        video = project / rel
        if candidates is None:
            video.parent.mkdir(parents=True, exist_ok=True)
            cmd = ['-f', 'lavfi', '-i', f'testsrc2=s=144x256:r=12:d=5']
            if plan['audio_policy']['mode'] == 'required' and plan['audio_policy']['source'] == 'candidate':
                cmd += ['-f', 'lavfi', '-i', f'sine=frequency={440+index*110}:duration=5']
            _ffmpeg(*cmd, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', video)
            rec.register_asset(project, video, asset_id=f'fixture-{sid}', kind='video',
                               role='segment_candidate', origin='synthetic',
                               metadata={**rec.validate_media(video, 'video'), 'segment_id': sid})
        subprocess.run([sys.executable, str(Path(qa_media.__file__)), '--project', str(project),
                        '--video', rel], check=True, capture_output=True)
        report_rel = f'evidence/qa_{video.parent.relative_to(project).as_posix().replace("/", "_")}_{video.stem}/report.json'
        report = rec.read_json_object(project / report_rel)
        assert report['full_decode'] == 'pass' and report['frames_decoded'] > 1, report
        count = report['frames_decoded']
        note_rel = f'evidence/accept-{sid}.txt'
        (project / note_rel).write_text('Synthetic offline reviewer declaration; no model-quality claim.',
                                        encoding='utf-8')
        note = rc.evidence_item(project, note_rel, 'action_review')
        audio_note = rc.evidence_item(project, note_rel, 'audio_review')
        frame_rel = f'evidence/accept-{sid}-f1.png'
        _ffmpeg('-i', video, '-vf', 'select=eq(n\\,1)', '-frames:v', '1',
                '-update', '1', project / frame_rel)
        frame = rc.evidence_item(project, frame_rel, 'frames') | {
            'candidate_sha256': rec.sha256_file(video), 'decoded_frame_index': 1}
        span = [1, count - 1]
        review = {'schema': rc.SEGMENT_CONTRACT, 'scope': 'segment_acceptance',
            'file': rel, 'segment_id': sid, 'sha256': rec.sha256_file(video), 'result': 'pass',
            'plan_context_sha256': validate_plan.plan_context_sha256(plan, sid),
            'reviewer': copy.deepcopy(ACTOR),
            'evidence': [note, rc.evidence_item(project, report_rel, 'technical_report')],
            'action_checks': [{'id': aid, 'result': 'pass', 'candidate_frames': span,
                               'evidence': [note, frame]} for aid in segment['required_action_ids']],
            'content_checks': [{'id': ident, 'result': 'pass', 'candidate_frames': span,
                'review_method': 'listen_normal_playback' if ident == 'audio' or ident.startswith('voiceover:')
                    else 'normal_playback',
                'evidence': [audio_note] if ident == 'audio' or ident.startswith('voiceover:') else [note, frame]}
                for ident in rc.original_content_ids(plan, segment)]}
        rec.append(project, 'qa', review)
        if not allow_invalid_timing:
            assert rc.segment_errors(project, plan, sid, rel, review) == []
        asset_id = (candidates[sid]['asset_id'] if candidates is not None else f'fixture-{sid}')
        rec.append(project, 'selections', {'segment_id': sid, 'candidate_asset_id': asset_id})
        accepted[sid] = {'file': rel, 'frame_count': count, 'review': review}
    return accepted


class OriginalFakeTransport:
    """B04 shape; fake acceptance and media bytes, with one accepted timeout."""
    def __init__(self, project, *, timeout_once=False):
        self.project = Path(project)
        self.calls = []
        self.accepted = {}
        self.timeout_once = timeout_once
        self.bad_picture = False
        self.media = {}
        for i, sid in enumerate(('s1', 's2')):
            path = self.project.parent / f'fake-output-{sid}.mp4'
            _ffmpeg('-f', 'lavfi', '-i', f'testsrc2=s=144x256:r=12:d=5',
                    '-vf', f'hue=h={i*45}', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', path)
            self.media[f'req-{sid}'] = path

    def _refs(self, body):
        plan = rec.read_json_object(self.project / 'edit/production-plan.json')
        refs = plan['segments'][0]['references']
        by_id = {ref['asset_id']: ref for ref in refs}
        frozen, remote = [], []
        for i, req in enumerate(body['reference_assets'], 1):
            local = by_id[req['asset_id']]
            path = self.project / local['file']
            frozen.append({**req, 'sha256': rec.sha256_file(path), 'mime': 'image/png',
                           'size_bytes': path.stat().st_size})
            remote.append({'picture': i + (1 if self.bad_picture else 0), **req,
                           'sha256': rec.sha256_file(path)})
        return frozen, remote

    def _view(self, request_id, status):
        body = self.accepted[request_id]
        frozen, refs = self._refs(body)
        return {'id': f'vc-{request_id}', 'request_id': request_id, 'status': status,
                'output_sha256': rec.sha256_file(self.media[request_id]),
                'input_contract': 'video-call-input@2', 'mode': 'original_images',
                'motion_asset': None, 'reference_assets': refs,
                'review_binding': body['review_binding'],
                'frozen_input_digest': contract.original_frozen_input_digest(body, frozen),
                'billing': {'supplier_cost': None},
                'quote': {'credits': 0, 'unit': 'platform_credits', 'billing_mode': 'internal_test'}}

    def request(self, method, path, body=None):
        self.calls.append((method, path, copy.deepcopy(body)))
        if method == 'POST' and path == '/video-calls/preview':
            frozen, refs = self._refs(body)
            return {'available': True, 'quote': {'credits': 0, 'unit': 'platform_credits'},
                    'billing_mode': 'internal_test', 'supplier_cost': None,
                    'input_contract': 'video-call-input@2', 'mode': 'original_images',
                    'motion_asset': None, 'reference_assets': refs,
                    'frozen_input_digest': contract.original_frozen_input_digest(body, frozen)}
        if method == 'POST' and path == '/video-calls':
            assert body['request_id'] not in self.accepted
            self.accepted[body['request_id']] = copy.deepcopy(body)
            if self.timeout_once:
                self.timeout_once = False
                raise api.ApiError('network_error')
            return self._view(body['request_id'], 'queued')
        if method == 'GET' and path.startswith('/video-calls?request_id='):
            request_id = path.split('=', 1)[1]
            return self._view(request_id, 'completed')
        if method == 'GET' and path.startswith('/video-calls/vc-'):
            request_id = path.split('/vc-', 1)[1]
            return self._view(request_id, 'completed')
        raise AssertionError((method, path))

    def download(self, video_call_id, destination):
        request_id = video_call_id.removeprefix('vc-')
        self.calls.append(('DOWNLOAD', video_call_id, None))
        Path(destination).write_bytes(self.media[request_id].read_bytes())


class OriginalPipelineTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.project, self.plan = make_original_fixture(self.root)
        self.budget = self.root / 'budget'
        test_budget.initialize(self.budget, 'fixture-authorization', 1000, 10,
                               unit='RH', evidence='synthetic authorized budget')
        self.transport = OriginalFakeTransport(self.project, timeout_once=True)
        self.calls = api.Calls(self.transport, self.budget, original_generation_enabled=True)

    def _args(self, sid):
        seg = next(s for s in self.plan['segments'] if s['id'] == sid)
        return {'project': self.project, 'request_id': f'req-{sid}', 'segment_id': sid,
                'prompt': (self.project / seg['prompt']['file']).read_text(encoding='utf-8'),
                'reference_assets': [{k: ref[k] for k in ('asset_id', 'role', 'label', 'file')}
                                     for ref in seg['references']]}

    def _download_all(self):
        candidates = {}
        for sid in ('s1', 's2'):
            prepared = self.calls.prepare_original(**self._args(sid))
            self.assertEqual(prepared['state'], 'prepared')
            submitted = self.calls.submit(self.project, f'req-{sid}', rh_reserve=100,
                                          reserve_evidence='synthetic conservative reservation')
            self.assertIn(submitted['state'], ('submission_unknown', 'remote_observed'))
            self.calls.original_generation_enabled = False
            attempt_count = len(test_budget.status(self.budget)['attempts'])
            create_count = sum(path == '/video-calls' for _, path, _ in self.transport.calls)
            again = self.calls.submit(self.project, f'req-{sid}', rh_reserve=100,
                                      reserve_evidence='same synthetic reservation')
            self.assertEqual(again['state'], submitted['state'])
            self.assertEqual(len(test_budget.status(self.budget)['attempts']), attempt_count)
            self.assertEqual(sum(path == '/video-calls' for _, path, _ in self.transport.calls), create_count)
            recovered = self.calls.recover(self.project, f'req-{sid}')
            self.assertEqual(recovered['remote_status'], 'completed')
            downloaded = self.calls.download(self.project, f'req-{sid}')
            self.assertEqual(downloaded['sha256'], rec.sha256_file(Path(downloaded['file_path'])))
            candidates[sid] = {'file': Path(downloaded['file_path']).relative_to(self.project).as_posix(),
                               'asset_id': downloaded['asset_id']}
            self.calls.original_generation_enabled = True
        return candidates

    def test_fake_remote_to_real_media_qualified_delivery(self):
        self.assertEqual(self.plan['plan_origin'], {'kind': 'original_script'})
        self.assertNotIn('source', self.plan)
        self.assertNotIn('source_duration_s', self.plan)
        self.assertNotIn('source_review', self.plan)
        candidates = self._download_all()
        accepted = accept_fixture_segments(self.project, self.plan, candidates=candidates)
        edl = {'edl_id': 'original-v1',
               'output': {'path': 'final/original-v1.mp4', 'width': 144, 'height': 256, 'fps': 12},
               'audio': {'mode': 'none'},
               'segments': [{'id': sid, 'file': accepted[sid]['file'], 'in_frame': 0,
                             'out_frame': accepted[sid]['frame_count'], 'speed': 1.0,
                             'action_items': next(s for s in self.plan['segments'] if s['id'] == sid)['required_action_ids']}
                            for sid in ('s1', 's2')]}
        _json(self.project, 'edit/edl.json', edl)
        run = subprocess.run([sys.executable, str(Path(assemble.__file__)), '--project', str(self.project)],
                             capture_output=True, text=True)
        self.assertEqual(run.returncode, 0, run.stderr)
        manifest = rec.read_json_object(self.project / 'final/original-v1.mp4.manifest.json')
        self.assertEqual(manifest['label'], 'candidate')
        self.assertEqual(manifest['coverage_errors'], [])
        self.assertEqual(manifest['frames'], 120)
        subprocess.run([sys.executable, str(Path(qa_media.__file__)), '--project', str(self.project),
                        '--video', 'final/original-v1.mp4'], check=True, capture_output=True)
        report = rec.read_json_object(self.project / 'evidence/qa_final_original-v1/report.json')
        self.assertEqual(report['full_decode'], 'pass')
        self.assertEqual(report['frames_decoded'], 120)
        self.assertEqual(len(report['joins']), 1)
        final = self.project / 'final/original-v1.mp4'
        final_sha = rec.sha256_file(final)
        note = 'evidence/final-review.txt'
        (self.project / note).write_text('Synthetic normal playback review, no model-quality claim.',
                                         encoding='utf-8')
        evidence = [rc.evidence_item(self.project, note, 'observation')]
        for scope in ('visual', 'action', 'playback'):
            rec.append(self.project, 'qa', {'schema': rc.CONTRACT, 'scope': scope,
                'file': 'final/original-v1.mp4', 'asset_sha256': final_sha, 'result': 'pass',
                'reviewer': copy.deepcopy(ACTOR), 'evidence': evidence})
        rec.append(self.project, 'qa', {'schema': rc.CONTRACT, 'scope': 'audio',
            'file': 'final/original-v1.mp4', 'asset_sha256': final_sha,
            'result': 'not_applicable', 'reason': 'Reviewed script explicitly declares no audio',
            'reviewer': copy.deepcopy(ACTOR), 'evidence': evidence})
        status = delivery_status.assess(self.project, 'final/original-v1.mp4')
        self.assertEqual(status['label'], 'qualified_delivery', status)
        self.assertFalse(status['accepted_by_user'])
        self.assertEqual(status['creative_status'], 'creative_reviewed')
        self.assertEqual(status['performance_status'], 'performance_unverified')
        self.assertEqual(sum(path == '/video-calls' for _, path, _ in self.transport.calls), 2)
        self.assertEqual(sum(method == 'DOWNLOAD' for method, _, _ in self.transport.calls), 2)

    def test_disabled_capability_has_zero_remote_calls(self):
        disabled = api.Calls(self.transport, self.budget, original_generation_enabled=False)
        with self.assertRaisesRegex(api.ApiError, 'original_generation_unavailable'):
            disabled.prepare_original(**self._args('s1'))
        self.assertEqual(self.transport.calls, [])
        self.assertEqual(test_budget.status(self.budget)['reserved']['credits'], 0)

    def test_remote_picture_identity_mismatch_before_intent(self):
        self.transport.bad_picture = True
        with self.assertRaisesRegex(api.ApiError, 'remote_input_mismatch'):
            self.calls.prepare_original(**self._args('s1'))
        self.assertFalse(api.state_path(self.project, 'req-s1').exists())
        self.assertEqual(sum(path == '/video-calls' for _, path, _ in self.transport.calls), 0)
        self.assertEqual(test_budget.status(self.budget)['reserved']['credits'], 0)

    def test_image_changed_after_preview_blocks_create_and_budget(self):
        self.calls.prepare_original(**self._args('s1'))
        image = self.project / self.plan['segments'][0]['references'][0]['file']
        image.write_bytes(b'changed after review and preview')
        with self.assertRaises(api.ApiError):
            self.calls.submit(self.project, 'req-s1', rh_reserve=100,
                              reserve_evidence='synthetic reservation')
        self.assertEqual(sum(path == '/video-calls' for _, path, _ in self.transport.calls), 0)
        self.assertEqual(test_budget.status(self.budget)['reserved']['credits'], 0)

    def test_image_mutated_during_preview_leaves_no_intent(self):
        original_request = self.transport.request
        image = self.project / self.plan['segments'][0]['references'][0]['file']
        def mutate_after_preview(method, path, body=None):
            response = original_request(method, path, body)
            if path == '/video-calls/preview':
                image.write_bytes(b'changed during preview')
            return response
        self.transport.request = mutate_after_preview
        with self.assertRaises(api.ApiError):
            self.calls.prepare_original(**self._args('s1'))
        self.assertFalse(api.state_path(self.project, 'req-s1').exists())
        self.assertEqual(sum(path == '/video-calls' for _, path, _ in self.transport.calls), 0)
        self.assertEqual(test_budget.status(self.budget)['reserved']['credits'], 0)

    def test_server_unavailable_has_one_preview_and_no_create(self):
        original_request = self.transport.request
        def unavailable(method, path, body=None):
            response = original_request(method, path, body)
            if path == '/video-calls/preview':
                response['available'] = False
            return response
        self.transport.request = unavailable
        with self.assertRaisesRegex(api.ApiError, 'original_generation_unavailable'):
            self.calls.prepare_original(**self._args('s1'))
        self.assertEqual(sum(path == '/video-calls/preview' for _, path, _ in self.transport.calls), 1)
        self.assertEqual(sum(path == '/video-calls' for _, path, _ in self.transport.calls), 0)
        self.assertFalse(api.state_path(self.project, 'req-s1').exists())
        self.assertEqual(test_budget.status(self.budget)['reserved']['credits'], 0)

    def test_ordered_distinct_references_and_current_script_required(self):
        args = self._args('s1')
        args['reference_assets'] = list(reversed(args['reference_assets']))
        with self.assertRaises(api.ApiError):
            self.calls.prepare_original(**args)
        args = self._args('s1')
        args['reference_assets'][1] = copy.deepcopy(args['reference_assets'][0])
        with self.assertRaises(api.ApiError):
            self.calls.prepare_original(**args)
        self.assertEqual(self.transport.calls, [])
        script = self.project / self.plan['creation_assets']['script']['file']
        value = rec.read_json_object(script)
        value['shots'][0]['action'] = 'Changed action after script review'
        _json(self.project, self.plan['creation_assets']['script']['file'], value)
        with self.assertRaises(api.ApiError):
            self.calls.prepare_original(**self._args('s1'))
        self.assertEqual(self.transport.calls, [])

    def test_missing_product_action_and_fact_checks_revoke_candidate(self):
        accepted = accept_fixture_segments(self.project, self.plan)
        baseline = accepted['s1']['review']
        rel = accepted['s1']['file']
        for ident in ('product_structure', 'fact:f1', 'selling_point:p1'):
            row = copy.deepcopy(baseline)
            row['content_checks'] = [c for c in row['content_checks'] if c['id'] != ident]
            self.assertIn('original_content_review_incomplete',
                          rc.segment_errors(self.project, self.plan, 's1', rel, row))
        row = copy.deepcopy(baseline)
        row['action_checks'] = []
        self.assertIn('segment_review_actions',
                      rc.segment_errors(self.project, self.plan, 's1', rel, row))
        row = copy.deepcopy(baseline)
        row['action_checks'][0]['evidence'] = [e for e in row['action_checks'][0]['evidence']
                                               if e['kind'] != 'frames']
        self.assertIn('original_action_frame_evidence',
                      rc.segment_errors(self.project, self.plan, 's1', rel, row))
        row = copy.deepcopy(baseline)
        row['content_checks'][0]['evidence'] = [e for e in row['content_checks'][0]['evidence']
                                                if e['kind'] != 'frames']
        self.assertIn('original_content_review_incomplete',
                      rc.segment_errors(self.project, self.plan, 's1', rel, row))

    def test_candidate_audio_requires_real_track_and_listening_review(self):
        project, plan = make_original_fixture(self.root / 'candidate-audio', audio='candidate')
        accepted = accept_fixture_segments(project, plan)
        self.assertTrue(all(rec.has_audio(rec.probe(project / x['file'])) for x in accepted.values()))
        row = copy.deepcopy(accepted['s1']['review'])
        row['content_checks'] = [c for c in row['content_checks'] if c['id'] != 'audio']
        self.assertIn('original_content_review_incomplete',
                      rc.segment_errors(project, plan, 's1', accepted['s1']['file'], row))
        row = copy.deepcopy(accepted['s1']['review'])
        audio_check = next(c for c in row['content_checks'] if c['id'] == 'audio')
        audio_check['evidence'] = [rc.evidence_item(project, 'evidence/accept-s1.txt', 'observation')]
        self.assertIn('original_content_review_incomplete',
                      rc.segment_errors(project, plan, 's1', accepted['s1']['file'], row))
        # A silent but decoded candidate cannot satisfy a required candidate track.
        silent = project / 'candidates/s1/silent.mp4'
        _ffmpeg('-f', 'lavfi', '-i', 'testsrc2=s=144x256:r=12:d=5', '-c:v', 'libx264', silent)
        row = copy.deepcopy(accepted['s1']['review'])
        row['file'] = silent.relative_to(project).as_posix()
        row['sha256'] = rec.sha256_file(silent)
        for check in row['content_checks']:
            for evidence in check['evidence']:
                if evidence['kind'] == 'frames':
                    evidence['candidate_sha256'] = row['sha256']
        self.assertIn('original_candidate_audio_missing',
                      rc.original_content_errors(project, plan, plan['segments'][0], row,
                                                 accepted['s1']['frame_count'], silent))

    def test_required_local_audio_source_is_preserved_in_full_assembly(self):
        project, plan = make_original_fixture(self.root / 'local-audio', audio='local_asset')
        accepted = accept_fixture_segments(project, plan)
        policy = plan['audio_policy']
        edl = {'edl_id': 'local-audio',
               'output': {'path': 'final/local-audio.mp4', 'width': 144, 'height': 256, 'fps': 12},
               'audio': {'mode': 'source_copy', 'source': policy['asset']['file'],
                         'source_window_s': policy['source_window_s']},
               'segments': [{'id': sid, 'file': accepted[sid]['file'], 'in_frame': 0,
                             'out_frame': accepted[sid]['frame_count'], 'speed': 1.0,
                             'action_items': next(s for s in plan['segments'] if s['id'] == sid)['required_action_ids']}
                            for sid in ('s1', 's2')]}
        _json(project, 'edit/edl.json', edl)
        run = subprocess.run([sys.executable, str(Path(assemble.__file__)), '--project', str(project)],
                             capture_output=True, text=True)
        self.assertEqual(run.returncode, 0, run.stderr)
        output = project / 'final/local-audio.mp4'
        self.assertTrue(rec.has_audio(rec.probe(output)))
        manifest = rec.read_json_object(Path(str(output) + '.manifest.json'))
        self.assertEqual(manifest['label'], 'candidate')
        self.assertEqual(manifest['audio']['source_sha256'], policy['asset']['sha256'])

    def test_unreviewed_voiceover_blocks_qualification(self):
        project, plan = make_original_fixture(self.root / 'voiceover', audio='candidate', voiceover=True)
        accepted = accept_fixture_segments(project, plan)
        row = copy.deepcopy(accepted['s1']['review'])
        row['content_checks'] = [c for c in row['content_checks'] if c['id'] != 'voiceover:v1']
        rec.append(project, 'qa', row)
        edl = {'edl_id': 'voiceover',
               'output': {'path': 'final/voiceover.mp4', 'width': 144, 'height': 256, 'fps': 12},
               'audio': {'mode': 'candidate_concat'},
               'segments': [{'id': sid, 'file': accepted[sid]['file'], 'in_frame': 0,
                             'out_frame': accepted[sid]['frame_count'], 'speed': 1.0,
                             'action_items': next(s for s in plan['segments'] if s['id'] == sid)['required_action_ids']}
                            for sid in ('s1', 's2')]}
        self.assertIn('original_content_review_incomplete',
                      rc.coverage_errors(project, plan, edl, rec.read(project, 'qa')))

    def test_reviewed_candidate_audio_survives_concat_assembly(self):
        project, plan = make_original_fixture(self.root / 'candidate-concat', audio='candidate')
        accepted = accept_fixture_segments(project, plan)
        edl = {'edl_id': 'candidate-concat',
               'output': {'path': 'final/candidate-concat.mp4', 'width': 144, 'height': 256, 'fps': 12},
               'audio': {'mode': 'candidate_concat'},
               'segments': [{'id': sid, 'file': accepted[sid]['file'], 'in_frame': 0,
                             'out_frame': accepted[sid]['frame_count'], 'speed': 1.0,
                             'action_items': next(s for s in plan['segments'] if s['id'] == sid)['required_action_ids']}
                            for sid in ('s1', 's2')]}
        _json(project, 'edit/edl.json', edl)
        run = subprocess.run([sys.executable, str(Path(assemble.__file__)), '--project', str(project)],
                             capture_output=True, text=True)
        self.assertEqual(run.returncode, 0, run.stderr)
        output = project / 'final/candidate-concat.mp4'
        self.assertTrue(rec.has_audio(rec.probe(output)))
        manifest = rec.read_json_object(Path(str(output) + '.manifest.json'))
        self.assertEqual(manifest['label'], 'candidate')

    def test_delayed_candidate_audio_blocks_acceptance_and_assembly(self):
        project, plan = make_original_fixture(self.root / 'delayed-audio', audio='candidate')
        candidates = {}
        for sid in ('s1', 's2'):
            video = project / f'candidates/{sid}/delayed.mp4'
            video.parent.mkdir(parents=True, exist_ok=True)
            _ffmpeg('-f', 'lavfi', '-i', 'testsrc2=s=144x256:r=12:d=5',
                    '-itsoffset', '1', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=5',
                    '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'libx264', '-c:a', 'aac', video)
            rec.register_asset(project, video, asset_id=f'delayed-{sid}', kind='video',
                               role='segment_candidate', origin='synthetic',
                               metadata={**rec.validate_media(video, 'video'), 'segment_id': sid})
            candidates[sid] = {'file': video.relative_to(project).as_posix(),
                               'asset_id': f'delayed-{sid}'}
        accepted = accept_fixture_segments(project, plan, candidates=candidates,
                                           allow_invalid_timing=True)
        self.assertIn('original_candidate_audio_timing_unavailable', rc.segment_errors(
            project, plan, 's1', accepted['s1']['file'], accepted['s1']['review']))
        edl = {'edl_id': 'delayed',
               'output': {'path': 'final/delayed.mp4', 'width': 144, 'height': 256, 'fps': 12},
               'audio': {'mode': 'candidate_concat'},
               'segments': [{'id': sid, 'file': accepted[sid]['file'], 'in_frame': 0,
                             'out_frame': accepted[sid]['frame_count'], 'speed': 1.0,
                             'action_items': next(s for s in plan['segments'] if s['id'] == sid)['required_action_ids']}
                            for sid in ('s1', 's2')]}
        _json(project, 'edit/edl.json', edl)
        self.assertIn('original_candidate_audio_timing_unavailable',
                      rc.coverage_errors(project, plan, edl, rec.read(project, 'qa')))
        run = subprocess.run([sys.executable, str(Path(assemble.__file__)), '--project', str(project)],
                             capture_output=True, text=True)
        self.assertNotEqual(run.returncode, 0)
        self.assertFalse((project / 'final/delayed.mp4').exists())


if __name__ == '__main__':
    unittest.main()
