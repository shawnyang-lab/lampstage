from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path

from scripts.media.delivery import promote_candidate, promotion_issues
from scripts.media.edl import EDLClip, map_time, validate_edl


class MediaPipelineTests(unittest.TestCase):
    def _qa(self):
        return {"overall": "pass", "layers": {name: {"status": "pass"} for name in ("technical", "visual", "action", "audio", "playback")}}

    def test_edl_uses_half_open_source_ranges(self):
        clip = EDLClip("a", "a.mp4", 0, 2, 0, 2)
        self.assertEqual(map_time(clip, 1), 1)
        with self.assertRaises(ValueError):
            map_time(clip, 2)
        self.assertEqual(len(validate_edl([clip])), 1)

    def test_failed_or_missing_candidate_cannot_promote(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            media = root / "clip.bin"
            media.write_bytes(b"candidate")
            candidate = {"clips": [{"id": "a", "path": "clip.bin", "qa": {"overall": "fail", "layers": {"technical": {"status": "fail"}}}}]}
            self.assertTrue(promotion_issues(candidate, media_root=root))
            with self.assertRaises(ValueError):
                promote_candidate(candidate, root / "result.json", media_root=root)

    def test_accepted_candidate_promotes_with_trace(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            media = root / "clip.bin"
            media.write_bytes(b"candidate")
            from hashlib import sha256
            digest = sha256(media.read_bytes()).hexdigest()
            candidate = {"candidateId": "c1", "clips": [{"id": "a", "path": "clip.bin", "sha256": digest, "qa": self._qa()}]}
            output = promote_candidate(candidate, root / "result.json", media_root=root)
            result = json.loads(output.read_text(encoding="utf-8"))
            self.assertEqual(result["kind"], "result")
            self.assertEqual(result["resultStatus"], "accepted")


if __name__ == "__main__":
    unittest.main(verbosity=2)
