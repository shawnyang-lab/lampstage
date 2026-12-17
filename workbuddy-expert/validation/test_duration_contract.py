import sys
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

SOURCE = Path(__file__).resolve().parent.parent / "lampstage-creative-expert/scripts/vrd-customer"
sys.path.insert(0, str(SOURCE))
SPECIMENS = Path(__file__).resolve().parent / 'fixtures'
sys.path.insert(1, str(SPECIMENS))
from validate_plan import valid_output_duration
import cut_windows
import expert_status
import original_call_contract as original
import review_contract as rc
import source_bindings as sb
import vrd_records as rec
import test_review_contract as reference_fixture
import hashlib
import subprocess


class DurationContractTests(unittest.TestCase):
    def test_accepts_every_integer_platform_duration(self):
        for value in range(3, 16):
            self.assertTrue(valid_output_duration(value))
            self.assertTrue(valid_output_duration(float(value)))

    def test_rejects_out_of_range_non_integer_and_non_numeric_values(self):
        for value in (2, 16, 3.5, 5.5, -1, float("nan"), float("inf"), True, "5", None):
            self.assertFalse(valid_output_duration(value))

    def test_original_call_entry_accepts_all_new_durations(self):
        refs = [{"asset_id": f"asset-{i}"} for i in range(3)]
        for value in range(3, 16):
            parsed = original.parse_original_input({
                "input_contract": "video-call-input@2", "mode": "original_images",
                "reference_assets": refs, "prompt": "synthetic", "duration": value,
            }, preview=True)
            self.assertEqual(parsed["duration"], value)
        for value in (2, 16, 3.5, True, "5", None):
            with self.assertRaises(original.OriginalCallError):
                original.parse_original_input({
                    "input_contract": "video-call-input@2", "mode": "original_images",
                    "reference_assets": refs, "prompt": "synthetic", "duration": value,
                }, preview=True)

    def test_legacy_four_second_status_keeps_segments_and_is_read_only(self):
        with tempfile.TemporaryDirectory() as tmp:
            project = Path(tmp)
            plan = reference_fixture.plan_fixture(project)
            (project / "edit/production-plan.json").write_text(json.dumps(plan), encoding="utf-8")
            summary = expert_status.summarize(project)
        self.assertTrue(summary["ok"])
        self.assertEqual([segment["segment_id"] for segment in summary["segments"]], ["A"])
        self.assertTrue(summary["legacy_read_only"])
        self.assertFalse(summary["generation_authorized"])

    def test_guide_retime_caps_slow_motion_at_2x_and_supports_tail_hold_for_sub_1_5s(self):
        plan = {
            "source_duration_s": 12.0,
            "source": {"asset_id": "asset-ref", "sha256": "a" * 64},
        }
        # Mild slow motion (1.5s <= source < 3s, ratio <= 2.0x) is accepted without tail_hold.
        for src_len in (1.5, 1.83, 2.5):
            rate = 3.0 / src_len
            self.assertTrue(sb.valid_guide_retime(src_len, 3, rate), f"expected pass for {src_len}s -> 3s")
            seg = {
                "source_window_s": [0.0, src_len],
                "request_duration_s": 3,
                "guide_spec": {
                    "source_asset_id": "asset-ref",
                    "source_sha256": "a" * 64,
                    "source_window_s": [0.0, src_len],
                    "guide_retime": rate,
                    "fps": 30,
                    "audio_policy": "source_or_silence",
                },
            }
            self.assertTrue(sb.guide_spec_valid(plan, seg))

        # 短镜仅在动作能放入请求时长时允许尾部补齐，最大 2.5 倍。
        for src_len in (0.56, 0.77, 0.93):
            self.assertFalse(sb.valid_guide_retime(src_len, 3, 3.0 / src_len))
            for rate in (1.0, 1.5, 2.0):
                self.assertTrue(sb.valid_guide_retime(src_len, 3, rate, mode="tail_hold"))
                seg = {
                    "source_window_s": [0.0, src_len],
                    "request_duration_s": 3,
                    "guide_spec": {
                        "source_asset_id": "asset-ref",
                        "source_sha256": "a" * 64,
                        "source_window_s": [0.0, src_len],
                        "guide_retime": rate,
                        "short_shot_mode": "tail_hold",
                        "fps": 30,
                        "audio_policy": "source_or_silence",
                    },
                }
                self.assertTrue(sb.guide_spec_valid(plan, seg))
            self.assertTrue(sb.valid_guide_retime(src_len, 3, 2.5, mode="tail_hold"))
            self.assertFalse(sb.valid_guide_retime(src_len, 3, 2.5001, mode="tail_hold"))

        # Reject invalid ratios, oversized stretches, unknown modes, and out-of-range durations.
        self.assertFalse(sb.valid_guide_retime(4.0, 3, 0.75))
        self.assertFalse(sb.valid_guide_retime(0.3, 3, 1.0, mode="tail_hold"))
        self.assertFalse(sb.valid_guide_retime(1.83, 3, 1.8, mode="tail_hold"))
        self.assertFalse(sb.valid_guide_retime(1.0, 4, 1.0, mode="tail_hold"))
        self.assertFalse(sb.valid_guide_retime(1.5, 3, 2.0, mode="freeze_magic"))
        self.assertFalse(sb.valid_guide_retime(1.83, 4, 4.0 / 1.83))
        self.assertTrue(sb.valid_guide_retime(3.6, 4, 4.0 / 3.6))

    def test_encode_window_tail_hold_builds_valid_3s_guide_from_sub_1s_shot(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            src = root / "short.mp4"
            subprocess.run([
                "ffmpeg", "-v", "error", "-y",
                "-f", "lavfi", "-i", "testsrc2=s=144x256:r=30:d=0.6",
                "-f", "lavfi", "-i", "sine=frequency=440:duration=0.6",
                "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", str(src),
            ], check=True)
            out_dir = root / "guides"
            out_dir.mkdir()
            result = cut_windows.encode_window(src, {
                "id": "A",
                "source_window_s": [0.0, 0.6],
                "guide_retime": 1.0,
                "short_shot_mode": "tail_hold",
                "request_duration_s": 3,
            }, out_dir, 30)
            self.assertEqual(result["active_duration_s"], 0.6)
            self.assertEqual(result["pad_hold_s"], 2.4)
            media = sb.validate_guide_media(result["file"], {
                "request_duration_s": 3,
                "guide_spec": {"fps": 30},
            })
            self.assertAlmostEqual(float(media["format_duration"]), 3.0, delta=0.15)

    def test_render_static_segment_still_and_subtle_zoom_in(self):
        with tempfile.TemporaryDirectory() as tmp:
            project = Path(tmp) / "static_proj"
            for folder in ("inputs", "references", "prompts", "evidence", "edit", "records"):
                (project / folder).mkdir(parents=True, exist_ok=True)
            src = project / "inputs/reference.mp4"
            subprocess.run([
                "ffmpeg", "-v", "error", "-y",
                "-f", "lavfi", "-i", "testsrc2=s=720x1280:r=30:d=1.2",
                "-f", "lavfi", "-i", "sine=frequency=440:duration=1.2",
                "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", str(src),
            ], check=True)
            start_img = project / "references/start_A.png"
            subprocess.run([
                "ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "color=c=blue:s=720x1280",
                "-frames:v", "1", str(start_img),
            ], check=True)
            obs_img = project / "evidence/obs.jpg"
            subprocess.run([
                "ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "color=c=gray:s=64x64",
                "-frames:v", "1", str(obs_img),
            ], check=True)
            media = rec.probe(src)
            src_sha = rec.sha256_file(src)
            img_sha = rec.sha256_file(start_img)
            dur = float(media["format_duration"])
            probe_path = project / "evidence/source-probe.json"
            probe_path.write_text(json.dumps({
                "schema": "vrd-source-probe@1", "source_sha256": src_sha, "media": media, "full_decode": "pass",
            }), encoding="utf-8")
            probe_item = rc.evidence_item(project, "evidence/source-probe.json", "technical_report")
            obs_item = rc.evidence_item(project, "evidence/obs.jpg", "frames")
            prompt_path = project / "prompts/A.txt"
            prompt_path.write_text("<Picture 1> static product showcase hold", encoding="utf-8")
            (project / "project.json").write_text(json.dumps({
                "id": "static_proj", "project_id": "proj-static", "revision_id": "rev-1",
                "execution_profile": "lampstage_expert", "schema_version": "0.1",
            }), encoding="utf-8")
            rec.append(project, "assets", {
                "id": "asset-reference", "path_or_source": "inputs/reference.mp4", "sha256": src_sha,
                "kind": "video", "role": "reference_source", "origin": "supplied", "parents": [], "observed_metadata": media,
            })
            plan = {
                "schema": "vrd-production-plan@2",
                "source_duration_s": dur,
                "project_id": "proj-static",
                "revision_id": "rev-1",
                "plan_origin": {"kind": "reference_analysis"},
                "source": {"asset_id": "asset-reference", "file": "inputs/reference.mp4", "sha256": src_sha, "probe_evidence": probe_item},
                "source_review": {
                    "status": "complete",
                    "reviewer": {"kind": "agent", "id": "r1", "method": "normal_playback"},
                    "reviewed_at": "2026-11-30T10:00:00+08:00",
                    "visual_method": "normal_playback",
                    "observed_ranges_s": [[0.0, dur]],
                    "audio_result": "source_copy_technical_verified",
                    "evidence": [probe_item],
                },
                "required_actions": [{"id": "act_a", "description": "static hold", "source_window_s": [0.0, dur]}],
                "segments": [{
                    "id": "A",
                    "source_window_s": [0.0, dur],
                    "request_duration_s": 3,
                    "before_state": "still product",
                    "action": "hold steady view",
                    "after_state": "still product",
                    "camera": "locked static",
                    "required_action_ids": ["act_a"],
                    "start_from_segment": None,
                    "references": [{
                        "asset_id": "start-a", "role": "start_state", "label": "start frame",
                        "file": "references/start_A.png", "sha256": img_sha,
                        "review": {
                            "verdict": "pass", "sha256": img_sha, "reviewed_at": "2026-11-30T10:00:00+08:00",
                            "reviewer": {"kind": "human", "id": "user_1", "method": "visual"}, "evidence": [obs_item],
                        },
                    }],
                    "prompt": {"file": "prompts/A.txt", "sha256": rec.sha256_file(prompt_path)},
                    "guide_spec": {
                        "source_asset_id": "asset-reference", "source_sha256": src_sha,
                        "source_window_s": [0.0, dur], "guide_retime": 1.0, "short_shot_mode": "tail_hold",
                        "fps": 30, "audio_policy": "source_or_silence",
                    },
                }],
                "unresolved_conflicts": [],
                "delivery_plan": {"ordered_segment_ids": ["A"], "omitted_segments": []},
                "revision_manifest": None,
            }
            (project / "edit/production-plan.json").write_text(json.dumps(plan), encoding="utf-8")

            import reference_sample
            reference_sample.fill(project, plan)
            with self.assertRaisesRegex(ValueError, "static_requires_display"):
                cut_windows.render_static_segment(project, "A", motion="still")
            plan['segments'][0]['method'] = 'display'
            (project / "edit/production-plan.json").write_text(json.dumps(plan), encoding="utf-8")
            self.assertEqual(reference_sample.review(project), 0)
            for mode in ("still", "subtle_zoom_in"):
                out = cut_windows.render_static_segment(project, "A", motion=mode)
                self.assertTrue(out["ok"])
                self.assertEqual(out["motion"], mode)
                self.assertEqual(out["candidate_acceptance"], "pending_local_review")
                self.assertFalse(out["generation_authorized"])
                rendered_media = rec.validate_media(project / out["file"], "video")
                stream = next(s for s in rendered_media["streams"] if s.get("codec_type") == "video")
                self.assertEqual((stream["width"], stream["height"]), (720, 1280))
                self.assertEqual(stream["avg_frame_rate"], "30/1")

            with self.assertRaisesRegex(ValueError, "static_output_exists"):
                cut_windows.render_static_segment(project, "A", motion="still")
            assets_rows = rec.read(project, "assets")
            self.assertEqual(sum(1 for row in assets_rows if row.get("origin") == "derived_static"), 2)

    def test_validate_guide_media_accepts_3s_guides_and_rejects_under_2_85s(self):
        segment = {"request_duration_s": 3, "guide_spec": {"fps": 30}}
        with tempfile.TemporaryDirectory() as tmp:
            guide = Path(tmp) / "guide_3s.mp4"
            guide.write_bytes(b"synthetic-mp4")

            def probe_with_duration(dur):
                return lambda _p: {
                    "format_duration": f"{dur:.6f}",
                    "streams": [
                        {"codec_type": "video", "width": 720, "height": 1280, "avg_frame_rate": "30/1", "duration": f"{dur:.6f}"},
                        {"codec_type": "audio", "duration": f"{dur:.6f}"},
                    ],
                }

            for good_dur in (2.98, 3.00, 3.05):
                with patch.object(rec, "sha256_file", return_value="b" * 64), \
                     patch.object(rec, "probe", side_effect=probe_with_duration(good_dur)), \
                     patch("subprocess.run"):
                    media = sb.validate_guide_media(guide, segment)
                self.assertEqual(media["format_duration"], f"{good_dur:.6f}")

            for bad_dur in (2.70, 2.84):
                with patch.object(rec, "sha256_file", return_value="b" * 64), \
                     patch.object(rec, "probe", side_effect=probe_with_duration(bad_dur)), \
                     patch("subprocess.run"):
                    with self.assertRaisesRegex(ValueError, "guide_binding_mismatch"):
                        sb.validate_guide_media(guide, segment)


if __name__ == "__main__":
    unittest.main(verbosity=2)
