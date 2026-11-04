from __future__ import annotations
import json
import tempfile
import unittest
from pathlib import Path
from scripts.providers.registry import route, load_registry
from scripts.planning.pilot_gate import validate_plan
from scripts.project.isolation import create_run_scope, snapshot_tree, verify_dry_run_unchanged
from scripts.project.state_machine import Lifecycle
from scripts.project.versioning import sha256_file
from scripts.media.local_media import inspect_media, write_placeholder_manifest
from scripts.review.qa import run_qa

class EngineQualityTests(unittest.TestCase):
    def test_provider_route_prefers_local_and_detects_duration(self):
        local = route({"operation": "reverse", "input_kinds": ["video"]})
        self.assertEqual(local.provider, "local.ffmpeg")
        for duration in range(5, 16):
            decision = route({"operation": "generate", "duration": duration, "input_kinds": ["reference_video"], "requires_reference": True})
            self.assertEqual(decision.provider, "lampstage.video")
        for duration in (4, 16, 5.5, -1, float("nan"), float("inf"), True, "5"):
            decision = route({"operation": "generate", "duration": duration, "input_kinds": ["reference_video"], "requires_reference": True})
            self.assertFalse(decision.ok)

    def test_pilot_gate_duration_input_and_capability(self):
        with tempfile.TemporaryDirectory() as tmp:
            report = validate_plan({"duration_ratio_max": 1.15, "scenes": [{"id": "seg01", "duration": 6, "source_duration": 5, "operation": "generate", "input_kinds": ["reference_video"], "inputs": [{"kind": "reference_video", "path": str(Path(tmp) / "missing.mp4")}]}]})
        self.assertFalse(report.ready)
        codes = {issue.code for issue in report.issues}
        self.assertIn("duration_ratio_exceeded", codes)
        self.assertIn("input_missing", codes)

    def test_unverified_provider_requires_pilot_before_execution(self):
        report = validate_plan({"scenes": [{"id": "seg01", "duration": 6, "operation": "generate", "input_kinds": ["reference_video"], "requires_reference": True}], "duration_ratio_max": 1.15}, check_paths=False)
        self.assertTrue(report.ready)
        self.assertFalse(report.execution_ready)
        self.assertIn("provider_unverified", {issue.code for issue in report.warnings()})
        mismatch = validate_plan({"scenes": [{"id": "unsupported", "duration": 5, "operation": "teleport", "input_kinds": ["reference_video"]}]}, check_paths=False)
        self.assertFalse(mismatch.ready)
        self.assertIn("capability_mismatch", {issue.code for issue in mismatch.issues})

    def test_pilot_rejects_string_duration_before_any_execution(self):
        report = validate_plan({"scenes": [{"id": "string-duration", "duration": "5", "operation": "generate", "input_kinds": ["reference_video"], "requires_reference": True}]}, check_paths=False)
        self.assertFalse(report.ready)
        self.assertIn("duration_invalid", {issue.code for issue in report.issues})

    def test_dry_run_isolated_from_formal_snapshot(self):
        with tempfile.TemporaryDirectory() as tmp:
            project = Path(tmp); formal = create_run_scope(project, "r1", dry_run=False)
            formal_file = formal.output_dir / "candidate.mp4"; formal_file.write_bytes(b"formal")
            before = snapshot_tree(project / "runs" / "formal")
            dry = create_run_scope(project, "r1", dry_run=True)
            (dry.output_dir / "mock.json").write_text("{}", encoding="utf-8")
            after = snapshot_tree(project / "runs" / "formal")
            self.assertTrue(verify_dry_run_unchanged(before, after))
            self.assertNotEqual(formal.output_dir, dry.output_dir)

    def test_state_machine_and_hash_version(self):
        state = Lifecycle().transition("prepared").transition("queued").transition("running").transition("completed")
        self.assertEqual(state.state, "completed")
        with self.assertRaises(ValueError): state.transition("failed")
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "a.bin"; path.write_bytes(b"abc")
            self.assertEqual(len(sha256_file(path)), 64)

    def test_local_probe_placeholder_and_qa_layers(self):
        with tempfile.TemporaryDirectory() as tmp:
            output = write_placeholder_manifest(Path(tmp) / "placeholder.json", operation="cut", inputs=[])
            self.assertTrue(inspect_media(output, use_ffprobe=False).exists)
            report = run_qa(output)
            # placeholder不是视频；探针失败须保留技术失败，其余内容无证据仍未知。
            self.assertEqual(report.overall, "fail")
            self.assertNotEqual(next(layer.status for layer in report.layers if layer.layer == "technical"), "pass")
            self.assertTrue(all(layer.status == "unknown" for layer in report.layers if layer.layer != "technical"))
            self.assertEqual({layer.layer for layer in report.layers}, {"technical", "visual", "action", "audio", "playback", "userAcceptance"})

if __name__ == "__main__": unittest.main(verbosity=2)


