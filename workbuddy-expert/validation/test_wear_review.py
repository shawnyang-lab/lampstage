"""本地模拟，不接入供应商，不将技术检查当成实际验收。"""
from argparse import Namespace
import copy
import json
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'lampstage-creative-expert/scripts/vrd-customer'))
import finish_clip as fc
import wear_review as wr
import validate_plan
import qa_media
import record_review
import review_contract as rc
import source_bindings as sb
import vrd_records as rec
import reference_sample as sample
import test_customer_prepare_create_policy as fixture


GUARD = dict(framing='close', contact_xywh=[12,25,80,48],
             contact_rule='手腕沿袖管进入，外侧唯一袖口停在腕部',
             periphery_rule='取景只包含头肩和双臂，裤腿始终在画面外')


class WearTests(unittest.TestCase):
    def test_risk_uses_actions_not_id(self):
        for action in ('手臂往右侧送入，红袖往肩部提起','成人双手小手向左下伸，袖身沿手臂往肩部套',
                       '指尖从袖口露出，向外引出手掌','sliding the arm through the sleeve',
                       '手套套进手指','裤脚沿脚踝滑退'):
            self.assertEqual(wr.plan_error(dict(action=action),''),'wear_guard_required')
        self.assertIsNone(wr.plan_error(dict(action='白袜和裤腿入镜，镜头平稳后退'),''))
        self.assertIsNone(wr.plan_error({},'手指从纸箱引出绳子'))
        self.assertEqual(wr.plan_error({},'把手送入棉袖'),'wear_guard_required')

    def test_plan_rejects_placeholder_and_outside(self):
        text=GUARD['contact_rule']+GUARD['periphery_rule']
        self.assertIsNone(wr.plan_error({'wear_guard':GUARD},text))
        for change in ({'framing':'none'},{'contact_xywh':[0,80,50,40]},
                       {'contact_xywh':[0,0,1,1]},{'periphery_rule':GUARD['contact_rule']}):
            self.assertTrue(wr.plan_error({'wear_guard':{**GUARD,**change}},text))
        self.assertEqual(wr.plan_error({'wear_guard':GUARD},GUARD['contact_rule']),'wear_prompt_rules_required')

    def test_crop_never_discards_protected_area(self):
        values=[3,13,100,0,600,70,0,477]
        table=fc.reframe_plan(values,[160,30,330,600],(720,1280),20)
        self.assertEqual(list(table),list(range(3,13)))
        self.assertEqual(table[12],(70,0,477,848))
        for keep in (None,[20,0,500,640],[180,0,400,200],[300,400,-10,90]):
            with self.assertRaises(ValueError):fc.reframe_plan(values,keep,(720,1280),20)
        with self.assertRaises(ValueError):fc.reframe_plan(values,[160,30,330,600],(720,1280),12)

    def test_luminance_screen_flags_new_patch_only(self):
        im=bytearray(bytes([145,23,22])*(wr.W*wr.H))
        plain=wr._bright_runs(im)
        for y in range(115,133):
            for x in range(54,65):
                off=(wr.W*y+x)*3
                im[off:off+3]=bytes([224,230,233])
        patch_rows=wr._bright_runs(im)
        self.assertGreater(wr._changed(patch_rows,plain),36)
        self.assertEqual(wr._changed(patch_rows,patch_rows),0)
        self.assertIn('reframe',wr.route('edge'))
        self.assertNotIn('reframe',wr.route('contact'))

    def test_paid_preparation_blocks_before_guide(self):
        with tempfile.TemporaryDirectory() as td:
            root=Path(td)
            plan=fixture.reference_fixture.plan_v2_fixture(root,audio=False)
            sample.fill(root,plan,fps=12)
            plan['segments'][0]['action']='把手臂送入红色袖子'
            self.assertIn('wear_guard_required',[r['code'] for r in validate_plan.validate(plan,root)['errors']])
            with patch.object(sb,'guide_entry') as guide, self.assertRaises(ValueError):
                sb.prepare_binding(root,plan,'A','unused','unused',[])
            guide.assert_not_called()

    def test_real_qa_review_and_rejection(self):
        self._review_cycle(False)

    def test_sleeve_plan_candidate_and_render(self):
        self._review_cycle(True)

    def test_hand_pose_plan_candidate_and_render(self):
        self._review_cycle(True,hand=True)

    def _review_cycle(self,sleeve,hand=False):
        import sleeve_motion as sm
        with tempfile.TemporaryDirectory() as td, patch('builtins.print'):
            root=Path(td)
            plan=fixture.reference_fixture.plan_v2_fixture(root,audio=True)
            seg=plan['segments'][0]
            seg['wear_guard']=copy.deepcopy(GUARD)
            prompt=root/seg['prompt']['file']
            prompt.write_text(prompt.read_text('utf8')+'。'+GUARD['contact_rule']+'。'+GUARD['periphery_rule'],'utf8')
            if sleeve:
                pose=dict(stage='ready',side='right',arms=1,cuffs=1,shoulder=[25,45],hand=[28,52],cuff=[80,48],
                          entry='armhole',continuous=True,sha256=seg['references'][0]['sha256'])
                rule=dict(kind='insert',side='right',before='ready',after='tips',action_id=seg['required_action_ids'][0],
                          keyframes=dict(start_state=pose))
                if hand:
                    rule['hand_pose']=dict(source_view='partial_palm',view='palm',source_thumb='hidden',thumb='head',
                                   support='wrist',contact=[21,55],elbow=[14,61],wrist=[21,54],
                                   fingers='curled',digits='clear',fold='draped',turn='steady',
                                   wrist_continuous=True)
                seg['wear_guard']['sleeve']=rule
                prompt.write_text(prompt.read_text('utf8')+'。'+sm.instruction(rule),'utf8')
            seg['prompt']['sha256']=rec.sha256_file(prompt)
            sample.fill(root,plan,fps=12)
            (root/'edit/production-plan.json').write_text(json.dumps(plan),'utf8')
            obs=root/'evidence/independent.json'
            plan_note=rec.read_json_object(obs)
            self.assertTrue(validate_plan.validate(plan,root)['ok'])
            self.assertNotEqual(sample.review(root),0)
            plan_note['wear_check']=dict(framing='close',contact_xywh=GUARD['contact_xywh'],
                                         contact='模拟动作区域',periphery='模拟外围区域')
            obs.write_text(json.dumps(plan_note),'utf8')
            if sleeve:
                self.assertNotEqual(sample.review(root),0)
                plan_note['wear_check'].update(path_sha256=rec.canonical_hash(rule),sleeve_frames=dict(start_state=dict(
                    sha256=pose['sha256'],stage='ready',observed='模拟袖窿清楚可见',geometry_matches=True)))
                obs.write_text(json.dumps(plan_note),'utf8')
                if hand:
                    self.assertNotEqual(sample.review(root),0)
                    plan_note['wear_check']['hand_review']=dict(source_view='partial_palm',view='palm',thumb='head',
                        support='wrist',digits='clear',wrist_continuous=True,observed='模拟从腕下支撑和自然露掌')
                    obs.write_text(json.dumps(plan_note),'utf8')
            self.assertEqual(sample.review(root),0)
            file='candidates/A/clip.mp4'
            video=root/file
            video.parent.mkdir(parents=True,exist_ok=True)
            shutil.copyfile(root/plan['source']['file'],video)
            sha=rec.sha256_file(video)
            with patch.object(sys,'argv',['qa_media.py','--project',str(root),'--video',file]):
                self.assertEqual(qa_media.main(),0)
            report_path='evidence/qa_candidates_A_clip/report.json'
            report=rec.read_json_object(root/report_path)
            entry=report['wear_scan'][0]
            self.assertEqual(entry['status'],'review_required')
            self.assertEqual(entry['frames'],[0,60])
            self.assertEqual(len(entry['pages']),6)
            aid=seg['required_action_ids'][0]
            decision=dict(segment='A',frames=[0,60],contact='模拟逐帧接触区核验',periphery='模拟检查边缘布料移动',
                        result='pass',visible_results=[dict(action_id=aid,frame=29,visible=True,what='模拟末态手腕已可见')],
                        alerts=[dict(frames=w,result='explained',reason='模拟原本就存在的物体') for w in entry['alert_windows']])
            note=sample.independent(root,plan,seg,'observer',sha)
            args=Namespace(project=root,video=file,segment_id='A',event_id=None,technical_report=report_path,
                           reviewer_id='observer',reviewer_kind='agent',reviewer_method='mock',note=None,result='pass',
                           evidence=[p['grid']['file']+':frames' for p in entry['pages']],observation='evidence/candidate.json',
                           action_check=[f'{aid}:12:30:pass:evidence/qa_candidates_A_clip/grid_every4.jpg:frames'])
            self.assertNotEqual(record_review.record_segment_review(args),0)
            note['wear_reviews']=[decision]
            def write_note():
                (root/args.observation).write_text(json.dumps(note),'utf8')
            if sleeve:
                write_note()
                self.assertNotEqual(record_review.record_segment_review(args),0)
                decision['sleeve_timeline']=[dict(frames=[lo,hi],stage=stage,side='right',connected=True,arms=1,cuffs=1,
                                                   visibility='visible',observed='模拟观察连续袖身'+stage)
                    for lo,hi,stage in [(0,18,'ready'),(18,23,'entering'),(23,29,'inside'),(29,60,'tips')]]
            if hand:
                write_note()
                self.assertNotEqual(record_review.record_segment_review(args),0)
                for span in decision['sleeve_timeline'][:2]:
                    span.update(hand_view='palm',digits='clear',wrist_continuous=True)
                decision['sleeve_timeline'][1]['hand_view']='back'
                write_note()
                self.assertNotEqual(record_review.record_segment_review(args),0)
                decision['sleeve_timeline'][1]['hand_view']='partial_palm'
            decision['visible_results'][0]['visible']=False
            write_note()
            self.assertNotEqual(record_review.record_segment_review(args),0)
            decision['visible_results'][0]['visible']=True
            write_note()
            self.assertEqual(record_review.record_segment_review(args),0)
            event=rc.latest_segment(root,rec.read(root,'qa'),file)
            specs=wr.review_specs(plan,root,[dict(segment='A',output_frames=[0,60])])
            import assemble, delivery_status
            dest='final/render.mp4'
            edit=dict(id='A',file=file,in_frame=0,out_frame=60,speed=1,action_items=[aid])
            edl=dict(edl_id='test',output=dict(path=dest,width=144,height=256,fps=12),segments=[edit],
                     audio=dict(mode='source_copy',source=plan['source']['file']))
            (root/'edit/edl.json').write_text(json.dumps(edl),'utf8')
            with patch.object(sys,'argv',['assemble.py','--project',str(root)]):
                self.assertEqual(assemble.main(),0)
            with patch.object(sys,'argv',['qa_media.py','--project',str(root),'--video',dest]):
                self.assertEqual(qa_media.main(),0)
            manifest=rec.read_json_object(root/(dest+'.manifest.json'))
            final=rec.read_json_object(root/'evidence/qa_final_render/report.json')['wear_scan'][0]
            for scope,kind in [('visual','frames'),('action','action_review'),('audio','audio_review'),('playback','playback_log')]:
                row=dict(schema=rc.CONTRACT,event_id='mock-'+scope,asset_sha256=manifest['sha256'],
                         scope=scope,file=dest,result='pass',normal_playback=True,joins_checked=True,heard=True,
                         output_actions_sha256=rec.canonical_hash(manifest['output_actions']),
                         reviewer=dict(id='observer',kind='agent',method='mock'),
                         evidence=[rc.evidence_item(root,'evidence/obs.jpg',kind)])
                if scope=='visual':visual=copy.deepcopy(row)
                rec.append(root,'qa',row)
            status=delivery_status.assess(root,dest)
            self.assertEqual(status['label'],'preview')
            self.assertIn('delivery_wear_review_required',[x['code']for x in status['errors']])
            decision_out=copy.deepcopy(decision)
            decision_out['alerts']=[dict(frames=w,result='explained',reason='模拟验证衣物反光') for w in final['alert_windows']]
            final_note=dict(candidate_sha256=manifest['sha256'],observer='observer',wear_reviews=[decision_out])
            (root/'evidence/final.json').write_text(json.dumps(final_note),'utf8')
            final_obs=rc.evidence_item(root,'evidence/final.json','observation')
            visual.update(event_id='mock-visible',observation=final_obs,
                          evidence=[final_obs]+[p['grid'] for p in final['pages']])
            if sleeve:
                bad=copy.deepcopy(final_note)
                if hand:
                    bad['wear_reviews'][0]['sleeve_timeline'][1]['hand_view']='back'
                else:
                    bad['wear_reviews'][0]['sleeve_timeline'][1]['visibility']='occluded'
                (root/'evidence/missed.json').write_text(json.dumps(bad),'utf8')
                missed=rc.evidence_item(root,'evidence/missed.json','observation')
                rec.append(root,'qa',dict(visual,event_id='mock-missing',observation=missed,evidence=[missed]+visual['evidence'][1:]))
                self.assertEqual(delivery_status.assess(root,dest)['label'],'preview')
            rec.append(root,'qa',visual)
            status=delivery_status.assess(root,dest)
            self.assertEqual(status['label'],'qualified_delivery',status['errors'])
            self.assertFalse(status['accepted_by_user'])
            (root/final['pages'][-1]['grid']['file']).write_bytes(b'changed')
            self.assertEqual(delivery_status.assess(root,dest)['label'],'preview')
            def valid():
                return wr.reviewed(root,video,sha,specs,event,report_event=event,
                                   output_actions=[dict(id=aid,segment_id='A',output_steps=[12,18,23,29])])
            self.assertTrue(valid())
            with patch.object(wr,'scan',return_value=[[11,14]]):
                self.assertFalse(valid())
            report['wear_scan'][0]['alert_windows']=[[11,14]]
            (root/report_path).write_text(json.dumps(report),'utf8')
            event['evidence'][0]=rc.evidence_item(root,report_path,'technical_report')
            with patch.object(wr,'scan',return_value=[[11,14]]):
                self.assertFalse(valid())
                decision['alerts']=[dict(frames=[11,14],result='explained',reason='合成测试白色布料')]
                write_note()
                event['observation'].update(rc.evidence_item(root,args.observation,'observation'))
                for i,e in enumerate(event['evidence']):
                    if e['kind']=='observation':event['evidence'][i]=event['observation']
                self.assertTrue(valid())
                (root/entry['pages'][0]['grid']['file']).write_bytes(b'changed')
                self.assertFalse(valid())
