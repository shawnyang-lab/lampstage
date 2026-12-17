import hashlib
import json
import sys
import tempfile
import unittest
from pathlib import Path


SOURCE = Path(__file__).resolve().parents[1] / "lampstage-creative-expert/scripts/vrd-customer"
sys.path.insert(0, str(SOURCE))

import review_contract as rc  # noqa: E402
import source_audio_scope as scope  # noqa: E402
import source_bindings as sb  # noqa: E402


class DynamicSourceAudioScopeTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.project = Path(self.temp.name)
        self.project_id = "project-arbitrary"
        self.revision_id = "revision-arbitrary"
        self.source_bytes = b"synthetic-source"
        source = self.project / "inputs/reference.mp4"
        source.parent.mkdir(parents=True, exist_ok=True)
        source.write_bytes(self.source_bytes)
        source_sha = hashlib.sha256(self.source_bytes).hexdigest()
        probe = {
            "schema": "vrd-source-probe@1",
            "project_id": self.project_id,
            "revision_id": self.revision_id,
            "source_sha256": source_sha,
            "media": {"streams": [
                {"codec_type": "video", "duration": "3.0"},
                {"codec_type": "audio", "duration": "3.0"},
            ], "format_duration": "3.0"},
            "full_decode": "pass",
        }
        evidence_path = self.project / "evidence/source-probe.json"
        evidence_path.parent.mkdir(parents=True, exist_ok=True)
        evidence_path.write_text(json.dumps(probe), encoding="utf-8")
        evidence = rc.evidence_item(self.project, "evidence/source-probe.json", "technical_report")
        self.plan = {
            "schema": "vrd-production-plan@2",
            "project_id": self.project_id,
            "revision_id": self.revision_id,
            "source_duration_s": 3.0,
            "source": {"file": "inputs/reference.mp4", "sha256": source_sha},
            "source_review": {
                "status": "complete",
                "visual_method": "normal_playback",
                "observed_ranges_s": [[0, 3.0]],
                "audio_requirement": "audio_not_required",
                "audio_result": "audio_present_unverified",
                "audio_scope": evidence,
                "reviewed_at": "2026-11-26T10:00:00+08:00",
                "reviewer": {"kind": "agent", "id": "reviewer", "method": "technical"},
                "evidence": [evidence],
            },
        }
        (self.project / "project.json").write_text(json.dumps({
            "project_id": self.project_id,
            "revision_id": self.revision_id,
            "execution_profile": "lampstage_expert",
        }), encoding="utf-8")
        self.media = {"streams": [
            {"codec_type": "video"}, {"codec_type": "audio"},
        ]}

    def test_arbitrary_project_and_revision_are_valid(self):
        self.assertTrue(scope.valid(self.project, self.plan, self.media))
        self.assertTrue(sb.source_review_valid(self.project, self.plan, self.media))

    def test_old_unknown_audio_fact_is_not_promoted(self):
        self.plan["source_review"]["audio_result"] = "unknown"
        self.assertFalse(scope.valid(self.project, self.plan, self.media))

    def test_source_copy_technical_verified_is_allowed_with_current_evidence(self):
        self.plan["source_review"]["audio_result"] = "source_copy_technical_verified"
        self.assertTrue(scope.valid(self.project, self.plan, self.media))

    def test_identity_or_evidence_change_is_rejected(self):
        self.plan["project_id"] = "other-project"
        self.assertFalse(scope.valid(self.project, self.plan, self.media))


if __name__ == "__main__":
    unittest.main()
