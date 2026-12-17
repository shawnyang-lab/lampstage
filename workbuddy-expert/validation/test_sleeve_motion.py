"""穿袖动作边界与时间映射，全程使用模拟数据。"""
import copy
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'lampstage-creative-expert/scripts/vrd-customer'))
import action_matrix as am
import review_contract as rc
import sleeve_motion as sm


class SleeveTests(unittest.TestCase):
    def setUp(self):
        self.start = dict(stage='ready',side='right',arms=1,cuffs=1,entry='armhole',continuous=True,
                          shoulder=[43,36],cuff=[94,50],hand=[40,48],sha256='a'*64)
        self.end = dict(self.start,stage='tips',shoulder=[33,38],cuff=[91,53],hand=[98,54],sha256='b'*64)
        self.rule = dict(kind='insert',side='right',before='ready',after='tips',action_id='arm',
                         keyframes=dict(start_state=self.start,end_state=self.end))
        self.rule['hand_pose']=dict(source_view='partial_palm',view='palm',source_thumb='hidden',thumb='head',
                                   support='wrist',contact=[30,54],elbow=[14,61],wrist=[31,52],
                                   fingers='curled',digits='clear',fold='draped',turn='steady',
                                   wrist_continuous=True)
        self.seg = dict(action='把手臂从肩部送入红色袖子',required_action_ids=['arm'],replication_style='full_restyle',
                        references=[dict(role=k,sha256=v['sha256']) for k,v in self.rule['keyframes'].items()],
                        wear_guard=dict(contact_xywh=[7,25,93,50],sleeve=self.rule))
        self.prompt=sm.instruction(self.rule)
        self.steps=[12,18,23,29]
        self.spans=[dict(frames=[lo,hi],stage=stage,side='right',arms=1,cuffs=1,connected=True,
                         visibility='visible',observed='模拟观察袖身变化'+stage)
                    for lo,hi,stage in [(0,18,'ready'),(18,23,'entering'),(23,29,'inside'),(29,60,'tips')]]

        for span in self.spans[:2]:
            span.update(hand_view='palm',wrist_continuous=True,digits='clear')

    def test_inference_and_advice(self):
        for action,kind in [('手臂往右侧送入，红袖往肩部提起','insert'),('小手伸进袖子','insert'),
                            ('arm into the sleeve','insert'),('手掌从袖口牵出','reveal'),
                            ('cuff slides back','reveal'),('穿着红袖衫，向前送入纸箱',None),
                            ('白袜和裤腿入镜',None)]:
            self.assertEqual(sm.infer(dict(action=action)),kind,action)
        info=sm.advice(self.seg,'')
        self.assertEqual(info['instruction'],self.prompt)
        self.assertEqual(info['error'],'sleeve_instruction_required')
        self.assertEqual(info['stages'],['ready','entering','inside','tips'])
        self.assertTrue(info['end_required'])
        del self.seg['wear_guard']['sleeve']
        self.assertEqual(sm.advice(self.seg,'')['error'],'sleeve_path_required')

    def test_wrong_entry_double_cuff_and_stale_frame(self):
        self.assertIsNone(sm.plan_error(self.seg,self.prompt))
        for changes,code in [({'hand':[93,50]},'wrong_entry'),({'entry':'cuff'},'armhole_required'),
                            ({'continuous':False},'connection_unverified'),({'arms':2},'count_mismatch'),
                            ({'cuffs':True},'count_mismatch'),({'cuff':[39,35]},'axis_invalid'),
                            ({'hand':[1,1]},'hand_outside_contact'),({'side':'left'},'side_changed'),
                            ({'sha256':'e'*64},'stale_keyframe')]:
            obj=copy.deepcopy(self.seg)
            sm.path(obj)['keyframes']['start_state'].update(changes)
            self.assertEqual(sm.plan_error(obj,self.prompt),'sleeve_'+code)
        self.end['hand']=[34,37]
        self.assertEqual(sm.plan_error(self.seg,self.prompt),'sleeve_exit_mismatch')

    def test_insert_requires_new_distinct_end(self):
        self.seg['references'][1]['sha256']=self.start['sha256']
        self.assertEqual(sm.plan_error(self.seg),'sleeve_duplicate_keyframe')
        self.seg['references'].pop()
        self.rule['keyframes'].pop('end_state')
        self.assertEqual(sm.plan_error(self.seg),'sleeve_keyframes_required')

    def test_join_and_exit(self):
        reveal=dict(kind='reveal',side='right',before='tips',after='out',action_id='arm',keyframes={'start_state':self.end})
        nxt=dict(self.seg,action='沿衣袖引出手掌',wear_guard=dict(contact_xywh=[7,25,93,50],sleeve=reveal),
                 references=[dict(role='start_state',sha256=self.end['sha256'])])
        self.assertIsNone(sm.plan_error(nxt,sm.instruction(reveal)))
        self.assertIsNone(sm.join_error(self.seg,nxt))
        self.rule['after']='out'
        self.assertEqual(sm.join_error(self.seg,nxt),'sleeve_join_mismatch')
        spans=[dict(s,stage=phase) for s,phase in zip(self.spans,['tips','tips','emerging','out'])]
        self.assertIsNone(sm.timeline_error(reveal,spans,[0,60],self.steps))
        spans[-1]['stage']='tips'
        self.assertEqual(sm.timeline_error(reveal,spans,[0,60],self.steps),'sleeve_motion_order')

    def test_unobserved_middle_and_backtrack(self):
        def check(spans):
            return sm.timeline_error(self.rule,spans,[0,60],self.steps)
        self.assertIsNone(check(self.spans))
        for i,changes,code in [(1,{'frames':[19,23]},'frames_gap'),(1,{'visibility':'occluded'},'entry_unseen'),
                               (2,{'stage':'ready'},'motion_order'),(1,{'stage':'inside'},'motion_order'),
                               (3,{'visibility':'occluded'},'visibility_unverified'),
                               (2,{'cuffs':2},'continuity_unverified'),(2,{'connected':False},'continuity_unverified')]:
            spans=copy.deepcopy(self.spans)
            spans[i].update(changes)
            self.assertEqual(check(spans),'sleeve_'+code)
        self.assertEqual(check(self.spans[:-1]),'sleeve_frames_gap')

    def test_edit_dropping_one_exact_step(self):
        self.seg.update(source_window_s=[0,5],guide_spec=dict(guide_retime=1),method='motion')
        clip=dict(file='test',in_frame=0,out_frame=60)
        review=dict(action_checks=[dict(id='arm',steps=self.steps)])
        trace=list(range(60))
        with patch.object(rc,'visible_source_frames',return_value=trace),patch.object(rc,'decoded_frames',return_value=60):
            def check():
                return am.edit_errors(None,self.seg,clip,review,dict(output=dict(fps=12)),{'test':'mock'},None)
            self.assertEqual(check(),[])
            trace[23]=22
            self.assertEqual(check(),['edit_drops_sleeve_step'])

    def test_two_projects_verify_local_artifacts_and_side(self):
        import hashlib
        import tempfile
        import json
        with tempfile.TemporaryDirectory() as td:
            projects=[Path(td)/name for name in ('A','B')]
            reveal=dict(kind='reveal',side='right',before='tips',after='out',action_id='arm',keyframes={'start_state':copy.deepcopy(self.end)})
            nxt=dict(self.seg,action='沿衣袖引出手掌',wear_guard=dict(contact_xywh=[7,25,93,50],sleeve=reveal),
                     references=[dict(role='start_state')])
            for root,seg in zip(projects,[self.seg,nxt]):
                (root/'edit').mkdir(parents=True)
                rule=sm.path(seg)
                for item in seg['references']:
                    fname=item['role']+'.png'
                    payload=fname.encode()
                    (root/fname).write_bytes(payload)
                    item.update(file=fname,sha256=hashlib.sha256(payload).hexdigest())
                    rule['keyframes'][item['role']]['sha256']=item['sha256']
                seg['wear_guard'].update(framing='close',contact_rule='模拟成人托起手臂的接触点',periphery_rule='模拟画面边缘无额外肢体')
                data=(sm.instruction(rule)+'模拟成人托起手臂的接触点。模拟画面边缘无额外肢体').encode()
                (root/'prompt.txt').write_bytes(data)
                seg.update(prompt=dict(file='prompt.txt',sha256=hashlib.sha256(data).hexdigest()))
                plan=dict(plan_origin=dict(kind='reference_analysis'),segments=[seg])
                (root/'edit/production-plan.json').write_text(json.dumps(plan),'utf8')
            self.assertIsNone(sm.check_projects(*projects))
            (projects[1]/'start_state.png').write_bytes(b'changed')
            self.assertEqual(sm.check_projects(*projects),'sleeve_binding_unverified')
            reveal['side']='left'
            self.assertEqual(sm.join_error(self.seg,nxt),'sleeve_join_mismatch')

    def test_hand_required_and_binding(self):
        info=sm.advice(self.seg,self.prompt)
        self.assertTrue(info['hand_pose_required'])
        self.assertIn('掌心',self.prompt)
        self.assertIn('手腕',self.prompt)
        self.assertNotIn('椭圆',self.prompt)
        self.assertIn('drawbox',sm.marks(self.seg,'start_state'))
        del self.rule['hand_pose']
        self.assertEqual(sm.plan_error(self.seg),'hand_pose_required')
        self.assertEqual(sm.advice(self.seg,'')['error'],'hand_pose_required')

    def test_pose_rejections(self):
        for change,code in [({'view':'back'},'view_mismatch'),({'view':'hidden'},'view_unverified'),
                            ({'source_thumb':'feet'},'thumb_mismatch'),({'fingers':'unknown'},'shape_unverified'),
                            ({'digits':'uncertain'},'shape_unverified'),({'fold':'false_hole'},'fold_unverified'),
                            ({'wrist':[41,47]},'wrist_direction'),({'wrist_continuous':False},'wrist_direction'),
                            ({'wrist':[40,48]},'wrist_direction'),({'elbow':[1,32]},'landmarks_required'),
                            ({'contact':[40,48]},'support_mismatch'),({'support':'bad'},'support_mismatch'),
                            ({'turn':'snap'},'turn_unverified')]:
            seg=copy.deepcopy(self.seg)
            sm.path(seg)['hand_pose'].update(change)
            self.assertEqual(sm.plan_error(seg),'hand_'+code,change)

    def test_back_and_obscured_reference(self):
        pose=self.rule['hand_pose']
        pose.update(source_view='back',view='back',thumb='feet',source_thumb='feet')
        self.assertIsNone(sm.plan_error(self.seg))
        self.assertIn('手背',sm.instruction(self.rule))
        self.assertNotIn('掌心',sm.instruction(self.rule))
        pose.update(source_view='hidden',source_thumb='hidden')
        self.assertEqual(sm.plan_error(self.seg),'hand_source_unclear')
        pose.update(source_view='side',view='side')
        self.assertIsNone(sm.plan_error(self.seg))
        self.assertEqual(sm.plan_error(self.seg,self.prompt),'sleeve_instruction_required')

    def test_independent_pose_must_match(self):
        check=dict(path_sha256=sm.rec.canonical_hash(self.rule),sleeve_frames={
            k:dict(stage=v['stage'],sha256=v['sha256'],geometry_matches=True,observed='模拟核对袖口和肩部')
            for k,v in self.rule['keyframes'].items()})
        self.assertFalse(sm.independent(self.rule,check))
        check['hand_review']=dict(source_view='partial_palm',view='palm',thumb='head',support='wrist',
                                 wrist_continuous=True,digits='clear',observed='模拟看到腕下承托与掌根')
        self.assertTrue(sm.independent(self.rule,check))
        for key,value in [('view','back'),('thumb','feet'),('digits','uncertain'),('wrist_continuous',False),
                          ('support','palm'),('observed','')]:
            self.assertFalse(sm.independent(self.rule,dict(check,hand_review=dict(check['hand_review'],**{key:value}))))

    def test_motion_cannot_flip_or_invent_hidden_hands(self):
        def assess():
            return sm.timeline_error(self.rule,self.spans,[0,60],self.steps)
        self.assertIsNone(assess())
        self.spans[1]['hand_view']='back'
        self.assertEqual(assess(),'hand_turn_mismatch')
        self.rule['hand_pose']['turn']='to_back'
        self.assertEqual(assess(),'hand_turn_mismatch')
        self.spans[1]['hand_view']='side'
        self.assertEqual(assess(),'hand_turn_unverified')
        self.spans[1]['hand_view']='back'
        self.spans[1]['frames']=[20,23]
        self.spans.insert(1,dict(self.spans[1],frames=[18,20],hand_view='side'))
        self.assertIsNone(assess())
        self.spans[2]['wrist_continuous']=False
        self.assertEqual(assess(),'hand_motion_unverified')
        self.spans[2]['wrist_continuous']=True
        self.spans[3]['hand_view']='palm'
        self.assertEqual(assess(),'hand_hidden_conflict')
