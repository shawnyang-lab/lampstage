from __future__ import annotations

import unittest

from adapters.lampstage.adapter import LampstageAdapter
from scripts.providers.contract import validate_adapter


class FakeTransport:
    def __init__(self, responses=None, errors=None):
        self.responses = responses or {}
        self.errors = errors or {}
        self.calls = []

    def __call__(self, operation, payload):
        self.calls.append((operation, dict(payload)))
        error = self.errors.get(operation)
        if error:
            raise error
        response = self.responses.get(operation, {})
        return dict(response) if isinstance(response, dict) else response


class LampstageAdapterTests(unittest.TestCase):
    def _request(self, **extra):
        request = {
            "operation": "generate",
            "input_refs": [{"id": "ref-01", "version": "1", "hash": {"algorithm": "sha256", "value": "abc"}}],
            "parameters": {"duration": 5, "aspect_ratio": "9:16"},
            "parent_hash": "parent-sha256",
            "attempt": 1,
        }
        request.update(extra)
        return request

    def test_adapter_implements_contract_and_preserves_lineage(self):
        transport = FakeTransport(
            responses={
                "submit": {"status": "queued", "remote_call_id": "ls-01", "network": False, "paid_service": False},
                "status": {"status": "completed", "remote_call_id": "ls-01", "request_hash": "request-hash", "artifact_refs": []},
                "download": {"status": "completed", "remote_call_id": "ls-01", "artifact_refs": []},
            }
        )
        adapter = LampstageAdapter(transport)
        self.assertTrue(validate_adapter(adapter).valid)
        prepared = adapter.prepare(self._request())
        receipt = adapter.submit(prepared)
        self.assertEqual(receipt["status"], "queued")
        self.assertEqual(receipt["request_hash"], prepared["request_hash"])
        self.assertEqual(receipt["parent_hash"], "parent-sha256")
        status = adapter.getStatus("ls-01")
        self.assertEqual(status["status"], "completed")
        recovered = adapter.recover("ls-01")
        self.assertTrue(recovered["recovered"])
        downloaded = adapter.download("ls-01")
        self.assertEqual(downloaded["status"], "completed")
        self.assertEqual([call[0] for call in transport.calls], ["submit", "status", "status", "download"])

    def test_unknown_submit_is_not_resent_during_recovery(self):
        transport = FakeTransport(errors={"submit": RuntimeError("proxy timeout")})
        adapter = LampstageAdapter(transport)
        prepared = adapter.prepare(self._request())
        receipt = adapter.submit(prepared)
        self.assertEqual(receipt["status"], "unknown")
        self.assertEqual(receipt["failure_class"], "transport_failure")
        recovered = adapter.recover(receipt["remote_call_id"])
        self.assertEqual(recovered["status"], "unknown")
        self.assertEqual([call[0] for call in transport.calls], ["submit", "status"])

    def test_retry_limit_is_explicit_and_attempt_is_bound(self):
        adapter = LampstageAdapter(FakeTransport(), max_attempts=2)
        prepared = adapter.prepare(self._request(attempt=3))
        receipt = adapter.submit(prepared)
        self.assertEqual(receipt["status"], "rejected")
        self.assertEqual(receipt["failure_class"], "request_failure")
        self.assertEqual(receipt["attempt"], 3)
        self.assertEqual(receipt["error_code"], "retry_limit_exceeded")

    def test_invalid_duration_is_rejected_before_transport(self):
        transport = FakeTransport()
        adapter = LampstageAdapter(transport)
        for duration in (4, 16, 5.5, -1, float("nan"), float("inf"), True, "5", None):
            with self.assertRaises(ValueError):
                adapter.prepare({**self._request(), "parameters": {"duration": duration}})
        self.assertEqual(transport.calls, [])

    def test_submit_revalidates_external_prepared_duration_before_transport(self):
        transport = FakeTransport(responses={"submit": {"status": "queued", "remote_call_id": "must-not-exist"}})
        adapter = LampstageAdapter(transport)
        prepared = adapter.prepare(self._request())
        for duration in (4, 16, 5.5, True, "5", None):
            with self.subTest(duration=duration):
                receipt = adapter.submit({**prepared, "payload": {"operation": "generate", "parameters": {"duration": duration}}, "request_hash": f"{'a' * 63}{len(transport.calls)}"})
                assert receipt["error_code"] == "invalid_duration"
        assert transport.calls == []

    def test_submit_rejects_operation_mismatch_before_transport(self):
        transport = FakeTransport()
        adapter = LampstageAdapter(transport)
        prepared = adapter.prepare(self._request())
        receipt = adapter.submit({**prepared, "payload": {"operation": "inspect", "parameters": {"duration": 5}}, "request_hash": "b" * 64})
        self.assertEqual(receipt["error_code"], "operation_mismatch")
        self.assertEqual(transport.calls, [])

    def test_submit_rejects_outer_inspect_inner_generate_duration_bypass(self):
        transport = FakeTransport()
        adapter = LampstageAdapter(transport)
        prepared = adapter.prepare(self._request())
        receipt = adapter.submit({**prepared, "operation": "inspect", "payload": {"operation": "generate", "parameters": {"duration": 4}}, "request_hash": "c" * 64})
        self.assertEqual(receipt["error_code"], "operation_mismatch")
        self.assertEqual(transport.calls, [])

    def test_provider_rejection_and_download_failure_keep_distinct_classes(self):
        rejected = FakeTransport(
            responses={
                "submit": {
                    "status": "rejected",
                    "remote_call_id": "ls-rejected",
                    "failure_class": "capability_mismatch",
                    "error_code": "duration_unsupported",
                }
            }
        )
        adapter = LampstageAdapter(rejected)
        receipt = adapter.submit(adapter.prepare(self._request()))
        self.assertEqual(receipt["failure_class"], "capability_mismatch")
        failing_download = LampstageAdapter(FakeTransport(errors={"download": RuntimeError("fake ip") }))
        result = failing_download.download("ls-01")
        self.assertEqual(result["status"], "unknown")
        self.assertEqual(result["failure_class"], "transport_failure")

    def test_normalize_result_drops_provider_private_fields(self):
        adapter = LampstageAdapter(FakeTransport())
        result = adapter.normalizeResult(
            {
                "status": "completed",
                "remote_call_id": "ls-01",
                "artifact_refs": [],
                "provider_private_token": "must-not-leak",
            }
        )
        self.assertNotIn("provider_private_token", result)
        self.assertEqual(result["artifact_refs"], [])


if __name__ == "__main__":
    unittest.main(verbosity=2)
