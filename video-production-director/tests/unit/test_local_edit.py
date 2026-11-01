from __future__ import annotations

import contextlib
import io
import json
import tempfile
import unittest
from pathlib import Path

from scripts.cli import main
from scripts.media.local_edit import (
    build_local_edit_plan,
    simulate_repair_clip_hashes,
    validate_untouched_hashes,
)


class LocalEditPlanTests(unittest.TestCase):
    def _plan(self, **overrides):
        values = {
            "edit_id": "repair-01",
            "parent_id": "result-01",
            "parent_version": 3,
            "parent_hash": "parent-sha256",
            "child_id": "result-01-repair-01",
            "fps": 30,
            "timeline_duration": 5,
            "edit_start_s": 1.0,
            "edit_end_s": 2.0,
            "region": {"x": 0.1, "y": 0.2, "width": 0.4, "height": 0.5},
            "mask_source": "mask.product-v4",
            "product_lock": {"asset_id": "product.onesie", "rules": ["piece_count", "geometry"]},
            "tracking_status": "verified",
            "tracking_gaps": (),
            "context_before_frames": 3,
            "context_after_frames": 6,
        }
        values.update(overrides)
        return build_local_edit_plan(**values)

    def test_region_and_context_are_normalized_to_frames(self):
        plan = self._plan()
        payload = plan.to_dict()
        self.assertEqual(payload["editRange"]["start_frame"], 30)
        self.assertEqual(payload["editRange"]["end_frame"], 60)
        self.assertEqual(payload["contextRange"]["start_frame"], 27)
        self.assertEqual(payload["contextRange"]["end_frame"], 66)
        self.assertAlmostEqual(payload["contextRange"]["start_s"], 0.9)
        self.assertAlmostEqual(payload["contextRange"]["end_s"], 2.2)
        self.assertEqual(payload["region"], {"x": 0.1, "y": 0.2, "width": 0.4, "height": 0.5})

    def test_invalid_region_and_missing_product_lock_are_rejected(self):
        with self.assertRaises(ValueError):
            self._plan(region={"x": 0.8, "y": 0.1, "width": 0.4, "height": 0.2})
        with self.assertRaises(ValueError):
            self._plan(product_lock=None)

    def test_tracking_gaps_force_unknown_and_block_mask(self):
        plan = self._plan(
            tracking_status="verified",
            tracking_gaps=({"start_s": 1.4, "end_s": 1.6},),
        )
        payload = plan.to_dict()
        self.assertEqual(payload["tracking"]["status"], "unknown")
        self.assertEqual(payload["mask"]["status"], "blocked")

    def test_parent_lineage_creates_new_child_version(self):
        payload = self._plan().to_dict()
        self.assertEqual(payload["child"]["version"], 4)
        self.assertEqual(payload["child"]["parentVersion"], 3)
        self.assertEqual(payload["child"]["parentHash"], "parent-sha256")

    def test_simulated_repair_preserves_unaffected_clip_hashes(self):
        parent = {"clip-a": "hash-a", "clip-b": "hash-b", "clip-c": "hash-c"}
        child = simulate_repair_clip_hashes(parent, changed_clip_id="clip-b", replacement_hash="hash-b-new")
        validate_untouched_hashes(parent, child, changed_clip_ids=("clip-b",))
        self.assertEqual(child["clip-a"], parent["clip-a"])
        self.assertEqual(child["clip-c"], parent["clip-c"])

    def test_cli_prints_plan_without_writing_parent(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            input_path = root / "plan.json"
            source = {
                "edit_id": "repair-cli",
                "parent_id": "result-01",
                "parent_version": 1,
                "parent_hash": "hash-parent",
                "child_id": "result-01-repair",
                "fps": 24,
                "timeline_duration": 3,
                "edit_start_s": 1,
                "edit_end_s": 1.5,
                "region": {"x": 0, "y": 0, "width": 0.5, "height": 0.5},
                "mask_source": "mask-01",
                "product_lock": {"asset_id": "product-01", "rules": ["geometry"]},
            }
            input_path.write_text(json.dumps(source), encoding="utf-8")
            parent = root / "parent.result.json"
            parent.write_text("immutable", encoding="utf-8")
            before = parent.read_bytes()
            output = io.StringIO()
            with contextlib.redirect_stdout(output):
                self.assertEqual(main(["local-edit-plan", str(input_path)]), 0)
            self.assertIn('"kind": "local_edit_plan"', output.getvalue())
            self.assertEqual(parent.read_bytes(), before)


if __name__ == "__main__":
    unittest.main(verbosity=2)
