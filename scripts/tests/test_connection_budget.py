import unittest
from contextlib import redirect_stdout
from io import StringIO
from unittest.mock import patch

from scripts import check_connection_budget


class ConnectionBudgetProcessTests(unittest.TestCase):
    def test_process_markers_keep_customer_bridge_and_exclude_local_upload(self):
        self.assertTrue(
            check_connection_budget.is_customer_bridge_command(
                "node lampstage-customer-stdio.mjs"
            )
        )
        self.assertFalse(
            check_connection_budget.is_customer_bridge_command(
                "node lampstage-http.mjs --local-upload-only"
            )
        )

    def test_drama_process_is_excluded(self):
        self.assertFalse(
            check_connection_budget.is_customer_bridge_command(
                "node lampstage-drama bridge"
            )
        )

    def test_development_mode_downgrades_process_overage_to_warning(self):
        entries = [
            {
                "name": "lampstage-customer-video",
                "type": "stdio",
                "disabled": False,
                "key_fp": "key",
                "endpoint": "bridge",
            }
        ]
        output = StringIO()
        with patch.object(check_connection_budget, "load_entries", return_value=(entries, None)), patch.object(
            check_connection_budget, "live_processes", return_value=2
        ), redirect_stdout(output):
            exit_code = check_connection_budget.main(["--mode", "development"])

        self.assertEqual(exit_code, 0)
        self.assertIn("C3 WARNING 存活进程 2 > 启用的 stdio 条目 1", output.getvalue())
        self.assertIn("RESULT: PASS", output.getvalue())

    def test_acceptance_mode_keeps_process_overage_as_failure(self):
        entries = [
            {
                "name": "lampstage-customer-video",
                "type": "stdio",
                "disabled": False,
                "key_fp": "key",
                "endpoint": "bridge",
            }
        ]
        output = StringIO()
        with patch.object(check_connection_budget, "load_entries", return_value=(entries, None)), patch.object(
            check_connection_budget, "live_processes", return_value=2
        ), redirect_stdout(output):
            exit_code = check_connection_budget.main(["--mode", "acceptance"])

        self.assertEqual(exit_code, 1)
        self.assertIn("C3 FAIL 存活进程 2 > 启用的 stdio 条目 1", output.getvalue())
        self.assertIn("RESULT: FAIL", output.getvalue())


if __name__ == "__main__":
    unittest.main()
