from __future__ import annotations

import tempfile
import unittest
import hashlib
import json
from pathlib import Path

from scripts.integration.workbuddy import assess_workbuddy_integration, validate_workbuddy_manifest


class WorkBuddyIntegrationTests(unittest.TestCase):
    def _root(self) -> Path:
        root = Path(tempfile.mkdtemp())
        (root / "project.json").write_text("{}", encoding="utf-8")
        (root / "SKILL.md").write_text("# local skill\n", encoding="utf-8")
        return root

    def test_offline_mode_is_ready_without_connector_credentials(self):
        report = assess_workbuddy_integration(self._root(), execution_mode="offline")
        self.assertEqual(report.status, "ready")
        self.assertEqual(report.connector_status, "offline_ready")
        self.assertFalse(report.secret_checked)

    def test_live_mode_distinguishes_missing_credentials(self):
        report = assess_workbuddy_integration(
            self._root(), execution_mode="live", connector_state={"configured": False}
        )
        self.assertEqual(report.status, "blocked")
        self.assertEqual(report.connector_status, "not_configured")
        self.assertIn("credential_not_configured", {check.code for check in report.checks})

    def test_live_mode_preserves_auth_network_and_provider_failures(self):
        cases = (
            ({"configured": True, "authenticated": False}, "auth_failed"),
            ({"configured": True, "authenticated": True, "network_error": True}, "network_failed"),
            ({"configured": True, "authenticated": True, "provider_rejected": True}, "provider_rejected"),
        )
        for connector_state, expected in cases:
            with self.subTest(expected=expected):
                report = assess_workbuddy_integration(
                    self._root(), execution_mode="live", connector_state=connector_state
                )
                self.assertEqual(report.status, "blocked")
                self.assertEqual(report.connector_status, expected)

    def test_missing_project_entry_is_blocked(self):
        root = Path(tempfile.mkdtemp())
        (root / "SKILL.md").write_text("# local skill\n", encoding="utf-8")
        report = assess_workbuddy_integration(root, execution_mode="offline")
        self.assertEqual(report.status, "blocked")
        self.assertIn("project_missing", {check.code for check in report.checks})

    def test_project_and_skill_roots_can_be_separate(self):
        project_root = Path(tempfile.mkdtemp())
        (project_root / "project.json").write_text("{}", encoding="utf-8")
        skill_root = Path(tempfile.mkdtemp())
        (skill_root / "SKILL.md").write_text("# local skill\n", encoding="utf-8")
        report = assess_workbuddy_integration(
            project_root, skill_root=skill_root, execution_mode="offline"
        )
        self.assertEqual(report.status, "ready")

    def _manifest(self, root: Path) -> dict:
        skill = root / "SKILL.md"
        skill.write_text('---\nmetadata:\n  version: "0.2.3-dev"\n---\n', encoding="utf-8")
        digest = hashlib.sha256(skill.read_bytes()).hexdigest()
        return {
            "manifestVersion": "1.0.0",
            "skillName": "video-production-director",
            "skillVersion": "0.2.3-dev",
            "entrypoint": "SKILL.md",
            "files": [{"path": "SKILL.md", "sha256": digest}],
            "runtime": {"python": ">=3.11", "commands": ["python"]},
            "mediaTools": {
                "ffmpeg": {"command": "ffmpeg", "required": False},
                "ffprobe": {"command": "ffprobe", "required": False},
            },
            "supportedModes": ["offline", "dry-run", "live"],
            "credentialPolicy": {
                "source": "host-native",
                "recordedStates": ["configured", "unconfigured"],
                "secretsSerialized": False,
            },
        }

    def test_manifest_validates_version_hash_runtime_and_media_tools(self):
        root = Path(tempfile.mkdtemp())
        report = validate_workbuddy_manifest(self._manifest(root), root)
        self.assertTrue(report.valid)
        self.assertEqual(report.to_dict()["status"], "pass")

    def test_manifest_rejects_stale_hash_and_missing_runtime_declaration(self):
        root = Path(tempfile.mkdtemp())
        manifest = self._manifest(root)
        manifest["files"][0]["sha256"] = "0" * 64
        del manifest["runtime"]["commands"]
        report = validate_workbuddy_manifest(manifest, root)
        self.assertFalse(report.valid)
        codes = {check.code for check in report.checks}
        self.assertIn("manifest_file_hash_mismatch", codes)
        self.assertIn("manifest_runtime_commands_missing", codes)

    def test_readiness_records_only_configured_state_and_never_secret_values(self):
        root = self._root()
        manifest_path = root / "manifest.json"
        manifest_path.write_text(json.dumps(self._manifest(root)), encoding="utf-8")
        report = assess_workbuddy_integration(
            root,
            execution_mode="dry-run",
            connector_state={"configured": True, "secret": "do-not-print"},
            manifest_path=manifest_path,
            require_manifest=True,
        )
        serialized = json.dumps(report.to_dict(), ensure_ascii=False)
        self.assertEqual(report.connector_status, "offline_ready")
        self.assertEqual(report.credential_status, "unconfigured")
        self.assertIn("manifest_valid", {check.code for check in report.checks})
        self.assertNotIn("do-not-print", serialized)

    def test_missing_manifest_blocks_when_required(self):
        report = assess_workbuddy_integration(
            self._root(), execution_mode="offline", require_manifest=True
        )
        self.assertEqual(report.status, "blocked")
        self.assertIn("manifest_missing", {check.code for check in report.checks})


if __name__ == "__main__":
    unittest.main(verbosity=2)
