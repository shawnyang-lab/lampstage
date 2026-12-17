"""Offline synthetic assets for the Stage A product creation compiler."""

import copy
import hashlib
import json
import sys
import tempfile
import unittest
import wave
from unittest.mock import patch
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from product_creation_plan import build_creation_draft


ACTOR = {"id": "FakeAuthor", "kind": "human", "method": "offline fixture"}
STAMP = "2026-10-26T10:00:00+08:00"


class CreationDraftTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self._write_evidence("evidence/fact.txt", b"Synthetic model fact verification")
        self._write_evidence("evidence/author.txt", b"Synthetic FakeAuthor declaration")
        self._write_evidence("evidence/select.txt", b"Synthetic selection declaration")
        self._write_evidence("evidence/review.txt", b"Synthetic external review declaration")
        self.brief = {
            "schema": "vrd-product-brief@1", "version": 1, "product_id": "product-1",
            "model_id": "model-1", "constraints": ["Use only verified model facts"],
            "facts": [
                {"fact_id": "f1", "status": "verified", "text": "Has two buttons", "model_ids": ["model-1"],
                 "source": "Synthetic offline product card", "evidence": [self.ev("evidence/fact.txt", "product_document")],
                 "confirmed_by": ACTOR, "confirmed_at": STAMP},
                {"fact_id": "uncertain", "status": "uncertain", "text": "Might be waterproof", "model_ids": ["model-1"],
                 "source": "Synthetic guess", "evidence": []},
                {"fact_id": "blocked", "status": "prohibited", "text": "Medical claim", "model_ids": ["model-1"],
                 "source": "Synthetic forbidden claim", "evidence": []},
                {"fact_id": "foreign", "status": "verified", "text": "Different model", "model_ids": ["model-2"],
                 "source": "Synthetic other model card", "evidence": [self.ev("evidence/fact.txt", "product_document")],
                 "confirmed_by": ACTOR, "confirmed_at": STAMP},
            ],
        }
        self.concepts = {
            "schema": "vrd-concepts@1", "version": 1, "product_brief": None,
            "concepts": [
                {"concept_id": "c1", "audience": {"kind": "hypothesis", "text": "Commuters"},
                 "hook": {"kind": "hypothesis", "text": "Start your day"}, "value_demo": "Show use", "feasibility": "One location", "fact_ids": ["f1"]},
                {"concept_id": "c2", "audience": {"kind": "hypothesis", "text": "Travelers"},
                 "hook": {"kind": "hypothesis", "text": "Two-button demo"}, "value_demo": "Press controls", "feasibility": "Two shots", "fact_ids": ["f1"]},
            ],
            "selected_concept_id": "c2",
            "selection": {"concept_id": "c2", "mode": "user", "selected_by": ACTOR, "selected_at": STAMP,
                          "evidence": [self.ev("evidence/select.txt", "selection_record")], "delegation": None},
            "authorship": self.authorship({"product_brief": "pending"}),
        }
        self.script = {
            "schema": "vrd-original-script@1", "version": 1, "product_brief": None, "concepts": None,
            "selected_concept_id": "c2", "total_duration_s": 6, "shot_order": ["s1", "s2"],
            "shots": [
                self.shot("s1", [0, 3], ["a1"], ["p1"]),
                self.shot("s2", [3, 6], ["a2"], []),
            ],
            "required_actions": [
                {"action_id": "a1", "description": "Press first button", "fact_ids": ["f1"], "shot_ids": ["s1"]},
                {"action_id": "a2", "description": "Press second button", "fact_ids": ["f1"], "shot_ids": ["s2"]},
            ],
            "selling_points": [{"selling_point_id": "p1", "text": "Two buttons", "fact_ids": ["f1"], "shot_ids": ["s1"]}],
            "voiceover": {"mode": "none", "reason": "Silent demo", "items": []},
            "subtitles": {"mode": "none", "reason": "Visual demo", "items": []},
            "cta": {"mode": "none", "reason": "No call to action", "items": []},
            "audio": {"mode": "none", "reason": "Silent demo"},
            "authorship": self.authorship({"product_brief": "pending", "concepts": "pending"}),
        }

    def _write_evidence(self, path, data):
        target = self.root / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)

    def ev(self, path, kind):
        return {"file": path, "sha256": hashlib.sha256((self.root / path).read_bytes()).hexdigest(), "kind": kind}

    def authorship(self, inputs):
        return {"origin": "synthetic_fixture", "actor": ACTOR, "host": "offline fixture", "created_at": STAMP,
                "inputs": inputs, "evidence": [self.ev("evidence/author.txt", "authoring_record")]}

    def shot(self, ident, window, actions, selling):
        return {"shot_id": ident, "script_window_s": window, "target_duration_s": 3,
                "before_state": "Device idle", "action": "Press button", "after_state": "Device active",
                "character": "no people", "scene": "table", "camera": "close view",
                "product_locks": ["model-1"], "fact_ids": ["f1"],
                "prompt": {"text": "Show a button press", "fact_ids": ["f1"]},
                "required_action_ids": actions, "selling_point_ids": selling,
                "voiceover_ids": [], "subtitle_ids": [], "cta_ids": []}

    def _json(self, name, data):
        raw = json.dumps(data, ensure_ascii=False, allow_nan=False).encode("utf-8")
        (self.root / name).write_bytes(raw)
        return {"file": name, "sha256": hashlib.sha256(raw).hexdigest()}

    def compile(self, review_changes=None):
        b = self._json("product-brief.json", self.brief)
        self.concepts["product_brief"] = b
        self.concepts["authorship"]["inputs"] = {"product_brief": b["sha256"]}
        c = self._json("concepts.json", self.concepts)
        self.script["product_brief"] = b
        self.script["concepts"] = c
        if "authorship" in self.script:
            self.script["authorship"]["inputs"] = {"product_brief": b["sha256"], "concepts": c["sha256"]}
        s = self._json("script.json", self.script)
        checks = {
            "product_brief": ["facts", "evidence", "model_scope"],
            "concepts": ["creative_hypotheses", "fact_usage", "selection"],
            "script": ["factual_claims", "action_coverage", "voiceover", "subtitles", "cta", "audio"],
        }
        reviews = [{"schema": "vrd-creation-review@1", "asset_kind": kind, "asset_sha256": bind["sha256"],
                    "result": "pass", "reviewer": copy.deepcopy(ACTOR), "reviewed_at": STAMP,
                    "evidence": [self.ev("evidence/review.txt", "observation")], "checks": checks[kind]}
                   for kind, bind in (("product_brief", b), ("concepts", c), ("script", s))]
        if review_changes:
            review_changes(reviews)
        return build_creation_draft(self.root, b, c, s, reviews)

    def assert_invalid(self, result):
        self.assertFalse(result["ok"])
        self.assertEqual(result["status"], "invalid")
        self.assertIsNone(result["draft"])
        self.assertFalse(result["generation_authorized"])
        self.assertFalse(result["production_eligible"])

    def test_two_concepts_second_selected_multishot_draft(self):
        result = self.compile()
        self.assertTrue(result["ok"], result["errors"])
        self.assertEqual(result["status"], "draft_ready")
        draft = result["draft"]
        self.assertEqual(draft["selected_concept_id"], "c2")
        self.assertEqual(draft["delivery_order"], ["s1", "s2"])
        self.assertEqual(draft["omitted_segments"], [])
        self.assertEqual(draft["verified_fact_ids"], ["f1"])
        self.assertEqual([x["script_window_s"] for x in draft["segments"]], [[0, 3], [3, 6]])
        self.assertEqual(result["model_api_calls"], "unknown")

    def test_unusable_fact_references(self):
        for fact_id in ("uncertain", "blocked", "foreign", "missing"):
            with self.subTest(fact_id=fact_id):
                self.concepts["concepts"][0]["fact_ids"] = [fact_id]
                self.assert_invalid(self.compile())

    def test_missing_and_changed_evidence(self):
        self.brief["facts"][0]["evidence"] = []
        self.assert_invalid(self.compile())
        self.brief["facts"][0]["evidence"] = [self.ev("evidence/fact.txt", "product_document")]
        (self.root / "evidence/fact.txt").write_bytes(b"tampered")
        self.assert_invalid(self.compile())

    def test_unknown_fields_and_source_contamination(self):
        self.script["shots"][0]["source_window_s"] = [0, 3]
        self.assert_invalid(self.compile())
        del self.script["shots"][0]["source_window_s"]
        self.brief["source_duration_s"] = 6
        self.assert_invalid(self.compile())

    def test_selection_and_delegation(self):
        self.concepts["selected_concept_id"] = None
        self.concepts["selection"] = None
        self.script["selected_concept_id"] = None
        result = self.compile()
        self.assertEqual(result["status"], "needs_review")
        self.assertIsNone(result["draft"])
        self.concepts["selected_concept_id"] = "c9"
        self.assert_invalid(self.compile())
        self.concepts["selected_concept_id"] = "c2"
        self.script["selected_concept_id"] = "c2"
        self.concepts["selection"] = {"concept_id": "c2", "mode": "delegated", "selected_by": ACTOR,
              "selected_at": STAMP, "evidence": [self.ev("evidence/select.txt", "selection_record")],
              "delegation": {"scope": "select_concept", "product_brief_sha256": "0" * 64,
                  "concept_ids": ["c1"], "granted_by": ACTOR, "granted_at": STAMP,
                  "evidence": [self.ev("evidence/select.txt", "selection_record")]}}
        self.assert_invalid(self.compile())

    def test_valid_bound_delegation(self):
        self.concepts["selection"]["mode"] = "delegated"
        self.concepts["selection"]["delegation"] = {
            "scope": "select_concept", "product_brief_sha256": "pending", "concept_ids": ["c2"],
            "granted_by": ACTOR, "granted_at": STAMP,
            "evidence": [self.ev("evidence/select.txt", "selection_record")]}
        original = self._json
        def bind_brief(name, data):
            bound = original(name, data)
            if name == "product-brief.json":
                self.concepts["selection"]["delegation"]["product_brief_sha256"] = bound["sha256"]
            return bound
        self._json = bind_brief
        self.assertEqual(self.compile()["status"], "draft_ready")

    def test_synthetic_author_id_is_not_a_magic_value(self):
        self.concepts["authorship"]["actor"] = {"id": "StageAFakeAuthor", "kind": "agent", "method": "offline fixture"}
        self.script["authorship"]["actor"] = {"id": "StageAFakeAuthor", "kind": "agent", "method": "offline fixture"}
        self.assertEqual(self.compile()["status"], "draft_ready")

    def test_large_integer_is_fixed_invalid_and_bool_is_invalid(self):
        self.script["total_duration_s"] = 10 ** 1000
        result = self.compile()
        self.assert_invalid(result)
        self.assertEqual(result["errors"][0]["location"], "script.total_duration_s")
        self.script["total_duration_s"] = True
        self.assert_invalid(self.compile())
        self.script["total_duration_s"] = 6
        self.assertEqual(self.compile()["status"], "draft_ready")

    def test_returned_draft_does_not_track_caller_review_mutation(self):
        captured = {}
        original = build_creation_draft
        def spy(project, brief, concepts, script, reviews):
            captured["reviews"] = reviews
            return original(project, brief, concepts, script, reviews)
        with patch(__name__ + ".build_creation_draft", spy):
            result = self.compile()
        self.assertEqual(result["status"], "draft_ready")
        self.assertEqual(result["draft"]["review_bindings"][0]["reviewer"]["id"], "FakeAuthor")
        captured["reviews"][0]["reviewer"]["id"] = "ChangedAfterReturn"
        self.assertEqual(result["draft"]["review_bindings"][0]["reviewer"]["id"], "FakeAuthor")

    def test_input_review_mutation_during_read_uses_entry_snapshot(self):
        captured = {}
        original = build_creation_draft
        from product_creation_plan import _Context
        original_read = _Context.read
        def mutate_on_read(context, binding, loc, evidence=False):
            if loc == "product_brief" and "reviews" in captured:
                captured["reviews"][0]["reviewer"]["id"] = "ChangedDuringRead"
            return original_read(context, binding, loc, evidence=evidence)
        def spy(project, brief, concepts, script, reviews):
            captured["reviews"] = reviews
            return original(project, brief, concepts, script, reviews)
        with patch(__name__ + ".build_creation_draft", spy), patch.object(_Context, "read", mutate_on_read):
            result = self.compile()
        self.assertEqual(result["status"], "draft_ready")
        self.assertEqual(result["draft"]["review_bindings"][0]["reviewer"]["id"], "FakeAuthor")

    def test_reviews_missing_stale_failed(self):
        for change in (lambda r: r.pop(), lambda r: r[0].update(asset_sha256="0" * 64),
                       lambda r: r[1].update(result="fail")):
            with self.subTest(change=change):
                result = self.compile(change)
                self.assertEqual(result["status"], "needs_review", result["errors"])
                self.assertIsNone(result["draft"])

    def test_authorship_missing_and_time_errors(self):
        del self.script["authorship"]
        self.assert_invalid(self.compile())
        self.script["authorship"] = self.authorship({"product_brief": "pending", "concepts": "pending"})
        for windows in ([[0, 3], [3.1, 6.1]], [[0, 3], [2.9, 5.9]]):
            self.script["shots"][1]["script_window_s"] = windows[1]
            self.assert_invalid(self.compile())

    def test_missing_shot_action_and_selling_coverage(self):
        self.script["shots"].pop()
        self.assert_invalid(self.compile())
        self.script["shots"].append(self.shot("s2", [3, 6], ["a2"], []))
        self.script["shots"][0]["required_action_ids"] = []
        self.assert_invalid(self.compile())
        self.script["shots"][0]["required_action_ids"] = ["a1"]
        self.script["shots"][0]["selling_point_ids"] = []
        self.assert_invalid(self.compile())

    def test_static_display_shot_needs_no_required_action(self):
        self.script["shots"][1]["action"] = "Static product display"
        self.script["shots"][1]["required_action_ids"] = []
        self.script["required_actions"] = [self.script["required_actions"][0]]
        self.assertEqual(self.compile()["status"], "draft_ready")

    def test_bidirectional_action_and_selling_membership_ignores_order(self):
        for action in self.script["required_actions"]:
            action["shot_ids"] = ["s1", "s2"]
        self.script["shots"][0]["required_action_ids"] = ["a2", "a1"]
        self.script["shots"][1]["required_action_ids"] = ["a2", "a1"]
        self.assertEqual(self.compile()["status"], "draft_ready")
        self.script["selling_points"].append({"selling_point_id": "p2", "text": "Button operation",
                                              "fact_ids": ["f1"], "shot_ids": ["s1", "s2"]})
        self.script["selling_points"][0]["shot_ids"] = ["s1", "s2"]
        self.script["shots"][0]["selling_point_ids"] = ["p2", "p1"]
        self.script["shots"][1]["selling_point_ids"] = ["p2", "p1"]
        self.assertEqual(self.compile()["status"], "draft_ready")

    def test_content_declarations_and_audio(self):
        del self.script["cta"]
        self.assert_invalid(self.compile())
        self.script["cta"] = {"mode": "none", "reason": "None", "items": []}
        self.assertEqual(self.compile()["status"], "draft_ready")
        self.script["voiceover"] = {"mode": "present", "reason": None, "items": [
            {"id": "v1", "text": "Two buttons", "fact_ids": ["f1"], "shot_id": "s1", "window_s": [0, 2]}]}
        self.script["shots"][0]["voiceover_ids"] = ["v1"]
        self.assert_invalid(self.compile())
        self.script["audio"] = {"mode": "required", "source": "candidate", "asset": None,
                                "source_window_s": None, "timeline_window_s": [0, 6]}
        self.assertEqual(self.compile()["status"], "draft_ready")
        self.script["voiceover"]["items"][0]["window_s"] = [0, 4]
        self.assert_invalid(self.compile())

    def test_path_binding_and_review_evidence_tamper(self):
        self.brief["facts"][0]["evidence"][0]["file"] = "../escape.txt"
        self.assert_invalid(self.compile())
        self.brief["facts"][0]["evidence"] = [self.ev("evidence/fact.txt", "product_document")]
        (self.root / "evidence/review.txt").write_bytes(b"changed")
        def stale_review_evidence(reviews):
            reviews[0]["evidence"][0]["sha256"] = "0" * 64
        self.assert_invalid(self.compile(stale_review_evidence))

    def test_selling_point_needs_verified_fact_but_empty_list_is_allowed(self):
        self.script["selling_points"][0]["fact_ids"] = []
        self.assert_invalid(self.compile())
        self.script["selling_points"] = []
        self.script["shots"][0]["selling_point_ids"] = []
        self.assertEqual(self.compile()["status"], "draft_ready")

    def test_prompt_and_generic_cta_may_have_no_fact_reference(self):
        self.script["shots"][0]["prompt"]["fact_ids"] = []
        self.script["cta"] = {"mode": "present", "reason": None, "items": [
            {"id": "call1", "text": "Learn more", "fact_ids": [], "shot_id": "s2", "window_s": [5, 6]}]}
        self.script["shots"][1]["cta_ids"] = ["call1"]
        self.assertEqual(self.compile()["status"], "draft_ready")

    def test_local_audio_requires_actual_hashed_asset(self):
        (self.root / "assets").mkdir()
        with wave.open(str(self.root / "assets/silence.wav"), "wb") as wav:
            wav.setnchannels(1)
            wav.setsampwidth(1)
            wav.setframerate(8)
            wav.writeframes(bytes([128] * 48))
        self.script["audio"] = {"mode": "required", "source": "local_asset",
                                "asset": self.ev("assets/silence.wav", "product_document"),
                                "source_window_s": [0, 6], "timeline_window_s": [0, 6]}
        del self.script["audio"]["asset"]["kind"]
        self.assertEqual(self.compile()["status"], "draft_ready")
        self.script["audio"]["asset"]["sha256"] = "0" * 64
        self.assert_invalid(self.compile())

    def test_bool_number_and_ambiguous_json_rejected(self):
        self.script["total_duration_s"] = True
        self.assert_invalid(self.compile())
        self.script["total_duration_s"] = 6
        original = self._json
        def duplicate_script(name, data):
            if name != "script.json":
                return original(name, data)
            raw = (json.dumps(data)[:-1] + ',"schema":"vrd-original-script@1"}').encode()
            (self.root / name).write_bytes(raw)
            return {"file": name, "sha256": hashlib.sha256(raw).hexdigest()}
        self._json = duplicate_script
        self.assert_invalid(self.compile())


if __name__ == "__main__":
    unittest.main()
