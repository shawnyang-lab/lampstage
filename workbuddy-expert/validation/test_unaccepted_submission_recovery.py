"""Offline guards for an explicitly proven, unaccepted customer submission."""
import copy
import json
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

SOURCE = Path(__file__).resolve().parents[1] / 'lampstage-creative-expert/scripts/vrd-customer'
sys.path.insert(0, str(SOURCE))

import test_budget
import revision_creation
import vrd_records as rec
from lampstage_call_core import ApiError, state_path, write_json
from lampstage_customer_calls import CustomerCalls


class FakeTransport:
    def __init__(self):
        self.calls = []
        self.post_error = 'network_error'

    def request(self, method, path, body=None):
        self.calls.append((method, path, body))
        if (method, path) == ('GET', '/account/usage'):
            return {'billing': {'unit': 'platform_credits', 'credit_balance': 10}}
        if (method, path) == ('POST', '/video-calls'):
            raise ApiError(self.post_error, 503)
        raise AssertionError((method, path))

    def posts(self):
        return [call for call in self.calls if call[:2] == ('POST', '/video-calls')]


class OriginalRevisionDraftTests(unittest.TestCase):
    def test_only_missing_adaptation_may_wait_until_a_child_exists(self):
        missing = {'code': 'revision_adaptation_required', 'location': 'revision_manifest'}
        pending = [{'id': 'fit'}]
        with patch('original_bindings.plan_errors', return_value=[missing]) as validate, patch.object(
                revision_creation, '_rows', return_value=[]) as rows:
            revision_creation._validate_original_draft(Path('draft'), {}, pending)
            validate.assert_called_once_with(Path('draft'), {})
            for checks, history, issues, code in [
                ([], [], [missing], missing['code']),
                (pending, [{'result': 'fail'}], [missing], missing['code']),
                (pending, [], [dict(missing, location='segment')], missing['code']),
                (pending, [], [missing, dict(missing, code='parent_recovery_required')], 'parent_recovery_required'),
                (pending, [], [dict(missing, code='parent_snapshot_mismatch')], 'parent_snapshot_mismatch'),
            ]:
                with self.subTest(checks=checks, history=history, issues=issues):
                    rows.return_value, validate.return_value = history, issues
                    with self.assertRaises(revision_creation.RevisionError) as error:
                        revision_creation._validate_original_draft(Path('draft'), {}, checks)
                    self.assertEqual(error.exception.code, code)


class UnacceptedRecoveryTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        root = Path(temporary.name)
        self.project = root / 'project'
        self.project.mkdir()
        (self.project / 'project.json').write_text(json.dumps({'execution_profile': 'lampstage_expert'}), encoding='utf-8')
        self.budget_root = root / 'budget'
        self.transport = FakeTransport()
        self.calls = CustomerCalls(self.transport, self.budget_root)
        body = {'request_id': 'req1', 'mode': 'reference_video', 'max_credits': 1}
        self.record = {
            'schema': 'vrd-lampstage-call@2', 'audience': 'customer',
            'budget_unit': 'platform_credits', 'budget_root': str(self.budget_root),
            'budget_authorization_id': 'account_balance', 'request_id': 'req1',
            'attempt_id': 'attempt1', 'segment_id': 'A', 'project_id': 'proj1',
            'revision_id': 'rev1', 'request_sha256': rec.canonical_hash(body),
            'body': body, 'inputs': [{'file': 'input.mp4', 'sha256': 'a' * 64}],
            'preview': {'credits': 1, 'unit': 'platform_credits', 'billing_mode': 'standard'},
            'state': 'submission_unknown', 'workflow': {'status': 'submission_unknown'},
            'plan_sha256': 'b' * 64,
        }
        write_json(state_path(self.project, 'req1'), self.record)
        rec.append(self.project, 'jobs', {'job_id': 'req1', 'attempt_id': 'attempt1',
            'engine_step': 'lampstage_single_call', 'segment_id': 'A',
            'state': 'submitting', 'request_sha256': self.record['request_sha256']})
        rec.append(self.project, 'jobs', {'job_id': 'req1', 'attempt_id': 'attempt1',
            'engine_step': 'lampstage_single_call', 'segment_id': 'A',
            'state': 'submission_unknown', 'request_sha256': self.record['request_sha256']})
        failure = {'request_id': 'req1', 'error_code': 'video_call_unavailable',
                   'durable_state_after_error': {'request_sha256': self.record['request_sha256']}}
        self.failure_path = self.project / 'records' / 'submission-503.json'
        self.failure_path.write_text(json.dumps(failure), encoding='utf-8')
        self.evidence = {
            'source': 'production_database_readonly', 'transaction_rolled_back': True,
            'database_error_code': '23514', 'constraint': 'VideoCallSettlement_facts_check',
            'pending_constraint_validated': True, 'call_id': 'vc_' + 'c' * 64,
            'request_id': 'req1', 'request_sha256': self.record['request_sha256'],
            'project_id': 'proj1', 'revision_id': 'rev1',
            'video_jobs': 0, 'settlements': 0, 'ledger_rows': 0, 'permits': 0,
            'checked_at': datetime.now(timezone.utc).isoformat(),
            'error_evidence_file': 'records/submission-503.json',
            'error_evidence_sha256': rec.sha256_file(self.failure_path),
        }

    def saved(self):
        return rec.read_json_object(state_path(self.project, 'req1'))

    def events(self):
        return rec.read(self.project, 'jobs')

    def restore(self, evidence=None):
        # Asset and plan binding are exercised by the separate first-party integration suite.
        with patch.object(self.calls, '_inputs_unchanged'):
            return self.calls.restore_confirmed_unaccepted(
                self.project, 'req1', evidence=self.evidence if evidence is None else evidence,
                authorization='operator approved verified rollback')

    def assert_rejected(self, evidence=None, code=None):
        before = self.events()
        snapshot = self.saved()
        with self.assertRaises(ApiError) as caught:
            self.restore(evidence)
        if code:
            self.assertEqual(caught.exception.code, code)
        self.assertEqual(self.events(), before)
        self.assertEqual(self.saved(), snapshot)

    def test_restore_preserves_request_and_appends_bound_proof(self):
        before = self.saved()
        previous_events = self.events()
        result = self.restore()
        after = self.saved()
        self.assertEqual(result['state'], 'prepared')
        for key in ('body', 'inputs', 'preview', 'request_id', 'attempt_id', 'request_sha256'):
            self.assertEqual(after[key], before[key])
        self.assertEqual(self.failure_path.read_text(encoding='utf-8'),
                         json.dumps({'request_id': 'req1', 'error_code': 'video_call_unavailable',
                                     'durable_state_after_error': {'request_sha256': before['request_sha256']}}))
        events = self.events()
        self.assertEqual(events[:-1], previous_events)
        self.assertEqual(events[-1]['prior_record'], before)
        self.assertEqual(events[-1]['recovery_proof']['prior_events_sha256'], rec.canonical_hash(previous_events))
        self.assertEqual(events[-1]['recovery_id'], after['submission_recovery_id'])
        self.assertFalse(rec.submission_intent_unresolved(after, events))
        self.assertEqual(self.calls.inspect(self.project, 'req1')['state'], 'prepared')

    def test_false_zero_and_wrong_identity_evidence_is_rejected(self):
        for key, value in (('transaction_rolled_back', False), ('pending_constraint_validated', False),
                           ('video_jobs', False), ('settlements', 1), ('ledger_rows', -1),
                           ('permits', '0'), ('request_sha256', 'd' * 64), ('call_id', 'bad')):
            with self.subTest(key=key):
                changed = dict(self.evidence, **{key: value})
                self.assert_rejected(changed, 'submission_recovery_evidence_invalid')

    def test_stale_future_or_unbound_error_file_is_rejected(self):
        for stamp in (datetime.now(timezone.utc) - timedelta(minutes=16),
                      datetime.now(timezone.utc) + timedelta(minutes=1)):
            with self.subTest(stamp=stamp):
                self.assert_rejected(dict(self.evidence, checked_at=stamp.isoformat()),
                                     'submission_recovery_evidence_invalid')
        self.failure_path.write_text('{}', encoding='utf-8')
        self.assert_rejected(code='submission_recovery_evidence_invalid')

    def test_remote_observation_bounded_retry_and_budget_claim_block_restore(self):
        for change in ({'video_call_id': 'vc_old'}, {'provider_task_id': 'task_old'}):
            with self.subTest(change=change):
                saved = self.saved()
                saved.update(change)
                write_json(state_path(self.project, 'req1'), saved)
                self.assert_rejected(code='submission_recovery_not_allowed')
                write_json(state_path(self.project, 'req1'), self.record)
        bounded = self.saved()
        bounded['body']['delivery_policy'] = 'bounded_retry@1'
        bounded['request_sha256'] = rec.canonical_hash(bounded['body'])
        write_json(state_path(self.project, 'req1'), bounded)
        path = self.project / 'records/jobs.jsonl'
        bounded_events = self.events()
        for event in bounded_events:
            event['request_sha256'] = bounded['request_sha256']
        path.write_text(''.join(json.dumps(e) + '\n' for e in bounded_events), encoding='utf-8')
        bounded_evidence = dict(self.evidence, request_sha256=bounded['request_sha256'])
        failure = {'request_id': 'req1', 'error_code': 'video_call_unavailable',
                   'durable_state_after_error': {'request_sha256': bounded['request_sha256']}}
        self.failure_path.write_text(json.dumps(failure), encoding='utf-8')
        bounded_evidence['error_evidence_sha256'] = rec.sha256_file(self.failure_path)
        self.assert_rejected(bounded_evidence, 'submission_recovery_not_allowed')
        write_json(state_path(self.project, 'req1'), self.record)
        for event in bounded_events:
            event['request_sha256'] = self.record['request_sha256']
        path.write_text(''.join(json.dumps(e) + '\n' for e in bounded_events), encoding='utf-8')
        failure['durable_state_after_error']['request_sha256'] = self.record['request_sha256']
        self.failure_path.write_text(json.dumps(failure), encoding='utf-8')
        rec.append(self.project, 'jobs', {'attempt_id': 'attempt1',
            'engine_step': 'lampstage_single_call', 'state': 'remote_observed',
            'request_sha256': self.record['request_sha256'], 'remote_call_id': 'vc_old'})
        self.assert_rejected(code='submission_recovery_not_allowed')
        # A separate ledger claim also blocks recovery without a remote event.
        lines = path.read_text(encoding='utf-8').splitlines()
        path.write_text('\n'.join(lines[:-1]) + '\n', encoding='utf-8')
        test_budget.initialize(self.budget_root, 'auth1', 10, 0)
        test_budget.reserve_once(self.budget_root, 'attempt1', self.record['request_sha256'], 0, 0)
        self.assert_rejected(code='submission_recovery_local_claim')

    def test_wrong_budget_root_and_orphan_budget_ledger_block_restore(self):
        saved = self.saved()
        saved['budget_root'] = str(self.project / 'other-budget')
        write_json(state_path(self.project, 'req1'), saved)
        self.assert_rejected(code='submission_recovery_not_allowed')
        write_json(state_path(self.project, 'req1'), self.record)
        ledger = self.budget_root / 'records/budget.jsonl'
        ledger.parent.mkdir(parents=True)
        ledger.write_text('{"attempt_id":"attempt1"}\n', encoding='utf-8')
        self.assert_rejected(code='invalid_budget_record')

    def test_idempotence_and_later_intent_survive_snapshot_rollback(self):
        self.restore()
        first = self.events()
        self.restore()
        self.assertEqual(self.events(), first)
        rec.append(self.project, 'jobs', {'attempt_id': 'attempt1',
            'engine_step': 'lampstage_single_call', 'state': 'submitting',
            'request_sha256': self.record['request_sha256']})
        self.assertTrue(rec.submission_intent_unresolved(self.saved(), self.events()))
        self.assertEqual(self.calls.inspect(self.project, 'req1')['state'], 'submission_unknown')
        rolled_back = self.saved()
        rolled_back['state'] = 'prepared'
        write_json(state_path(self.project, 'req1'), rolled_back)
        self.assertEqual(self.calls.inspect(self.project, 'req1')['state'], 'submission_unknown')
        self.assert_rejected(code='submission_recovery_not_allowed')

    def test_missing_snapshot_marker_and_tampered_history_fail_closed(self):
        self.restore()
        saved = self.saved()
        events = self.events()
        for changed in (dict(saved, submission_recovery_id=None),
                        dict(saved, inputs=[{'file': 'other.mp4', 'sha256': 'a' * 64}])):
            with self.subTest(changed=changed):
                write_json(state_path(self.project, 'req1'), changed)
                self.assertEqual(self.calls.inspect(self.project, 'req1')['state'], 'submission_unknown')
        write_json(state_path(self.project, 'req1'), saved)
        path = self.project / 'records/jobs.jsonl'
        original = path.read_text(encoding='utf-8')
        tampered = copy.deepcopy(events)
        tampered[0]['state'] = 'submission_unknown'
        path.write_text(''.join(json.dumps(e) + '\n' for e in tampered), encoding='utf-8')
        self.assertEqual(self.calls.inspect(self.project, 'req1')['state'], 'submission_unknown')
        path.write_text(original, encoding='utf-8')
        conflicting = copy.deepcopy(events)
        conflicting[-1]['request_sha256'] = 'f' * 64
        path.write_text(''.join(json.dumps(e) + '\n' for e in conflicting), encoding='utf-8')
        self.assertEqual(self.calls.inspect(self.project, 'req1')['state'], 'submission_unknown')
        path.write_text(original, encoding='utf-8')
        path.unlink()
        self.assertEqual(self.calls.inspect(self.project, 'req1')['state'], 'submission_unknown')

    def test_post_503_then_second_submit_does_not_post_again(self):
        prepared = self.saved()
        prepared['state'] = 'prepared'
        write_json(state_path(self.project, 'req1'), prepared)
        # Begin from an ordinary, previously unsubmitted request.
        (self.project / 'records/jobs.jsonl').unlink()
        with patch.object(self.calls, '_inputs_unchanged'), patch.object(
                self.calls, '_preview', return_value=prepared['preview']):
            self.calls.submit_platform(self.project, 'req1', reserve_evidence='operator consent')
            self.calls.submit_platform(self.project, 'req1', reserve_evidence='operator consent')
        self.assertEqual(len(self.transport.posts()), 1)
        self.assertEqual(self.saved()['state'], 'submission_unknown')

    def test_restored_request_503_cannot_be_resubmitted_or_reunlocked(self):
        self.restore()
        self.transport.post_error = 'video_call_unavailable'
        with patch.object(self.calls, '_inputs_unchanged'), patch.object(
                self.calls, '_preview', return_value=self.saved()['preview']):
            with self.assertRaises(ApiError) as caught:
                self.calls.submit_platform(self.project, 'req1', reserve_evidence='operator consent')
            self.assertEqual(caught.exception.code, 'video_call_unavailable')
            self.assertEqual(self.saved()['state'], 'submitting')
            self.assertEqual(len(self.transport.posts()), 1)
            again = self.calls.submit_platform(self.project, 'req1', reserve_evidence='operator consent')
        self.assertEqual(again['state'], 'submitting')
        self.assertEqual(len(self.transport.posts()), 1)
        self.assert_rejected(code='submission_recovery_not_allowed')
        self.assertEqual(self.calls.inspect(self.project, 'req1')['state'], 'submitting')

    def test_revision_reader_keeps_orphan_recovery_unresolved(self):
        # An orphan recovery event cannot authorize a new revision's child call.
        state_path(self.project, 'req1').unlink()
        rec.append(self.project, 'jobs', {'attempt_id': 'attempt1', 'request_id': 'req1',
            'engine_step': 'lampstage_single_call', 'segment_id': 'A',
            'event': 'submission_recovered_unaccepted', 'state': 'prepared',
            'request_sha256': self.record['request_sha256']})
        with patch.object(revision_creation.sb, 'watch_context', return_value={}), patch.object(
                revision_creation.sb, 'context_files', return_value={}):
            unresolved = revision_creation._unresolved_calls(self.project)
        self.assertEqual(len(unresolved), 1)
        self.assertEqual(unresolved[0]['attempt_id'], 'attempt1')
        self.assertEqual(unresolved[0]['state'], 'prepared')


if __name__ == '__main__':
    unittest.main()
