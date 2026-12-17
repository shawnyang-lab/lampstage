"""Offline prepare-to-create policy acceptance with synthetic reviewed plans."""
import hashlib
import sys
import tempfile
import types
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / 'lampstage-creative-expert/scripts/vrd-customer'
SPECIMENS = Path(__file__).resolve().parent / 'fixtures'
sys.path.insert(0, str(SOURCE))
sys.path.insert(1, str(SPECIMENS))

import customer_cost_report as budget
import cut_windows
import reference_sample as sample
import original_call_contract as original
import review_contract as reviews
import test_budget
import test_review_contract as reference_fixture
import vrd_records as rec
from lampstage_call_core import ApiError
from lampstage_customer_calls import CustomerCalls

# The historical fixture imports a legacy facade only for its own unrelated tests.
_legacy_module = sys.modules.get('lampstage_calls')
sys.modules['lampstage_calls'] = types.ModuleType('lampstage_calls')
try:
    import test_product_creation_pipeline as original_fixture
finally:
    if _legacy_module is None:
        del sys.modules['lampstage_calls']
    else:
        sys.modules['lampstage_calls'] = _legacy_module


class MemoryTransport:
    def __init__(self, project, origin):
        self.project, self.origin, self.calls = project, origin, []
        self.balance, self.quote = 10, 1

    def video_requests(self):
        return [call for call in self.calls if call[1].startswith('/video-calls')]

    def request(self, method, path, body=None):
        self.calls.append((method, path, body))
        if (method, path) == ('GET', '/account/usage'):
            return {'billing': {'unit': 'platform_credits', 'credit_balance': self.balance}}
        if (method, path) == ('POST', '/video-calls/preview'):
            refs = []
            for index, ref in enumerate(body['reference_assets'], 1):
                asset = next(r for r in self.origin['references'] if r['asset_id'] == ref['asset_id'])
                refs.append({**ref, 'picture': index, 'sha256': asset['sha256']})
            response = {'available': True, 'quote': {'unit': 'platform_credits', 'credits': self.quote},
                        'reference_assets': refs}
            if self.origin['kind'] == 'original_script':
                frozen_refs = [{**ref, 'mime': 'image/png',
                                'size_bytes': (self.project / asset['file']).stat().st_size,
                                'sha256': asset['sha256']}
                               for ref, asset in zip(body['reference_assets'], self.origin['references'])]
                response.update(input_contract='video-call-input@2', mode='original_images',
                                motion_asset=None,
                                frozen_input_digest=original.original_frozen_input_digest(body, frozen_refs))
            else:
                response['motion_asset'] = {'asset_id': body['motion_asset_id'],
                                            'sha256': rec.sha256_file(self.project / self.origin['motion_file'])}
            return response
        if method == 'GET' and path.startswith('/video-calls?request_id='):
            request_id = path.split('request_id=', 1)[1]
            record = rec.read_json_object(self.project / f'requests/lampstage/{request_id}.json')
            call_id = 'vc_' + hashlib.sha256(request_id.encode()).hexdigest()
            result = {'id': call_id, 'request_id': request_id, 'contract_version': 'video-call@2',
                      'input_contract': 'video-call-input@2' if self.origin['kind'] == 'original_script' else 'video-call-input@1',
                      'mode': 'original_images' if self.origin['kind'] == 'original_script' else 'reference_video',
                      'reference_assets': [{**ref, 'picture': index, 'sha256': asset['sha256']}
                                           for index, (ref, asset) in enumerate(
                                               zip(record['body']['reference_assets'], self.origin['references']), 1)],
                      'revision': 1, 'status': 'queued', 'execution': {
                          'code': 'queued', 'reason_code': None, 'next_action': 'poll',
                          'poll_after_seconds': 30}, 'output': None, 'output_sha256': None,
                      'billing_receipt_status': 'available', 'billing_receipt': {
                          'id': 'pbr_' + hashlib.sha256(request_id.encode()).hexdigest(),
                          'revision': 1, 'unit': 'platform_credits', 'state': 'pending',
                          'charged': 0, 'refunded': 0, 'net': 0, 'debit_id': None,
                          'refund_id': None, 'observed_at': '2026-11-17T00:00:00.000Z'}}
            if self.origin['kind'] == 'original_script':
                result.update(motion_asset=None, review_binding=record['body']['review_binding'],
                              frozen_input_digest=record['preview']['frozen_input_digest'])
            else:
                result['motion_asset'] = {'asset_id': record['body']['motion_asset_id'],
                                          'sha256': rec.sha256_file(self.project / self.origin['motion_file'])}
            return result
        if (method, path) == ('POST', '/video-calls'):
            raise ApiError('network_error')
        raise AssertionError((method, path))


class PrepareCreatePolicyTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)

    def fixture(self, kind):
        if kind == 'original_script':
            project, plan = original_fixture.make_original_fixture(self.root / 'original')
            segment = plan['segments'][0]
            return project, {'kind': kind, 'segment_id': segment['id'],
                             'prompt': (project / segment['prompt']['file']).read_text(encoding='utf-8'),
                             'references': segment['references']}
        project = self.root / 'reference'
        project.mkdir()
        plan = reference_fixture.plan_v2_fixture(project)
        sample.fill(project, plan, fps=12)
        self.assertEqual(sample.review(project), 0)
        guide = cut_windows.cut_expert(project, only=['A'])[0]
        segment = plan['segments'][0]
        return project, {'kind': kind, 'segment_id': segment['id'],
                         'prompt': (project / segment['prompt']['file']).read_text(encoding='utf-8'),
                         'references': segment['references'], 'motion_file': guide['file']}

    def authorize(self, name, limit):
        evidence = self.root / (name + '-approval.txt')
        evidence.write_text('Synthetic test-only budget declaration', encoding='utf-8')
        target = self.root / name
        budget.initialize(target, name, 10, 0, evidence, rec.sha256_file(evidence),
                          max_video_attempts=limit)
        return target

    def prepare(self, calls, project, origin, request_id, policy=None):
        args = {'project': project, 'request_id': request_id,
                'segment_id': origin['segment_id'], 'prompt': origin['prompt'],
                'reference_assets': [{key: ref[key] for key in ('asset_id', 'role', 'label', 'file')}
                                     for ref in origin['references']],
                'max_platform_credits': 2, 'delivery_policy': policy}
        if origin['kind'] == 'original_script':
            return calls.prepare_original(**args)
        return calls.prepare(**args, motion_file=origin['motion_file'], motion_asset_id='motion-A',
                             replication_style='preserve_scene', target_subject='front panel')

    def test_reviewed_prepare_create_policy_and_recovery(self):
        for kind in ('reference_analysis', 'original_script'):
            with self.subTest(kind=kind):
                project, origin = self.fixture(kind)
                self.assertEqual(reviews.read_plan(project)['schema'], 'vrd-production-plan@2')
                transport = MemoryTransport(project, origin)
                plain_calls = CustomerCalls(transport, self.authorize(kind + '-plain-cap1', 1))
                bounded_calls = CustomerCalls(transport, self.authorize(kind + '-cap3', 3))
                self.prepare(plain_calls, project, origin, 'plain')
                self.prepare(bounded_calls, project, origin, 'bounded', 'bounded_retry@1')
                plain = rec.read_json_object(project / 'requests/lampstage/plain.json')
                bounded = rec.read_json_object(project / 'requests/lampstage/bounded.json')
                previews = [body for method, path, body in transport.calls
                            if (method, path) == ('POST', '/video-calls/preview')]
                self.assertNotIn('delivery_policy', previews[0])
                self.assertEqual(previews[1]['delivery_policy'], 'bounded_retry@1')
                self.assertNotIn('delivery_policy', plain['body'])
                self.assertEqual(bounded['body']['delivery_policy'], 'bounded_retry@1')
                self.assertNotEqual(plain['request_sha256'], bounded['request_sha256'])
                self.assertNotEqual(rec.canonical_hash({**plain['body'], 'request_id': 'same'}),
                                    rec.canonical_hash({**bounded['body'], 'request_id': 'same'}))
                if kind == 'original_script':
                    self.assertEqual(plain['preview']['frozen_input_digest'],
                                     bounded['preview']['frozen_input_digest'])
                    self.assertEqual(plain['body']['review_binding']['frozen_input_digest'],
                                     bounded['body']['review_binding']['frozen_input_digest'])
                else:
                    for field in ('prompt', 'duration', 'motion_asset_id', 'reference_assets'):
                        self.assertEqual(plain['body'][field], bounded['body'][field])
                before = transport.video_requests()
                with self.assertRaises(ApiError) as caught:
                    self.prepare(bounded_calls, project, origin, 'bounded')
                self.assertEqual(caught.exception.code, 'request_id_conflict')
                # 允许重新读取余额；冲突请求不能重新预览或创建视频。
                self.assertEqual(transport.video_requests(), before)
                plain_calls.submit_platform(project, 'plain', reserve_evidence='synthetic test')
                bounded_calls.submit_platform(project, 'bounded', reserve_evidence='synthetic test')
                posts = [body for method, path, body in transport.calls
                         if (method, path) == ('POST', '/video-calls')]
                self.assertEqual(posts, [plain['body'], bounded['body']])
                # 普通账户调用不记入旧本地额度账本；显式重试仍预留三次上限。
                self.assertEqual(test_budget.status(plain_calls.budget_root)['video_attempts']['used'], 0)
                self.assertEqual(test_budget.status(bounded_calls.budget_root)['video_attempts']['used'], 3)
                before = transport.video_requests()
                plain_calls.submit_platform(project, 'plain', reserve_evidence='synthetic test')
                bounded_calls.submit_platform(project, 'bounded', reserve_evidence='synthetic test')
                self.assertEqual(transport.video_requests(), before)
                plain_result = plain_calls.recover(project, 'plain')
                bounded_result = bounded_calls.recover(project, 'bounded')
                for result in (plain_result, bounded_result):
                    self.assertEqual(result['billing']['current']['state'], 'pending')
                    self.assertNotIn('billing_mode', result['billing'])
                self.assertEqual(transport.calls[-1][0], 'GET')
                self.assertIn('request_id=bounded', transport.calls[-1][1])
                self.assertEqual(len([c for c in transport.calls if c[:2] == ('POST', '/video-calls')]), 2)

    def test_cap_two_rejects_bounded_request_before_create(self):
        for kind in ('reference_analysis', 'original_script'):
            with self.subTest(kind=kind):
                project, origin = self.fixture(kind)
                transport = MemoryTransport(project, origin)
                calls = CustomerCalls(transport, self.authorize(kind + '-cap2', 2))
                self.prepare(calls, project, origin, 'too-small', 'bounded_retry@1')
                with self.assertRaises(ApiError) as caught:
                    calls.submit_platform(project, 'too-small', reserve_evidence='synthetic test')
                self.assertEqual(caught.exception.code, 'video_attempt_limit_exceeded')
                self.assertFalse(any(path == '/video-calls' for _, path, _ in transport.calls))
                self.assertEqual(calls.inspect(project, 'too-small')['state'], 'prepared')
                self.assertEqual(test_budget.status(calls.budget_root)['video_attempts']['used'], 0)

    def test_balance_and_quote_changes_never_create_video(self):
        project, origin = self.fixture('reference_analysis')
        transport = MemoryTransport(project, origin)
        calls = CustomerCalls(transport, self.root / 'no-local-credit-ledger')
        self.prepare(calls, project, origin, 'guarded')
        for balance, quote, code in ((0, 1, 'insufficient_account_balance'),
                                      (10, 2, 'platform_quote_changed')):
            with self.subTest(code=code):
                transport.balance, transport.quote = balance, quote
                with self.assertRaises(ApiError) as caught:
                    calls.submit_platform(project, 'guarded', reserve_evidence='synthetic test')
                self.assertEqual(caught.exception.code, code)
                self.assertFalse(any(path == '/video-calls' for _, path, _ in transport.calls))
                self.assertEqual(calls.inspect(project, 'guarded')['state'], 'prepared')
        transport.balance, transport.quote = 10, 3
        with self.assertRaises(ApiError) as caught:
            self.prepare(calls, project, origin, 'over-limit')
        self.assertEqual(caught.exception.code, 'platform_quote_exceeds_limit')
        self.assertFalse((project / 'requests/lampstage/over-limit.json').exists())


if __name__ == '__main__':
    unittest.main()
