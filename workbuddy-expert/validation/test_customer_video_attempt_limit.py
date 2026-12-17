"""客户视频次数上限的离线合成账本回归。"""
import hashlib
import json
import sys
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

SOURCE = Path(__file__).resolve().parent.parent / 'lampstage-creative-expert/scripts/vrd-customer'
sys.path.insert(0, str(SOURCE))
import customer_cost_report as customer
import test_budget as budget
from lampstage_call_core import ApiError


class CustomerVideoAttemptLimitTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name) / 'budget'
        self.root.mkdir()
        self.evidence = Path(self.tmp.name) / 'approval.txt'
        self.evidence.write_text('synthetic approval', encoding='utf-8')
        self.sha = hashlib.sha256(self.evidence.read_bytes()).hexdigest()

    def initialize(self, limit=2):
        return customer.initialize(self.root, 'synthetic-approval', 0, 30, self.evidence,
                                   self.sha, max_video_attempts=limit)

    def reserve(self, attempt_id, request_hash='hash'):
        return budget.reserve_once(self.root, attempt_id, request_hash, 0, 0)

    def assert_code(self, code, callback):
        with self.assertRaises((budget.BudgetError, ApiError)) as caught:
            callback()
        self.assertEqual(caught.exception.code, code)

    def test_zero_token_attempts_have_hard_cap_and_no_extra_write(self):
        self.initialize()
        self.reserve('video-1')
        self.reserve('video-2')
        log = self.root / 'records/budget.jsonl'
        before = log.read_bytes()
        self.assert_code('video_attempt_limit_exceeded', lambda: self.reserve('video-3'))
        self.assertEqual(log.read_bytes(), before)
        self.assertEqual(customer.report(self.root)['video_attempts'],
                         {'max': 2, 'used': 2, 'remaining': 0})

    def test_replay_conflict_and_settlement_do_not_release(self):
        self.initialize(1)
        budget.reserve(self.root, 'video-1', 'hash', 0, 0)
        log = self.root / 'records/budget.jsonl'
        before = log.read_bytes()
        budget.reserve(self.root, 'video-1', 'hash', 0, 0)
        self.assertEqual(log.read_bytes(), before)
        self.assert_code('attempt_conflict',
                         lambda: budget.reserve(self.root, 'video-1', 'different', 0, 0))
        budget.settle(self.root, 'video-1', 0, 0)
        self.assert_code('video_attempt_limit_exceeded', lambda: self.reserve('video-2'))
        self.assertEqual(budget.status(self.root)['video_attempts']['used'], 1)

    def test_images_do_not_take_video_slots(self):
        self.initialize(1)
        customer.reserve_images(self.root, 'image-1', 'a' * 64, 4)
        self.assertEqual(budget.status(self.root)['video_attempts']['used'], 0)
        self.reserve('video-1')
        self.assertEqual(budget.status(self.root)['remaining']['images'], 26)

    def test_unknown_settlement_keeps_slot_occupied(self):
        self.initialize(1)
        self.reserve('video-1')
        budget.settle(self.root, 'video-1', None, 0)
        self.assertEqual(budget.status(self.root)['attempts']['video-1']['state'], 'unknown')
        self.assert_code('video_attempt_limit_exceeded', lambda: self.reserve('video-2'))

    def test_legacy_header_and_invalid_optional_field(self):
        customer.initialize(self.root, 'synthetic-approval', 0, 30, self.evidence, self.sha)
        auth = self.root / 'authorization.json'
        self.assertNotIn('max_video_attempts', json.loads(auth.read_text(encoding='utf-8')))
        self.assertNotIn('video_attempts', budget.status(self.root))
        for bad in (True, -1, '2'):
            data = json.loads(auth.read_text(encoding='utf-8'))
            data['max_video_attempts'] = bad
            auth.write_text(json.dumps(data), encoding='utf-8')
            self.assert_code('invalid_authorization', lambda: budget.status(self.root))

    def test_initializer_rejects_invalid_limit_before_write(self):
        for bad in (True, -1, '2'):
            self.assert_code('invalid_authorization', lambda: self.initialize(bad))
            self.assertFalse((self.root / 'authorization.json').exists())

    def test_concurrent_boundary(self):
        self.initialize(1)
        def claim(i):
            try:
                self.reserve(f'video-{i}')
                return 'ok'
            except budget.BudgetError as error:
                return error.code
        with ThreadPoolExecutor(max_workers=2) as executor:
            results = list(executor.map(claim, range(2)))
        # 现有 project_lock 是非阻塞锁；busy 的同一请求在锁释放后重试。
        for i, result in enumerate(results):
            if result == 'busy':
                results[i] = claim(i)
        self.assertEqual(sorted(results), ['ok', 'video_attempt_limit_exceeded'])
        self.assertEqual(budget.status(self.root)['video_attempts']['used'], 1)

    def test_bounded_retry_reserves_three_slots_atomically(self):
        self.initialize(4)
        budget.reserve_once(self.root, 'bounded-1', 'a' * 64, 0, 0, video_units=3)
        self.assertEqual(customer.report(self.root)['video_attempts'],
                         {'max': 4, 'used': 3, 'remaining': 1})
        log = self.root / 'records/budget.jsonl'
        before = log.read_bytes()
        self.assert_code('video_attempt_limit_exceeded',
                         lambda: budget.reserve_once(self.root, 'bounded-2', 'b' * 64, 0, 0, video_units=3))
        self.assertEqual(log.read_bytes(), before)
        budget.settle(self.root, 'bounded-1', None, 0)
        self.assertEqual(customer.report(self.root)['video_attempts']['used'], 3)

    def test_legacy_video_reservation_replays_as_one_slot(self):
        self.initialize(4)
        self.reserve('legacy-1')
        self.assertEqual(customer.report(self.root)['video_attempts']['used'], 1)

    def test_bounded_retry_requires_explicit_video_limit(self):
        customer.initialize(self.root, 'synthetic-approval', 0, 30, self.evidence, self.sha)
        self.assert_code('video_attempt_limit_required',
                         lambda: budget.reserve_once(self.root, 'bounded-1', 'a' * 64, 0, 0, video_units=3))
        self.assertFalse((self.root / 'records/budget.jsonl').exists())


if __name__ == '__main__':
    unittest.main()
