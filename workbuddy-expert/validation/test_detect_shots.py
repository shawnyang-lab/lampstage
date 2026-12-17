from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

SOURCE = Path(__file__).resolve().parents[1] / "lampstage-creative-expert/scripts/vrd-customer"
sys.path.insert(0, str(SOURCE))

import detect_shots  # noqa: E402


class DetectShotsTests(unittest.TestCase):
    def test_merge_cut_candidates_clusters_adjacent_detections(self):
        merged = detect_shots.merge_cut_candidates([2, 30, 51, 92, 217], [2, 31, 69, 109, 165, 259], min_gap=2)
        self.assertEqual(merged, [2, 30, 51, 69, 92, 109, 165, 217, 259])

    def test_build_shots_marks_flash_and_sub_3s_shots(self):
        shots = detect_shots.build_shots(351, 30.0, [2, 30, 51, 69, 92, 109, 165, 217, 259])
        self.assertEqual(len(shots), 10)
        self.assertTrue(shots[0]["is_flash"])
        self.assertEqual((shots[0]["start_frame"], shots[0]["end_frame"]), (0, 2))
        self.assertTrue(shots[1]["needs_retime_for_3s"])
        self.assertFalse(shots[9]["needs_retime_for_3s"])
        self.assertEqual(shots[9]["duration_s"], 3.067)

    def test_build_shots_records_three_frames_and_intra_shot_mad(self):
        frame_size = 64 * 112
        frames = [bytes([0]) * frame_size for _ in range(12)]
        frames[2] = bytes([10]) * frame_size
        frames[5] = bytes([5]) * frame_size
        frames[8] = bytes([20]) * frame_size
        frames[11] = bytes([40]) * frame_size

        shots = detect_shots.build_shots(12, 30.0, [6], mad_frames=frames)

        self.assertEqual(
            (shots[0]["start_frame"], shots[0]["mid_frame"], shots[0]["last_frame"]),
            (0, 2, 5),
        )
        self.assertEqual(shots[0]["intra_shot_mad"], 10.0)
        self.assertFalse(shots[0]["high_transition_or_entry"])
        self.assertEqual(
            (shots[1]["start_frame"], shots[1]["mid_frame"], shots[1]["last_frame"]),
            (6, 8, 11),
        )
        self.assertEqual(shots[1]["intra_shot_mad"], 40.0)
        self.assertTrue(shots[1]["high_transition_or_entry"])

    def test_build_shots_reports_static_and_short_shot_strategies(self):
        frame_size = 64 * 112
        # Total 210 frames @ 30fps (7.0s):
        # S01 [0, 2): flash (0.067s)
        # S02 [2, 26): moving <1.5s (0.8s) -> tail_hold, 1.0x
        # S03 [26, 86): static 2.0s (step MAD < 1.5, intra MAD < 4.0) -> is_static_shot=True, slow_motion 1.5x
        # S04 [86, 120): moving 1.133s -> tail_hold, 1.0x
        # S05 [120, 210): moving 3.0s -> native_1x, 1.0x
        frames = [bytes([20]) * frame_size for _ in range(210)]
        for i in range(2, 26):
            frames[i] = bytes([(i * 15) % 200]) * frame_size
        frames[40] = bytes([21]) * frame_size
        for i in range(86, 120):
            frames[i] = bytes([((i - 86) * 8) % 200]) * frame_size
        for i in range(120, 210):
            frames[i] = bytes([((i - 120) * 5) % 200]) * frame_size

        shots = detect_shots.build_shots(210, 30.0, [2, 26, 86, 120], mad_frames=frames)
        self.assertEqual(len(shots), 5)
        self.assertEqual(shots[0]["recommended_short_shot_mode"], "skip_flash")
        self.assertIsNone(shots[0]["recommended_guide_retime"])
        self.assertFalse(shots[0]["is_static_shot"])

        self.assertEqual(shots[1]["recommended_short_shot_mode"], "tail_hold")
        self.assertEqual(shots[1]["recommended_guide_retime"], 1.0)
        self.assertFalse(shots[1]["is_static_shot"])

        self.assertTrue(shots[2]["is_static_shot"])
        self.assertLess(shots[2]["mean_step_mad"], 1.5)
        self.assertEqual(shots[2]["static_shot_strategy"], "local_still_or_locked_camera_tail_hold")
        self.assertEqual(shots[2]["recommended_short_shot_mode"], "slow_motion")
        self.assertEqual(shots[2]["recommended_guide_retime"], 1.5)

        self.assertFalse(shots[3]["is_static_shot"])
        self.assertEqual(shots[3]["recommended_short_shot_mode"], "tail_hold")

        self.assertFalse(shots[4]["is_static_shot"])
        self.assertEqual(shots[4]["recommended_short_shot_mode"], "native_1x")
        self.assertEqual(shots[4]["recommended_guide_retime"], 1.0)

    def test_render_contact_sheet_requests_start_mid_end_labels(self):
        shots = detect_shots.build_shots(12, 30.0, [6])
        with tempfile.TemporaryDirectory() as tmp:
            output = Path(tmp) / "shots_contact.jpg"
            calls = []

            def fake_run(command, **kwargs):
                calls.append(command)
                return type("Completed", (), {"returncode": 0, "stderr": ""})()

            with patch.object(detect_shots.subprocess, "run", side_effect=fake_run):
                detect_shots._render_contact_sheet(Path(tmp) / "reference.mp4", shots, output)

        self.assertEqual(len(calls), 1)
        command_text = " ".join(calls[0])
        self.assertIn("Start f0", command_text)
        self.assertIn("Mid f2", command_text)
        self.assertIn("End f5", command_text)
        self.assertIn("Start f6", command_text)
        self.assertIn("Mid f8", command_text)
        self.assertIn("End f11", command_text)

    def test_check_plan_rejects_cross_cut_and_flash_leakage(self):
        shots = detect_shots.build_shots(351, 30.0, [2, 30, 51, 69, 92, 109, 165, 217, 259])
        bad_plan = {
            "segments": [
                {"id": "A", "source_window_s": [0.0, 1.0]},
                {"id": "B", "source_window_s": [1.0, 2.3]},
                {"id": "C", "source_window_s": [7.233, 11.7]},
            ]
        }
        violations = detect_shots.check_plan_against_shots(bad_plan, shots)
        self.assertEqual(len(violations), 3)
        self.assertIn("segment A", violations[0])
        self.assertIn("flash", violations[0])
        self.assertIn("segment B", violations[1])
        self.assertIn("segment C", violations[2])

    def test_check_plan_accepts_shot_aligned_windows(self):
        shots = detect_shots.build_shots(351, 30.0, [2, 30, 51, 69, 92, 109, 165, 217, 259])
        clean_plan = {
            "segments": [
                {"id": "S02", "source_window_s": [0.067, 1.0]},
                {"id": "S03", "source_window_s": [1.0, 1.7]},
                {"id": "S07", "source_window_s": [3.633, 5.5]},
                {"id": "S10", "source_window_s": [8.633, 11.7]},
            ]
        }
        self.assertEqual(detect_shots.check_plan_against_shots(clean_plan, shots), [])

    def test_check_plan_v2_requires_observation_evidence_and_rejects_cross_shot_frames(self):
        shots = detect_shots.build_shots(12, 30.0, [6])
        plan = {
            "schema": "vrd-production-plan@2",
            "segments": [
                {
                    "id": "S01",
                    "source_window_s": [0.0, 0.2],
                    "source_fact": "the subject enters and changes the object state",
                    "uncertainties": [],
                    "observed_frames": [0, 1, 2, 3],
                },
                {
                    "id": "S02",
                    "source_window_s": [0.2, 0.4],
                    "source_fact": "the object remains visible through the transition",
                    "uncertainties": [],
                    "observed_frames": [2, 7, 8, 9],
                },
            ],
        }

        violations = detect_shots.check_plan_against_shots(plan, shots)

        self.assertTrue(any("observed_frames" in item and "S02" in item for item in violations))

        incomplete = {
            "schema": "vrd-production-plan@2",
            "segments": [{
                "id": "S01",
                "source_window_s": [0.0, 0.2],
                "observed_frames": [0, 1, 2, 3],
            }],
        }
        incomplete_violations = detect_shots.check_plan_against_shots(incomplete, shots)
        self.assertTrue(any("source_fact" in item for item in incomplete_violations))
        self.assertTrue(any("uncertainties" in item for item in incomplete_violations))

    def test_detect_shots_cli_writes_json_and_blocks_cross_cut_plan(self):
        with tempfile.TemporaryDirectory() as tmp:
            project = Path(tmp) / "proj"
            (project / "inputs").mkdir(parents=True)
            (project / "edit").mkdir(parents=True)
            video = project / "inputs/reference.mp4"
            video.write_bytes(b"fake-mp4")
            plan = project / "edit/production-plan.json"
            plan.write_text(json.dumps({"segments": [{"id": "A", "source_window_s": [0.0, 2.0]}]}), encoding="utf-8")

            with patch.object(detect_shots.rec, "probe", return_value={
                "streams": [{"codec_type": "video", "avg_frame_rate": "30/1"}],
                "format_duration": "3.0",
            }), patch.object(detect_shots, "_probe_frame_times", return_value=[i / 30.0 for i in range(90)]), \
                 patch.object(detect_shots, "_detect_scdet_frames", return_value=[30, 60]), \
                 patch.object(detect_shots, "_detect_mad_frames", return_value=([30], 90)), \
                 patch.object(detect_shots, "_render_contact_sheet"), \
                 patch.object(sys, "argv", [
                     "detect_shots.py", "--project", str(project),
                     "--video", "inputs/reference.mp4", "--check-plan", "edit/production-plan.json",
                 ]), patch("builtins.print") as mock_print:
                code = detect_shots.main()
            self.assertEqual(code, 2)
            out = json.loads(mock_print.call_args[0][0])
            self.assertFalse(out["ok"])
            self.assertEqual(out["shots_count"], 3)
            self.assertTrue((project / "evidence/shots_reference/shots.json").is_file())

    def test_vfr_shots_use_frame_pts_not_average_rate(self):
        pts = [0.0, 0.04, 0.08, 0.2, 0.24, 0.6, 0.64, 0.9]
        shots = detect_shots.build_shots(8, 30, [5], frame_times=pts, end_time_s=1.1)
        self.assertEqual(shots[0]["source_window_s"], [0.0, 0.6])
        self.assertEqual(shots[1]["source_window_s"], [0.6, 1.1])
        self.assertEqual(shots[0]["frame_pts_s"], pts[:5])
        self.assertEqual(shots[0]["process_frames"], [0, 1, 2, 3])
        self.assertEqual(shots[1]["process_frames"], [5, 6, 7])

    def test_v2_rejects_even_one_millisecond_cross_cut_and_sparse_observation(self):
        shots = detect_shots.build_shots(120, 30, [60])
        segment = {"id": "A", "source_window_s": [0.0, 2.0], "source_fact": "subject moves",
                   "uncertainties": [], "observed_frames": [0, 10, 20, 30]}
        plan = {"schema": "vrd-production-plan@2", "segments": [segment]}
        self.assertTrue(any("consecutive" in v for v in detect_shots.check_plan_against_shots(plan, shots)))
        segment["observed_frames"] = [0, 1, 2, 3, 20, 59]
        self.assertEqual(detect_shots.check_plan_against_shots(plan, shots), [])
        segment["source_window_s"] = [0.0, 2.001]
        self.assertTrue(any("boundary" in v for v in detect_shots.check_plan_against_shots(plan, shots)))

    def test_v2_short_shot_requires_all_frames_and_window_owns_observations(self):
        shots = detect_shots.build_shots(9, 30, [3])
        segment = {"id": "A", "source_window_s": [0.0, 0.1], "source_fact": "flash",
                   "uncertainties": [], "observed_frames": [0, 1, 2]}
        plan = {"schema": "vrd-production-plan@2", "segments": [segment]}
        self.assertEqual(detect_shots.check_plan_against_shots(plan, shots), [])
        segment["observed_frames"] = [0, 2]
        self.assertTrue(detect_shots.check_plan_against_shots(plan, shots))
        segment["source_window_s"] = [0.2, 0.3]
        segment["observed_frames"] = [3, 4, 5, 6]
        self.assertTrue(detect_shots.check_plan_against_shots(plan, shots))

    def test_detection_keeps_vfr_raw_frames_and_fails_timestamp_mismatch(self):
        calls = []
        with patch.object(detect_shots.subprocess, "run", side_effect=lambda command, **kw:
                          calls.append(command) or type("Result", (), {"returncode": 0, "stdout": b"", "stderr": b""})()):
            detect_shots._detect_mad_frames(Path("fake.mp4"), 22)
        self.assertIn("passthrough", calls[0])
        with self.assertRaises(ValueError):
            detect_shots.build_shots(3, 30, [], frame_times=[0, 0.1])
        with self.assertRaises(ValueError):
            detect_shots.build_shots(3, 30, [], frame_times=[0, 0.1, 0.05])


if __name__ == "__main__":
    unittest.main()
