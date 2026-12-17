"""离线回归：Lampstage transport 只透传具名第一方错误码。"""

from __future__ import annotations

import json
import sys
import tempfile
from pathlib import Path
import unittest


SCRIPT_ROOT = Path(__file__).resolve().parents[1] / "lampstage-creative-expert" / "scripts" / "vrd-customer"
sys.path.insert(0, str(SCRIPT_ROOT))

from lampstage_call_core import ApiError, CallCore  # noqa: E402
from lampstage_transport import NativeTransport, _SAFE_CODES  # noqa: E402


class FakeResponse:
    def __init__(self, status: int, payload: object):
        self.status = status
        self._body = json.dumps(payload, ensure_ascii=False).encode("utf-8")

    def read(self, size: int = -1) -> bytes:
        if size < 0:
            size = len(self._body)
        body, self._body = self._body[:size], self._body[size:]
        return body


class SafeCodeTests(unittest.TestCase):
    def assert_code(self, payload: object, expected: str) -> None:
        error = NativeTransport._http_error(FakeResponse(409, payload))
        self.assertIsInstance(error, ApiError)
        self.assertEqual(error.code, expected)
        self.assertEqual(error.status, 409)

    def test_named_first_party_codes_are_preserved(self):
        for code in (
            "invalid_input",
            "invalid_original_identity",
            "reference_asset_not_found",
            "provider_upload_malformed",
            "single_call_price_unconfigured",
            "single_call_needs_reconciliation",
        ):
            with self.subTest(code=code):
                self.assertIn(code, _SAFE_CODES)
                self.assert_code({"code": code, "message": "supplier detail must not escape"}, code)

    def test_nested_error_code_is_preserved_without_free_text(self):
        self.assert_code({"code": "opaque-provider-code", "error": {"code": "call_busy", "detail": "secret"}}, "call_busy")

    def test_unknown_code_uses_status_default_and_never_leaks_message(self):
        self.assert_code({"code": "supplier_free_text", "message": "https://private.invalid/key"}, "remote_error")

    def test_known_top_level_code_wins_over_nested_unknown_code(self):
        self.assert_code({"code": "invalid_request", "error": {"code": "supplier_free_text"}}, "invalid_request")

    def test_request_path_allowlist_rejects_before_any_outbound_call(self):
        def outbound(*_args, **_kwargs):
            raise AssertionError("invalid path reached outbound transport")

        transport = NativeTransport(key="synthetic", connection_factory=outbound)
        for path in ("/admin", "/video-calls/../admin", "/video-calls?request_id=../seg-1"):
            with self.subTest(path=path), self.assertRaises(ApiError) as caught:
                transport.request("GET", path)
            self.assertEqual(caught.exception.code, "invalid_request_path")


class PrepareBodyContractTests(unittest.TestCase):
    """冻结 seg-1 的本地输入，并验证 preview/create 出站字段白名单。"""

    def test_seg1_inputs_and_body_are_frozen_and_minimal(self):
        class FakeTransport:
            def __init__(self, guide_sha, reference_sha):
                self.guide_sha = guide_sha
                self.reference_sha = reference_sha
                self.calls = []

            def request(self, method, path, body=None):
                self.calls.append((method, path, body))
                self.asserted_body = body
                return {
                    "available": True,
                    "quote": {"unit": "platform_credits", "credits": 10},
                    "billing_mode": "standard",
                    "motion_asset": {"asset_id": "motion-seg-1", "sha256": self.guide_sha},
                    "reference_assets": [{"picture": 1, "asset_id": "reference-seg-1",
                                          "sha256": self.reference_sha}],
                }

        class FakeCore(CallCore):
            def __init__(self, transport):
                super().__init__(transport, Path("."))
                self.recorded = None

            def _platform_authorization(self, record=None):
                return {"authorization_id": "synthetic-authorization"}

            def _binding(self, project, plan, segment_id, prompt, motion_file, references):
                return {"project_id": "project-seg-1", "revision_id": "revision-seg-1",
                        "plan_context_sha256": "c" * 64}

            def _inputs_unchanged(self, project, record):
                return None

            def _record(self, project, record):
                self.recorded = record

            @staticmethod
            def _summarize(record):
                return {"request_id": record["request_id"], "state": record["state"]}

        with tempfile.TemporaryDirectory() as temp:
            project = Path(temp) / "project"
            (project / "edit").mkdir(parents=True)
            (project / "inputs").mkdir()
            (project / "prompts").mkdir()
            (project / "project.json").write_text(
                json.dumps({"execution_profile": "lampstage_expert", "project_id": "project-seg-1",
                            "revision_id": "revision-seg-1"}), encoding="utf-8")
            guide = project / "inputs" / "seg-1-guide.mp4"
            reference = project / "inputs" / "seg-1-reference.png"
            prompt_file = project / "prompts" / "seg-1.txt"
            guide.write_bytes(b"frozen-guide-seg-1")
            reference.write_bytes(b"frozen-reference-seg-1")
            prompt_file.write_bytes(b"seg-1 reviewed prompt")
            import hashlib
            guide_sha = hashlib.sha256(guide.read_bytes()).hexdigest()
            reference_sha = hashlib.sha256(reference.read_bytes()).hexdigest()
            prompt_sha = hashlib.sha256(prompt_file.read_bytes()).hexdigest()
            plan = {
                "schema": "vrd-production-plan@2", "project_id": "project-seg-1",
                "revision_id": "revision-seg-1", "segments": [{
                    "id": "seg-1", "request_duration_s": 6,
                    "replication_style": "preserve_scene", "target_subject": "front panel",
                    "prompt": {"file": "prompts/seg-1.txt", "sha256": prompt_sha},
                    "guide_spec": {"source_sha256": guide_sha},
                    "references": [{"asset_id": "reference-seg-1", "role": "start_state",
                                    "label": "reference", "file": "inputs/seg-1-reference.png",
                                    "sha256": reference_sha}],
                }],
            }
            (project / "edit" / "production-plan.json").write_text(json.dumps(plan), encoding="utf-8")
            prompt = "seg-1 reviewed prompt"
            transport = FakeTransport(guide_sha, reference_sha)
            core = FakeCore(transport)
            before = {"guide": guide.read_bytes(), "reference": reference.read_bytes()}
            core.prepare(project=project, request_id="req-seg-1", segment_id="seg-1", prompt=prompt,
                         motion_file="inputs/seg-1-guide.mp4", motion_asset_id="motion-seg-1",
                         replication_style="preserve_scene", target_subject="front panel",
                         reference_assets=[{"asset_id": "reference-seg-1", "role": "start_state",
                                            "label": "reference", "file": "inputs/seg-1-reference.png"}],
                         max_platform_credits=10)

            self.assertEqual(len(transport.calls), 1)
            method, path, preview = transport.calls[0]
            self.assertEqual((method, path), ("POST", "/video-calls/preview"))
            self.assertEqual(set(preview), {"replication_style", "target_subject", "motion_asset_id", "reference_assets", "prompt", "duration"})
            self.assertEqual(preview["target_subject"], "front panel")
            self.assertEqual(preview["duration"], 6)
            self.assertEqual(preview["prompt"], prompt)
            self.assertNotIn("delivery_policy", preview)
            self.assertIsNotNone(core.recorded)
            body = core.recorded["body"]
            self.assertEqual(set(body), {"replication_style", "target_subject", "motion_asset_id", "reference_assets", "prompt", "duration",
                                         "request_id", "max_credits"})
            self.assertEqual(body["max_credits"], 10)
            self.assertEqual(body["duration"], 6)
            self.assertEqual(body["prompt"], prompt)
            self.assertNotIn("delivery_policy", body)
            self.assertEqual(core.recorded["inputs"], [
                {"file": "inputs/seg-1-guide.mp4", "sha256": guide_sha},
                {"file": "inputs/seg-1-reference.png", "sha256": reference_sha},
            ])
            self.assertEqual(hashlib.sha256(prompt_file.read_bytes()).hexdigest(), plan["segments"][0]["prompt"]["sha256"])
            self.assertEqual(prompt_file.read_bytes().decode("utf-8"), prompt)
            self.assertEqual(guide.read_bytes(), before["guide"])
            self.assertEqual(reference.read_bytes(), before["reference"])


if __name__ == "__main__":
    unittest.main()
