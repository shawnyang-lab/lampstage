"""真实本地合成，审核结论与授权均为合成测试声明。"""
from argparse import Namespace
import json
import copy
import subprocess
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
from unittest.mock import patch

import test_customer_prepare_create_policy as fixture
import assemble
import delivery_status
import qa_media
import record_review
import reference_sample as sample
import review_contract as rc
import vrd_records as rec


@unittest.skipUnless(shutil.which('ffmpeg') and shutil.which('ffprobe'), 'requires local FFmpeg')
class ReferenceDeliveryTest(unittest.TestCase):
    def test_motion_frame_counts_restore_all_ordinals(self):
        import cut_windows
        from shot_timing import valid_motion_counts
        counts = [2 if 2 <= n <= 8 or 26 <= n <= 28 or 35 <= n <= 40 else 1 for n in range(56)]
        spec = dict(id='demo', fps=24, source_window_s=[0, 56/30], request_duration_s=3,
                    guide_retime=90/56, short_shot_mode='slow_motion', motion_frame_counts=counts)
        self.assertTrue(valid_motion_counts(spec, 3))
        for bad in ([], counts[:-1], [True]+counts[1:], [3, 0]+counts[2:], [1]*72):
            self.assertFalse(valid_motion_counts(dict(spec, motion_frame_counts=bad), 3))
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            src = root/'test.mp4'
            subprocess.run(['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=180x320:rate=30',
                            '-frames:v', '56', '-c:v', 'libx264', str(src)], check=True)
            path = cut_windows.encode_window(src, spec, root, 24)['file']
            edit = dict(in_frame=0, out_frame=72, speed=90/56, motion_frame_counts=counts)
            self.assertEqual(rc.visible_source_frames(path, edit, 30), [sum(counts[:i]) for i in range(56)])
            with self.assertRaises(ValueError):
                rc.temporal_filter(dict(edit, out_frame=71), 30)
            with self.assertRaises(ValueError):
                cut_windows.encode_window(src, dict(spec, id='bad', motion_frame_counts=[2]*17+[1]*38), root, 24)

    def test_real_four_image_grid_and_start_only_rejection(self):
        with tempfile.TemporaryDirectory() as tmp, patch('builtins.print') as output:
            project = Path(tmp) / 'project'
            project.mkdir()
            plan = fixture.reference_fixture.plan_v2_fixture(project, audio=False)
            seg = plan['segments'][0]
            sample.fill(project, plan, fps=12, approved=False)
            grid_args = Namespace(project=project, out_dir='evidence/grid')
            self.assertEqual(record_review.record_keyframe_grid(grid_args), 0)
            old = json.loads(output.call_args[0][0])['grid_file']
            for role, color in [('character','blue'), ('product','green'), ('end_state','yellow')]:
                path = project / 'inputs' / (role + '.png')
                subprocess.run(['ffmpeg','-nostdin','-v','error','-f','lavfi','-i',f'color={color}:s=512x512',
                                '-frames:v','1',str(path)], check=True, capture_output=True)
                ref = copy.deepcopy(seg['references'][0])
                ref.update(asset_id=role, role=role, file=rec.relpath(project, path), sha256=rec.sha256_file(path))
                ref['review']['sha256'] = ref['sha256']
                seg['references'].append(ref)
            sample.fill(project, plan, fps=12, approved=False)
            args = Namespace(project=project, grid=old, reviewer_id='synthetic-human', approval_note='mock',
                             segment_id=['A'], include_end_state=True)
            with self.assertRaisesRegex(ValueError, 'keyframe_comparison_evidence_required'):
                record_review.record_approve_keyframes(args)
            self.assertEqual(record_review.record_keyframe_grid(grid_args), 0)
            result = json.loads(output.call_args[0][0])
            self.assertEqual([(r['role'], r['source_frame']) for r in result['comparisons']],
                             [('start_state', 0), ('end_state', 59)])
            args.grid = result['grid_file']
            self.assertEqual(record_review.record_approve_keyframes(args), 0)
            refs = rc.read_plan(project)['segments'][0]['references']
            self.assertNotEqual(refs[0]['review']['evidence'][1], refs[3]['review']['evidence'][1])
            (project / refs[3]['file']).write_bytes((project / refs[1]['file']).read_bytes())
            with self.assertRaises(ValueError):
                record_review.record_approve_keyframes(args)

    def test_detail_pages_cover_all_frames_without_authorizing_visual_pass(self):
        with tempfile.TemporaryDirectory() as tmp:
            project = Path(tmp)
            video = project / 'sample.mp4'
            subprocess.run(['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i',
                'testsrc2=size=128x96:rate=24', '-frames:v', '40', '-c:v', 'libx264', str(video)],
                check=True, capture_output=True)
            media = rec.probe(video)
            with self.assertRaisesRegex(ValueError, 'detail_region_out_of_range'):
                qa_media.detail_pages(project, video, project, [[0, 0, 128, 96, 0, 41]], media, 40)
            with self.assertRaisesRegex(ValueError, 'detail_region_out_of_range'):
                qa_media.detail_pages(project, video, project, [[40, 0, 89, 96, 0, 40]], media, 40)
            self.assertFalse(list(project.glob('detail_*.jpg')))
            with patch.object(qa_media, 'LABEL', 'missing_filter_for_test'):
                result = qa_media.detail_pages(project, video, project,
                    [[0, 5, 79, 80, 2, 40], [4, 7, 40, 25, 0, 1]], media, 40)
            self.assertEqual([p['frame_range'] for p in result], [[2, 38], [38, 40], [0, 1]])
            self.assertEqual([p['region'] for p in result], [1, 1, 2])
            for page in result:
                self.assertFalse(page['labels'])
                self.assertEqual(page['grid']['sha256'], rec.sha256_file(project / page['grid']['file']))
                self.assertNotIn('result', page)
            self.assertFalse(rec.read(project, 'qa'))

    def test_structure_pages_require_complete_bound_independent_review(self):
        with tempfile.TemporaryDirectory() as tmp, patch('builtins.print'):
            project = Path(tmp) / 'project'
            project.mkdir()
            plan = fixture.reference_fixture.plan_v2_fixture(project, audio=False)
            sample.fill(project, plan, fps=12)
            plan['segments'][0]['structure_regions'] = {'hood': [0, 0, 50, 50], 'zipper_left': [50, 0, 50, 100]}
            (project / 'edit/production-plan.json').write_text(json.dumps(plan), encoding='utf-8')
            self.assertTrue(rc.valid_structure_regions(plan['segments'][0]['structure_regions']))
            self.assertFalse(rc.valid_structure_regions({}))
            self.assertFalse(rc.valid_structure_regions({'hood': [90, 0, 20, 50]}))
            self.assertFalse(rc.valid_structure_regions({'hood': [0, 0, True, 50]}))
            self.assertEqual(sample.review(project), 0)
            file = 'candidates/A/clip.mp4'
            (project / file).parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(project / plan['source']['file'], project / file)
            sha = rec.sha256_file(project / file)
            observation = sample.independent(project, plan, plan['segments'][0], 'observer', sha)
            observation['structure_reviews'] = {name: {'result': 'pass', 'reason': '逐帧核对结构连续'}
                                                for name in plan['segments'][0]['structure_regions']}
            (project / 'evidence/candidate.json').write_text(json.dumps(observation), encoding='utf-8')
            with patch.object(sys, 'argv', ['qa_media.py', '--project', str(project), '--video', file,
                                            '--structure-segment', 'A', '--detail-region', '0', '0', '20', '20', '0', '60']):
                self.assertEqual(qa_media.main(), 0)
            report_path = 'evidence/qa_candidates_A_clip/report.json'
            report = rec.read_json_object(project / report_path)
            pages = report['structure_pages']
            self.assertEqual(set(p['name'] for p in pages), {'hood', 'zipper_left'})
            self.assertEqual(report['detail_pages'][0]['frame_range'], [0, 36])
            self.assertNotEqual(report['detail_pages'][0]['grid']['file'], pages[0]['grid']['file'])
            for name in plan['segments'][0]['structure_regions']:
                ranges = [p['frame_range'] for p in pages if p['name'] == name]
                self.assertEqual(ranges, [[0, 36], [36, 60]])
            aid = plan['segments'][0]['required_action_ids'][0]
            args = Namespace(project=project, video=file, segment_id='A', event_id=None,
                             technical_report=report_path, reviewer_id='observer', reviewer_kind='agent',
                             reviewer_method='mock', note=None, result='pass',
                             evidence=[p['grid']['file'] + ':frames' for p in pages],
                             observation='evidence/candidate.json',
                             action_check=[f'{aid}:12:30:pass:evidence/qa_candidates_A_clip/grid_every4.jpg:frames'])
            self.assertEqual(record_review.record_segment_review(args), 0)
            review = rc.latest_segment(project, rec.read(project, 'qa'), file)
            self.assertEqual(rc.segment_errors(project, plan, 'A', file, review, recording=True), [])
            # 同一片段启用局部约束时，原来的宽泛评价不足以证明细节没有移位。
            import validate_plan as vp
            scoped = copy.deepcopy(plan)
            scoped['segments'][0].update(replication_style='full_restyle',product_scope={'exclude_terms':['胸章']})
            observed_file = project / 'evidence/candidate.json'
            saved = observed_file.read_bytes()
            def scoped_errors(obj):
                row = copy.deepcopy(review)
                row['plan_context_sha256'] = vp.plan_context_sha256(scoped,'A')
                observed_file.write_text(json.dumps(obj),encoding='utf8')
                for item in [*row['evidence'],row['observation']]:
                    if item.get('file')=='evidence/candidate.json':
                        item['sha256']=rec.sha256_file(observed_file)
                return rc.segment_errors(project,scoped,'A',file,row,recording=True)
            self.assertIn('structure_review_required',scoped_errors(observation))
            checks = copy.deepcopy(observation)
            for check in checks['structure_reviews'].values():
                check.update(excluded_terms_checked=['胸章'],no_transfer=True)
            self.assertNotIn('structure_review_required',scoped_errors(checks))
            checks['structure_reviews']['hood']['no_transfer']=False
            self.assertIn('structure_review_required',scoped_errors(checks))
            checks['structure_reviews']['hood'].update(no_transfer=True,excluded_terms_checked=['鞋标'])
            self.assertIn('structure_review_required',scoped_errors(checks))
            observed_file.write_bytes(saved)
            def rejected(mutator):
                changed = copy.deepcopy(review)
                mutator(changed)
                self.assertIn('structure_review_required', rc.segment_errors(project, plan, 'A', file,
                                                                              changed, recording=True))
            rejected(lambda row: row['evidence'].remove(pages[0]['grid']))
            rejected(lambda row: row['evidence'][row['evidence'].index(pages[0]['grid'])].update(sha256='0' * 64))
            grid_file = project / pages[0]['grid']['file']
            original_grid = grid_file.read_bytes()
            grid_file.write_bytes(original_grid + b'changed')
            self.assertIn('structure_review_required', rc.segment_errors(project, plan, 'A', file,
                                                                          review, recording=True))
            grid_file.write_bytes(original_grid)
            report_file = project / report_path
            original_report = report_file.read_bytes()
            missing_page = copy.deepcopy(report)
            missing_page['structure_pages'] = pages[1:]
            report_file.write_text(json.dumps(missing_page), encoding='utf-8')
            revised = copy.deepcopy(review)
            technical = next(e for e in revised['evidence'] if e['kind'] == 'technical_report')
            technical['sha256'] = rec.sha256_file(report_file)
            self.assertIn('structure_review_required', rc.segment_errors(project, plan, 'A', file,
                                                                          revised, recording=True))
            report_file.write_bytes(original_report)
            for fake in ('reuse', 'oversize'):
                changed_report = copy.deepcopy(report)
                modified = changed_report['structure_pages']
                if fake == 'reuse':
                    modified[1]['grid'] = modified[0]['grid']
                else:
                    modified[0]['frame_range'] = [0, 60]
                    del modified[1]
                report_file.write_text(json.dumps(changed_report), encoding='utf-8')
                technical['sha256'] = rec.sha256_file(report_file)
                self.assertIn('structure_review_required',
                              rc.segment_errors(project, plan, 'A', file, revised, recording=True))
            report_file.write_bytes(original_report)
            changed_observation = copy.deepcopy(observation)
            changed_observation['structure_reviews']['hood']['result'] = 'fail'
            (project / 'evidence/candidate.json').write_text(json.dumps(changed_observation), encoding='utf-8')
            self.assertIn('structure_review_required', rc.segment_errors(project, plan, 'A', file,
                                                                          review, recording=True))

    def test_part_timeline_checked_on_record_and_after_file_change(self):
        with tempfile.TemporaryDirectory() as tmp, patch('builtins.print'):
            project = Path(tmp) / 'project'
            project.mkdir()
            plan = fixture.reference_fixture.plan_v2_fixture(project, audio=False)
            seg = plan['segments'][0]
            aid = seg['required_action_ids'][0]
            seg['structure_regions'] = {'clasp': [0, 0, 80, 90]}
            instruction = 'Move the one clasp with the hand.'
            seg['part_states'] = {'clasp': dict(count=1, action_id=aid, before='open', after='closed',
                                                instruction=instruction)}
            prompt = project / seg['prompt']['file']
            prompt.write_text(prompt.read_text(encoding='utf-8') + ' ' + instruction, encoding='utf-8')
            seg['prompt']['sha256'] = rec.sha256_file(prompt)
            sample.fill(project, plan, fps=12)
            observation_file = project / 'evidence/independent.json'
            independent = rec.read_json_object(observation_file)
            independent['part_states'] = seg['part_states']
            observation_file.write_text(json.dumps(independent), encoding='utf-8')
            self.assertEqual(sample.review(project), 0)
            video = 'candidates/A/clip.mp4'
            (project / video).parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(project / plan['source']['file'], project / video)
            data = sample.independent(project, plan, seg, 'observer', rec.sha256_file(project / video))
            data['structure_reviews'] = {'clasp': dict(result='pass', reason='局部逐帧核实')}
            with patch.object(sys, 'argv', ['qa_media.py', '--project', str(project), '--video', video,
                                            '--structure-segment', 'A']):
                self.assertEqual(qa_media.main(), 0)
            path = 'evidence/qa_candidates_A_clip/report.json'
            pages = rec.read_json_object(project / path)['structure_pages']
            args = Namespace(project=project, video=video, segment_id='A', event_id=None, technical_report=path,
                             reviewer_id='observer', reviewer_kind='agent', reviewer_method='mock',
                             note=None, result='pass', evidence=[p['grid']['file'] + ':frames' for p in pages],
                             observation='evidence/candidate.json',
                             action_check=[f'{aid}:12:30:pass:{pages[0]["grid"]["file"]}:frames'])
            def record():
                (project / args.observation).write_text(json.dumps(data), encoding='utf-8')
                return record_review.record_segment_review(args)
            self.assertEqual(record(), 2)
            spans = [dict(frame_range=[0, 18], phase='before', count=1, contact=False, reason='未触碰'),
                     dict(frame_range=[18, 29], phase='moving', count=2, contact=True, reason='跟手移动'),
                     dict(frame_range=[29, 60], phase='after', count=1, contact=False, reason='已合拢')]
            data['part_timeline'] = {'clasp': spans}
            self.assertEqual(record(), 2)
            spans[1]['count'] = 1
            self.assertEqual(record(), 0)
            review = rc.latest_segment(project, rec.read(project, 'qa'), video)
            self.assertEqual(rc.segment_errors(project, plan, 'A', video, review, recording=True), [])
            spans[1]['contact'] = False
            (project / args.observation).write_text(json.dumps(data), encoding='utf-8')
            self.assertTrue(rc.segment_errors(project, plan, 'A', video, review, recording=True))
            self.assertEqual(record(), 2)

    def test_real_assembly_and_revocation(self):
        with tempfile.TemporaryDirectory() as tmp, patch('builtins.print'):
            project = Path(tmp) / 'project'
            project.mkdir()
            plan = fixture.reference_fixture.plan_v2_fixture(project, audio=True)
            sample.fill(project, plan, fps=12)
            seg = plan['segments'][0]
            self.assertEqual(sample.review(project), 0)
            file = 'candidates/A/clip.mp4'
            (project / file).parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(project / plan['source']['file'], project / file)
            sha = rec.sha256_file(project / file)
            sample.independent(project, plan, seg, 'observer', sha)
            with patch.object(sys, 'argv', ['qa_media.py', '--project', str(project), '--video', file]):
                self.assertEqual(qa_media.main(), 0)
            aid = seg['required_action_ids'][0]
            args = Namespace(project=project, video=file, segment_id='A', event_id=None,
                             technical_report='evidence/qa_candidates_A_clip/report.json',
                             reviewer_id='observer', reviewer_kind='agent', reviewer_method='mock',
                             note=None, result='pass', evidence=[], observation='evidence/candidate.json',
                             action_check=[f'{aid}:12:30:pass:evidence/qa_candidates_A_clip/grid_every4.jpg:frames'])
            self.assertEqual(record_review.record_segment_review(args), 0)
            dest = 'final/render.mp4'
            edit = dict(id='A', file=file, in_frame=0, out_frame=60, speed=1, action_items=[aid])
            edl = dict(edl_id='test', output=dict(path=dest, width=144, height=256, fps=12),
                       segments=[edit], audio=dict(mode='source_copy', source=plan['source']['file']))
            (project / 'edit/edl.json').write_text(json.dumps(edl))
            with patch.object(sys, 'argv', ['assemble.py', '--project', str(project)]):
                self.assertEqual(assemble.main(), 0)
            with patch.object(sys, 'argv', ['qa_media.py', '--project', str(project), '--video', dest]):
                self.assertEqual(qa_media.main(), 0)
            manifest = rec.read_json_object(project / (dest + '.manifest.json'))
            self.assertEqual(manifest['output_actions'][0]['output_steps'], [12, 18, 23, 29])
            self.assertEqual(delivery_status.assess(project, dest)['label'], 'preview')
            for scope, kind in [('visual','frames'), ('action','action_review'),
                                ('audio','audio_review'), ('playback','playback_log')]:
                event = dict(schema=rc.CONTRACT, event_id='mock-' + scope, asset_sha256=manifest['sha256'],
                             scope=scope, file=dest, result='pass', normal_playback=True, joins_checked=True,
                             heard=True, output_actions_sha256=rec.canonical_hash(manifest['output_actions']),
                             reviewer=dict(id='observer', kind='agent', method='mock'),
                             evidence=[rc.evidence_item(project, 'evidence/obs.jpg', kind)])
                rec.append(project, 'qa', event)
            status = delivery_status.assess(project, dest)
            self.assertEqual(status['label'], 'qualified_delivery', status)
            self.assertFalse(status['accepted_by_user'])
            rec.append(project, 'qa', {**event, 'event_id': 'mock-second', 'normal_playback': False})
            self.assertEqual(delivery_status.assess(project, dest)['label'], 'preview')
            rec.append(project, 'qa', {**event, 'event_id': 'mock-third'})
            (project / 'edit/action-matrix.json').write_text('{"items":[]}')
            self.assertEqual(delivery_status.assess(project, dest)['label'], 'preview')
