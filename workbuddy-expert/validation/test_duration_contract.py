import sys
import json
import tempfile
import unittest
from pathlib import Path

SOURCE = Path(__file__).resolve().parent.parent / "lampstage-creative-expert/scripts/vrd-customer"
sys.path.insert(0, str(SOURCE))
SPECIMENS = Path(__file__).resolve().parents[2] / "deliverables/lampstage-desktop-agent-handoff-20261026-v1/reference/test-specimens/python"
sys.path.insert(1, str(SPECIMENS))
from validate_plan import valid_output_duration
import expert_status
import original_call_contract as original
import test_review_contract as reference_fixture


class DurationContractTests(unittest.TestCase):
    def test_accepts_every_integer_platform_duration(self):
        for value in range(5, 16):
            self.assertTrue(valid_output_duration(value))
            self.assertTrue(valid_output_duration(float(value)))

    def test_rejects_out_of_range_non_integer_and_non_numeric_values(self):
        for value in (4, 16, 5.5, -1, float("nan"), float("inf"), True, "5", None):
            self.assertFalse(valid_output_duration(value))

    def test_original_call_entry_accepts_all_new_durations(self):
        refs = [{"asset_id": f"asset-{i}"} for i in range(3)]
        for value in range(5, 16):
            parsed = original.parse_original_input({
                "input_contract": "video-call-input@2", "mode": "original_images",
                "reference_assets": refs, "prompt": "synthetic", "duration": value,
            }, preview=True)
            self.assertEqual(parsed["duration"], value)
        for value in (4, 16, 5.5, True, "5", None):
            with self.assertRaises(original.OriginalCallError):
                original.parse_original_input({
                    "input_contract": "video-call-input@2", "mode": "original_images",
                    "reference_assets": refs, "prompt": "synthetic", "duration": value,
                }, preview=True)

    def test_legacy_four_second_status_keeps_segments_and_is_read_only(self):
        with tempfile.TemporaryDirectory() as tmp:
            project = Path(tmp)
            plan = reference_fixture.plan_fixture(project)
            (project / "edit/production-plan.json").write_text(json.dumps(plan), encoding="utf-8")
            summary = expert_status.summarize(project)
        self.assertTrue(summary["ok"])
        self.assertEqual([segment["segment_id"] for segment in summary["segments"]], ["A"])
        self.assertTrue(summary["legacy_read_only"])
        self.assertFalse(summary["generation_authorized"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
