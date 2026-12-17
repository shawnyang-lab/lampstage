import sys
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "lampstage-creative-expert/scripts/vrd-customer"))
import detect_shots
import shot_timing as timing
import cut_windows
import revision_creation
import source_bindings as sb


class ShotTimingTests(unittest.TestCase):
    def test_motion_track_validated_and_bound_to_reuse(self):
        spec = dict(source_window_s=[0, 1], guide_retime=1, fps=30,
                    audio_policy='source_or_silence', motion_mask_top_permille=[100, 350])
        plan = {'source': {'sha256': 'a' * 64}}
        media = {'streams': [{'codec_type': 'video', 'width': 160, 'height': 240}]}
        key = revision_creation.guide_key(plan, dict(guide_spec=spec), media)
        self.assertEqual(key['motion_mask_top_permille'], [100, 350])
        spec['motion_mask_top_permille'][0] = 110
        self.assertNotEqual(key, revision_creation.guide_key(plan, dict(guide_spec=spec), media))
        self.assertFalse(sb.valid_motion_mask(dict(spec, motion_mask_top_pct=20)))
        for bad in (None, [], 120, '110', [True], [9], [351], ['10'], [10.0], [10, None]):
            self.assertFalse(sb.valid_motion_mask(dict(spec, motion_mask_top_permille=bad)))

    @unittest.skipUnless(shutil.which('ffmpeg') and shutil.which('ffprobe'), 'requires FFmpeg')
    def test_motion_track_uses_trimmed_source_before_retime_and_padding(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            src = root / 'motion.mp4'
            subprocess.run(['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', 'color=red:s=160x240:r=30:d=2',
                            '-c:v', 'libx264', str(src)], check=True)
            args = dict(id='track', source_window_s=[0.5, 1.5], guide_retime=2.5,
                        short_shot_mode='tail_hold', request_duration_s=3, motion_mask_top_permille=[100]*29)
            with self.assertRaisesRegex(ValueError, 'motion_mask_frame_count'):
                cut_windows.encode_window(src, args, root, 24)
            args['motion_mask_top_permille'] = [250]*10 + [100]*10 + [200]*10
            item = cut_windows.encode_window(src, args, root, 24)
            self.assertEqual(item['source_frame_range'], [15, 45])
            buf = subprocess.check_output(['ffmpeg','-v','error','-i',str(item['file']),
                                           '-pix_fmt','rgb24','-f','rawvideo','-'])
            self.assertEqual(len(buf), 160*240*3*72)
            for n in range(72):
                height = 60 if n < 20 else 24 if n < 40 else 48
                offset = ((n*240+height)*160+80)*3
                self.assertTrue(all(abs(v-128)<10 for v in buf[offset-1920:offset-1917]), n)
                self.assertGreater(buf[offset+1920], 235, n)
                self.assertLess(buf[offset+1921], 16, n)

    def test_motion_mask_is_opt_in_and_part_of_reuse_key(self):
        plan = {'source': {'asset_id': 'source', 'sha256': 'a' * 64}, 'source_duration_s': 1}
        spec = dict(source_asset_id='source', source_sha256='a' * 64, source_window_s=[0, 1],
                    guide_retime=2.5, short_shot_mode='tail_hold', fps=24, audio_policy='source_or_silence')
        segment = dict(source_window_s=[0, 1], request_duration_s=3, guide_spec=spec)
        media = {'streams': [{'codec_type': 'video', 'width': 160, 'height': 240}]}
        plain = revision_creation.guide_key(plan, segment, media)
        self.assertNotIn('motion_mask_top_pct', plain)
        self.assertTrue(sb.guide_spec_valid(plan, segment))
        for val in (True, False, 0, -2, 36, 2.5, '20', None):
            spec['motion_mask_top_pct'] = val
            self.assertFalse(sb.guide_spec_valid(plan, segment))
            with self.assertRaisesRegex(ValueError, 'invalid_motion_mask'):
                cut_windows.encode_window(None, spec, None, 24)
        for val in (1, 20, 35):
            spec['motion_mask_top_pct'] = val
            self.assertTrue(sb.guide_spec_valid(plan, segment))
            self.assertEqual(revision_creation.guide_key(plan, segment, media), dict(plain, motion_mask_top_pct=val))

    @unittest.skipUnless(shutil.which('ffmpeg') and shutil.which('ffprobe'), 'requires FFmpeg')
    def test_motion_mask_only_changes_guide_top_and_preserves_cadence(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            src = root / 'motion.mp4'
            subprocess.run(['ffmpeg','-nostdin','-v','error','-f','lavfi','-i','color=red:s=160x240:r=30:d=1',
                            '-c:v','libx264',str(src)], check=True)
            original = src.read_bytes()
            for mode in ('slow_motion', 'tail_hold'):
                args = dict(id=mode, source_window_s=[0, 1], guide_retime=2.5,
                            short_shot_mode=mode, motion_mask_top_pct=20)
                if mode == 'tail_hold':
                    args['request_duration_s'] = 3
                item = cut_windows.encode_window(src, args, root, 24)
                self.assertEqual(item['source_frame_range'], [0,30])
                data = subprocess.check_output(['ffmpeg','-v','error','-i',str(item['file']),
                    '-map','0:v:0','-pix_fmt','rgb24','-f','rawvideo','-'])
                stride = 160 * 240 * 3
                self.assertEqual(len(data), stride * (72 if mode == 'tail_hold' else 60))
                for offset in range(0, len(data), stride):
                    for y in [0, 45]:
                        start = offset + 160 * y * 3
                        self.assertTrue(all(abs(c - 128) < 10 for c in data[start:start + 3]))
                    start = offset + 160 * 52 * 3
                    self.assertGreater(data[start], 235)
                    self.assertLess(data[start+1], 15)
            self.assertEqual(src.read_bytes(), original)

    def test_all_recommendations_round_trip_through_validation(self):
        for duration in (0.5, 0.56, 0.8, 1.199999, 1.2, 1.3, 1.866667, 2.999999, 3, 3.067, 3.5, 3.6, 11.7):
            with self.subTest(duration=duration):
                result = timing.recommend_timing(duration)
                self.assertTrue(timing.valid_guide_retime(duration, result["recommended_request_duration_s"],
                    result["recommended_guide_retime"], mode=result["recommended_short_shot_mode"]))

    def test_exported_boundary_duration_and_rate_are_consistent(self):
        for shot in detect_shots.build_shots(351, 30, [2, 30, 51, 69, 92, 109, 165, 217, 259]):
            if shot["recommended_guide_retime"] is None:
                continue
            self.assertTrue(timing.valid_guide_retime(shot["end_s"] - shot["start_s"],
                shot["recommended_request_duration_s"], shot["recommended_guide_retime"],
                mode=shot["recommended_short_shot_mode"]))

    def test_natural_tail_hold_reports_active_and_frozen_parts(self):
        result = timing.recommend_timing(0.8)
        self.assertEqual(result["recommended_guide_retime"], 1.0)
        self.assertEqual(result["recommended_active_duration_s"], 0.8)
        self.assertEqual(result["recommended_pad_hold_s"], 2.2)
        self.assertTrue(timing.valid_guide_retime(0.8, 3, 2, mode="tail_hold"))
        self.assertTrue(timing.valid_guide_retime(0.8, 3, 2.5, mode="tail_hold"))
        self.assertFalse(timing.valid_guide_retime(0.8, 3, 2.50001, mode="tail_hold"))

    def test_thresholds_and_near_native_integer_alignment(self):
        self.assertEqual(timing.recommend_timing(1.2)["recommended_guide_retime"], 2.5)
        self.assertEqual(timing.recommend_timing(3.067)["recommended_request_duration_s"], 3)
        self.assertTrue(timing.valid_guide_retime(3.067, 3, 3 / 3.067))
        self.assertTrue(timing.valid_guide_retime(4, 3.4, .85))
        self.assertFalse(timing.valid_guide_retime(4, 3.399, 3.399 / 4))
        self.assertFalse(timing.valid_guide_retime(1.199, 3, 3 / 1.199))
        self.assertFalse(timing.valid_guide_retime(.49, 3, 1, mode="tail_hold"))
        self.assertEqual(timing.recommend_timing(.49)["recommended_short_shot_mode"], "skip_flash")
        for invalid in (True, float("inf"), float("nan"), "1", None, -1):
            self.assertFalse(timing.valid_guide_retime(invalid, 3, 1))
            if invalid is not None:
                self.assertFalse(timing.valid_guide_retime(3, 3, invalid))


if __name__ == "__main__":
    unittest.main()
