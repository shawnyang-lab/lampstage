"""离线核对 0.2.6-dev Skill 组的声明和 readiness；不连接网络或宿主。"""
from __future__ import annotations

import json
from pathlib import Path
import unittest


ROOT = Path(__file__).resolve().parents[1]
EXPERT = ROOT / "lampstage-creative-expert"
REFS = EXPERT / "skills" / "video-generation" / "references"


class VideoDirectorSkillGroupTests(unittest.TestCase):
    def test_plugin_and_skill_pin_candidate_version(self) -> None:
        plugin = json.loads((EXPERT / ".codebuddy-plugin" / "plugin.json").read_text(encoding="utf-8"))
        skill = (EXPERT / "skills" / "video-generation" / "SKILL.md").read_text(encoding="utf-8")
        self.assertEqual(plugin["version"], "0.12.2-vrd-dev.1")
        self.assertIn("director-contract.md", skill)
        self.assertIn("pilot-preflight.md", skill)

    def test_director_contract_is_offline_bounded(self) -> None:
        contract = json.loads((REFS / "director-contract.json").read_text(encoding="utf-8"))
        self.assertEqual(contract["contractVersion"], "video-production-director@0.2.6-dev")
        self.assertEqual(contract["distribution"]["purpose"], "private_review")
        self.assertTrue(contract["distribution"]["nonDistributable"])
        self.assertFalse(contract["pilotGate"]["offlineOutcome"]["network"])
        self.assertFalse(contract["pilotGate"]["offlineOutcome"]["paid_service"])
        self.assertEqual(contract["pilotGate"]["offlineOutcome"]["acceptance"], "unverified")
        self.assertEqual(contract["providerAdapter"]["transport"], "injected_only")

    def test_required_reference_set_exists(self) -> None:
        for name in (
            "director-contract.md",
            "director-contract.json",
            "component-records.md",
            "local-edit-plans.md",
            "pilot-preflight.md",
            "workbuddy-readiness.md",
        ):
            self.assertTrue((REFS / name).is_file(), name)

    def test_readiness_is_explicitly_unverified(self) -> None:
        readiness = json.loads((ROOT / "validation" / "video-director-skill-group-readiness.json").read_text(encoding="utf-8"))
        self.assertEqual(readiness["executionMode"], "offline")
        self.assertFalse(readiness["network"])
        self.assertFalse(readiness["paidService"])
        self.assertEqual(readiness["acceptance"], "unverified")
        self.assertFalse(readiness["workbuddyOnlineVerified"])
        self.assertFalse(readiness["liveProviderVerified"])
        self.assertFalse(readiness["commercialAcceptance"])


if __name__ == "__main__":
    unittest.main()
