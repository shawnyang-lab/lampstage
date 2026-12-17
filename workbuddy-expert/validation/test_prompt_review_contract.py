import sys
import unittest
from pathlib import Path
from unittest.mock import patch


SOURCE = Path(__file__).resolve().parents[1] / "lampstage-creative-expert/scripts/vrd-customer"
sys.path.insert(0, str(SOURCE))

import source_bindings as sb  # noqa: E402
import lampstage_call_core as core  # noqa: E402
import lampstage_customer_mcp as customer_mcp  # noqa: E402


class PromptReviewContractTests(unittest.TestCase):
    def test_accepts_line_ending_and_host_folded_whitespace_variants(self):
        self.assertTrue(sb.prompts_equal("第一行\r\n第二行", "第一行\n第二行"))
        self.assertTrue(sb.prompts_equal("第一行\n第二行", "第一行 第二行"))

    def test_accepts_nbsp_and_unicode_content_without_losing_text(self):
        self.assertTrue(sb.prompts_equal("浅蓝色\u00a0床单 😀", "浅蓝色 床单 😀"))

    def test_rejects_semantic_change_and_reports_first_difference(self):
        expected = "左侧拉链闭合"
        actual = "右侧拉链闭合"
        self.assertFalse(sb.prompts_equal(expected, actual))
        detail = sb.prompt_difference(expected, actual)
        self.assertEqual(detail["offset"], 0)
        self.assertTrue(detail["expected_excerpt"])
        self.assertTrue(detail["actual_excerpt"])

    def test_mcp_error_contains_only_safe_prompt_difference_details(self):
        request = {
            "jsonrpc": "2.0",
            "id": 1,
            "method": "tools/call",
            "params": {"name": "vrd_check_connection", "arguments": {}},
        }
        detail = {
            "offset": 0,
            "mode": "exact_and_folded",
            "expected_excerpt": "左侧拉链闭合",
            "actual_excerpt": "右侧拉链闭合",
        }
        with patch.object(
            customer_mcp, "execute",
            side_effect=core.ApiError("prompt_review_mismatch", details=detail),
        ):
            response = customer_mcp.response(request)
        content = response["result"]["structuredContent"]
        self.assertEqual(content["error"], "prompt_review_mismatch")
        self.assertEqual(content["details"], detail)


if __name__ == "__main__":
    unittest.main()
