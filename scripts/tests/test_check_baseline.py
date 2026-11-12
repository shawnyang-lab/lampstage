import hashlib
from unittest.mock import patch
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
import json
from pathlib import Path


SCRIPT_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SCRIPT_ROOT))

import check_baseline  # noqa: E402


class BaselineCheckTests(unittest.TestCase):
    def test_development_connection_budget_warning_is_non_blocking(self):
        completed = type(
            "Completed",
            (),
            {"returncode": 0, "stdout": b"C3 WARNING process count 2 > stdio entries 1\nRESULT: PASS\n", "stderr": b""},
        )()
        with patch("check_baseline.subprocess.run", return_value=completed) as run:
            check = check_baseline.run_connection_budget("development")

        self.assertEqual(check["status"], "WARNING")
        self.assertEqual(check["exit_code"], 0)
        self.assertIn("--mode", run.call_args.args[0])

    def test_acceptance_connection_budget_failure_remains_blocking(self):
        completed = type(
            "Completed",
            (),
            {"returncode": 1, "stdout": b"C3 FAIL process count 2 > stdio entries 1\nRESULT: FAIL\n", "stderr": b""},
        )()
        with patch("check_baseline.subprocess.run", return_value=completed):
            check = check_baseline.run_connection_budget("acceptance")

        self.assertEqual(check["status"], "FAIL")
        self.assertEqual(check["exit_code"], 1)
    def test_manifest_match_then_minimal_file_change_fails(self):
        with tempfile.TemporaryDirectory() as temp:
            active = Path(temp) / "active"
            active.mkdir()
            payload = active / "scripts" / "entry.py"
            payload.parent.mkdir()
            payload.write_text("print('ok')\n", encoding="utf-8")
            digest = hashlib.sha256(payload.read_bytes()).hexdigest()
            manifest = {
                "entries": [{
                    "path": "lampstage-creative-expert/scripts/entry.py",
                    "sha256": digest,
                }]
            }

            self.assertEqual(check_baseline.compare_manifest(active, manifest)["status"], "PASS")
            payload.write_text("print('changed')\n", encoding="utf-8")
            failure = check_baseline.compare_manifest(active, manifest)
            self.assertEqual(failure["status"], "FAIL")
            self.assertEqual(failure["mismatched"], ["scripts/entry.py"])

    def test_bridge_is_unknown_when_host_is_on_demand_and_excludes_local_upload(self):
        rows = [
            {"ProcessId": 10, "Name": "node.exe", "CommandLine": "lampstage-http.mjs --local-upload-only"},
            {"ProcessId": 11, "Name": "node.exe", "CommandLine": "lampstage-drama"},
        ]
        check = check_baseline.classify_bridge_processes(rows, Path(r"C:\active"))
        self.assertEqual(check["status"], "UNKNOWN")
        self.assertEqual(check["process_count"], 0)

    def test_host_evidence_requires_authenticated_readiness_budget_and_call_record(self):
        evidence = {
            "checked_at": "2026-11-09T12:00:00Z",
            "connection": {"authenticated": True, "private_library": "available", "reference_video": True, "original_images": True},
            "budget": {"max_credits": 20, "committed_credits": 10, "remaining_credits": 10, "video_attempts_used": 1, "video_attempts_remaining": 1},
            "call_record": {"request_id": "req-1", "remote_status": "completed", "execution_next_action": "download"},
        }
        self.assertEqual(
            check_baseline.validate_host_evidence(
                evidence, now=datetime(2026, 11, 9, 12, 0, tzinfo=timezone.utc)
            )["status"],
            "PASS",
        )
        evidence["connection"]["authenticated"] = False
        self.assertEqual(check_baseline.validate_host_evidence(evidence)["status"], "FAIL")

    def test_host_evidence_rejects_stale_and_future_checked_at(self):
        now = datetime(2026, 11, 9, 12, 0, tzinfo=timezone.utc)
        evidence = {
            "checked_at": "2026-11-09T11:00:00Z",
            "connection": {"authenticated": True, "private_library": "available", "reference_video": True, "original_images": True},
            "budget": {"max_credits": 20, "committed_credits": 10, "remaining_credits": 10, "video_attempts_used": 1, "video_attempts_remaining": 1},
            "call_record": {"request_id": "req-1", "remote_status": "completed", "execution_next_action": "download"},
        }
        stale = dict(evidence, checked_at=(now - timedelta(hours=25)).isoformat().replace("+00:00", "Z"))
        stale_check = check_baseline.validate_host_evidence(stale, now=now)
        self.assertEqual(stale_check["status"], "FAIL")
        self.assertIn("超过", stale_check["problems"][0])
        future = dict(evidence, checked_at=(now + timedelta(minutes=1)).isoformat().replace("+00:00", "Z"))
        future_check = check_baseline.validate_host_evidence(future, now=now)
        self.assertEqual(future_check["status"], "FAIL")
        self.assertIn("checked_at 位于未来", future_check["problems"])

    def test_manifest_archive_fingerprint_mismatch_fails(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            archive = root / "package.zip"
            archive.write_bytes(b"archive")
            actual_archive_sha = hashlib.sha256(archive.read_bytes()).hexdigest()
            manifest = root / "package.manifest.json"
            manifest.write_text(json.dumps({"archive": archive.name, "sha256": "0" * 64}), encoding="utf-8")
            actual_manifest_sha = hashlib.sha256(manifest.read_bytes()).hexdigest()
            check = check_baseline.validate_package_fingerprints(
                manifest, archive, actual_manifest_sha, actual_archive_sha
            )
            self.assertEqual(check["status"], "FAIL")
            self.assertIn("manifest.sha256", check["problems"][0])

    def test_missing_host_evidence_produces_unknown_instruction(self):
        instruction = check_baseline.shortest_workbuddy_instruction("C:\\project", "C:\\project\\budget")
        self.assertIn("vrd_check_connection", instruction)
        self.assertIn("vrd_call_record", instruction)
        self.assertIn("不要 prepare", instruction)


if __name__ == "__main__":
    unittest.main()

