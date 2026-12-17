import copy
import json
from pathlib import Path
import tempfile
import unittest
import subprocess
import sys

SCRIPTS = Path(__file__).resolve().parents[1]/'lampstage-creative-expert'/'scripts'/'vrd-customer'
sys.path.insert(0,str(SCRIPTS))
import vrd_records as rec
import film_edit as fe
import revision_creation as rev
import variant_impact as vi


def plan():
    return {'schema':'vrd-production-plan@2','project_id':'example','revision_id':'v1',
        'plan_origin':{'kind':'reference_analysis'},'segments':[
            {'id':sid,'references':[{'asset_id':'sku','role':'product','sha256':'a'*64},
                                   {'asset_id':'person','role':'character','sha256':'f'*64}],
             'continuity_from':['B'] if sid=='C' else [], 'camera':'fixed','prompt':'old'}
            for sid in 'ABCDE']}


def checked(old, new, bundle, field='prompt', locked=()):
    fact=bundle/'reason.txt'
    fact.write_text('local edit test',encoding='utf-8')
    change={'parent':{'project_id':old['project_id'],'revision_id':old['revision_id'],
                       'plan_sha256':rec.canonical_hash(old)},
            'kind':'local_edit','proposed_plan':new,
            'locked_set':[{'segment_id':name,'field_path':'*','reason':'preserve',
                'sha256':rec.canonical_hash(next(x for x in old['segments'] if x['id']==name))} for name in locked],
            'change_set':[{'change_id':'narrow','segment_id':'B','field_path':field,
                           'before_sha256':rec.canonical_hash(old['segments'][1][field]),
                           'after_sha256':rec.canonical_hash(new['segments'][1][field]),
                           'reason':'test local edit',
                           'evidence':[{'kind':'observation','file':fact.name,'sha256':rec.sha256_file(fact)}]}]}
    return rev._changes(old,change,bundle)[1]


class Variants(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root=Path(self.tmp.name).resolve()
        self.old=plan()
        self.new=copy.deepcopy(self.old)
        self.new['segments'][1]['prompt']='new'

    def test_edit_static_context(self):
        out=checked(self.old,self.new,self.root,locked=['E'])
        self.assertEqual(['B','C'],out['affected_segments'])
        self.assertEqual(['A','D'],out['review_only_segments'])
        self.assertEqual(['A','D','E'],out['reusable_segments'])
        self.assertFalse(out['generation_authorized'])

    def test_locked_chain_rejected(self):
        with self.assertRaisesRegex(rev.RevisionError,'locked_segment_conflict'):
            checked(self.old,self.new,self.root,locked=['C'])

    def test_unknown_dependencies_retain_conservative_behavior(self):
        for data in (self.old,self.new):
            del data['segments'][4]['continuity_from']
        self.assertEqual(list('ABCDE'),checked(self.old,self.new,self.root)['affected_segments'])

    def test_product_swap_no_exemption(self):
        self.assertFalse(vi.fixed_reference_keys(self.old,self.new,'product_swap'))
        new=copy.deepcopy(self.old)
        new['segments'][1]['references'][0]['sha256']='b'*64
        self.assertEqual(list('ABCDE'),checked(self.old,new,self.root,'references')['affected_segments'])

    def test_no_ambiguity(self):
        for value in (None, 'nonsense', 'b'*64):
            with self.subTest(value=value):
                a=plan()
                a['segments'][0]['references'][0]['sha256']=value
                self.assertFalse(vi.fixed_reference_keys(a,a,'local_edit'))

    def test_shared_pose_not_static(self):
        for data in (self.old,self.new):
            data['segments'][4]['references'][0]['role']='start_state'
        self.assertEqual(list('ABCDE'),checked(self.old,self.new,self.root)['affected_segments'])

    def test_unknown_fields_fail(self):
        self.new['segments'][3]['prompt']='other'
        with self.assertRaisesRegex(rev.RevisionError,'unlisted_change'):
            checked(self.old,self.new,self.root)


class Film(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp=tempfile.TemporaryDirectory()
        cls.home=Path(cls.tmp.name).resolve()
        clip=cls.home/'local.mp4'
        subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','testsrc2=s=128x96:r=24:d=2',
                        '-c:v','libx264','-pix_fmt','yuv420p',str(clip)],check=True)
        cls.plan={'format':'lampstage-film@1','intent':'test','audio':'silent','shots':[
            {'id':key,'role':'demonstration','before':'entry','after':'exit','links':[],'file':'local.mp4',
             'frames':[i*16,(i+1)*16],'sha256':rec.sha256_file(clip)} for i,key in enumerate('ABC')]}
        cls.file=cls.home/'work.film'
        cls.file.write_text(json.dumps(cls.plan),encoding='utf8')
        cls.parent=cls.home/'base'
        cls.first=fe.execute(cls.file,cls.parent)

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def setUp(self):
        self.obj=copy.deepcopy(self.plan)

    def run_edit(self, output=None):
        self.file.write_text(json.dumps(self.obj),encoding='utf8')
        return fe.execute(self.file,output,self.parent)

    def test_trim_and_reuse(self):
        self.obj['shots'][1]['frames']=[18,30]
        result=self.run_edit(self.home/'trim')
        self.assertEqual(result['frames'],44)
        self.assertEqual(result['prepare'],['B'])
        self.assertEqual(result['reuse'],['A','C'])
        self.assertEqual(result['review_joins'],['A','C'])
        self.assertEqual(result['state'],'preview')
        self.assertFalse(result['generation_authorized'])
        for n in (0,2):
            self.assertEqual(self.first['shots'][n]['clip_sha256'],result['shots'][n]['clip_sha256'])

    def test_never_overwrite(self):
        with self.assertRaises(ValueError):
            self.run_edit(self.parent)

    def test_invalid_project(self):
        for field,value in [('file','../media.mp4'),('frames',[1,50]),('sha256','0'*64),('links',['C']),('id','B')]:
            with self.subTest(field=field):
                self.obj=copy.deepcopy(self.plan)
                self.obj['shots'][0][field]=value
                with self.assertRaises(ValueError):
                    self.run_edit()

    def test_semantic_change_rechecks_without_recut(self):
        self.obj['shots'][1]['role']='新的呈现意图'
        out=self.run_edit()
        self.assertEqual(out['prepare'],[])
        self.assertEqual(out['review_joins'],['B'])

    def test_missing_audio(self):
        self.obj['audio']='source'
        with self.assertRaisesRegex(ValueError,'source_audio_short'):
            self.run_edit()

    def test_audio_retime(self):
        import array
        tone=self.home/'tone.mp4'
        subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','testsrc2=s=128x96:r=24:d=2',
            '-f','lavfi','-i','sine=frequency=232:sample_rate=48000:duration=2',
            '-c:v','libx264','-c:a','aac',str(tone)],check=True)
        for row in self.obj['shots']:
            row['file']=tone.name
            row['sha256']=rec.sha256_file(tone)
        self.obj['audio']='source'
        self.obj['shots'][1]['frames']=[18,30]
        output=self.home/'tone'
        d=self.run_edit(output)
        self.assertEqual(d['frames'],44)
        raw=subprocess.check_output(['ffmpeg','-v','error','-i',str(output/'preview.mp4'),
            '-vn','-ar','48000','-ac','1','-f','f32le','pipe:1'])
        a=array.array('f', raw)
        self.assertGreater(max(a),0.05)
        for center in [32000,56000]:
            self.assertLess(max(abs(a[i+1]-a[i]) for i in range(center-300,center+300)),0.015)

    def test_tampering(self):
        import shutil
        before=self.parent
        self.parent=shutil.copytree(before,self.home/'bad')
        (self.parent/'part-001.mkv').write_bytes(b'invalid')
        with self.assertRaisesRegex(ValueError,'cache_changed'):
            self.run_edit()
