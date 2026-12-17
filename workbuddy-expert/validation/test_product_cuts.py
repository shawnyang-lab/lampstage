"""将分镜节奏映射到已拍商品视频，不向外部提交。"""
from pathlib import Path
import sys
import unittest
import tempfile
import subprocess

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'lampstage-creative-expert/scripts/vrd-customer'))
import product_cuts as pc


class ProductCutsTests(unittest.TestCase):
    def test_real_duration_and_coverage(self):
        shots=[(0,50,0,0,100,100),(50,124,18,8,64,64),(124,192,0,0,100,100)]
        self.assertEqual(pc.windows(shots,192,121),[(0,32),(32,78),(78,121)])
        for bad in [[(0,0,0,0,100,100)],[(1,192,0,0,100,100)],[(0,192,60,0,70,70)],
                    [(0,192,0,0,80,100)],[(0,50,0,0,100,100),(49,192,0,0,100,100)]]:
            with self.assertRaises(ValueError):
                pc.windows(bad,192,121)

    def test_exact_cuts_and_no_replacement(self):
        with tempfile.TemporaryDirectory() as temp:
            root=Path(temp)
            for name,count in [('ref',48),('target',30)]:
                subprocess.run(['ffmpeg','-nostdin','-v','error','-f','lavfi','-i','testsrc2=s=132x180:r=24',
                                '-frames:v',str(count),str(root/(name+'.mp4'))],check=True)
            args=(root/'ref.mp4',root/'target.mp4',[(0,12,0,0,100,100),(12,28,20,10,60,60),(28,48,0,0,100,100)],root/'out.mp4')
            receipt=pc.transfer(*args)
            self.assertEqual(receipt['frames'],48)
            self.assertEqual(receipt['cuts'],[12,28])
            self.assertFalse(receipt['action_verified'])
            with self.assertRaises(FileExistsError):
                pc.transfer(*args)
            with self.assertRaises(ValueError):
                pc.transfer(*args[:-1],root/'other.mp4',warm_window=(32,20))
