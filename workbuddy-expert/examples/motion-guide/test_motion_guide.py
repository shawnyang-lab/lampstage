import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

from motion_guide import probe, render, schedule


class TimingTests(unittest.TestCase):
    def test_baseline_conserves_order_and_length(self):
        for n in range(1, 61):
            for m in range(n, 3 * n + 1):
                counts = schedule(n, m)
                self.assertEqual(len(counts), n)
                self.assertEqual(sum(counts), m)
                self.assertGreaterEqual(min(counts), 1)
                self.assertLessEqual(max(counts) - min(counts), 1)

    def test_badge_window(self):
        before = schedule(52, 72)
        after = schedule(52, 72, (23, 31), (33, 36))
        self.assertEqual(sum(before[23:32]), 12)
        self.assertEqual(sum(after[23:32]), 9)
        self.assertEqual(sum(after), 72)
        self.assertEqual(min(after), 1)
        self.assertEqual({i: b - a for i, (a, b) in enumerate(zip(before, after)) if a != b},
                         {24: -1, 27: -1, 29: -1, 33: 1, 34: 1, 36: 1})

    def test_reject_frame_loss_or_invalid_windows(self):
        for args in [(0, 3), (8, 7), (52, 72, (23, 31)), (52, 72, (23, 31), (31, 35)),
                     (52, 72, (23, 31), (33, 34)), (52, 72, (-1, 20), (24, 30))]:
            with self.subTest(args=args), self.assertRaises(ValueError):
                schedule(*args)


@unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "Requires FFmpeg")
class ClipTests(unittest.TestCase):
    def test_render_pixels_and_repeated_frames(self):
        with tempfile.TemporaryDirectory() as folder:
            src = Path(folder) / "input.mkv"
            dst = Path(folder) / "result.mp4"
            # Encode a different shade in each frame so we can recover its index.
            pixels = b"".join(bytes([10 + i * 4]) * 80 * 80 for i in range(52))
            subprocess.run(["ffmpeg", "-v", "error", "-f", "rawvideo", "-s", "80x80",
                            "-pix_fmt", "gray", "-r", "30", "-i", "-", "-c:v", "ffv1",
                            str(src)], check=True, input=pixels)
            counts = render(src, dst, 72, 24, 35, (23, 31), (33, 36))
            self.assertEqual(probe(dst), (80, 80, 72))
            raw = subprocess.check_output(["ffmpeg", "-v", "error", "-i", str(dst),
                                           "-pix_fmt", "rgb24", "-f", "rawvideo", "-"])
            expected = [i for i, n in enumerate(counts) for _ in range(n)]
            for index, original in enumerate(expected):
                offset = index * 80 * 80 * 3
                self.assertAlmostEqual(raw[offset + 26 * 80 * 3], 128, delta=3)
                self.assertAlmostEqual(raw[offset + 30 * 80 * 3], 10 + 4 * original, delta=3)
            with self.assertRaises(ValueError):
                render(src, dst, 72, 24, 35)


if __name__ == "__main__":
    unittest.main()
