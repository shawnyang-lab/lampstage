"""合成证据门禁回归；不代表真实视频或人工审阅成功。"""
from __future__ import annotations
import copy
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase, main
from unittest.mock import patch
from scripts.media.local_media import MediaInspection
from scripts.media.delivery import promotion_issues, promote_candidate
from scripts.review.qa import run_qa
from scripts.review.delivery import promote

NAMES = ("technical", "visual", "action", "audio", "playback", "userAcceptance")

from tests.qa_fixtures import evidence_report

class EvidenceGuardTests(TestCase):
    def setUp(self):
        self.tmp = TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.media = self.root / "synthetic.mp4"
        self.media.write_bytes(b"synthetic media; probe explicitly mocked")
        self.note = self.root / "synthetic-review.txt"
        self.note.write_text("Synthetic fixture, no real video reviewed", encoding="utf-8")
        self.qa = evidence_report(self.media, self.note)
        self.info = MediaInspection(str(self.media), True, self.media.stat().st_size,
                                    self.qa["sha256"], "video/mp4", "mp4", 2, 720, 1280, 30, True)
        self.probe = patch("scripts.review.qa.inspect_media", return_value=self.info)
        self.probe.start()
        self.addCleanup(self.probe.stop)

    def candidate(self, qa=None):
        return {"clips": [{"id": "clip1", "path": str(self.media), "sha256": self.qa["sha256"],
                           "version": "v1", "qa": self.qa if qa is None else qa}]}

    def test_nonempty_fail_object_is_not_pass(self):
        report = run_qa(self.media, {"visual": {"status": "fail"}, "action": {"status": "fail"},
                                     "acceptance": {"status": "rejected"}}, "v1")
        self.assertFalse(any(x.status == "pass" for x in report.layers if x.layer in ("visual", "action", "acceptance", "userAcceptance")))

    def test_user_rejection_blocks_both_entrypoints(self):
        self.qa["layers"]["userAcceptance"]["status"] = "rejected"
        self.assertTrue(promotion_issues(self.candidate()))
        with self.assertRaises(ValueError):
            promote(self.media, self.root / "out.mp4", qa=self.qa)
        self.assertFalse((self.root / "out.mp4").exists())

    def test_missing_illegal_unknown_and_skipped_never_promote(self):
        for status in (None, "unknown", "pending", "skipped", "nonsense", True):
            with self.subTest(status=status):
                self.qa["layers"]["action"]["status"] = status
                self.assertTrue(promotion_issues(self.candidate(), required_layers=(), allow_unknown=True))

    def test_probe_error_blocks_technical_even_with_pass_evidence(self):
        bad = copy.copy(self.info)
        object.__setattr__(bad, "errors", ("ffprobe_failed",))
        with patch("scripts.review.qa.inspect_media", return_value=bad):
            report = run_qa(self.media, self.qa, "v1")
            self.assertNotEqual(next(x.status for x in report.layers if x.layer == "technical"), "pass")
            self.assertTrue(promotion_issues(self.candidate()))

    def test_nonempty_file_and_audio_stream_are_not_playback_or_listening(self):
        report = run_qa(self.media, version="v1")
        for name in ("audio", "playback"):
            self.assertEqual(next(x.status for x in report.layers if x.layer == name), "unknown")

    def test_missing_or_wrong_clip_hash_blocks(self):
        for digest in (None, "", "0" * 64, "xyz"):
            with self.subTest(digest=digest):
                c = self.candidate()
                c["clips"][0]["sha256"] = digest
                self.assertTrue(promotion_issues(c))

    def test_missing_or_mismatched_review_bindings_block(self):
        for field, bad in (("sha256", "0" * 64), ("version", "other"), ("artifact", str(self.note)),
                           ("reviewer", ""), ("reviewedAt", "yesterday"), ("reviewedAt", "2026-11-03T12:00:00"),
                           ("evidenceRefs", []), ("evidenceRefs", [str(self.root / "absent")])):
            with self.subTest(field=field, bad=bad):
                q = copy.deepcopy(self.qa)
                q["layers"]["visual"][field] = bad
                self.assertTrue(promotion_issues(self.candidate(q)))

    def test_action_requires_event_and_positive_interval(self):
        for events in ([], [{"eventId": "A1", "start": 1, "end": 1}], [{"start": 0, "end": 1}]):
            with self.subTest(events=events):
                self.qa["layers"]["action"]["events"] = events
                self.assertTrue(promotion_issues(self.candidate()))

    def test_external_pass_array_cannot_override_actual_fail(self):
        qa = {"layers": [{"layer": n if n != "userAcceptance" else "acceptance", "status": "pass"} for n in NAMES],
              "visual": {"status": "fail"}, "acceptance": {"status": "rejected"}}
        with self.assertRaises(ValueError):
            promote(self.media, self.root / "out.mp4", qa=qa)
        self.assertFalse((self.root / "out.mp4").exists())

    def test_legacy_array_alias_preserves_rejection(self):
        q = copy.deepcopy(self.qa)
        q["layers"] = [dict(v, layer="acceptance" if k == "userAcceptance" else k) for k, v in q["layers"].items()]
        q["layers"][-1]["status"] = "rejected"
        report = run_qa(self.media, q, "v1")
        self.assertNotEqual(report.overall, "pass")
        self.assertTrue(promotion_issues(self.candidate(q)))

    def test_conflicting_alias_cannot_hide_rejection(self):
        self.qa["layers"]["acceptance"] = {"status": "rejected"}
        self.assertTrue(promotion_issues(self.candidate()))

    def test_subcheck_failure_cannot_hide_behind_layer_pass(self):
        self.qa["layers"]["visual"]["checks"] = {"identity": "fail"}
        self.assertTrue(promotion_issues(self.candidate()))

    def test_malformed_checks_are_unverified_without_crashing(self):
        self.qa["layers"]["visual"]["checks"] = "not an object"
        self.assertTrue(promotion_issues(self.candidate()))

    def test_nonpass_and_missing_layer_block_each_entrypoint(self):
        for name in NAMES:
            for bad in ("fail", "unknown", "pending", "skipped", "garbage", None):
                with self.subTest(layer=name, bad=bad):
                    q = copy.deepcopy(self.qa)
                    q["layers"][name]["status"] = bad
                    with self.assertRaises(ValueError):
                        promote(self.media, self.root / "out.mp4", qa=q, version="v1")
                    self.assertTrue(promotion_issues(self.candidate(q), required_layers=(), allow_unknown=True))
        for name in NAMES:
            with self.subTest(missing=name):
                q = copy.deepcopy(self.qa)
                del q["layers"][name]
                self.assertTrue(promotion_issues(self.candidate(q)))

    def test_current_file_hash_cannot_be_replaced_by_stale_probe_hash(self):
        self.media.write_bytes(b"changed after the recorded review")
        self.assertTrue(promotion_issues(self.candidate()))

    def test_legacy_complete_array_is_readable_without_semantic_loss(self):
        q = copy.deepcopy(self.qa)
        q["layers"] = [dict(v, layer="acceptance" if k == "userAcceptance" else k) for k, v in q["layers"].items()]
        self.assertFalse(promotion_issues(self.candidate(q)))
        q["layers"][2]["status"] = "unknown"
        self.assertTrue(promotion_issues(self.candidate(q)))

    def test_serialized_legacy_report_matches_canonical_schema_fields(self):
        import json
        schema = json.loads((Path(__file__).resolve().parents[2] / "schemas/qa.schema.json").read_text(encoding="utf-8"))
        q = copy.deepcopy(self.qa)
        q["layers"] = [dict(v, layer="acceptance" if k == "userAcceptance" else k) for k, v in q["layers"].items()]
        data = run_qa(self.media, q, "v1").to_dict()
        self.assertEqual(set(data), set(schema["required"]))
        self.assertEqual(set(data["layers"]), set(schema["properties"]["layers"]["required"]))
        allowed = set(schema["$defs"]["check"]["properties"])
        self.assertTrue(all(set(layer) <= allowed for layer in data["layers"].values()))

    def test_schema_validation_with_existing_optional_validator(self):
        import importlib.util
        import json
        if importlib.util.find_spec("jsonschema") is None:
            self.skipTest("optional existing jsonschema is unavailable; no dependency installed")
        from jsonschema import Draft202012Validator, FormatChecker
        schema = json.loads((Path(__file__).resolve().parents[2] / "schemas/qa.schema.json").read_text(encoding="utf-8"))
        Draft202012Validator.check_schema(schema)
        validator = Draft202012Validator(schema, format_checker=FormatChecker())
        validator.validate(run_qa(self.media, self.qa, "v1").to_dict())
        validator.validate(run_qa(self.media, version=None).to_dict())
        invalid = run_qa(self.media, self.qa, "v1").to_dict()
        del invalid["layers"]["action"]["events"]
        self.assertTrue(list(validator.iter_errors(invalid)))

    def test_unrelated_metadata_is_not_emitted_outside_schema(self):
        self.qa["layers"]["visual"]["legacyMetadata"] = "retained only in input archive"
        serialized = run_qa(self.media, self.qa, "v1").to_dict()
        self.assertNotIn("legacyMetadata", serialized["layers"]["visual"])

    def test_cli_promote_cannot_bypass_rejected_user(self):
        import json
        from scripts.cli import main as cli_main
        self.qa["layers"]["userAcceptance"]["status"] = "rejected"
        candidate = self.root / "candidate.json"
        candidate.write_text(json.dumps(self.candidate()), encoding="utf-8")
        with self.assertRaises(ValueError):
            cli_main(["promote", str(candidate), str(self.root / "result.json")])
        self.assertFalse((self.root / "result.json").exists())

    def duplicate_acceptance_file(self):
        import json
        raw = json.dumps(self.candidate())
        raw = raw.replace('"userAcceptance": ', '"userAcceptance": {"status": "rejected"}, "userAcceptance": ', 1)
        candidate = self.root / "duplicate-candidate.json"
        candidate.write_text(raw, encoding="utf-8")
        return candidate

    def test_json_file_duplicate_rejection_cannot_be_folded_into_pass(self):
        candidate = self.duplicate_acceptance_file()
        with self.assertRaisesRegex(ValueError, "duplicate JSON object key"):
            promotion_issues(candidate)
        with self.assertRaisesRegex(ValueError, "duplicate JSON object key"):
            promote_candidate(candidate, self.root / "result.json")
        self.assertFalse((self.root / "result.json").exists())

    def test_cli_rejects_duplicate_json_keys_before_promotion(self):
        from scripts.cli import main as cli_main
        with self.assertRaisesRegex(ValueError, "duplicate JSON object key"):
            cli_main(["promote", str(self.duplicate_acceptance_file()), str(self.root / "result.json")])
        self.assertFalse((self.root / "result.json").exists())

    def test_file_rejects_any_duplicate_key_at_any_object_depth(self):
        import json
        normal = json.dumps(self.candidate())
        payloads = [
            '{"unused": 1, "unused": 1, ' + normal[1:],
            '{"metadata": {"unused": 1, "unused": 2}, ' + normal[1:],
            '{"metadata": [{"key": 1, "key": 2}], ' + normal[1:],
            '{"metadata": {"userAcceptance": 1, "user\\u0041cceptance": 2}, ' + normal[1:],
        ]
        for raw in payloads:
            with self.subTest(raw=raw[:75]):
                candidate = self.root / "duplicate-anywhere.json"
                candidate.write_text(raw, encoding="utf-8")
                with self.assertRaisesRegex(ValueError, "duplicate JSON object key"):
                    promotion_issues(candidate)

    def test_unique_key_json_file_remains_promotable(self):
        import json
        candidate = self.root / "unique-candidate.json"
        candidate.write_text(json.dumps(self.candidate()), encoding="utf-8")
        self.assertFalse(promotion_issues(candidate))
        self.assertTrue(promote_candidate(candidate, self.root / "result.json").exists())

    def test_action_event_beyond_probed_duration_is_not_pass(self):
        for start, end in ((100, 101), (1, 2.000001)):
            with self.subTest(start=start, end=end):
                self.qa["layers"]["action"]["events"] = [{"eventId": "outside-video", "start": start, "end": end}]
                report = run_qa(self.media, self.qa, "v1")
                self.assertNotEqual(next(x.status for x in report.layers if x.layer == "action"), "pass")
                self.assertTrue(promotion_issues(self.candidate()))
                with self.assertRaises(ValueError):
                    promote(self.media, self.root / "out.mp4", qa=self.qa, version="v1")
        self.assertFalse((self.root / "out.mp4").exists())

    def test_action_event_end_equal_to_duration_is_valid(self):
        self.qa["layers"]["action"]["events"] = [{"eventId": "ends-at-boundary", "start": 1, "end": 2}]
        self.assertEqual(run_qa(self.media, self.qa, "v1").overall, "pass")
        self.assertFalse(promotion_issues(self.candidate()))
        self.assertTrue(promote(self.media, self.root / "out.mp4", qa=self.qa, version="v1").exists())

    def test_action_with_no_finite_positive_media_duration_is_unknown(self):
        from dataclasses import replace
        for duration in (None, 0, -1, float("nan"), float("inf"), float("-inf"), True):
            with self.subTest(duration=duration):
                with patch("scripts.review.qa.inspect_media", return_value=replace(self.info, duration=duration)):
                    report = run_qa(self.media, self.qa, "v1")
                    self.assertEqual(next(x.status for x in report.layers if x.layer == "action"), "unknown")
                    self.assertTrue(promotion_issues(self.candidate()))

    def test_action_event_nan_and_infinity_are_unverified(self):
        for start, end in ((float("nan"), 1), (0, float("nan")),
                           (float("-inf"), 1), (0, float("inf"))):
            with self.subTest(start=start, end=end):
                self.qa["layers"]["action"]["events"] = [{"eventId": "non-finite", "start": start, "end": end}]
                self.assertTrue(promotion_issues(self.candidate()))
                self.assertNotEqual(run_qa(self.media, self.qa, "v1").overall, "pass")

    def test_nonfinite_event_in_json_file_is_also_blocked(self):
        import json
        for end in (float("nan"), float("inf")):
            with self.subTest(end=end):
                self.qa["layers"]["action"]["events"] = [{"eventId": "nonfinite-file", "start": 0, "end": end}]
                candidate = self.root / "nonfinite-event.json"
                # 默认Python编码器允许此非标准JSON；文件门禁仍不得通过。
                candidate.write_text(json.dumps(self.candidate()), encoding="utf-8")
                self.assertTrue(promotion_issues(candidate))
                with self.assertRaises(ValueError):
                    promote_candidate(candidate, self.root / "result.json")
        self.assertFalse((self.root / "result.json").exists())

    def test_valid_bound_evidence_promotes_and_roundtrips(self):
        report = run_qa(self.media, self.qa, "v1")
        self.assertEqual(report.overall, "pass")
        self.assertIsInstance(report.to_dict()["layers"], dict)
        self.assertFalse(promotion_issues(self.candidate(report.to_dict())))
        out = promote_candidate(self.candidate(report.to_dict()), self.root / "result.json")
        self.assertTrue(out.exists())
        # 同一证据门禁用于直接媒体晋升。
        out2 = promote(self.media, self.root / "out.mp4", qa=report.to_dict(), version="v1")
        self.assertEqual(out2.read_bytes(), self.media.read_bytes())

if __name__ == "__main__":
    main(verbosity=2)
