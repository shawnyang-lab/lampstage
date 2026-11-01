from __future__ import annotations

import contextlib
import io
import json
import tempfile
import unittest
from pathlib import Path

from scripts.cli import main
from scripts.planning.pilot_preflight import (
    build_dry_run_record,
    preflight_pilot,
)


class PilotPreflightTests(unittest.TestCase):
    def _plan(self, root: Path, **overrides):
        reference = root / "reference.mp4"
        reference.write_bytes(b"synthetic-reference")
        plan = {
            "project_id": "project-pilot",
            "execution_mode": "offline",
            "credential_status": "unconfigured",
            "live_authorized": False,
            "rights_authorized": True,
            "budget": {"max_amount": 1.0, "estimated_amount": 0.0, "currency": "USD"},
            "rollback": {"parent_immutable": True, "restore_ref": "result-v3"},
            "stop_conditions": ["capability_mismatch", "budget_exceeded", "transport_failure"],
            "scenes": [
                {
                    "id": "safe-scene",
                    "criticality": "P1",
                    "risk_score": 1,
                    "duration": 5,
                    "operation": "generate",
                    "input_kinds": ["reference_video"],
                    "requires_reference": True,
                    "inputs": [{"kind": "reference_video", "path": str(reference)}],
                },
                {
                    "id": "risk-scene",
                    "criticality": "P0",
                    "risk_score": 10,
                    "duration": 5,
                    "operation": "generate",
                    "input_kinds": ["reference_video"],
                    "requires_reference": True,
                    "inputs": [{"kind": "reference_video", "path": str(reference)}],
                },
            ],
        }
        plan.update(overrides)
        return plan

    def test_selects_highest_risk_scene_and_binds_request_hash(self):
        with tempfile.TemporaryDirectory() as tmp:
            report = preflight_pilot(self._plan(Path(tmp)))
        self.assertTrue(report.ready)
        self.assertTrue(report.dry_run_ready)
        self.assertFalse(report.execution_ready)
        self.assertEqual(report.scene_id, "risk-scene")
        self.assertEqual(report.provider, "lampstage.video")
        self.assertEqual(len(report.request_hash), 64)
        self.assertIn("provider_unverified", {issue.code for issue in report.warnings()})

    def test_missing_input_budget_rights_and_rollback_block_preflight(self):
        with tempfile.TemporaryDirectory() as tmp:
            plan = self._plan(
                Path(tmp),
                rights_authorized=False,
                budget={"max_amount": 1.0, "estimated_amount": 2.0, "currency": "USD"},
                rollback={"parent_immutable": False, "restore_ref": ""},
            )
            plan["scenes"][1]["inputs"][0]["path"] = str(Path(tmp) / "missing.mp4")
            report = preflight_pilot(plan)
        self.assertFalse(report.ready)
        codes = {issue.code for issue in report.issues}
        self.assertIn("input_missing", codes)
        self.assertIn("budget_exceeded", codes)
        self.assertIn("rights_not_authorized", codes)
        self.assertIn("rollback_not_ready", codes)

    def test_live_mode_requires_configured_credentials_and_authorization(self):
        with tempfile.TemporaryDirectory() as tmp:
            report = preflight_pilot(self._plan(Path(tmp), execution_mode="live"))
        self.assertFalse(report.execution_ready)
        codes = {issue.code for issue in report.issues}
        self.assertIn("credential_not_configured", codes)
        self.assertIn("live_authorization_missing", codes)

    def test_explicit_lower_risk_scene_cannot_bypass_highest_risk_selection(self):
        with tempfile.TemporaryDirectory() as tmp:
            report = preflight_pilot(self._plan(Path(tmp), pilot_scene_id="safe-scene"))
        self.assertFalse(report.ready)
        self.assertIn("pilot_not_highest_risk", {issue.code for issue in report.issues})

    def test_dry_run_record_is_explicitly_fake_and_network_free(self):
        with tempfile.TemporaryDirectory() as tmp:
            report = preflight_pilot(self._plan(Path(tmp)))
        record = build_dry_run_record(report, outcome="completed")
        self.assertEqual(record["execution_mode"], "offline")
        self.assertTrue(record["dry_run"])
        self.assertFalse(record["network"])
        self.assertFalse(record["paid_service"])
        self.assertEqual(record["status"], "completed")
        self.assertTrue(record["remote_call_id"].startswith("fake_"))

    def test_cli_prints_preflight_and_fake_outcome_without_writing_files(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            plan_path = root / "pilot.json"
            plan_path.write_text(json.dumps(self._plan(root)), encoding="utf-8")
            output = io.StringIO()
            with contextlib.redirect_stdout(output):
                self.assertEqual(main(["pilot-preflight", str(plan_path), "--dry-run-outcome", "completed"]), 0)
            payload = json.loads(output.getvalue())
        self.assertEqual(payload["preflight"]["scene_id"], "risk-scene")
        self.assertEqual(payload["dryRunRecord"]["network"], False)


if __name__ == "__main__":
    unittest.main(verbosity=2)
