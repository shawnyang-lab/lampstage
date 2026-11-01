from __future__ import annotations

import unittest

from scripts.providers.contract import validate_adapter
from scripts.providers.mock_provider import MockProvider


class ProviderContractTests(unittest.TestCase):
    def test_adapter_contract_reports_missing_recovery_methods(self):
        class IncompleteProvider:
            def getCapability(self):
                return None

            def submit(self, request):
                return {}

            def getStatus(self, call_id):
                return {}

            def cancel(self, call_id):
                return {}

            def normalizeResult(self, status):
                return {}

        report = validate_adapter(IncompleteProvider())
        self.assertFalse(report.valid)
        self.assertEqual(report.missing_methods, ("prepare", "recover", "download"))

    def test_mock_provider_is_offline_and_recoverable(self):
        provider = MockProvider()
        self.assertTrue(validate_adapter(provider).valid)
        capability = provider.getCapability()
        self.assertEqual(capability.availability, "local")
        prepared = provider.prepare({"request_hash": "abc123", "operation": "generate"})
        self.assertTrue(prepared["prepared"])
        receipt = provider.submit(prepared)
        self.assertEqual(receipt["status"], "completed")
        self.assertFalse(receipt["network"])
        status = provider.getStatus(receipt["remote_call_id"])
        self.assertEqual(status["status"], "completed")
        self.assertEqual(provider.recover(receipt["remote_call_id"])["status"], "completed")
        self.assertFalse(provider.download(receipt["remote_call_id"])["downloaded"])
        self.assertEqual(provider.normalizeResult(status)["artifact_refs"], [])

    def test_unknown_call_does_not_become_success(self):
        provider = MockProvider()
        status = provider.getStatus("missing")
        self.assertEqual(status["status"], "unknown")
        self.assertEqual(provider.recover("missing")["status"], "unknown")
        self.assertEqual(provider.download("missing")["status"], "unknown")


if __name__ == "__main__":
    unittest.main(verbosity=2)
