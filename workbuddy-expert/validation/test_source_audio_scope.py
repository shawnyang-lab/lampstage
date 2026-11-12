"""项目限定输入豁免的离线行为回归；夹具不包含真人审核或远端调用。"""
import copy
import hashlib
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

SOURCE = Path(__file__).resolve().parents[1] / 'lampstage-creative-expert/scripts/vrd-customer'
sys.path.insert(0, str(SOURCE))
import review_contract as rc
import source_audio_scope as scope
import source_bindings as sb
import validate_plan as vp


class SourceAudioScopeTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.project = Path(tmp.name)
        self.plan = {'project_id': scope.PROJECT_ID, 'revision_id': scope.REVISION_ID,
                     'source_duration_s': 10.750884, 'segments': []}
        config = dict(self.plan, execution_profile='lampstage_expert')
        self.write('project.json', config)
        rows, media = [], []
        for i, (file, _, duration) in enumerate(scope.MEDIA):
            data = ('synthetic-media-' + str(i)).encode()
            path = self.project / file
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
            sha = hashlib.sha256(data).hexdigest()
            media.append((file, sha, duration))
            rows.append({'file': file, 'sha256': sha, 'visual_method': 'normal_playback',
                         'observed_ranges_s': [[0, duration]], 'audio_result': 'unknown'})
            if i == 0:
                self.plan['source'] = {'file': file, 'sha256': sha}
            else:
                self.plan['segments'].append({'id': 'seg-' + str(i),
                                             'guide_provenance': {'file': file, 'sha256': sha}})
        reviewer = {'kind': 'human', 'id': 'synthetic-human', 'method': 'synthetic fixture'}
        self.report = {'schema': 'vrd-pilot-human-input@1', 'project_id': scope.PROJECT_ID,
                       'revision_id': scope.REVISION_ID, 'reviewer': reviewer,
                       'recorded_at': '2026-11-03T22:26:51+08:00', 'media': rows}
        self.write(scope.EVIDENCE_FILE, self.report)
        binding = rc.evidence_item(self.project, scope.EVIDENCE_FILE, 'observation')
        self.plan['source_review'] = {'status': 'complete', 'visual_method': 'normal_playback',
            'observed_ranges_s': [[0, 10.750884]], 'audio_result': 'unknown',
            'audio_requirement': 'audio_not_required', 'audio_scope': binding,
            'reviewed_at': self.report['recorded_at'], 'reviewer': reviewer, 'evidence': [binding]}
        # 合成授权/媒体固定到本夹具，真实集成另用未替换的生产常量核验。
        for name, value in [('MEDIA', tuple(media)), ('EVIDENCE_SHA256', binding['sha256'])]:
            p = patch.object(scope, name, value)
            p.start()
            self.addCleanup(p.stop)
        self.audio = {'streams': [{'codec_type': 'audio'}]}

    def write(self, name, value):
        path = self.project / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(value), encoding='utf-8')

    def valid(self):
        return sb.source_review_valid(self.project, self.plan, self.audio)

    def test_scoped_unknown_is_allowed_without_changing_audio_fact(self):
        self.assertTrue(self.valid())
        self.assertEqual(self.plan['source_review']['audio_result'], 'unknown')

    def test_default_projects_still_require_heard(self):
        review = self.plan['source_review']
        del review['audio_requirement'], review['audio_scope']
        self.plan['project_id'] = 'other-project'
        self.assertFalse(self.valid())
        review['audio_result'] = 'heard'
        self.assertTrue(self.valid())
        review['audio_result'] = 'no_audio_track'
        self.assertFalse(self.valid())
        self.assertTrue(sb.source_review_valid(self.project, self.plan, {'streams': []}))

    def test_cross_project_or_revision_is_denied(self):
        for field in ('project_id', 'revision_id'):
            with self.subTest(field=field):
                old = self.plan[field]
                self.plan[field] = 'other'
                self.assertFalse(self.valid())
                self.plan[field] = old

    def test_registered_seg2_revision_is_distinctly_bound(self):
        """新的离线修订必须使用自己的证据和 guide 路径。"""
        revision = scope.SEG2_REVISION_ID
        evidence_file, evidence_sha, media = (
            scope.SEG2_EVIDENCE_FILE, scope.SEG2_EVIDENCE_SHA256, scope.SEG2_MEDIA)
        synthetic_media = []
        rows = []
        for i, (file, _, duration) in enumerate(media):
            data = ('synthetic-seg2-media-' + str(i)).encode()
            path = self.project / file
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
            sha = hashlib.sha256(data).hexdigest()
            synthetic_media.append((file, sha, duration))
            rows.append({'file': file, 'sha256': sha, 'visual_method': 'normal_playback',
                         'observed_ranges_s': [[0, duration]], 'audio_result': 'unknown'})
        with patch.dict(scope.__dict__, {
            'SEG2_EVIDENCE_FILE': evidence_file,
            'SEG2_EVIDENCE_SHA256': evidence_sha,
            'SEG2_MEDIA': tuple(synthetic_media),
        }):
            self.plan.update(revision_id=revision, source_review={
                'status': 'complete', 'visual_method': 'normal_playback',
                'observed_ranges_s': [[0, 10.750884]], 'audio_result': 'unknown',
                'audio_requirement': 'audio_not_required',
                'audio_scope': {'file': evidence_file, 'sha256': evidence_sha, 'kind': 'observation'},
                'reviewed_at': self.report['recorded_at'], 'reviewer': self.report['reviewer'],
                'evidence': [{'file': evidence_file, 'sha256': evidence_sha, 'kind': 'observation'}]},
                source={'file': synthetic_media[0][0], 'sha256': synthetic_media[0][1]},
                segments=[
                    {'id': 'seg-1', 'guide_provenance': {'file': synthetic_media[1][0], 'sha256': synthetic_media[1][1]}},
                    {'id': 'seg-2', 'guide_provenance': {'file': synthetic_media[2][0], 'sha256': synthetic_media[2][1]}},
                ])
            self.write('project.json', {'project_id': scope.PROJECT_ID, 'revision_id': revision,
                                        'execution_profile': 'lampstage_expert'})
            self.report.update(revision_id=revision, media=rows)
            self.write(evidence_file, self.report)
            # 仅在合成测试作用域内替换固定哈希；生产常量保持不可变。
            scope_binding = {'file': evidence_file, 'sha256': hashlib.sha256(
                (self.project / evidence_file).read_bytes()).hexdigest(), 'kind': 'observation'}
            self.plan['source_review']['audio_scope'] = scope_binding
            self.plan['source_review']['evidence'] = [scope_binding]
            with patch.object(scope, 'SEG2_EVIDENCE_SHA256', scope_binding['sha256']):
                self.assertTrue(self.valid())

    def test_local_identity_must_match(self):
        self.write('project.json', {'project_id': scope.PROJECT_ID, 'revision_id': 'other',
                                    'execution_profile': 'lampstage_expert'})
        self.assertFalse(self.valid())

    def test_missing_empty_or_modified_evidence_is_denied(self):
        path = self.project / scope.EVIDENCE_FILE
        for data in (b'', b'changed'):
            path.write_bytes(data)
            self.assertFalse(self.valid())
        path.unlink()
        self.assertFalse(self.valid())

    def test_rehashing_tampered_feedback_cannot_grant_permission(self):
        self.report['project_id'] = 'other'
        self.write(scope.EVIDENCE_FILE, self.report)
        b = rc.evidence_item(self.project, scope.EVIDENCE_FILE, 'observation')
        self.plan['source_review'].update(audio_scope=b, evidence=[b])
        self.assertFalse(self.valid())

    def test_evidence_must_be_in_visual_review(self):
        self.plan['source_review']['evidence'] = []
        self.assertFalse(self.valid())

    def test_outside_project_evidence_is_denied(self):
        self.plan['source_review']['audio_scope'] = dict(self.plan['source_review']['audio_scope'],
                                                       file='../outside.json')
        self.assertFalse(self.valid())

    def test_all_three_media_bytes_are_required(self):
        for file, _, _ in scope.MEDIA:
            with self.subTest(file=file):
                path = self.project / file
                old = path.read_bytes()
                path.write_bytes(old + b'tamper')
                self.assertFalse(self.valid())
                path.write_bytes(old)

    def test_plan_cannot_rebind_source_or_guide(self):
        for target in (self.plan['source'], self.plan['segments'][0]['guide_provenance'],
                       self.plan['segments'][1]['guide_provenance']):
            old = target['sha256']
            target['sha256'] = '0' * 64
            self.assertFalse(self.valid())
            target['sha256'] = old

    def test_normal_full_visual_review_is_still_required(self):
        review = self.plan['source_review']
        for field, bad in [('status', 'pending'), ('visual_method', 'frames'),
                           ('observed_ranges_s', [[0, 5]]),
                           ('observed_ranges_s', [[0, 4], [5, 10.750884]]),
                           ('observed_ranges_s', [[0, 12]])]:
            with self.subTest(field=field, bad=bad):
                old = review[field]
                review[field] = bad
                self.assertFalse(self.valid())
                review[field] = old

    def test_scope_cannot_claim_audio_pass(self):
        for bad in ('heard', 'no_audio_track', 'pass'):
            self.plan['source_review']['audio_result'] = bad
            self.assertFalse(self.valid())

    def test_agent_cannot_impersonate_the_human(self):
        self.plan['source_review']['reviewer'] = dict(self.report['reviewer'], kind='agent')
        self.assertFalse(self.valid())

    def test_input_scope_does_not_authorize_output_or_user_acceptance(self):
        self.assertFalse(rc.reviewer_valid({'reviewer': {'kind': 'agent', 'id': 'x',
                                                       'method': 'scope'}}, 'user_acceptance'))
        errors = rc.segment_errors(self.project, self.plan, 'seg-1', 'missing.mp4',
                                   self.plan['source_review'])
        self.assertTrue(errors)

    def test_plan_review_remains_bound_to_final_context(self):
        row = {'schema': 'vrd-plan-review@1', 'event_id': 'fixture-review',
            'project_id': scope.PROJECT_ID, 'revision_id': scope.REVISION_ID,
            'segment_id': 'seg-1', 'result': 'pass', 'reviewed_at': self.report['recorded_at'],
            'reviewer': self.report['reviewer'], 'evidence': self.plan['source_review']['evidence'],
            'plan_context_sha256': vp.plan_context_sha256(self.plan, 'seg-1')}
        path = self.project / 'records/plan_reviews.jsonl'
        path.parent.mkdir(exist_ok=True)
        path.write_text(json.dumps(row) + '\n')
        self.assertEqual(sb.latest_plan_review(self.project, self.plan, 'seg-1'), row)
        self.plan['segments'][0]['action'] = 'changed'
        with self.assertRaisesRegex(ValueError, 'plan_review_missing_or_stale'):
            sb.latest_plan_review(self.project, self.plan, 'seg-1')

    def test_binding_session_detects_late_media_change(self):
        with sb.binding_read_session() as reads:
            self.assertTrue(self.valid())
        (self.project / scope.MEDIA[2][0]).write_bytes(b'late mutation')
        self.assertFalse(sb.bindings_current(reads))


if __name__ == '__main__':
    unittest.main()
