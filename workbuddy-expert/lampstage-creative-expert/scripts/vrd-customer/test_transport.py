"""离线回归：Lampstage transport 只透传具名第一方错误码。"""

from __future__ import annotations

import json
import copy
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
import unittest


SCRIPT_ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(SCRIPT_ROOT))

from lampstage_call_core import ApiError, CallCore  # noqa: E402
import customer_cost_report as budget  # noqa: E402
import customer_receipt as receipt  # noqa: E402
from lampstage_customer_calls import CustomerCalls  # noqa: E402
import customer_workflow as workflow  # noqa: E402
import vrd_records as rec  # noqa: E402
from lampstage_transport import NativeTransport, _SAFE_CODES  # noqa: E402


class FakeResponse:
    def __init__(self, status: int, payload: object):
        self.status = status
        self._body = json.dumps(payload, ensure_ascii=False).encode("utf-8")

    def read(self, size: int = -1) -> bytes:
        if size < 0:
            size = len(self._body)
        body, self._body = self._body[:size], self._body[size:]
        return body


class AccountUsageTransport:
    def __init__(self, balance, mode=None):
        self.balance = balance
        self.mode = mode

    def request(self, method, path, payload=None):
        self.assertion = (method, path)
        if path != '/account/usage':
            raise AssertionError(path)
        return {'billing': {'unit': 'platform_credits', 'credit_balance': self.balance,
                            **({'mode': self.mode} if self.mode is not None else {})}}


class AccountBalanceBudgetTests(unittest.TestCase):
    def test_account_balance_is_authoritative_without_local_authorization(self):
        transport = AccountUsageTransport(100)
        calls = CustomerCalls(transport, Path(tempfile.mkdtemp()))
        current = calls._platform_authorization()
        self.assertEqual(current['authorization_id'], 'account_balance')
        self.assertEqual(current['account_balance'], 100)
        self.assertFalse(calls._uses_local_budget())

    def test_account_balance_rejects_a_quote_above_balance(self):
        calls = CustomerCalls(AccountUsageTransport(5), Path(tempfile.mkdtemp()))
        with self.assertRaises(ApiError) as raised:
            calls._check_platform_quote({'credits': 10})
        self.assertEqual(raised.exception.code, 'insufficient_account_balance')

    def test_legacy_account_flag_does_not_override_balance_or_positive_price(self):
        with tempfile.TemporaryDirectory() as temp:
            for mode in (None, 'standard', 'internal_test'):
                with self.subTest(mode=mode):
                    transport = AccountUsageTransport(10, mode=mode)
                    calls = CustomerCalls(transport, Path(temp))
                    calls._check_platform_quote({'credits': 10})
                    result = calls._reserve_platform_attempt({}, 10, 1)
                    self.assertEqual(result['account_balance'], 10)
                    self.assertNotIn('billing_mode', result)
                    transport.balance = 9
                    with self.assertRaises(ApiError) as raised:
                        calls._reserve_platform_attempt({}, 10, 1)
                    self.assertEqual(raised.exception.code, 'insufficient_account_balance')
                    with self.assertRaises(ApiError) as raised:
                        calls._check_platform_quote({'credits': 0})
                    self.assertEqual(raised.exception.code, 'invalid_platform_quote')

    def test_missing_or_invalid_balance_cannot_authorize_generation(self):
        with tempfile.TemporaryDirectory() as temp:
            for balance in (None, True, -1, '10'):
                with self.subTest(balance=balance), self.assertRaises(ApiError) as raised:
                    CustomerCalls(AccountUsageTransport(balance), Path(temp))._check_platform_quote({'credits': 1})
                self.assertEqual(raised.exception.code, 'account_balance_unavailable')

    def test_budget_projection_uses_balance_without_exposing_account_mode(self):
        with tempfile.TemporaryDirectory() as temp:
            result = budget.report_account(Path(temp), AccountUsageTransport(7, mode='internal_test'))
            self.assertEqual(result['account_balance'], 7)
            self.assertNotIn('billing_mode', result)

    def test_zero_quote_is_readable_only_as_historical_internal_test_record(self):
        with tempfile.TemporaryDirectory() as temp:
            calls = CustomerCalls(None, Path(temp))
            self.assertTrue(calls._platform_quote_valid(0, 'internal_test'))
            self.assertFalse(calls._platform_quote_valid(0, None))
            self.assertFalse(calls._platform_quote_valid(0, 'standard'))

    def test_corrupt_legacy_budget_does_not_override_remote_balance(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            (root / 'authorization.json').write_text('{}', encoding='utf-8')
            result = budget.report_account(root, AccountUsageTransport(7))
            self.assertEqual(result['account_balance'], 7)
            self.assertEqual(result['legacy_local_budget']['status'], 'unavailable')

    def test_historical_account_backed_record_is_readable_without_local_budget(self):
        calls = CustomerCalls(None, Path(tempfile.mkdtemp()))
        current = calls._platform_authorization({
            'budget_authorization_id': 'account_balance',
            'preview': {'billing_mode': 'standard'},
        })
        self.assertEqual(current['authorization_id'], 'account_balance')
        self.assertIsNone(current['account_balance'])


class SafeCodeTests(unittest.TestCase):
    def assert_code(self, payload: object, expected: str) -> None:
        error = NativeTransport._http_error(FakeResponse(409, payload))
        self.assertIsInstance(error, ApiError)
        self.assertEqual(error.code, expected)
        self.assertEqual(error.status, 409)

    def test_named_first_party_codes_are_preserved(self):
        for code in (
            "invalid_input",
            "invalid_original_identity",
            "reference_asset_not_found",
            "provider_upload_malformed",
            "single_call_price_unconfigured",
            "single_call_needs_reconciliation",
        ):
            with self.subTest(code=code):
                self.assertIn(code, _SAFE_CODES)
                self.assert_code({"code": code, "message": "supplier detail must not escape"}, code)

    def test_nested_error_code_is_preserved_without_free_text(self):
        self.assert_code({"code": "opaque-provider-code", "error": {"code": "call_busy", "detail": "secret"}}, "call_busy")

    def test_unknown_code_uses_status_default_and_never_leaks_message(self):
        self.assert_code({"code": "supplier_free_text", "message": "https://private.invalid/key"}, "remote_error")

    def test_known_top_level_code_wins_over_nested_unknown_code(self):
        self.assert_code({"code": "invalid_request", "error": {"code": "supplier_free_text"}}, "invalid_request")

    def test_request_path_allowlist_rejects_before_any_outbound_call(self):
        def outbound(*_args, **_kwargs):
            raise AssertionError("invalid path reached outbound transport")

        transport = NativeTransport(key="synthetic", connection_factory=outbound)
        for path in ("/admin", "/video-calls/../admin", "/video-calls?request_id=../seg-1"):
            with self.subTest(path=path), self.assertRaises(ApiError) as caught:
                transport.request("GET", path)
            self.assertEqual(caught.exception.code, "invalid_request_path")


class PrepareBodyContractTests(unittest.TestCase):
    """冻结 seg-1 的本地输入，并验证 preview/create 出站字段白名单。"""

    def test_seg1_inputs_and_body_are_frozen_and_minimal(self):
        class FakeTransport:
            def __init__(self, guide_sha, reference_sha):
                self.guide_sha = guide_sha
                self.reference_sha = reference_sha
                self.calls = []

            def request(self, method, path, body=None):
                self.calls.append((method, path, body))
                self.asserted_body = body
                return {
                    "available": True,
                    "quote": {"unit": "platform_credits", "credits": 10},
                    "billing_mode": "standard",
                    "motion_asset": {"asset_id": "motion-seg-1", "sha256": self.guide_sha},
                    "reference_assets": [{"picture": 1, "asset_id": "reference-seg-1",
                                          "sha256": self.reference_sha}],
                }

        class FakeCore(CallCore):
            def __init__(self, transport):
                super().__init__(transport, Path("."))
                self.recorded = None

            def _platform_authorization(self, record=None):
                return {"authorization_id": "synthetic-authorization"}

            def _binding(self, project, plan, segment_id, prompt, motion_file, references):
                return {"project_id": "project-seg-1", "revision_id": "revision-seg-1",
                        "plan_context_sha256": "c" * 64}

            def _inputs_unchanged(self, project, record):
                return None

            def _record(self, project, record):
                self.recorded = record

            @staticmethod
            def _summarize(record):
                return {"request_id": record["request_id"], "state": record["state"]}

        with tempfile.TemporaryDirectory() as temp:
            project = Path(temp) / "project"
            (project / "edit").mkdir(parents=True)
            (project / "inputs").mkdir()
            (project / "prompts").mkdir()
            (project / "project.json").write_text(
                json.dumps({"execution_profile": "lampstage_expert", "project_id": "project-seg-1",
                            "revision_id": "revision-seg-1"}), encoding="utf-8")
            guide = project / "inputs" / "seg-1-guide.mp4"
            reference = project / "inputs" / "seg-1-reference.png"
            prompt_file = project / "prompts" / "seg-1.txt"
            guide.write_bytes(b"frozen-guide-seg-1")
            reference.write_bytes(b"frozen-reference-seg-1")
            prompt_file.write_bytes(b"seg-1 reviewed prompt")
            import hashlib
            guide_sha = hashlib.sha256(guide.read_bytes()).hexdigest()
            reference_sha = hashlib.sha256(reference.read_bytes()).hexdigest()
            prompt_sha = hashlib.sha256(prompt_file.read_bytes()).hexdigest()
            plan = {
                "schema": "vrd-production-plan@2", "project_id": "project-seg-1",
                "revision_id": "revision-seg-1", "segments": [{
                    "id": "seg-1", "request_duration_s": 6,
                    "prompt": {"file": "prompts/seg-1.txt", "sha256": prompt_sha},
                    "guide_spec": {"source_sha256": guide_sha},
                    "references": [{"asset_id": "reference-seg-1", "role": "product",
                                    "label": "reference", "file": "inputs/seg-1-reference.png",
                                    "sha256": reference_sha}],
                }],
            }
            (project / "edit" / "production-plan.json").write_text(json.dumps(plan), encoding="utf-8")
            prompt = "seg-1 reviewed prompt"
            transport = FakeTransport(guide_sha, reference_sha)
            core = FakeCore(transport)
            before = {"guide": guide.read_bytes(), "reference": reference.read_bytes()}
            core.prepare(project=project, request_id="req-seg-1", segment_id="seg-1", prompt=prompt,
                         motion_file="inputs/seg-1-guide.mp4", motion_asset_id="motion-seg-1",
                         reference_assets=[{"asset_id": "reference-seg-1", "role": "product",
                                            "label": "reference", "file": "inputs/seg-1-reference.png"}],
                         max_platform_credits=10)

            self.assertEqual(len(transport.calls), 1)
            method, path, preview = transport.calls[0]
            self.assertEqual((method, path), ("POST", "/video-calls/preview"))
            self.assertEqual(set(preview), {"motion_asset_id", "reference_assets", "prompt", "duration"})
            self.assertEqual(preview["duration"], 6)
            self.assertEqual(preview["prompt"], prompt)
            self.assertNotIn("delivery_policy", preview)
            self.assertIsNotNone(core.recorded)
            body = core.recorded["body"]
            self.assertEqual(set(body), {"motion_asset_id", "reference_assets", "prompt", "duration",
                                         "request_id", "max_credits"})
            self.assertEqual(body["max_credits"], 10)
            self.assertEqual(body["duration"], 6)
            self.assertEqual(body["prompt"], prompt)
            self.assertNotIn("delivery_policy", body)
            self.assertEqual(core.recorded["inputs"], [
                {"file": "inputs/seg-1-guide.mp4", "sha256": guide_sha},
                {"file": "inputs/seg-1-reference.png", "sha256": reference_sha},
            ])
            self.assertEqual(hashlib.sha256(prompt_file.read_bytes()).hexdigest(), plan["segments"][0]["prompt"]["sha256"])
            self.assertEqual(prompt_file.read_bytes().decode("utf-8"), prompt)
            self.assertEqual(guide.read_bytes(), before["guide"])
            self.assertEqual(reference.read_bytes(), before["reference"])


class SummaryBillingTests(unittest.TestCase):
    def _record(self, *, preview):
        return {
            "request_id": "kids-source-visible-seg-1-v1",
            "segment_id": "seg-1",
            "state": "prepared",
            "request_sha256": "a" * 64,
            "body": {"duration": 6, "prompt": "frozen prompt", "max_credits": 10},
            "inputs": [{"file": "inputs/seg-1-guide.mp4", "sha256": "b" * 64}],
            **({"preview": preview} if preview is not None else {}),
        }

    def test_prepared_preview_maps_quote_without_mutating_request_summary(self):
        record = self._record(preview={"credits": 10, "unit": "platform_credits", "billing_mode": "standard"})
        before = json.loads(json.dumps(record))

        summary = CustomerCalls._summarize(record)

        self.assertEqual(summary["billing"], {
            "status": "available",
            "unit": "platform_credits",
            "quote": 10,
            "current": None,
        })
        self.assertEqual(summary["request_sha256"], before["request_sha256"])
        self.assertEqual(record, before)

    def test_missing_preview_is_unknown_without_token_or_unavailable_defaults(self):
        record = self._record(preview=None)

        summary = CustomerCalls._summarize(record)

        self.assertEqual(summary["billing"]["status"], "unknown")
        self.assertIsNone(summary["billing"]["unit"])
        self.assertIsNone(summary["billing"]["quote"])
        self.assertNotIn("billing_mode", summary["billing"])
        self.assertNotIn("Token", json.dumps(summary, ensure_ascii=False))
        self.assertNotEqual(summary["billing"]["status"], "unavailable")

    def test_new_preview_and_legacy_workflow_have_no_public_billing_mode(self):
        record = self._record(preview={'credits': 10, 'unit': 'platform_credits'})
        record['workflow'] = {'billing_mode': 'standard', 'poll_count': 0}
        self.assertEqual(CustomerCalls._summarize(record)['billing']['quote'], 10)
        self.assertNotIn('billing_mode', workflow.initial(record))
        self.assertNotIn('billing_mode', workflow.merge(record))


class PublicReceiptTests(unittest.TestCase):
    call_id = 'vc_' + 'a' * 64

    def value(self, state='pending', revision=1):
        charged = 10 if state in ('charged', 'refunded') else 0
        refunded = 10 if state == 'refunded' else 0
        return {'id': 'pbr_' + 'b' * 64, 'revision': revision, 'unit': 'platform_credits',
                'state': state, 'charged': charged, 'refunded': refunded, 'net': charged - refunded,
                'debit_id': 'video_call_consume_' + 'c' * 64 if charged else None,
                'refund_id': 'video_call_refund_' + 'c' * 64 if refunded else None,
                'observed_at': '2026-11-17T00:00:00.000Z'}

    def parsed(self, value):
        return receipt.parse_receipt(self.call_id, self.call_id, 'available', value)

    def test_pending_charge_refund_progression_is_accepted_without_billing_mode(self):
        snapshot = None
        for revision, state in enumerate(('pending', 'charged', 'refunded'), 1):
            merged = receipt.merge_receipt(snapshot, self.parsed(self.value(state, revision)))
            self.assertEqual(merged['outcome'], 'changed')
            snapshot = merged['snapshot']
            self.assertEqual(snapshot['receipt']['state'], state)
            self.assertNotIn('billing_mode', snapshot['receipt'])
        self.assertEqual(snapshot['receipt']['net'], 0)

    def test_historical_mode_and_same_revision_merge_with_new_projection(self):
        for state, mode in (('charged', 'standard'), ('no_charge', 'internal_test')):
            with self.subTest(state=state):
                legacy = {**self.value(state), 'billing_mode': mode}
                snapshot = {'call_id': self.call_id, 'receipt_status': 'available',
                            'receipt': legacy, 'last_known': dict(legacy)}
                result = receipt.merge_receipt(snapshot, self.parsed(self.value(state)))
                self.assertEqual(result['outcome'], 'duplicate')
                self.assertNotIn('billing_mode', result['snapshot']['receipt'])

    def test_pending_to_unknown_to_charged_retains_known_facts(self):
        snapshot = receipt.merge_receipt(None, self.parsed(self.value()))['snapshot']
        unknown = self.value('unknown', 2)
        for key in ('charged', 'refunded', 'net', 'debit_id', 'refund_id'):
            unknown[key] = None
        snapshot = receipt.merge_receipt(snapshot, self.parsed(unknown))['snapshot']
        self.assertEqual(snapshot['last_known']['state'], 'pending')
        snapshot = receipt.merge_receipt(snapshot, self.parsed(self.value('charged', 3)))['snapshot']
        self.assertEqual(snapshot['receipt']['charged'], 10)

    def test_invalid_zero_charge_and_refund_facts_are_rejected(self):
        cases = [
            {**self.value(), 'charged': 1, 'net': 1},
            {**self.value(), 'debit_id': 'video_call_consume_' + 'c' * 64},
            {**self.value('no_charge'), 'refunded': 1},
            {**self.value('charged'), 'charged': True},
            {**self.value('charged'), 'net': 9},
            {**self.value('refunded'), 'refund_id': 'video_call_refund_' + 'd' * 64},
            {**self.value('charged'), 'billing_mode': 'internal_test'},
        ]
        for value in cases:
            with self.subTest(value=value), self.assertRaises(receipt.ReceiptError):
                self.parsed(value)

    def test_no_charge_cannot_become_charge_and_settled_facts_cannot_regress(self):
        for before, after in (('no_charge', 'charged'), ('charged', 'pending'),
                              ('refunded', 'charged'), ('pending', 'no_charge')):
            with self.subTest(before=before, after=after):
                snapshot = receipt.merge_receipt(None, self.parsed(self.value(before)))['snapshot']
                with self.assertRaises(receipt.ReceiptError) as raised:
                    receipt.merge_receipt(snapshot, self.parsed(self.value(after, 2)))
                self.assertEqual(raised.exception.code, 'receipt_fact_conflict')

    def test_revision_and_identity_guards_are_preserved(self):
        current = self.parsed(self.value('charged', 2))
        snapshot = receipt.merge_receipt(None, current)['snapshot']
        self.assertEqual(receipt.merge_receipt(snapshot, current)['outcome'], 'duplicate')
        self.assertEqual(receipt.merge_receipt(snapshot, self.parsed(self.value()))['outcome'], 'stale')
        with self.assertRaises(receipt.ReceiptError) as raised:
            receipt.merge_receipt(snapshot, self.parsed(self.value('refunded', 2)))
        self.assertEqual(raised.exception.code, 'receipt_revision_conflict')
        with self.assertRaises(receipt.ReceiptError) as raised:
            receipt.parse_receipt(self.call_id, 'vc_' + 'd' * 64, 'available', self.value())
        self.assertEqual(raised.exception.code, 'receipt_call_mismatch')


class WorkflowLifecycleTests(unittest.TestCase):
    class FakeCalls(CustomerCalls):
        def __init__(self, project, snapshots, *, download_error=None, record=None):
            self.project = project
            self.snapshots = list(snapshots)
            self.download_error = download_error
            self.download_count = 0
            self.poll_count = 0
            self.record = record or {
                "request_id": "req-workflow",
                "segment_id": "seg-1",
                "state": "remote_observed",
                "remote_status": "queued",
                "request_sha256": "a" * 64,
                "body": {"max_credits": 10},
                "preview": {"credits": 10, "unit": "platform_credits", "billing_mode": "standard"},
                "inputs": [],
                "video_call_id": "vc_" + "b" * 64,
            }
            self.record["workflow"] = workflow.merge(self.record)

        def _load(self, _project, _request_id):
            return self.record

        def _record(self, _project, record):
            self.record = record

        def recover(self, _project, _request_id, *, reconcile=False):
            if reconcile:
                raise AssertionError("fake workflow must never reconcile")
            self.poll_count += 1
            if self.snapshots:
                observed = self.snapshots.pop(0)
                self.record.update(observed)
                self.record["workflow"] = workflow.merge(self.record, observed)
                self._record(self.project, self.record)
            return self._summarize(self.record)

        def download(self, _project, _request_id):
            self.download_count += 1
            if self.download_error is not None:
                raise self.download_error
            return {"file_path": "candidates/seg-1/output.mp4", "sha256": "c" * 64,
                    "asset_id": "lampstage-output", "size_bytes": 3855546,
                    "media": {"duration": 6.583333, "width": 720, "height": 1280,
                              "fps": 24.0, "frame_count": 158, "has_audio": True},
                    "candidate_acceptance": "pending_local_review",
                    "generation_authorized": False}

    def _project(self, temp):
        project = Path(temp) / "project"
        project.mkdir()
        (project / "project.json").write_text(
            json.dumps({"execution_profile": "lampstage_expert"}), encoding="utf-8")
        return project

    def _snapshot(self, status, *, reason=None):
        return {"remote_status": status,
                "execution": {"code": "queued" if status in ("queued", "running") else status,
                               "reason_code": reason,
                               "next_action": "download" if status == "completed" else "poll",
                               "poll_after_seconds": 0}}

    def test_queued_running_completed_download_verified(self):
        with tempfile.TemporaryDirectory() as temp:
            project = self._project(temp)
            calls = self.FakeCalls(project, [self._snapshot("queued"), self._snapshot("running"),
                                              self._snapshot("completed")])
            result = calls.follow(project, "req-workflow", max_polls=5, sleep_fn=lambda _: None)
            self.assertEqual(calls.poll_count, 3)
            self.assertEqual(calls.download_count, 1)
            self.assertEqual(result["output"]["sha256"], "c" * 64)
            self.assertEqual(result["provider_status"], "completed")
            self.assertEqual(result["download_status"], "verified")
            self.assertTrue(result["output_verified"])
            self.assertEqual(result["candidate_acceptance"], "pending_local_review")
            self.assertEqual(result["raw_execution"]["next_action"], "download")
            self.assertEqual(result["output_verification"], {
                "file_path": "candidates/seg-1/output.mp4",
                "sha256": "c" * 64,
                "size_bytes": 3855546,
                "duration": 6.583333,
                "width": 720,
                "height": 1280,
                "fps": 24.0,
                "frame_count": 158,
                "has_audio": True,
                "asset_id": "lampstage-output",
            })
            self.assertEqual(calls.record["workflow"]["status"], "output_verified")

    def test_provider_failed_persists_reason_without_download(self):
        with tempfile.TemporaryDirectory() as temp:
            project = self._project(temp)
            calls = self.FakeCalls(project, [self._snapshot("failed", reason="provider_task_failed")])
            result = calls.follow(project, "req-workflow", sleep_fn=lambda _: None)
            self.assertEqual(result["remote_status"], "failed")
            self.assertEqual(calls.record["workflow"]["status"], "provider_failed")
            self.assertEqual(calls.record["workflow"]["failure_code"], "provider_task_failed")
            self.assertIsInstance(calls.record["workflow"]["failure_observed_at"], str)
            self.assertEqual(calls.download_count, 0)

    def test_unknown_stops_without_retry(self):
        with tempfile.TemporaryDirectory() as temp:
            project = self._project(temp)
            calls = self.FakeCalls(project, [self._snapshot("unknown", reason="state_unrecognized")])
            result = calls.follow(project, "req-workflow", sleep_fn=lambda _: None)
            self.assertEqual(result["remote_status"], "unknown")
            self.assertEqual(calls.poll_count, 1)
            self.assertEqual(calls.download_count, 0)

    def test_completed_download_failure_is_persisted_without_retry(self):
        with tempfile.TemporaryDirectory() as temp:
            project = self._project(temp)
            calls = self.FakeCalls(project, [self._snapshot("completed")],
                                   download_error=ApiError("output_hash_mismatch"))
            result = calls.follow(project, "req-workflow", sleep_fn=lambda _: None)
            self.assertEqual(result["output_error"], "output_hash_mismatch")
            self.assertEqual(result["provider_status"], "completed")
            self.assertEqual(result["download_status"], "failed")
            self.assertFalse(result["output_verified"])
            self.assertEqual(result["failure_code"], "output_hash_mismatch")
            self.assertEqual(result["request_id"], "req-workflow")
            self.assertEqual(result["video_call_id"], "vc_" + "b" * 64)
            self.assertEqual(calls.record["workflow"]["status"], "download_failed")
            self.assertEqual(calls.download_count, 1)

    def test_process_restart_resumes_from_persisted_record_and_repeated_follow_is_idempotent(self):
        with tempfile.TemporaryDirectory() as temp:
            project = self._project(temp)
            first = self.FakeCalls(project, [self._snapshot("running")])
            first.follow(project, "req-workflow", max_polls=1, sleep_fn=lambda _: None)
            persisted = copy.deepcopy(first.record)
            second = self.FakeCalls(project, [self._snapshot("completed")], record=persisted)
            output = Path(project) / "candidates/seg-1/output.mp4"
            output.parent.mkdir(parents=True)
            output.write_bytes(b"verified")
            second.record["workflow"] = workflow.merge(second.record)
            second.record["workflow"].update({"status": "output_verified",
                                               "output": {"file_path": "candidates/seg-1/output.mp4",
                                                           "sha256": __import__("hashlib").sha256(b"verified").hexdigest(),
                                                           "asset_id": "lampstage-output",
                                                           "size_bytes": 8,
                                                           "media": {"duration": 1.0, "width": 320,
                                                                     "height": 240, "fps": 24.0,
                                                                     "frame_count": 24, "has_audio": False},
                                                           "candidate_acceptance": "pending_local_review"}})
            result = second.follow(project, "req-workflow", sleep_fn=lambda _: None)
            self.assertEqual(result["output"]["asset_id"], "lampstage-output")
            self.assertEqual(result["download_status"], "verified")
            self.assertTrue(result["output_verified"])
            self.assertEqual(result["candidate_acceptance"], "pending_local_review")
            self.assertEqual(result["output_verification"]["frame_count"], 24)
            self.assertEqual(second.poll_count, 0)
            self.assertEqual(second.download_count, 0)

    def test_existing_output_verified_reprojects_local_media_metadata(self):
        with tempfile.TemporaryDirectory() as temp:
            project = self._project(temp)
            output = Path(project) / "candidates/seg-1/output.mp4"
            output.parent.mkdir(parents=True)
            subprocess.run([
                "ffmpeg", "-v", "error", "-f", "lavfi", "-i",
                "color=c=blue:s=320x240:r=24:d=0.25", "-pix_fmt", "yuv420p",
                "-movflags", "+faststart", "-y", str(output),
            ], check=True, capture_output=True)
            record = {
                "request_id": "req-workflow",
                "segment_id": "seg-1",
                "state": "remote_observed",
                "remote_status": "completed",
                "request_sha256": "a" * 64,
                "body": {"max_credits": 10},
                "preview": {"credits": 10, "unit": "platform_credits", "billing_mode": "standard"},
                "inputs": [],
                "video_call_id": "vc_" + "b" * 64,
                "workflow": {"status": "output_verified", "output": {
                    "file_path": "candidates/seg-1/output.mp4",
                    "sha256": rec.sha256_file(output),
                    "asset_id": "lampstage-output",
                }},
            }
            calls = self.FakeCalls(project, [], record=record)
            result = calls.follow(project, "req-workflow", sleep_fn=lambda _: None)
            self.assertEqual(result["download_status"], "verified")
            self.assertEqual(result["output_verification"]["width"], 320)
            self.assertEqual(result["output_verification"]["height"], 240)
            self.assertEqual(result["output_verification"]["fps"], 24.0)
            self.assertGreater(result["output_verification"]["size_bytes"], 0)
            self.assertEqual(calls.download_count, 0)

    def test_bounded_retry_requires_policy_and_stops_at_limit(self):
        record = {"body": {"delivery_policy": "bounded_retry@1"},
                  "workflow": {"retry": {"attempts": 2}}}
        allowed = workflow.retry_decision(record, provider_status="provider_failed",
                                          budget_remaining=3, attempts_remaining=1,
                                          lease_expires_at="2099-01-01T00:00:00+00:00",
                                          account_ready=True, now=0)
        self.assertTrue(allowed["allowed"])
        record["workflow"]["retry"]["attempts"] = 3
        self.assertEqual(workflow.retry_decision(record, provider_status="provider_failed",
                                                 budget_remaining=3, attempts_remaining=1,
                                                 lease_expires_at="2099-01-01T00:00:00+00:00",
                                                 account_ready=True, now=0)["reason"], "retry_limit_reached")
        self.assertEqual(workflow.retry_decision({"body": {}, "workflow": {}},
                                                 provider_status="provider_failed", budget_remaining=3,
                                                 attempts_remaining=1,
                                                 lease_expires_at="2099-01-01T00:00:00+00:00",
                                                 account_ready=True, now=0)["reason"], "delivery_policy_omitted")

    def test_download_fixture_verifies_bytes_decode_duration_and_dimensions(self):
        class FakeTransport:
            def __init__(self, source):
                self.source = source

            def download(self, _video_call_id, destination):
                shutil.copyfile(self.source, destination)

        class DownloadCore(CallCore):
            def __init__(self, transport, project, record):
                super().__init__(transport, project / "budget")
                self.project = project
                self.record = record

            def _load(self, _project, _request_id):
                return self.record

            def recover(self, _project, _request_id):
                return None

        with tempfile.TemporaryDirectory() as temp:
            project = self._project(temp)
            source = project / "fixture.mp4"
            subprocess.run([
                "ffmpeg", "-v", "error", "-f", "lavfi", "-i",
                "color=c=blue:s=320x240:r=24:d=0.25", "-pix_fmt", "yuv420p",
                "-movflags", "+faststart", "-y", str(source),
            ], check=True, capture_output=True)
            expected_sha = rec.sha256_file(source)
            record = {
                "request_id": "req-download",
                "segment_id": "seg-1",
                "state": "remote_observed",
                "remote_status": "completed",
                "video_call_id": "vc_" + "d" * 64,
                "output_sha256": expected_sha,
                "request_sha256": "a" * 64,
                "body": {},
                "inputs": [],
                "workflow": {"status": "completed"},
            }
            core = DownloadCore(FakeTransport(source), project, record)
            result = core.download(project, "req-download")
            output = Path(result["file_path"])
            metadata = rec.probe(output)
            visual = next(stream for stream in metadata["streams"] if stream.get("codec_type") == "video")
            self.assertEqual(result["sha256"], expected_sha)
            self.assertEqual(result["size_bytes"], output.stat().st_size)
            self.assertEqual(result["media"]["width"], 320)
            self.assertEqual(result["media"]["height"], 240)
            self.assertEqual(result["media"]["fps"], 24.0)
            self.assertGreater(result["media"]["duration"], 0)
            self.assertEqual((visual["width"], visual["height"]), (320, 240))
            self.assertGreater(float(metadata["format_duration"]), 0)
            self.assertEqual(rec.sha256_file(output), expected_sha)


if __name__ == "__main__":
    unittest.main()

