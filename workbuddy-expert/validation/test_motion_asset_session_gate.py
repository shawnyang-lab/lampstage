import hashlib
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch


SOURCE = Path(__file__).resolve().parents[1] / "lampstage-creative-expert/scripts/vrd-customer"
sys.path.insert(0, str(SOURCE))

import cut_windows  # noqa: E402
import lampstage_call_core as call_core  # noqa: E402
import lampstage_customer_calls as customer_calls  # noqa: E402
import record_review  # noqa: E402
import review_contract as rc  # noqa: E402
import reference_sample as sample
import source_bindings as sb  # noqa: E402
import vrd_records as rec  # noqa: E402


def _sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


class _CrossProcessTransport:
    def __init__(self, *, preview_body: dict, uploaded=None):
        self._preview_body = preview_body
        self._uploaded = dict(uploaded or {})
        self.preview_calls = 0

    def uploaded_asset_status(self, asset_id, kind, asset_sha):
        return customer_calls.uploaded_asset_status(self._uploaded, asset_id, kind, asset_sha)

    def request(self, method, path, body=None):
        if method == "GET" and path == "/account/usage":
            return {"billing": {"unit": "platform_credits", "credit_balance": 100}}
        if method == "POST" and path == "/video-calls/preview":
            self.preview_calls += 1
            return self._preview_body
        raise AssertionError(f"unexpected request: {method} {path}")


class MotionAssetSessionGateTests(unittest.TestCase):
    def test_only_current_session_uploads_are_accepted(self):
        registry = {}
        digest = hashlib.sha256(b"guide").hexdigest()
        customer_calls.remember_uploaded_asset(
            registry,
            {"asset_id": "remote-video-1", "sha256": digest},
            "video",
        )

        self.assertTrue(customer_calls.uploaded_asset_matches(
            registry, "remote-video-1", "video", digest,
        ))
        self.assertEqual(
            customer_calls.uploaded_asset_status(registry, "remote-video-1", "video", digest),
            "match",
        )
        self.assertFalse(customer_calls.uploaded_asset_matches(
            registry, "asset-reference", "video", digest,
        ))
        self.assertEqual(
            customer_calls.uploaded_asset_status(registry, "asset-reference", "video", digest),
            "unknown",
        )
        self.assertFalse(customer_calls.uploaded_asset_matches(
            registry, "remote-video-1", "video", "0" * 64,
        ))
        self.assertEqual(
            customer_calls.uploaded_asset_status(registry, "remote-video-1", "video", "0" * 64),
            "mismatch",
        )

    def _seed_project(self, root: Path):
        project = root / "proj"
        for folder in ("inputs/guides", "references", "prompts", "requests/lampstage",
                       "edit", "evidence", "records"):
            (project / folder).mkdir(parents=True, exist_ok=True)
        src_bytes = b"synthetic-src"
        (project / "inputs/reference.mp4").write_bytes(src_bytes)
        src_sha = _sha(src_bytes)
        media = {
            "streams": [
                {"codec_type": "video", "codec_name": "h264", "width": 720, "height": 1280,
                 "avg_frame_rate": "30/1", "duration": "3.000000", "nb_frames": "90"},
                {"codec_type": "audio", "codec_name": "aac", "duration": "3.000000",
                 "sample_rate": "48000", "channels": 1},
            ],
            "format_duration": "3.000000",
        }
        (project / "evidence/source-probe.json").write_text(json.dumps({
            "schema": "vrd-source-probe@1", "source_sha256": src_sha,
            "media": media, "full_decode": "pass",
        }), encoding="utf-8")
        probe_item = rc.evidence_item(project, "evidence/source-probe.json", "technical_report")
        ref_path = project / "references/onbody.png"
        ref_path.write_bytes(b"synthetic-png")
        ref_sha = _sha(ref_path.read_bytes())
        (project / "evidence/obs.jpg").write_bytes(b"obs")
        obs_item = rc.evidence_item(project, "evidence/obs.jpg", "frames")
        prompt_bytes = b"Keep product true"
        (project / "prompts/A.txt").write_bytes(prompt_bytes)
        prompt_sha = _sha(prompt_bytes)
        (project / "project.json").write_text(json.dumps({
            "id": "proj", "project_id": "proj-1", "revision_id": "rev-1",
            "execution_profile": "lampstage_expert", "schema_version": "0.1",
        }), encoding="utf-8")
        rec.append(project, "assets", {
            "id": "asset-reference", "path_or_source": "inputs/reference.mp4",
            "sha256": src_sha, "kind": "video", "role": "reference_source",
            "origin": "supplied", "parents": [], "observed_metadata": media,
        })
        plan = {
            "schema": "vrd-production-plan@2",
            "source_duration_s": 3.0,
            "project_id": "proj-1",
            "revision_id": "rev-1",
            "plan_origin": {"kind": "reference_analysis"},
            "source": {"asset_id": "asset-reference", "file": "inputs/reference.mp4",
                       "sha256": src_sha, "probe_evidence": probe_item},
            "source_review": {
                "status": "complete",
                "reviewer": {"kind": "agent", "id": "r1", "method": "normal_playback"},
                "reviewed_at": "2026-11-26T10:00:00+08:00",
                "visual_method": "normal_playback",
                "observed_ranges_s": [[0, 3.0]],
                "audio_result": "source_copy_technical_verified",
                "evidence": [probe_item],
            },
            "required_actions": [{"id": "act_1", "description": "action", "source_window_s": [0.0, 3.0]}],
            "segments": [{
                "id": "A", "source_window_s": [0.0, 3.0], "request_duration_s": 3,
                "before_state": "b", "action": "a", "after_state": "c", "camera": "fixed",
                "required_action_ids": ["act_1"], "start_from_segment": None,
                "references": [{
                    "asset_id": "cmwref001", "role": "start_state", "label": "onbody",
                    "file": "references/onbody.png", "sha256": ref_sha,
                    "review": {
                        "verdict": "pass", "sha256": ref_sha,
                        "reviewed_at": "2026-11-26T10:00:00+08:00",
                        "reviewer": {"kind": "human", "id": "user_1", "method": "visual"},
                        "evidence": [obs_item],
                    },
                }],
                "prompt": {"file": "prompts/A.txt", "sha256": prompt_sha},
                "guide_spec": {
                    "source_asset_id": "asset-reference", "source_sha256": src_sha,
                    "source_window_s": [0.0, 3.0], "guide_retime": 1.0, "fps": 30,
                    "audio_policy": "source_or_silence",
                },
            }],
            "unresolved_conflicts": [],
            "delivery_plan": {"ordered_segment_ids": ["A"], "omitted_segments": []},
            "revision_manifest": None,
        }
        (project / "edit/production-plan.json").write_text(json.dumps(plan), encoding="utf-8")

        sample.fill(project, plan, observer='r1')
        def fake_encode(source, segment, out_dir, fps):
            dest = Path(out_dir) / f"guide_{segment['id']}.mp4"
            dest.write_bytes(b"synthetic-guide-mp4")
            return {"file": dest, "media": media, "source_has_audio": True, 'source_frame_range': [0, 90], 'active_duration_s': 3.0, 'pad_hold_s': 0.0, 'effective_source_window_s': [0.0, 3.0]}

        with patch.object(rec, "probe", return_value=media), \
             patch.object(rec, "validate_media", return_value=media), \
             patch.object(cut_windows, "encode_window", side_effect=fake_encode), \
             patch.object(sb, "validate_guide_media", return_value=media):
            with patch.object(sys, "argv", [
                "record_review.py", "plan-review", "--project", str(project),
                "--segment-id", "A", "--result", "pass",
                "--reviewer-kind", "agent", "--reviewer-id", "r1",
                "--reviewer-method", "visual", "--observation", "evidence/independent.json", "--evidence", "evidence/obs.jpg:frames",
            ]), patch("builtins.print"):
                self.assertEqual(record_review.main(), 0)
            entries = cut_windows.cut_expert(project)
        guide_rel = entries[0]["file"]
        guide_sha = rec.sha256_file(project / guide_rel)
        refs = [{
            "asset_id": "cmwref001", "file": "references/onbody.png",
            "role": "start_state", "label": "onbody",
        }]
        return project, media, guide_rel, guide_sha, ref_sha, refs

    def test_rejects_local_placeholder_and_assets_jsonl_ids_before_preview(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            project, media, guide_rel, guide_sha, ref_sha, refs = self._seed_project(root)
            rec.append(project, "assets", {
                "id": "custom_local_ref", "origin": "supplied",
                "kind": "video", "sha256": guide_sha,
            })
            with patch.object(rec, "probe", return_value=media), \
                 patch.object(rec, "validate_media", return_value=media), \
                 patch.object(sb, "validate_guide_media", return_value=media):
                for bad_id in ("asset-reference", "guide-seg-05", "custom_local_ref"):
                    transport = _CrossProcessTransport(preview_body={
                        "available": True,
                        "quote": {"credits": 0, "unit": "platform_credits"},
                        "motion_asset": {"asset_id": bad_id, "sha256": guide_sha},
                        "reference_assets": [{"picture": 1, "asset_id": "cmwref001", "sha256": ref_sha}],
                    })
                    core = call_core.CallCore(transport, root / "budget")
                    with self.assertRaises(call_core.ApiError) as ctx:
                        core.prepare(
                            project=str(project),
                            request_id="req_bad_" + bad_id.replace("-", "_"),
                            segment_id="A",
                            prompt="Keep product true",
                            motion_file=guide_rel,
                            motion_asset_id=bad_id,
                            reference_assets=refs, replication_style="preserve_scene", target_subject="front panel",
                        )
                    self.assertEqual(ctx.exception.code, "motion_asset_not_uploaded")
                    self.assertEqual(transport.preview_calls, 0)

    def test_rejects_same_session_hash_mismatch_before_preview(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            project, media, guide_rel, _guide_sha, ref_sha, refs = self._seed_project(root)
            transport = _CrossProcessTransport(
                uploaded={"cmw2remote1": {"kind": "video", "sha256": "f" * 64}},
                preview_body={
                    "available": True,
                    "quote": {"credits": 0, "unit": "platform_credits"},
                    "motion_asset": {"asset_id": "cmw2remote1", "sha256": "f" * 64},
                    "reference_assets": [{"picture": 1, "asset_id": "cmwref001", "sha256": ref_sha}],
                },
            )
            core = call_core.CallCore(transport, root / "budget")
            with patch.object(rec, "probe", return_value=media), \
                 patch.object(rec, "validate_media", return_value=media), \
                 patch.object(sb, "validate_guide_media", return_value=media):
                with self.assertRaises(call_core.ApiError) as ctx:
                    core.prepare(
                        project=str(project),
                        request_id="req_drift_1",
                        segment_id="A",
                        prompt="Keep product true",
                        motion_file=guide_rel,
                        motion_asset_id="cmw2remote1",
                        reference_assets=refs, replication_style="preserve_scene", target_subject="front panel",
                    )
            self.assertEqual(ctx.exception.code, "motion_asset_content_mismatch")
            self.assertEqual(transport.preview_calls, 0)

    def test_allows_cross_process_remote_id_not_in_session_memory(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            project, media, guide_rel, guide_sha, ref_sha, refs = self._seed_project(root)
            transport = _CrossProcessTransport(preview_body={
                "available": True,
                "quote": {"credits": 10, "unit": "platform_credits"},
                "motion_asset": {"asset_id": "cmww2xjxy015lnm14vnpk1zk1", "sha256": guide_sha},
                "reference_assets": [{"picture": 1, "asset_id": "cmwref001", "sha256": ref_sha}],
            })
            calls = customer_calls.CustomerCalls(transport, root / "budget")
            with patch.object(rec, "probe", return_value=media), \
                 patch.object(rec, "validate_media", return_value=media), \
                 patch.object(sb, "validate_guide_media", return_value=media):
                summary = calls.prepare(
                    project=str(project),
                    request_id="req_cross_proc_1",
                    segment_id="A",
                    prompt="Keep product true",
                    motion_file=guide_rel,
                    motion_asset_id="cmww2xjxy015lnm14vnpk1zk1",
                    reference_assets=refs, replication_style="preserve_scene", target_subject="front panel",
                    max_platform_credits=10,
                )
            self.assertEqual(summary["state"], "prepared")
            self.assertEqual(transport.preview_calls, 1)

    def test_preview_surfaces_motion_asset_not_found_reason(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            project, media, guide_rel, _guide_sha, ref_sha, refs = self._seed_project(root)
            transport = _CrossProcessTransport(preview_body={
                "available": False,
                "reasons": ["motion_asset_not_found"],
            })
            core = call_core.CallCore(transport, root / "budget")
            with patch.object(rec, "probe", return_value=media), \
                 patch.object(rec, "validate_media", return_value=media), \
                 patch.object(sb, "validate_guide_media", return_value=media):
                with self.assertRaises(call_core.ApiError) as ctx:
                    core.prepare(
                        project=str(project),
                        request_id="req_missing_remote_1",
                        segment_id="A",
                        prompt="Keep product true",
                        motion_file=guide_rel,
                        motion_asset_id="cmww2missing0000000000000",
                        reference_assets=refs, replication_style="preserve_scene", target_subject="front panel",
                    )
            self.assertEqual(ctx.exception.code, "single_call_unavailable")
            self.assertEqual(ctx.exception.reasons, ["motion_asset_not_found"])


if __name__ == "__main__":
    unittest.main()
