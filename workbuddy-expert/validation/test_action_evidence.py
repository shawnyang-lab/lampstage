"""合成动作序列与证据绑定。无客户素材或平台调用。"""
import copy
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"lampstage-creative-expert/scripts/vrd-customer"))
import action_evidence as ae
from director_pass import include_observations


def check(labels):
    return ae.assess(labels, [i/25 for i in range(len(labels)+1)])


class EvidenceTests(unittest.TestCase):
    def test_in_order_does_not_authorize_generation_or_accept_video(self):
        result = check(["start"]*4+["process"]*5+["end"]*4)
        self.assertEqual(result["issues"], [])
        self.assertFalse(result["generation_authorized"])
        self.assertEqual(result["acceptance"], "unverified")

    def test_reversal_and_one_frame_finish(self):
        r = check(["end"]*4+["process"]*5+["start"]*4+["end"])
        self.assertIn("end_not_held", r["issues"])
        self.assertIn("state_reversal", r["issues"])
        self.assertIn("方向", ae.next_check(r["issues"]))
        self.assertIn("start_unconfirmed", r["issues"])

    def test_gap_cannot_be_filled_by_matching_ends(self):
        r = check(["start"]*4+["unknown"]*10+["end"]*4)
        self.assertEqual(r["issues"], ["process_unconfirmed", "visibility_gap"])

    def test_variable_timestamp_holds(self):
        seq = ["start"]*2+["process"]*2+["end"]*2
        r = ae.assess(seq, [0,.05,.1,.11,.12,.2,.3])
        self.assertEqual(r["issues"], ["process_unconfirmed"])
        with self.assertRaises(ValueError):
            ae.assess(seq, [0,.05,.1,.11,.11,.2,.3])

    def test_jumps_even_if_not_above_cut_threshold(self):
        changes = [(0., 0.)]+[(.5, 2.)]*72
        changes[32], changes[55] = (15., 25.), (21., 32.)
        r = ae.continuity(changes)
        self.assertEqual(r["events"], [32,55])
        self.assertEqual(r["issue"], "step_transition")
        self.assertIsNone(ae.continuity([(5., 10.)]*30)["issue"])
        self.assertEqual(ae.continuity([(0., 0.)]*20)["issue"], "no_visible_change")
        self.assertEqual(ae.continuity([(0., 0.)])["issue"], "insufficient_samples")

    def test_unchanged_background_is_excluded(self):
        def patch(value):
            return bytes([value])*ae.W*8+bytes([170])*ae.W*(ae.H-8)
        anchors = [patch(i) for i in (20, 100, 180)]
        frames = [patch(i) for i in (20, 60, 100, 177)]
        labels, nearest, count = ae.score_frames(frames, anchors, [0,0,100,100])
        self.assertEqual(labels, ["start","unknown","process","end"])
        self.assertEqual(nearest, {"start":0,"process":2,"end":3})
        self.assertEqual(count, ae.W*8)
        for area in ([0,20,100,60], [20,10,95,50], [0,True,80,50]):
            with self.assertRaises(ValueError):
                ae.score_frames(frames, anchors, area)
        with self.assertRaises(ValueError):
            ae.score_frames(frames, [anchors[0]]*3, [0,0,100,100])

    def test_observations_are_bound_to_both_clips_and_each_shot(self):
        hashes = {"source":"a"*64,"candidate":"b"*64}
        row = {"shot_id":"unit","start_frame":4,"end_frame":12}
        item = {"intent":"打开盖子", "seen":"转到一半时手遮挡", "route":"recheck", "frames":[5,9]}
        info = {"schema":"lampstage-shot-observations@1","source_hashes":hashes,"shots":{"unit":item}}
        output = copy.deepcopy(row)
        include_observations([output], hashes, info)
        self.assertEqual(output["observation"],item)
        for data in (dict(info,source_hashes={"candidate":"x"}),dict(info,shots={}),
                     dict(info,shots={"unit":dict(item,frames=[12])}),
                     dict(info,shots={"unit":dict(item,route="accepted")})):
            with self.assertRaises(ValueError):
                include_observations([row], hashes, data)

    def test_bad_request_id_refused_before_reading(self):
        with self.assertRaisesRegex(ValueError,"bad_request_id"):
            ae.project_inputs(Path("."), "../outside", None)


@unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "Requires FFmpeg")
class ClipTests(unittest.TestCase):
    def test_bound_clip_and_middle_selection(self):
        with tempfile.TemporaryDirectory() as temp:
            work = Path(temp)
            root = work/"example"
            for directory in ("requests/lampstage","edit","candidates/K3"):
                (root/directory).mkdir(parents=True)
            refs, frames = [], b""
            for i, role in enumerate(("start_state","product_detail","end_state")):
                image = root/f"step-{i}.pgm"
                pixels = bytes([25+85*i])*64*112
                image.write_bytes(b"P5\n64 112\n255\n"+pixels)
                refs.append(dict(file=image.name, role=role, sha256=ae.rec.sha256_file(image)))
                frames += pixels*14
            clip = work/"raw.mp4"
            subprocess.run(["ffmpeg","-v","error","-f","rawvideo","-s","64x112","-r","25",
                            "-pix_fmt","gray","-i","-","-c:v","libx264","-pix_fmt","yuv420p",str(clip)],
                           input=frames,check=True)
            sha = ae.rec.sha256_file(clip)
            dest = root/"candidates/K3"/f"demo_{sha[:12]}.mp4"
            clip.rename(dest)
            identifiers = dict(project_id="a",revision_id="b")
            plan = dict(**identifiers,segments=[dict(id="K3",references=refs)])
            request = dict(**identifiers, segment_id="K3", request_id="demo",remote_status="completed",
                           output_sha256=sha,output={"sha256":sha},plan_sha256=ae.rec.canonical_hash(plan))
            (root/"edit/production-plan.json").write_text(json.dumps(plan),"utf8")
            (root/"requests/lampstage/demo.json").write_text(json.dumps(request),"utf8")
            with self.assertRaisesRegex(ValueError,"three_bound_states_required"):
                ae.inspect(root,"demo",work/"absent")
            result = ae.inspect(root,"demo",work/"view",middle="step-1.pgm")
            self.assertIn("step_transition",result["issues"])
            self.assertEqual(result["continuity"]["events"],[14,28])
            self.assertEqual(result["route"],"inspect_mismatch")
            self.assertIn("连续操作",result["next_check"])
            self.assertIn("data:image/jpeg", (work/"view/review.html").read_text("utf8"))
            dest.write_bytes(b"replaced")
            with self.assertRaises(ValueError):
                ae.inspect(root,"demo",work/"blocked",middle="step-1.pgm")
            self.assertFalse((work/"blocked").exists())
