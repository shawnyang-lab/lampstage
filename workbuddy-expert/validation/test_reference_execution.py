"""参考片提交、独立观察、首尾图与成片动作的正反例。"""
from argparse import Namespace
import copy
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import test_expert_workflow_p0 as workflow
import reference_sample as sample
import reference_review as rr
import action_matrix as matrix
import record_review
import review_contract as rc
import source_bindings as sb
import validate_plan
import vrd_records as rec


class ExecutionTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        project, plan, media, _ = workflow.ExpertWorkflowP0Tests()._build_v2_project(Path(temp.name))
        self.project, self.plan, self.seg = project, plan, plan['segments'][0]
        for target in ('probe', 'validate_media'):
            mock = patch.object(rec, target, return_value=media)
            mock.start()
            self.addCleanup(mock.stop)
        self.obs = project / 'evidence/independent.json'
        self.original = rec.read_json_object(self.obs)
        self.assertTrue(validate_plan.validate(plan, project)['ok'])

    def review(self, observer='codex'):
        with patch('builtins.print'):
            return sample.review(self.project, observer)

    def assert_blocked(self, plan):
        self.assertFalse(validate_plan.validate(plan, self.project)['ok'])
        with self.assertRaises(ValueError), patch.object(sb, 'guide_entry') as guide:
            sb.prepare_binding(self.project, plan, 'A', 'ignored', 'unused', [])
        guide.assert_not_called()

    def test_source_coverage_accepts_one_microsecond_roundoff_only(self):
        for delta, blocked in [(0.000001, False), (0.000002, True), (1 / 30, True)]:
            with self.subTest(delta=delta):
                plan = copy.deepcopy(self.plan)
                plan['source_duration_s'] = plan['segments'][-1]['source_window_s'][1] + delta
                issues = validate_plan.validate(plan, self.project)['errors']
                self.assertEqual(any(item['code'] == 'source_coverage' for item in issues), blocked)

    def test_missing_stale_and_sparse_observations_block_before_guide(self):
        for field, value in (('source_fact', None), ('observed_frames', [0, 12, 36, 45, 68, 89]),
                             ('observed_frames', [0, 43, 44, 45, 46, 90]), ('uncertainties', None),
                             ('observed_frames', [0, 1, 2, 3, 45, 89]), ('uncertainties', ['hidden'])):
            with self.subTest(field=field, value=value):
                plan = copy.deepcopy(self.plan)
                if value is None:
                    plan['segments'][0].pop(field)
                else:
                    plan['segments'][0][field] = value
                self.assertTrue(rr.observation_errors(self.project, plan))
                self.assert_blocked(plan)
        for access in ['frames', 'text']:
            plan = copy.deepcopy(self.plan)
            plan['source_review']['access'] = access
            self.assert_blocked(plan)

    def test_wrong_object_support_or_start_cannot_pass_review(self):
        for key, value in [('object', 'cuff'), ('direction', 'down'), ('before', 'already dressed'),
                           ('support', 'self walking'), ('after', 'seated')]:
            with self.subTest(field=key):
                record = copy.deepcopy(self.original)
                record['observed_events'][0][key] = value
                self.obs.write_text(json.dumps(record))
                self.assertEqual(self.review(), 2)
        for key, value in [('additional_events', ['new chair']), ('start_matches', False),
                           ('product_matches', False), ('isolated', False), ('access', 'text')]:
            self.obs.write_text(json.dumps({**self.original, key: value}))
            self.assertEqual(self.review(), 2)
        self.obs.write_text(json.dumps({**self.original, 'observer': 'maker'}))
        self.assertEqual(self.review('maker'), 2)
        self.assertFalse(sb.read_rows(self.project, 'plan_reviews'))

    def test_prompt_rehash_is_insufficient_and_reviewed_paraphrase_is_allowed(self):
        for words in ('tighten cuff', 'lift the front panel'):
            path = self.project / self.seg['prompt']['file']
            path.write_text(words)
            self.seg['prompt']['sha256'] = rec.sha256_file(path)
            (self.project / 'edit/production-plan.json').write_text(json.dumps(self.plan))
            record = {**self.original, 'prompt_sha256': self.seg['prompt']['sha256']}
            self.obs.write_text(json.dumps(record))
            self.assertEqual(self.review(), 2)
        self.obs.write_text(json.dumps({**record, 'instruction_excerpts': [words]}))
        self.assertEqual(self.review(), 0)
        self.assertTrue(sb.latest_plan_review(self.project, self.plan, 'A'))
        self.obs.write_text('{}')
        with self.assertRaisesRegex(ValueError, 'plan_review_missing_or_stale'):
            sb.latest_plan_review(self.project, self.plan, 'A')

    def test_lock_loss_corruption_and_changed_source_cannot_reactivate(self):
        self.assertEqual(self.review(), 0)
        path = self.project / 'records/source_facts.jsonl'
        data = path.read_bytes()
        for broken in (b'', b'{', b'{}'):
            path.write_bytes(broken)
            self.assert_blocked(self.plan)
        path.write_bytes(data)
        for field, value in (('source_fact', 'other'), ('camera', 'moving'), ('source_window_s', [0, 2.99]),
                             ('observed_frames', [0, 1, 43, 44, 45, 46, 89])):
            plan = copy.deepcopy(self.plan)
            plan['segments'][0][field] = value
            self.assert_blocked(plan)
        (self.project / self.plan['source']['file']).write_bytes(b'other')
        self.assert_blocked(self.plan)

    def test_part_state_plan_requires_action_region_and_reviewed_instruction(self):
        self.seg['structure_regions'] = {'fastener': [0, 0, 45, 92]}
        rule = dict(action_id=self.seg['required_action_ids'][0], count=1, before='low', after='high',
                    instruction='the fastener moves with the hand')
        self.seg['part_states'] = {'fastener': rule}
        prompt = self.project / self.seg['prompt']['file']
        prompt.write_text(rr.prompt_for(self.plan, self.seg))
        self.assertIn(rule['instruction'], prompt.read_text())
        self.seg['prompt']['sha256'] = rec.sha256_file(prompt)
        sample.fill(self.project, self.plan)
        plan_file = self.project / 'edit/production-plan.json'
        self.assertTrue(validate_plan.validate(self.plan, self.project)['ok'])
        self.assertEqual(self.review(), 2)
        record = rec.read_json_object(self.obs)
        record['part_states'] = self.seg['part_states']
        self.obs.write_text(json.dumps(record))
        self.assertEqual(self.review(), 0)
        for bad in ({}, {'other': rule}, {'fastener': None},
                    *[{'fastener': dict(rule, **args)} for args in (
                        dict(action_id='wrong'), dict(count=True), dict(count=0), dict(after='low'),
                        dict(action_id=None), dict(instruction='text absent from actual prompt'))]):
            plan = copy.deepcopy(self.plan)
            plan['segments'][0]['part_states'] = bad
            plan_file.write_text(json.dumps(plan))
            self.assertIn('invalid_part_states', {e['code'] for e in validate_plan.validate(plan, self.project)['errors']})

    def test_zero_accessory_requires_visible_surface_and_actual_instruction(self):
        rule = dict(count=0, absent_part='ring', action_id=None, reveal_action_id='lift',
                    before='plain', after='plain', instruction='plain red edge')
        seg = dict(required_action_ids=['lift'], structure_regions={'edge': [10, 20, 40, 50]},
                   part_states={'edge': rule})
        self.assertTrue(rc.valid_part_states(seg, 'a plain red edge'))
        self.assertFalse(rc.valid_part_states(seg, 'red edge'))
        for change in (dict(count=-1), dict(count=False), dict(count=1), dict(absent_part=' '),
                       dict(reveal_action_id=None), dict(reveal_action_id='elsewhere'),
                       dict(action_id='lift', after='open')):
            with patch.dict(rule, change):
                self.assertFalse(rc.valid_part_states(seg))
        checks = [dict(id='lift', steps=[0, 2, 5, 8])]
        def issues(at, number, evidence=checks):
            spans = [dict(frame_range=[0, at], count=None, contact=None, phase='hidden', reason='folded'),
                     dict(frame_range=[at, 12], count=number, contact=False, phase='fixed', reason='unfolded')]
            return rc.part_state_errors(seg, {'edge': spans}, evidence, 12)
        self.assertEqual(issues(8, 0), [])
        self.assertIn('part_count_mismatch', issues(8, 1))
        self.assertIn('part_count_mismatch', issues(8, False))
        self.assertIn('part_state_not_verified', issues(8, None))
        self.assertIn('part_state_not_verified', issues(9, 0))
        self.assertTrue(issues(8, 0, []))
        self.assertTrue(issues(8, 0, [dict(id='lift', steps=[0, 3, 2, 8])]))

    def test_plain_edge_must_still_be_visible_when_slider_moves(self):
        regions = {name: [10, 20, 40, 50] for name in
                   ('left', 'right', 'hood', 'arm1', 'arm2', 'bear', 'front', 'lining', 'edge')}
        seg = dict(required_action_ids=['lift', 'pull'], structure_regions=regions, part_states={
            'edge': dict(count=0, absent_part='ring', action_id=None, reveal_action_id='lift',
                         before='plain', after='plain', instruction='plain red edge'),
            'left': dict(count=1, action_id='pull', before='down', after='up', instruction='pull')})
        self.assertTrue(rc.valid_part_states(seg))
        with patch.dict(regions, extra=[10, 20, 40, 50]):
            self.assertFalse(rc.valid_part_states(seg))
        checks = [dict(id='lift', steps=[0, 1, 2, 3]), dict(id='pull', steps=[5, 6, 7, 9])]

        def span(start, end, phase, number, contact):
            return dict(frame_range=[start, end], phase=phase, count=number, contact=contact, reason=phase)

        left = [span(0, 6, 'before', 1, False), span(6, 9, 'moving', 1, True),
                span(9, 10, 'after', 1, False)]
        for frame in (4, 5, 7):
            with self.subTest(hidden_at=frame):
                edge = [span(0, 3, 'hidden', None, None), span(3, frame, 'fixed', 0, False),
                        span(frame, frame + 1, 'hidden', None, None), span(frame + 1, 10, 'fixed', 0, False)]
                errors = rc.part_state_errors(seg, {'edge': edge, 'left': left}, checks, 10)
                self.assertEqual(errors, [] if frame == 4 else ['part_state_not_verified'])

    def test_fold_and_pull_require_intermediate_evidence(self):
        parts = {
            'mark': dict(count=1, action_id=None, before='sewn', after='sewn',
                         instruction='unfold mark', reveal_action_id='lift', progressive=True),
            'slider': dict(count=1, action_id='pull', before='hip', after='neck', instruction='pull',
                           travel=['hip', 'neck'])}
        seg = dict(part_states=parts, structure_regions={k: [0, 0, 50, 90] for k in parts},
                   required_action_ids=['lift', 'pull'])
        checks = [dict(id='lift', steps=[0, 1, 2, 3]), dict(id='pull', steps=[4, 5, 6, 7])]

        def span(a, b, phase, contact, **kw):
            return dict(frame_range=[a, b], phase=phase, contact=contact,
                        count=None if phase == 'hidden' else 1, reason=phase, **kw)

        mark = [span(0, 2, 'hidden', None), span(2, 3, 'partial', False), span(3, 8, 'fixed', False)]
        pull = [span(0, 5, 'before', False, position_pct=0), span(5, 6, 'before', True, position_pct=0),
                span(6, 7, 'moving', True, position_pct=40), span(7, 8, 'after', True, position_pct=100)]
        def errors():
            return rc.part_state_errors(seg, dict(mark=mark, slider=pull), checks, 8)
        self.assertEqual(errors(), [])
        sample_timeline = dict(mark=mark, slider=pull)
        for missing, expected in ((1, []), (2, ['edit_drops_partial_reveal']),
                                  (3, ['edit_drops_action_step']), (6, ['edit_drops_part_travel'])):
            self.assertEqual(matrix.check_visible_parts(seg, sample_timeline, checks,
                                                       [i for i in range(8) if i != missing]), expected)
        with patch.dict(mark[1], phase='fixed'):
            self.assertIn('part_reveal_missing', errors())
        with patch.dict(pull[-1], position_pct=0):
            self.assertIn('part_travel_mismatch', errors())
        with patch.dict(pull[2], position_pct=True):
            self.assertIn('part_travel_mismatch', errors())
        with patch.dict(pull[2], contact=False):
            self.assertIn('part_motion_without_contact', errors())
        with patch.dict(pull[-1], phase='hidden', contact=None, count=None, position_pct=None):
            self.assertIn('part_state_not_verified', errors())
        with patch.dict(parts['mark'], progressive=False):
            self.assertFalse(rc.valid_part_states(seg))
        with patch.dict(parts['slider'], travel=['hip', 'hip']):
            self.assertFalse(rc.valid_part_states(seg))

    def _open_panel(self):
        cues = [dict(id=k, before=a, contact=b, after=c) for k, a, b, c in (
            ('lift', '前片反折', '捏角上翻', '双侧露白'),
            ('hold', '前片落胸', '双手下移', '同侧扶腿'),
            ('pull', '拉头在髋部', '捏住左拉片', '拉到领侧'))]
        spec = dict(reveal_action_id='lift', lining='白内搭')
        rules = dict(left=dict(action_id='pull', count=1, before='low', after='high',
                               instruction='左侧露白内搭再合拢', travel=['hip', 'neck'], opening=spec),
                     right=dict(action_id=None, count=1, before='low', after='low',
                                instruction='右侧始终露白内搭', opening=spec))
        return dict(part_states=rules, structure_regions={k: [0, 0, 50, 90] for k in rules},
                    required_action_ids=['lift', 'hold', 'pull'], action_cues=cues,
                    replication_style='full_restyle', references=[dict(role=r, label=r)
                    for r in ['start_state', 'character', 'product_detail']], camera='俯拍', changes=[])

    def test_worn_reference_and_ordered_action_cues(self):
        seg = self._open_panel()
        prompt = rr.prompt_for({}, seg)
        self.assertTrue(rc.valid_part_states(seg, prompt))
        self.assertIn('前片反折，捏角上翻，双侧露白', prompt)
        self.assertFalse(rc.valid_part_states(seg, prompt.replace('同侧扶腿', '扶另一侧')))
        self.assertFalse(rc.valid_part_states(seg, '。'.join(reversed(prompt.split('。')))))
        with patch.dict(seg, action_cues=seg['action_cues'][:2]):
            self.assertFalse(rc.valid_part_states(seg))
        with patch.dict(seg, part_states={'left': seg['part_states']['left']}):
            self.assertFalse(rc.valid_part_states(seg))
        with patch.dict(seg['references'][2], role='product'):
            self.assertFalse(rc.valid_part_states(seg))
        with patch.dict(seg['part_states']['left']['opening'], reveal_action_id='pull'):
            self.assertFalse(rc.valid_part_states(seg))
        plan = dict(required_actions=[dict(id=c['id'], source_steps=[4*i+j for j in range(4)])
                                      for i, c in enumerate(seg['action_cues'])])
        with patch.object(rr, 'facts', return_value='obs'):
            plan['source'] = dict(sha256='src')
            seg.update(id='shot', source_window_s=[0, 1])
            photo = dict(seg['references'][2], sha256='worn')
            self.assertEqual(rr.image_identity(plan, seg, photo, list(range(12)))['source_frame'], 8)

    def test_worn_reference_must_show_both_openings_in_the_same_image(self):
        comparison, _ = self._setup_product_comparison()
        seg = self._open_panel()
        seg.update(id='s', references=self.seg['references'])
        comparison['features'] = dict(left='L', right='R')
        for slot in comparison['slot_reviews']:
            slot['checks'] = {k: dict(result='match', count=1, reason=k, phase='fixed' if k == 'right'
                                else 'after' if slot['role'] == 'end_state' else 'before') for k in ('left','right')}
        worn = comparison['slot_reviews'][2]['checks']
        def valid():
            return rr.product_comparison_valid(self.project, seg, dict(product_comparison=comparison))
        self.assertFalse(valid())
        for item in worn.values():
            item.update(edge='open', lining='白内搭', position_pct=0)
        self.assertTrue(valid())
        for change in (dict(edge='short'), dict(lining='black'), dict(position_pct=True), dict(position_pct=30),
                       dict(result='not_visible', phase='hidden', count=None)):
            with patch.dict(worn['right'], change):
                self.assertFalse(valid())

    def test_open_panel_separates_edge_from_slider_and_requires_visible_contact(self):
        seg = self._open_panel()
        checks = [dict(id='lift', steps=[0, 1, 2, 3]), dict(id='hold', steps=[4, 5, 6, 7]),
                  dict(id='pull', steps=[8, 9, 10, 14])]
        def span(a, b, phase, position, edge, contact=False):
            return dict(frame_range=[a,b], phase=phase, position_pct=position, contact=contact, count=1,
                        edge=edge, lining=None if edge=='closed' else '白内搭', reason='observed')
        left = [span(0,9,'before',0,'open'), span(9,10,'before',0,'open',True),
                span(10,12,'moving',25,'closing',True), span(12,13,'moving',75,'closing',True),
                span(13,15,'after',100,'closed',True)]
        right = [span(0,15,'fixed',0,'open')]
        timeline = dict(left=left, right=right)
        def errors():
            return rc.part_state_errors(seg, timeline, checks, 15)
        self.assertEqual(errors(), [])
        for item, change, code in (
                (right[0], dict(edge='short'), 'part_opening_mismatch'),
                (right[0], dict(lining='black'), 'part_opening_mismatch'),
                (right[0], dict(position_pct=40), 'part_travel_mismatch'),
                (left[2], dict(edge='closed'), 'part_opening_mismatch'),
                (left[3], dict(phase='hidden', position_pct=None, contact=None, count=None), 'part_contact_unverified'),
                (left[3], dict(position_pct=35), 'part_travel_incomplete'),
                (left[-1], dict(contact=False), 'part_motion_without_contact')):
            with patch.dict(item, change):
                self.assertIn(code, errors())
        with patch.dict(checks[1], steps=[4, 5, 6, 10]):
            self.assertIn('part_order_mismatch', errors())
        self.assertEqual(matrix.check_visible_parts(seg, timeline, checks, list(range(15))), [])
        self.assertEqual(matrix.check_visible_parts(seg, timeline, checks, [i for i in range(15) if i!=7]),
                         ['edit_drops_action_step'])
        self.assertEqual(matrix.check_visible_parts(seg, timeline, checks, [i for i in range(15) if i!=12]),
                         ['edit_drops_part_travel'])

    def test_empty_surface_needs_visible_product_reference(self):
        comparison, _ = self._setup_product_comparison()
        self.seg['part_states'] = {'side': dict(count=0, absent_part='ring', action_id=None,
            reveal_action_id=self.seg['required_action_ids'][0], before='plain', after='plain',
            instruction='plain red edge')}
        for slot in comparison['slot_reviews']:
            visible = slot['role'] == 'product_detail'
            slot['checks']['side'].update(result='match' if visible else 'not_visible',
                                          phase='fixed' if visible else 'hidden', count=0 if visible else None)
        def valid():
            return rr.product_comparison_valid(self.project, self.seg, dict(product_comparison=comparison))
        self.assertTrue(valid())
        detail = comparison['slot_reviews'][2]['checks']['side']
        for count in (1, None, False):
            with patch.dict(detail, count=count):
                self.assertFalse(valid())
        detail.update(result='not_visible', phase='hidden', count=None)
        self.assertFalse(valid())

    def test_part_timeline_rejects_early_closure_duplication_and_unknown_contact(self):
        seg = dict(required_action_ids=['pull'], structure_regions={'left': [0, 0, 50, 90], 'right': [50, 0, 50, 90]},
                   part_states={'left': dict(count=1, action_id='pull', before='down', after='up', instruction='pull'),
                                'right': dict(count=1, action_id=None, before='down', after='down', instruction='stay')})
        checks = [dict(id='pull', steps=[1, 3, 5, 8])]
        def span(start, end, phase, contact=False, count=1):
            return dict(frame_range=[start, end], phase=phase, count=count, contact=contact, reason='observed')
        left = [span(0, 3, 'before'), span(3, 8, 'moving', True), span(8, 10, 'after')]
        right = [span(0, 7, 'fixed'), span(7, 10, 'hidden', None, None)]
        def problems(a=left, b=right):
            return rc.part_state_errors(seg, dict(left=a, right=b), checks, 10)
        self.assertEqual(problems(), [])
        self.assertEqual(problems([left[0], span(3, 4, 'before', True), span(4, 8, 'moving', True), left[2]]), [])
        for broken, code in (
                ([span(0, 10, 'after')], 'part_order_mismatch'),
                ([span(0, 1, 'before'), span(1, 8, 'moving', True), left[2]], 'part_order_mismatch'),
                ([left[0], span(3, 8, 'moving'), left[2]], 'part_motion_without_contact'),
                ([left[0], span(3, 8, 'moving', True, 2), left[2]], 'part_count_mismatch'),
                ([span(0, 3, 'before', False, True), *left[1:]], 'part_count_mismatch'),
                ([left[0], span(3, 8, 'hidden', None, None), left[2]], 'part_state_not_verified'),
                ([*left[:2], span(8, 9, 'after')], 'part_coverage_missing'),
                ([left[0], span(4, 8, 'moving', True), left[2]], 'part_coverage_missing'),
                ([left[0], span(3, 6, 'moving', True), span(6, 8, 'before'), left[2]], 'part_order_mismatch')):
            self.assertIn(code, problems(broken))
        self.assertIn('part_state_not_verified', problems(b=[span(0, 10, 'hidden', None, None)]))
        self.assertIn('part_state_not_verified', problems(b=[
            span(0, 3, 'fixed'), span(3, 10, 'hidden', None, None)]))
        self.assertIn('part_state_not_verified', problems(b=[
            span(0, 8, 'hidden', None, None), span(8, 10, 'fixed')]))
        self.assertIn('part_state_not_verified', problems(a=[
            left[0], span(3, 8, 'moving', True, None), left[2]]))
        self.assertIn('part_order_mismatch', problems(b=left))
        self.assertIn('part_coverage_missing', problems(b=[]))
        self.assertIn('part_coverage_missing', rc.part_state_errors(seg, {'left': left}, checks, 10))
        self.assertIn('part_coverage_missing', problems(b=[dict(right[0], reason=' '), right[1]]))

    def _setup_product_comparison(self):
        for role in ('character', 'product_detail', 'end_state'):
            ref = copy.deepcopy(self.seg['references'][0])
            path = self.project / 'references' / (role + '.png')
            path.write_bytes(role.encode())
            ref.update(asset_id=role, role=role, file='references/' + path.name, sha256=rec.sha256_file(path))
            ref['review']['sha256'] = ref['sha256']
            self.seg['references'].append(ref)
        self.seg['structure_regions'] = {'hood': [0, 0, 100, 24], 'side': [60, 22, 36, 45]}
        prompt = self.project / self.seg['prompt']['file']
        prompt.write_text('<Video 1> lift the front panel <Picture 1> <Picture 2> <Picture 3> <Picture 4>')
        self.seg['prompt']['sha256'] = rec.sha256_file(prompt)
        sample.fill(self.project, self.plan)
        self.assertTrue(validate_plan.validate(self.plan, self.project)['ok'])
        self.original = rec.read_json_object(self.obs)
        photo = self.project / 'references' / 'original.png'
        photo.write_bytes(b'supplied product')
        asset = rec.register_asset(self.project, photo, asset_id='truth-01', kind='image',
                                   role='product', origin='supplied')
        slots = []
        for ref in self.seg['references']:
            hidden = ref['role'] == 'character'
            checks = {key: dict(result='not_visible' if hidden else 'match',
                                reason='仅脸部' if hidden else desc)
                      for key, desc in [('hood', '圆形无耳'), ('side', '右侧无标')]}
            slots.append(dict(role=ref['role'], sha256=ref['sha256'], checks=checks))
        return dict(asset_id=asset['id'], sha256=asset['sha256'],
                    features={'hood': '圆形无耳', 'side': '无侧标'}, slot_reviews=slots), photo

    def test_reference_part_state_separates_design_from_position(self):
        comparison, _ = self._setup_product_comparison()
        self.seg['part_states'] = {
            'side': dict(action_id=self.seg['required_action_ids'][0], count=1,
                         before='open', after='closed', instruction='lift the front panel'),
            'hood': dict(action_id=None, count=1, before='down', after='down', instruction='keep down')}
        def valid():
            return rr.product_comparison_valid(self.project, self.seg, dict(product_comparison=comparison))
        self.assertFalse(valid())
        for slot in comparison['slot_reviews']:
            for key, item in slot['checks'].items():
                if item['result'] == 'not_visible':
                    item.update(phase='hidden', count=None)
                else:
                    phase = 'after' if slot['role'] == 'end_state' else 'before'
                    item.update(phase='fixed' if key == 'hood' else phase, count=1)
        self.assertTrue(valid())
        start, face, product, end = [slot['checks'] for slot in comparison['slot_reviews']]
        for check, change in (
                (product['side'], dict(phase='after')), (product['hood'], dict(phase='before')),
                (product['side'], dict(count=2)), (product['side'], dict(count=True)),
                (face['side'], dict(phase='before', count=1)), (face['side'], dict(count=0)),
                (end['side'], dict(phase='before')), (start['side'], dict(phase='after'))):
            with patch.dict(check, change):
                self.assertFalse(valid())
        with patch.dict(product['side'], phase='hidden', count=None, result='not_visible'):
            self.assertTrue(valid())
            with patch.dict(start['side'], phase='hidden', count=None, result='not_visible'):
                self.assertFalse(valid())  # 只有尾帧可见，无法确认起始状态

    def test_compare_each_product_reference_before_charging(self):
        comparison, photo = self._setup_product_comparison()
        self.assertEqual(self.review(), 2)
        for change in (
                lambda c: c.update(asset_id='unregistered'),
                lambda c: c.update(sha256='0' * 64),
                lambda c: c['features'].pop('side'),
                lambda c: c['features'].update(hood=' '),
                lambda c: c['slot_reviews'].reverse(),
                lambda c: c['slot_reviews'].pop(),
                lambda c: c['slot_reviews'][0].update(sha256='f' * 64),
                lambda c: c['slot_reviews'][0]['checks']['side'].update(result='conflict', reason='多出第二只熊'),
                lambda c: c['slot_reviews'][1]['checks']['hood'].update(reason=''),
                lambda c: c['slot_reviews'][2]['checks'].pop('side'),
                lambda c: c['slot_reviews'][3]['checks']['side'].update(result='pending'),
                lambda c: [r['checks']['hood'].update(result='not_visible') for r in c['slot_reviews']],
                lambda c: [v.update(result='not_visible') for v in c['slot_reviews'][2]['checks'].values()]):
            data = copy.deepcopy(comparison)
            change(data)
            self.obs.write_text(json.dumps(dict(self.original, product_comparison=data)))
            self.assertEqual(self.review(), 2)
        self.assertFalse(sb.read_rows(self.project, 'plan_reviews'))
        self.obs.write_text(json.dumps(dict(self.original, product_comparison=comparison)))
        self.assertEqual(self.review(), 0)
        self.assertTrue(sb.latest_plan_review(self.project, self.plan, 'A'))
        photo.write_bytes(b'changed after approval')
        with self.assertRaisesRegex(ValueError, 'plan_review_missing_or_stale'):
            sb.latest_plan_review(self.project, self.plan, 'A')
        refs = [{k: r[k] for k in ('asset_id', 'file', 'label', 'role')} for r in self.seg['references']]
        with patch.object(sb, 'guide_entry') as guide, self.assertRaisesRegex(ValueError, 'plan_review_missing_or_stale'):
            sb.prepare_binding(self.project, self.plan, 'A', sb.prompt_text(self.project, self.seg), 'unused', refs)
        guide.assert_not_called()

    def test_generated_product_cannot_replace_supplied_baseline(self):
        comparison, photo = self._setup_product_comparison()
        rec.register_asset(self.project, photo, asset_id='derived', kind='image', role='product', origin='generated')
        self.obs.write_text(json.dumps(dict(self.original, product_comparison=dict(comparison, asset_id='derived'))))
        self.assertEqual(self.review(), 2)
        rec.register_asset(self.project, photo, asset_id=comparison['asset_id'], kind='image',
                           role='product', origin='supplied')
        self.obs.write_text(json.dumps(dict(self.original, product_comparison=comparison)))
        self.assertEqual(self.review(), 2)

    def test_end_requires_its_own_pair_and_current_bytes(self):
        for role in ('character', 'product', 'end_state'):
            ref = copy.deepcopy(self.seg['references'][0])
            name = 'references/' + role + '.png'
            (self.project / name).write_bytes(role.encode())
            ref.update(asset_id=role, file=name, role=role, sha256=rec.sha256_file(self.project / name))
            ref['review']['sha256'] = ref['sha256']
            self.seg['references'].append(ref)
        grid = self.seg['references'][0]['review']['evidence'][0]
        with self.assertRaises(ValueError):
            rr.image_evidence(self.project, self.plan, self.seg, ref, grid)
        sample.fill(self.project, self.plan)
        self.assertTrue(rr.approved_image(self.project, self.plan, self.seg, ref))
        self.assertFalse(rr.approved_image(self.project, self.plan, {**self.seg, 'id': 'B'}, ref))
        (self.project / ref['file']).write_bytes(b'other tail')
        self.assertFalse(rr.approved_image(self.project, self.plan, self.seg, ref))

    def test_suspected_cut_requires_exact_frame_explanation_and_bound_grid(self):
        self.assertEqual(self.review(), 0)
        video = 'candidates/A/clip.mp4'
        (self.project / video).write_bytes(b'candidate')
        sha = rec.sha256_file(self.project / video)
        sample.independent(self.project, self.plan, self.seg, 'independent', sha)
        obs = self.project / 'evidence/candidate.json'
        data = rec.read_json_object(obs)
        sheet = self.project / 'evidence/cuts.jpg'
        sheet.write_bytes(b'cut contact sheet')
        technical = dict(sha256=sha, full_decode='pass', frames_decoded=90, pts_irregular_deltas=[],
                         suspected_cut_frames=[67], cut_evidence=rc.evidence_item(
                             self.project, 'evidence/cuts.jpg', 'frames'))
        (self.project / 'evidence/qa.json').write_text(json.dumps(technical))
        args = Namespace(project=self.project, video=video, segment_id='A', event_id=None,
                         technical_report='evidence/qa.json', reviewer_id='independent', reviewer_kind='agent',
                         reviewer_method='mock', note=None, result='pass', evidence=['evidence/cuts.jpg:frames'],
                         observation='evidence/candidate.json', action_check=['act_1:12:30:pass:evidence/obs.jpg:frames'])
        good = dict(frame=67, result='continuous', reason='same seam under a fast hand')
        with patch('builtins.print'):
            for decisions in ([], [dict(good, frame=66)], [dict(good, reason=' ')],
                              [dict(good, result='jump')], [good, good]):
                obs.write_text(json.dumps(dict(data, cut_reviews=decisions)))
                self.assertEqual(record_review.record_segment_review(args), 2)
            obs.write_text(json.dumps(dict(data, cut_reviews=[good])))
            args.evidence = []
            self.assertEqual(record_review.record_segment_review(args), 2)
            args.evidence = ['evidence/cuts.jpg:frames']
            self.assertEqual(record_review.record_segment_review(args), 0)
        event = rec.read(self.project, 'qa')[-1]
        sheet.write_bytes(b'other sheet')
        self.assertIn('candidate_cut_review_required', rc.segment_errors(self.project, self.plan, 'A', video, event))

    def test_localized_actions_matrix_revocation_and_frame_mapping(self):
        self.assertEqual(self.review(), 0)
        self.assertEqual(self.review(), 0)
        video = 'candidates/A/clip.mp4'
        (self.project / video).write_bytes(b'candidate')
        sha = rec.sha256_file(self.project / video)
        sample.independent(self.project, self.plan, self.seg, 'independent', sha)
        (self.project / 'evidence/qa.json').write_text(json.dumps(dict(
            sha256=sha, full_decode='pass', frames_decoded=90, pts_irregular_deltas=[])))
        args = Namespace(project=self.project, video=video, segment_id='A', event_id=None,
                         technical_report='evidence/qa.json', reviewer_id='independent', reviewer_kind='agent',
                         reviewer_method='mock', note=None, result='pass', evidence=[],
                         observation='evidence/candidate.json', action_check=['act_1:0:90:pass:evidence/obs.jpg:frames'])
        with patch('builtins.print'):
            self.assertEqual(record_review.record_segment_review(args), 2)
            args.action_check = ['act_1:12:30:pass:evidence/obs.jpg:frames']
            self.assertEqual(record_review.record_segment_review(args), 0)
        rows = rec.read(self.project, 'qa')
        event = rows[-1]
        self.assertFalse(rc.segment_errors(self.project, self.plan, 'A', video, event))
        for steps in ([12, 24, 18, 29], [12, 18, 18, 29], [12, 18, 23, 90]):
            wrong = copy.deepcopy(event)
            wrong['action_checks'][0]['steps'] = steps
            self.assertIn('action_steps_invalid', matrix.segment_errors(self.project, self.plan, self.seg, wrong, 90))
        trace = list(range(90))
        mapping = [{'segment': 'A', 'output_frames': [3, 93], 'exact_source_frame_per_output': trace}]
        self.assertEqual(matrix.rendered(self.plan, rows, mapping)[0]['output_steps'], [15, 21, 26, 32])
        edit = dict(id='A', file=video, action_items=['act_1'], in_frame=0, out_frame=90, speed=1)
        edl = dict(segments=[edit], output=dict(fps=30))
        with patch.object(rc, 'visible_source_frames', return_value=trace):
            self.assertFalse(rc.coverage_errors(self.project, self.plan, edl, rows))
            edit['in_frame'] = 19
            self.assertIn('edl_trims_required_action', rc.coverage_errors(self.project, self.plan, edl, rows))
            edit['in_frame'] = 0
            edit['speed'] = 1.2
            self.assertIn('edit_duration_mismatch', rc.coverage_errors(self.project, self.plan, edl, rows))
            edit['speed'] = 1
        self.seg['guide_spec']['short_shot_mode'] = 'tail_hold'
        self.seg['source_window_s'] = [0, 1]
        with patch.object(rc, 'visible_source_frames', return_value=trace[:30]):
            self.assertIn('edit_includes_tail_hold', matrix.edit_errors(self.project, self.seg, edit, event, edl, None, None))
        self.seg['source_window_s'] = [0.0, 3.0]
        del self.seg['guide_spec']['short_shot_mode']
        (self.project / 'edit/action-matrix.json').write_text('{"items":[]}')
        self.assertIn('action_matrix_missing_or_stale', rc.segment_errors(self.project, self.plan, 'A', video, event))
        matrix.write(self.project, self.plan, rows)
        self.assertFalse(rc.segment_errors(self.project, self.plan, 'A', video, event))
        args.result, args.note = 'fail', 'product changed at frame 23'
        with patch('builtins.print'):
            self.assertEqual(record_review.record_segment_review(args), 0)
        self.assertFalse(matrix.current(self.project, self.plan, rec.read(self.project, 'qa'), event))

    def test_changed_target_does_not_rewrite_observed_facts(self):
        prior = rr.facts(self.plan, self.seg)
        self.seg['changes'] = ['blue cover']
        self.assert_blocked(self.plan)
        self.plan['brief'].update(mode='adapt', changes=['blue cover'])
        self.assertEqual(prior, rr.facts(self.plan, self.seg))
        prompt = rr.prompt_for(self.plan, self.seg)
        self.assertIn('blue cover', prompt)
        self.assertIn('front panel', prompt)
        self.assertNotIn('baby', prompt)
        self.assertNotIn('宝宝', prompt)
        self.assertTrue(validate_plan.validate(self.plan, self.project)['ok'])
