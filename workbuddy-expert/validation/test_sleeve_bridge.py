"""穿袖的过程参考、固定机位及验收，不访问平台。"""
import copy
import unittest
from unittest.mock import patch
import test_sleeve_motion as st
import sleeve_motion as sm
import sleeve_bridge as br
import wear_review


class BridgeTests(unittest.TestCase):
    def setUp(self):
        base=st.SleeveTests()
        base.setUp()
        self.seg,self.rule,self.spans,self.steps=base.seg,base.rule,base.spans,base.steps
        self.seg['references'][1:1]=[dict(role='character',sha256='c'*64),dict(role='product_detail',sha256='d'*64)]
        self.seg.update(structure_regions=dict(arm=[13,27,86,43]),observed_frames=list(range(23)))
        self.mid=self.rule['bridge']=dict(sha256='d'*64,source_frame=6,stage='inside',side='right',cuff_empty=True,forearm_visible=True,supported=True,cuff=[94,50],edge=[39,48],fixed_box=[1,4,35,20])
        self.fields=dict(same_view=True,cuff_empty=True,forearm_visible=True,supported=True)
        self.spans[2].update(self.fields)
        self.base=bytes([100]*1728)
        self.dark=bytes([10]*1728)
        self.refs=[self.base]*3

    def test_opt_in_and_instruction(self):
        self.assertIsNone(sm.plan_error(self.seg,sm.instruction(self.rule)))
        self.assertIn('图3',sm.instruction(self.rule))
        info=sm.advice(self.seg,sm.instruction(self.rule))['middle']
        self.assertFalse(info['timing_locked'])
        self.assertEqual(info['slot'],3)
        self.assertEqual(sm.plan_error(self.seg,sm.instruction({k:v for k,v in self.rule.items() if k!='bridge'})),'sleeve_instruction_required')
        del self.rule['bridge']
        self.assertIsNone(sm.plan_error(self.seg))
        self.assertNotIn('图3',sm.instruction(self.rule))

    def test_replaced_or_stale_photo(self):
        ref=self.seg['references'][2]
        ref.update(role='product')
        self.assertEqual(sm.plan_error(self.seg),'bridge_slots_required')
        ref.update(role='product_detail',sha256='a'*64)
        self.assertEqual(sm.plan_error(self.seg),'bridge_image_mismatch')
        self.mid['sha256']='a'*64
        self.assertEqual(sm.plan_error(self.seg),'bridge_image_mismatch')

    def test_geometry_and_direction(self):
        for change,err in [(dict(edge=[32,48]),'span_unverified'),(dict(edge=[43,48]),'span_unverified'),
                           (dict(cuff=[82,49]),'camera_mismatch'),(dict(side='left'),'contact_required'),
                           (dict(cuff_empty=1),'contact_required'),(dict(supported=False),'contact_required'),
                           (dict(edge=[39,10]),'landmarks_required'),(dict(fixed_box=[2,20,32,20]),'fixed_area_required'),
                           (dict(fixed_box=[0,0,9,11]),'fixed_area_required'),(dict(source_frame=True),'source_frame_required'),
                           (dict(source_frame=23),'source_frame_required')]:
            item=copy.deepcopy(self.seg)
            br.bridge(item).update(change)
            self.assertEqual(sm.plan_error(item),'bridge_'+err,change)
        self.seg['observed_frames']=True
        self.assertEqual(sm.plan_error(self.seg),'bridge_source_frame_required')

    def test_source_timing(self):
        seq=[dict(id='arm',source_steps=[0,3,10,22])]
        self.assertIsNone(br.event_error(self.seg,seq))
        for f in (0,1,11,22):
            self.mid['source_frame']=f
            self.assertEqual(br.event_error(self.seg,seq),'bridge_source_frame_required')
        self.assertTrue(br.event_error(self.seg,[]))

    def test_independent_image_review(self):
        review=dict(**self.fields,observed='成人掌下承托，前臂留在袖外',sha256='d'*64,source_frame=6)
        self.assertTrue(br.reviewed(self.mid,review))
        for field in review:
            self.assertFalse(br.reviewed(self.mid,dict(review,**{field:None})))

    def test_motion_evidence_required(self):
        def check(spans,steps):
            return sm.timeline_error(self.rule,spans,[0,60],steps)
        self.assertIsNone(check(self.spans,self.steps))
        for field in self.fields:
            spans=copy.deepcopy(self.spans)
            del spans[2][field]
            self.assertEqual(check(spans,self.steps),'bridge_motion_missing')
        self.assertEqual(check(self.spans,[12,18,21,29]),'bridge_motion_missing')
        self.spans[2]['visibility']='occluded'
        self.assertEqual(check(self.spans,self.steps),'bridge_motion_missing')

    def test_failure_pattern_and_edit_offsets(self):
        frames=[self.base]*7+[self.dark]*56+[self.base]*10
        result=br.classify(self.refs,frames,0)
        self.assertEqual(result['breaks'],[[7,63]])
        self.assertEqual(result['jumps'],[7,63])
        self.assertEqual(br.classify(self.refs,frames,69)['breaks'],[[76,132]])
        self.assertEqual(br.classify(self.refs,frames[63:],63)['status'],'no_alert')

    def test_minor_change_and_eyelid(self):
        shifted=bytes([111]*1728)
        blink=bytes([12]*144)+shifted[144:]
        sample=[self.base,shifted,blink,blink,shifted,self.base]
        self.assertEqual(br.classify(self.refs,sample,69)['status'],'no_alert')
        self.assertRaisesRegex(ValueError,'camera_mismatch',br.classify,[self.base,self.dark,self.dark],sample,0)

    def test_one_way_drift_and_flash_need_review(self):
        for frames in ([self.base]*4+[self.dark]*5,[self.base,self.dark,self.base],[self.dark]*6):
            result=br.classify(self.refs,frames,0)
            self.assertFalse(result['breaks'])
            self.assertEqual(result['status'],'review_required')
            note=dict(continuous=True,observed='查看手臂经过面部的连续遮挡',jumps=result['jumps'],drift_windows=result['drift_windows'])
            with patch.object(br,'audit',return_value=result):
                def check(note,entry=result):
                    return br.verify_camera(None,self.seg,None,[0,len(frames)],dict(camera=entry),note)
                self.assertFalse(check({}))
                self.assertTrue(check(dict(camera_review=note)))
                self.assertFalse(check(dict(camera_review=note),{}))
                self.assertFalse(check(dict(camera_review=dict(note,jumps=[66]))))

    def test_break_cannot_be_cleared_by_annotation(self):
        result=br.classify(self.refs,[self.base]+[self.dark]*3+[self.base],0)
        with patch.object(br,'audit',return_value=result):
            self.assertFalse(br.verify_camera(None,self.seg,None,[0,5],dict(camera=result),dict(camera_review=dict(continuous=True))))
            self.seg['id']='S05'
            with patch.object(wear_review,'plan_error',return_value=None),patch.object(wear_review,'required',return_value=True):
                self.assertEqual(wear_review.candidate_errors(None,{},self.seg,None,{},5),['bridge_camera_break'])

    def test_decode_shortage_and_invalid_window(self):
        with patch('subprocess.check_output',return_value=self.base) as decode:
            self.assertRaisesRegex(ValueError,'invalid_wear_window',br.samples,'v',self.mid['fixed_box'],[4,4])
            decode.assert_not_called()
            self.assertRaisesRegex(ValueError,'bridge_frame_count',br.samples,'v',self.mid['fixed_box'],[69,92])
            self.assertIn('trim=start_frame=69:end_frame=92',str(decode.call_args))

    def test_three_image_take_keeps_local_reviewed_end_goal(self):
        self.rule['take']='free_end'
        self.seg['end_target']=self.seg['references'].pop()
        self.assertEqual(len(self.seg['references']),3)
        self.assertIsNone(sm.plan_error(self.seg))
        self.assertNotIn('图4',sm.instruction(self.rule))
        self.assertIn('指尖',sm.instruction(self.rule))
        self.assertFalse(sm.advice(self.seg,'')['middle']['end_locked'])
        for fields in [dict(end_target=None),dict(end_target=dict(role='end_state',sha256='c'*64)),
                       dict(references=self.seg['references']+[self.seg['end_target']])]:
            self.assertIsNotNone(sm.plan_error(dict(self.seg,**fields)))
        del self.rule['take']
        self.assertIsNotNone(sm.plan_error(self.seg))

    def test_compact_keeps_camera_and_only_describes_visible_parts(self):
        self.rule['take']='compact'
        text=sm.instruction(self.rule)
        self.assertIn('掌心',text)
        self.assertIn('腕口',text)
        self.assertIn('指尖',text)
        self.assertLess(len(text),110)
        self.assertIsNone(sm.plan_error(self.seg,text))
        self.assertTrue(sm.advice(self.seg,text)['middle']['end_locked'])
        self.rule['take']='unexpected'
        self.assertIsNotNone(sm.plan_error(self.seg))
