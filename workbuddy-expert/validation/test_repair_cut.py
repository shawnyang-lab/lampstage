"""用真视频验证回剪边界、原声、冲突和失败保护。"""
from pathlib import Path
import sys
import tempfile
import subprocess
import unittest

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'lampstage-creative-expert/scripts/vrd-customer'))
import repair_cut as rc


def clip(path,color,n,fps=24):
    subprocess.run(['ffmpeg','-v','error','-nostdin','-f','lavfi','-i',f'color={color}:size=96x160:rate={fps}',
        '-f','lavfi','-i','sine=frequency=500:sample_rate=48000','-t',str(n/fps),'-c:v','libx264',
        '-pix_fmt','yuv420p','-c:a','aac',str(path)],check=True)
    return path


class RepairCutTest(unittest.TestCase):
    def test_two_ranges_exact_and_audio(self):
        with tempfile.TemporaryDirectory() as td:
            root=Path(td)
            src=clip(root/'src.mp4','blue',24)
            red=clip(root/'red.mp4','red',6)
            out=root/'merged.mp4'
            report=rc.replace_shots(src,[(2,8,red),(18,24,red)],out)
            self.assertEqual(rc.audio_hash(src),rc.audio_hash(out))
            self.assertTrue(report['visual_review_required'])
            self.assertEqual(report['inspect_changes'],[2,8,18])
            self.assertEqual(report['frames'],24)
            pix=subprocess.check_output(['ffmpeg','-v','error','-i',str(out),'-vf','scale=1:1',
                '-pix_fmt','rgb24','-f','rawvideo','-'])
            self.assertEqual([i for i in range(24) if pix[3*i]>190],list(range(2,8))+list(range(18,24)))
            with self.assertRaisesRegex(ValueError,'fresh_local'):
                rc.replace_shots(src,[(1,7,red)],out)

    def test_no_implicit_retime_or_overlap(self):
        with tempfile.TemporaryDirectory() as td:
            root=Path(td)
            src=clip(root/'src.mp4','green',24)
            red=clip(root/'red.mp4','red',5)
            mismatch=clip(root/'rate.mp4','blue',5,25)
            for edits in [[(0,6,red)],[(10,15,red),(13,18,red)],[(0,5,mismatch)],
                          [(0,24,src)],[(20,25,red)],[(-1,4,red)],[]]:
                with self.assertRaises(ValueError):
                    rc.replace_shots(src,edits,root/'out.mp4')
                self.assertFalse((root/'out.mp4').exists())
