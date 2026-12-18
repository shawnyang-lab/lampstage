"""整片导演初检，测试只用合成素材，不依赖账户和平台。"""
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"lampstage-creative-expert/scripts/vrd-customer"))
import director_pass as dp


def shot(start=0, length=52):
    return {"shot_id": "S12", "start_frame": start, "mid_frame": start+length//2,
            "end_frame": start+length, "end_s": (start+length)/30,
            "source_window_s": [start/30, (start+length)/30],
            "frame_pts_s": [i/30 for i in range(start, start+length)],
            "is_static_shot": False, **dp.cuts.recommend_timing(length/30)}


class DirectorTests(unittest.TestCase):
    def test_product_change_blocks_original_motion_even_when_manually_picked(self):
        rows = dp.review([shot()], [(2, 5)]*52)
        context = {"source": "a"*64, "product": "b"*64}
        spec = {"schema":"lampstage-adaptation@1", "inputs":context,
                "features":{"pump":"absent","cap":"present"},
                "shots":{"S12":{"frames":[0,52], "requires":["pump"],
                                "intent":"展示取用方法","target":"演示开盖"}}}
        dp.adapt(rows, context, spec)
        self.assertEqual(rows[0]["adaptation"]["decision"], "redesign")
        self.assertIsNone(dp.pick(rows, "auto"))
        with self.assertRaisesRegex(ValueError, "pilot_not_motion_shot"):
            dp.pick(rows, "S12")
        spec["features"]["pump"] = "unknown"
        dp.adapt(rows, context, spec)
        self.assertEqual(rows[0]["adaptation"]["decision"], "verify")
        self.assertIsNone(dp.pick(rows, "auto"))
        spec["features"]["pump"] = "present"
        dp.adapt(rows, context, spec)
        self.assertIs(dp.pick(rows, "auto"),rows[0])
        for wrong in [dict(context, product="c"*64), dict(context,source="c"*64)]:
            with self.assertRaisesRegex(ValueError,"adaptation_inputs"):
                dp.adapt(rows,wrong,spec)
        for patch in [dict(frames=[1,52]),dict(requires=[]),dict(requires=["missing"]),
                      dict(requires=["cap","cap"]),dict(intent=" "),dict(decision="retain")]:
            bad = {**spec,"shots":{"S12":{**spec["shots"]["S12"],**patch}}}
            with self.assertRaisesRegex(ValueError,"adaptation_shot"):
                dp.adapt(rows,context,bad)

    def test_adaptation_inputs_and_review_binding(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            src, product, spec = root/"ref.mp4", root/"photo.png", root/"shot.map"
            subprocess.run(["ffmpeg","-v","error","-f","lavfi","-i","testsrc2=s=160x256:r=30:d=1.8",
                            "-c:v","libx264",str(src)],check=True)
            subprocess.run(["ffmpeg","-v","error","-i",str(src),"-frames:v","1",str(product)],check=True)
            with self.assertRaisesRegex(ValueError,"product_and_adaptation_required"):
                dp.direct(src, root/"bad", product=product)
            inputs = {"source":dp.rec.sha256_file(src),"product":dp.rec.sha256_file(product)}
            spec.write_text(json.dumps({"schema":"lampstage-adaptation@1", "inputs":inputs,
                "features":{"hinge":"absent"},
                "shots":{"S01":{"frames":[0,54],"requires":["hinge"],"intent":"展示开合","target":"改拍滑盖"}}}), "utf-8")
            plan = dp.direct(src,root/"review",product=product,adaptation=spec)
            self.assertIsNone(plan["pilot"])
            self.assertEqual(plan["adaptation_hashes"]["map"],dp.rec.sha256_file(spec))
            self.assertEqual(plan["shots"][0]["adaptation"]["decision"],"redesign")
            self.assertNotIn(str(root),(root/"review/review.html").read_text("utf-8"))
            notes = {"schema":"lampstage-shot-observations@1",
                     "source_hashes":{"source":inputs["source"],"candidate":"b"*64},
                     "shots":{"S01":{"intent":"检查开合","seen":"滑动","frames":[4],"route":"keep"}},
                     "adaptation_hashes":plan["adaptation_hashes"]}
            dp.include_observations(plan["shots"],notes["source_hashes"],notes,plan["adaptation_hashes"])
            for mismatch in (None,dict(plan["adaptation_hashes"],map="c"*64)):
                with self.assertRaisesRegex(ValueError,"observation_context_mismatch"):
                    dp.include_observations(plan["shots"],notes["source_hashes"],notes,mismatch)

    def test_sustained_motion_is_reviewed_without_splitting_a_shot(self):
        # 连续平移、孤立切点、末尾强变、另有独立切镜证据的连续高变化。
        frames = [bytes([v])*64 for v in (0, 27, 55, 82, 82, 171, 171, 142, 113, 84, 0)]
        self.assertEqual(dp.cuts.sustained_motion([1, 2, 5, 8, 10], [], frames, 2), [2, 8])
        self.assertEqual(dp.cuts.sustained_motion([2, 8], [9], frames, 2), [2])
        self.assertEqual(dp.cuts.sustained_motion([2], [], None, 2), [])

    def test_ambiguous_motion_is_visible_but_not_an_automatic_pilot(self):
        row = dp.review([shot()], [(1, 3)]*52, motion_checks=[12, 20])[0]
        self.assertEqual(row["motion_checks"], [12, 20])
        self.assertTrue({11, 12, 19, 20} <= set(row["reference"]["inspect"]))
        self.assertIsNone(dp.pick([row], "auto"))
        self.assertIs(dp.pick([row], row["shot_id"]), row)

    def test_late_local_action_and_no_cut_leakage(self):
        frames = [bytes(64*112)] * 52
        event = bytearray(frames[0])
        for i in range(16):
            event[i*64:i*64+16] = bytes([90])*16
        frames[37:] = [bytes(event)]*15
        diffs = dp.steps(frames)
        self.assertEqual(diffs[37][1], 90)
        diffs[0] = (255, 255)
        action = dp.motion(shot(), diffs)
        self.assertEqual(action["peaks"], [37])
        self.assertTrue({0, 36, 37, 51} <= set(action["inspect"]))

    def test_cut_tolerance_and_missing_transition(self):
        rows = [shot(), shot(52)]
        rows[-1]["shot_id"] = "S13"
        changes = [(0, 0)] * 104
        out = dp.review(rows, changes, changes, [28, 53, 89])
        self.assertEqual([r["watch"] for r in out], [[28], [89]])
        self.assertEqual(dp.review(rows, changes, changes, [89])[1]["watch"], [52, 89])

    def test_continuous_difference_and_low_energy_noise(self):
        for base, changed, expected in ((6, 13, "higher"), (10, 3, "lower"),
                                        (0.2, 1.1, None), (9, 12, None)):
            result = dp.review([shot()], [(base, 0)]*52, [(changed, 0)]*52)[0]
            self.assertEqual(result.get("activity"), expected)
            self.assertEqual(result["watch"], [])

    def test_flash_and_static_excluded_from_auto_pilot(self):
        static, flash = shot(), shot(52, 2)
        static["is_static_shot"] = True
        rows = dp.review([static, flash], [(12, 1)]*54)
        self.assertIsNone(dp.pick(rows, "auto"))
        with self.assertRaises(ValueError):
            dp.pick(rows, "S12")
        self.assertEqual(rows[1]["reference"]["inspect"], [52, 53])

    def test_strongest_eligible_motion_is_picked_without_shot_name(self):
        rows = [shot(), shot(52)]
        rows[1]["shot_id"] = "new_name"
        values = [(1, 2)]*104
        values[86] = (2, 80)
        self.assertEqual(dp.pick(dp.review(rows, values), "auto")["shot_id"], "new_name")

    def test_same_frame_count_does_not_imply_timestamp_alignment(self):
        left, right = shot(), shot(30)
        dp.align([left], [right])
        right["frame_pts_s"][29] += .010
        with self.assertRaisesRegex(ValueError, "timeline_mismatch"):
            dp.align([left], [right])
        with self.assertRaisesRegex(ValueError, "timeline_mismatch"):
            dp.align([left], [shot(0, 51)])

    def test_global_to_shot_local_schedule(self):
        spec = dp.draft(shot(165), (188, 196), (198, 201))
        counts = spec["motion_frame_counts"]
        self.assertEqual(len(counts), 52)
        self.assertEqual((min(counts), sum(counts), sum(counts[23:32])), (1, 72, 9))
        self.assertEqual(dp.draft(shot(217, 42), mask_top=35)["motion_mask_top_pct"], 35)

    def test_invalid_adjustment_cannot_fall_back_to_another_method(self):
        for args in [(None, None, 36), (None, None, True), ((23, 31), (33, 36), 30),
                     ((23, 31), None, None), ((23, 31), (32, 60), None),
                     ((23, 31), (33, 34), None), ((0, 0), (1, 20), None)]:
            with self.subTest(args=args), self.assertRaises(ValueError):
                dp.draft(shot(), *args)
        with self.assertRaisesRegex(ValueError, "choose_shot"):
            dp.direct(Path("absent.mp4"), Path("new_unused_target"), mask_top=30)

    def test_wrong_reference_cannot_be_replayed(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root/"edit").mkdir()
            (root/"clip.mp4").write_bytes(b"changed")
            plan = {"schema": "vrd-production-plan@2", "segments": [{}],
                    "source": {"file": "clip.mp4", "sha256": "0"*64}}
            (root/"edit/production-plan.json").write_text(json.dumps(plan), "utf-8")
            with self.assertRaisesRegex(ValueError, "source_changed"):
                dp.verify_project(root)

    def test_missing_or_changed_frames_leave_no_partial_output(self):
        with tempfile.TemporaryDirectory() as tmp:
            src, dest = Path(tmp)/"source.mp4", Path(tmp)/"out"
            src.write_bytes(b"first")
            def change(*args):
                src.write_bytes(b"second")
                return []
            with patch.object(dp, "analyze", return_value=([shot()], [], [(0, 0)]*52)), \
                    patch.object(dp, "thumbnails", side_effect=change), \
                    self.assertRaisesRegex(ValueError, "input_changed"):
                dp.direct(src, dest, pilot="none")
            self.assertFalse(dest.exists())


@unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "Requires FFmpeg")
class RenderTests(unittest.TestCase):
    def test_one_pass_review_and_pilot_are_separate_from_live_assets(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            src, out = root/"source.mp4", root/"out"
            subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-f", "lavfi",
                            "-i", "testsrc2=size=160x256:rate=30:duration=1.8",
                            "-c:v", "libx264", str(src)], check=True)
            before = dp.rec.sha256_file(src)
            plan = dp.direct(src, out)
            self.assertEqual(plan["cuts"], [])
            self.assertEqual(plan["pilot"]["frames"], 72)
            self.assertEqual(plan["pilot"]["audio"], "silence")
            self.assertEqual(plan["acceptance"], "unverified")
            self.assertFalse(plan["network"] or plan["paid_service"])
            self.assertEqual(json.loads((out/"director.json").read_text("utf-8")), plan)
            self.assertEqual(dp.rec.sha256_file(out/plan["pilot"]["file"]), plan["pilot"]["sha256"])
            html = (out/"review.html").read_text("utf-8")
            self.assertNotIn("/*__PASS__*/", html)
            self.assertNotIn(str(root), html)
            self.assertFalse((out/"edit").exists())
            with self.assertRaises(FileExistsError):
                dp.direct(src, out)
            with self.assertRaisesRegex(ValueError, "same_clip"):
                dp.direct(src, root/"extra", candidate=src)
            self.assertEqual(dp.rec.sha256_file(src), before)
