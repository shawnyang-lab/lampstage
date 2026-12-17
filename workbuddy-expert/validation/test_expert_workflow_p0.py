"""Regression tests for 1.0.4 P0 workflow, binding, review-writer, and follow fixes."""
from __future__ import annotations

import hashlib
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

SOURCE = Path(__file__).resolve().parents[1] / 'lampstage-creative-expert/scripts/vrd-customer'
sys.path.insert(0, str(SOURCE))

import assemble  # noqa: E402
import cut_windows  # noqa: E402
import detect_shots  # noqa: E402
import expert_status  # noqa: E402
import init_expert_project  # noqa: E402
import record_review  # noqa: E402
import reference_sample as sample
import review_contract as rc  # noqa: E402
import source_bindings as sb  # noqa: E402
import validate_plan  # noqa: E402
import vrd_records as rec  # noqa: E402
from lampstage_call_core import ApiError, CallCore  # noqa: E402
from lampstage_customer_calls import CustomerCalls  # noqa: E402


def _sha_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


class ExpertWorkflowP0Tests(unittest.TestCase):
    def _build_v2_project(self, root: Path, *, prompt_bytes: bytes = b'line 1\r\nline 2\r\n'):
        project = root / 'proj'
        for folder in ('inputs/guides', 'references', 'prompts', 'requests/lampstage',
                       'edit', 'candidates/A', 'evidence', 'final', 'records'):
            (project / folder).mkdir(parents=True, exist_ok=True)
        project_id, revision_id = 'project-p0test', 'revision-p0test'
        src_bytes = b'synthetic-reference-video'
        src_path = project / 'inputs/reference.mp4'
        src_path.write_bytes(src_bytes)
        src_sha = _sha_bytes(src_bytes)
        media = {
            'streams': [
                {'codec_type': 'video', 'codec_name': 'h264', 'width': 720, 'height': 1280,
                 'avg_frame_rate': '30/1', 'duration': '3.000000', 'nb_frames': '90'},
                {'codec_type': 'audio', 'codec_name': 'aac', 'duration': '3.000000',
                 'sample_rate': '48000', 'channels': 1},
            ],
            'format_duration': '3.000000',
        }
        probe = {'schema': 'vrd-source-probe@1', 'source_sha256': src_sha,
                 'media': media, 'full_decode': 'pass'}
        probe_path = project / 'evidence/source-probe.json'
        probe_path.write_text(json.dumps(probe), encoding='utf-8')
        probe_item = rc.evidence_item(project, 'evidence/source-probe.json', 'technical_report')

        ref_img = project / 'references/start_A.png'
        ref_img.write_bytes(b'synthetic-png')
        ref_sha = _sha_bytes(ref_img.read_bytes())
        obs_path = project / 'evidence/obs.jpg'
        obs_path.write_bytes(b'synthetic-obs-jpg')
        obs_item = rc.evidence_item(project, 'evidence/obs.jpg', 'frames')

        prompt_path = project / 'prompts/A.txt'
        prompt_path.write_bytes(prompt_bytes)
        prompt_sha = _sha_bytes(prompt_bytes)

        (project / 'project.json').write_text(json.dumps({
            'id': 'proj', 'project_id': project_id, 'revision_id': revision_id,
            'execution_profile': 'lampstage_expert', 'schema_version': '0.1',
        }), encoding='utf-8')
        rec.append(project, 'assets', {
            'id': 'asset-reference', 'path_or_source': 'inputs/reference.mp4',
            'sha256': src_sha, 'kind': 'video', 'role': 'reference_source',
            'origin': 'supplied', 'parents': [], 'observed_metadata': media,
        })
        plan = {
            'schema': 'vrd-production-plan@2',
            'source_duration_s': 3.0,
            'project_id': project_id,
            'revision_id': revision_id,
            'plan_origin': {'kind': 'reference_analysis'},
            'source': {
                'asset_id': 'asset-reference', 'file': 'inputs/reference.mp4',
                'sha256': src_sha, 'probe_evidence': probe_item,
            },
            'source_review': {
                'status': 'complete',
                'reviewer': {'kind': 'agent', 'id': 'r1', 'method': 'normal_playback'},
                'reviewed_at': '2026-11-25T10:00:00+08:00',
                'visual_method': 'normal_playback',
                'observed_ranges_s': [[0, 3.0]],
                'audio_result': 'source_copy_technical_verified',
                'evidence': [probe_item],
            },
            'required_actions': [
                {'id': 'act_1', 'description': 'do action', 'source_window_s': [0.0, 3.0]},
            ],
            'segments': [{
                'id': 'A',
                'source_window_s': [0.0, 3.0],
                'request_duration_s': 3,
                'before_state': 'before',
                'action': 'do action',
                'after_state': 'after',
                'camera': 'fixed',
                'required_action_ids': ['act_1'],
                'start_from_segment': None,
                'references': [{
                    'asset_id': 'ref-start-A', 'role': 'start_state', 'label': 'start frame',
                    'file': 'references/start_A.png', 'sha256': ref_sha,
                    'review': {
                        'verdict': 'pass',
                        'sha256': ref_sha,
                        'reviewed_at': '2026-11-25T10:00:00+08:00',
                        'reviewer': {'kind': 'human', 'id': 'user_1', 'method': 'visual'},
                        'evidence': [obs_item],
                    },
                }],
                'prompt': {'file': 'prompts/A.txt', 'sha256': prompt_sha},
                'guide_spec': {
                    'source_asset_id': 'asset-reference', 'source_sha256': src_sha,
                    'source_window_s': [0.0, 3.0], 'guide_retime': 1.0, 'fps': 30,
                    'audio_policy': 'source_or_silence',
                },
            }],
            'unresolved_conflicts': [],
            'delivery_plan': {'ordered_segment_ids': ['A'], 'omitted_segments': []},
            'revision_manifest': None,
        }
        (project / 'edit/production-plan.json').write_text(json.dumps(plan), encoding='utf-8')
        sample.fill(project, plan)
        return project, plan, media, obs_item

    def test_p0_04_source_copy_technical_verified_requires_technical_evidence(self):
        with tempfile.TemporaryDirectory() as tmp:
            project, plan, media, obs_item = self._build_v2_project(Path(tmp))
            with patch.object(rec, 'probe', return_value=media), \
                 patch.object(rec, 'validate_media', return_value=media):
                outcome = validate_plan.validate(plan, project)
                self.assertTrue(outcome['ok'], outcome['errors'])
                # Removing technical_report leaves only frames evidence -> rejected.
                plan['source_review']['evidence'] = [obs_item]
                invalid = validate_plan.validate(plan, project)
                self.assertIn({'code': 'source_review_incomplete', 'location': 'source_review'},
                              invalid['errors'])

    def test_p0_01_02_03_08_full_local_record_cut_prepare_and_accept_flow(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            # 1) Verify init_expert_project creates compatible initial segment-plan.json
            src_file = root / 'source.mp4'
            src_file.write_bytes(b'init-src')
            init_dest = root / 'init_proj'
            dummy_media = {
                'streams': [
                    {'codec_type': 'video', 'codec_name': 'h264', 'width': 720, 'height': 1280,
                     'avg_frame_rate': '30/1', 'duration': '3.000000', 'nb_frames': '90'},
                ],
                'format_duration': '3.000000',
            }
            with patch.object(rec, 'validate_media', return_value=dummy_media), \
                 patch('subprocess.run'):
                init_expert_project.initialize(init_dest, src_file, [], [])
            init_seg_plan = json.loads((init_dest / 'edit/segment-plan.json').read_text(encoding='utf-8'))
            self.assertEqual(init_seg_plan, {
                'source': 'inputs/reference.mp4',
                'source_asset_id': 'asset-reference',
                'segments': [],
            })

            # 2) Simulate legacy 1.0.3 initial edit/segment-plan.json with extra fields & empty segments
            project, plan, media, _ = self._build_v2_project(root, prompt_bytes=b'line 1\r\nline 2\r\n')
            status = expert_status.summarize(project)
            self.assertIn('next_action_command', status['segments'][0])
            (project / 'edit/segment-plan.json').write_text(json.dumps({
                'source': 'inputs/reference.mp4', 'source_asset_id': 'asset-reference',
                'action_analysis_ref': 'ACTION-ANALYSIS.md', 'segments': [],
                'deviation_from_analysis': None,
            }), encoding='utf-8')

            with patch.object(rec, 'probe', return_value=media), \
                 patch.object(rec, 'validate_media', return_value=media):
                # Missing plan_review should surface 'plan_review_missing_or_stale' in cut_windows CLI!
                with patch.object(sys, 'argv', ['cut_windows.py', '--project', str(project)]), \
                     patch('builtins.print') as mock_print:
                    rc_code = cut_windows.main()
                    self.assertEqual(rc_code, 2)
                    err_payload = json.loads(mock_print.call_args[0][0])
                    self.assertEqual(err_payload['errors'][0]['code'], 'plan_review_missing_or_stale')

                # P0-01: Write valid vrd-plan-review@1 via record_review CLI
                with patch.object(sys, 'argv', [
                    'record_review.py', 'plan-review', '--project', str(project),
                    '--segment-id', 'A', '--result', 'pass',
                    '--reviewer-kind', 'agent', '--reviewer-id', 'codex',
                    '--reviewer-method', 'visual_frames', '--observation', 'evidence/independent.json',
                    '--evidence', 'evidence/obs.jpg:frames',
                ]), patch('builtins.print') as mock_print:
                    self.assertEqual(record_review.main(), 0)
                    pr_out = json.loads(mock_print.call_args[0][0])
                    self.assertTrue(pr_out['ok'])
                    self.assertEqual(pr_out['schema'], 'vrd-plan-review@1')

                # P0-03: cut_expert succeeds on legacy empty segment-plan.json and syncs projection
                def fake_encode(source, segment, out_dir, fps):
                    dest = Path(out_dir) / f"guide_{segment['id']}.mp4"
                    dest.write_bytes(b'synthetic-guide-mp4')
                    return {'file': dest, 'media': media, 'source_has_audio': True, 'source_frame_range': [0, 90], 'active_duration_s': 3.0, 'pad_hold_s': 0.0, 'effective_source_window_s': [0.0, 3.0]}

                with patch.object(cut_windows, 'encode_window', side_effect=fake_encode), \
                     patch.object(sb, 'validate_guide_media', return_value=media):
                    entries = cut_windows.cut_expert(project)
                    self.assertEqual(len(entries), 1)
                    recut = cut_windows.cut_expert(project, only=['A'], force_segment=['A'])
                    self.assertEqual(len(recut), 1)
                    recut_auto = cut_windows.cut_expert(project, force_segment=['A'])
                    self.assertEqual(len(recut_auto), 1)
                self.assertTrue(any((project / 'edit/guide-history').rglob('guide_A.mp4')))
                self.assertEqual(json.loads((project / 'edit/segment-plan.json').read_text(encoding='utf-8')),
                                 cut_windows.projection(plan))

                # P0-08: Multiline / LF vs CRLF and host-folded prompt matches in prepare_binding
                with patch.object(sb, 'validate_guide_media', return_value=media):
                    binding = sb.prepare_binding(
                        project, plan, 'A', 'line 1\nline 2', entries[0]['file'],
                        [{'asset_id': 'ref-start-A', 'role': 'start_state',
                          'label': 'start frame', 'file': 'references/start_A.png'}],
                    )
                    self.assertEqual(binding['segment_id'] if 'segment_id' in binding else 'A', 'A')
                    folded_binding = sb.prepare_binding(
                        project, plan, 'A', 'line 1 line 2', entries[0]['file'],
                        [{'asset_id': 'ref-start-A', 'role': 'start_state',
                          'label': 'start frame', 'file': 'references/start_A.png'}],
                    )
                    self.assertTrue(folded_binding)
                    with self.assertRaisesRegex(ValueError, 'prompt_review_mismatch'):
                        sb.prepare_binding(
                            project, plan, 'A', 'different text', entries[0]['file'],
                            [{'asset_id': 'ref-start-A', 'role': 'start_state',
                              'label': 'start frame', 'file': 'references/start_A.png'}],
                        )

                # P0-02: Write valid vrd-segment-review@2 via record_review CLI and check assemble.accepted_files
                cand = project / 'candidates/A/clip.mp4'
                cand.write_bytes(b'synthetic-candidate-mp4')
                cand_sha = _sha_bytes(cand.read_bytes())
                sample.independent(project, plan, plan['segments'][0], 'codex', cand_sha)
                qa_report = project / 'evidence/qa_report.json'
                qa_report.write_text(json.dumps({
                    'video': 'candidates/A/clip.mp4',
                    'sha256': cand_sha,
                    'full_decode': 'pass',
                    'frames_decoded': 90,
                    'pts_irregular_deltas': [],
                }), encoding='utf-8')
                with patch.object(sys, 'argv', [
                    'record_review.py', 'segment-review', '--project', str(project),
                    '--segment-id', 'A', '--video', 'candidates/A/clip.mp4',
                    '--result', 'pass', '--reviewer-kind', 'agent',
                    '--reviewer-id', 'codex', '--reviewer-method', 'frame_grid',
                    '--technical-report', 'evidence/qa_report.json',
                    '--observation', 'evidence/candidate.json',
                    '--action-check', 'act_1:12:30:pass:evidence/obs.jpg:frames',
                ]), patch('builtins.print') as mock_print:
                    self.assertEqual(record_review.main(), 0)
                    sr_out = json.loads(mock_print.call_args[0][0])
                    self.assertTrue(sr_out['ok'])
                    self.assertEqual(sr_out['scope'], 'segment_acceptance')

                self.assertEqual(assemble.accepted_files(project), {'candidates/A/clip.mp4'})

    def test_p0_05_preview_keeps_asset_not_found_reasons(self):
        def request(method, path, body):
            return {'available': False, 'reasons': ['motion_asset_not_found', 'reference_asset_not_found']}

        core = CallCore(type('T', (), {'request': staticmethod(request)})(), Path('.'))
        with self.assertRaises(ApiError) as ctx:
            core._preview({'motion_asset_id': 'asset-reference', 'reference_assets': [], 'prompt': 'x', 'duration': 3}, [])
        self.assertEqual(ctx.exception.code, 'single_call_unavailable')
        self.assertEqual(ctx.exception.reasons, ['motion_asset_not_found', 'reference_asset_not_found'])

    def test_p0_07_follow_exits_early_on_attention_manual_review(self):
        with tempfile.TemporaryDirectory() as tmp:
            project = Path(tmp)
            (project / 'requests/lampstage').mkdir(parents=True, exist_ok=True)
            (project / 'records').mkdir(parents=True, exist_ok=True)
            (project / 'project.json').write_text(json.dumps({
                'execution_profile': 'lampstage_expert', 'project_id': 'p1', 'revision_id': 'r1',
            }), encoding='utf-8')
            body = {'motion_asset_id': 'm1', 'reference_assets': [
                {'asset_id': 'a1', 'role': 'start_state', 'label': 'start'}
            ], 'prompt': 'x', 'duration': 3, 'request_id': 'req1', 'max_credits': 10}
            record = {
                'schema': 'vrd-lampstage-call@2', 'audience': 'customer', 'budget_unit': 'platform_credits',
                'request_id': 'req1', 'segment_id': 'A', 'attempt_id': 'att1',
                'state': 'submitting', 'body': body, 'request_sha256': rec.canonical_hash(body),
                'inputs': [{'file': 'm.mp4', 'sha256': '1' * 64}, {'file': 'r.png', 'sha256': '2' * 64}],
                'preview': {'credits': 10, 'unit': 'platform_credits', 'billing_mode': 'standard'},
                'budget_root': str(project), 'budget_authorization_id': 'account_balance',
                'video_call_id': 'vc_' + '0' * 64,
            }
            (project / 'requests/lampstage/req1.json').write_text(json.dumps(record), encoding='utf-8')
            polls = []

            class Transport:
                def request(self, method, path, body_arg=None):
                    if (method, path) == ('GET', '/account/usage'):
                        return {'billing': {'unit': 'platform_credits', 'credit_balance': 100}}
                    polls.append((method, path))
                    return {
                        'id': record['video_call_id'], 'request_id': 'req1',
                        'contract_version': 'video-call@2', 'input_contract': 'video-call-input@1',
                        'mode': 'reference_video',
                        'motion_asset': {'asset_id': 'm1', 'sha256': '1' * 64},
                        'reference_assets': [{'picture': 1, 'asset_id': 'a1', 'role': 'start_state',
                                              'label': 'start', 'sha256': '2' * 64}],
                        'revision': 2, 'status': 'attention',
                        'execution': {'code': 'manual_review', 'reason_code': 'execution_unavailable',
                                      'next_action': 'manual_review', 'poll_after_seconds': 5},
                        'output': None, 'output_sha256': None,
                        'billing_receipt_status': 'unavailable',
                    }

            calls = CustomerCalls(Transport(), project)
            sleeps = []
            res = calls.follow(str(project), 'req1', max_polls=5, sleep_fn=sleeps.append)
            self.assertEqual(len(polls), 1)
            self.assertEqual(sleeps, [])
            self.assertEqual(res['remote_status'], 'attention')
            self.assertNotIn('workflow_status', res)

    def test_attention_charged_settles_cost_jsonl_and_lock_meta_cleanup(self):
        with tempfile.TemporaryDirectory() as tmp:
            project = Path(tmp)
            (project / 'requests/lampstage').mkdir(parents=True, exist_ok=True)
            (project / 'records').mkdir(parents=True, exist_ok=True)
            (project / 'project.json').write_text(json.dumps({
                'execution_profile': 'lampstage_expert', 'project_id': 'p1', 'revision_id': 'r1',
            }), encoding='utf-8')
            body = {'motion_asset_id': 'm1', 'reference_assets': [
                {'asset_id': 'a1', 'role': 'start_state', 'label': 'start'}
            ], 'prompt': 'x', 'duration': 3, 'request_id': 'req_att_paid', 'max_credits': 10}
            record = {
                'schema': 'vrd-lampstage-call@2', 'audience': 'customer', 'budget_unit': 'platform_credits',
                'request_id': 'req_att_paid', 'segment_id': 'A', 'attempt_id': 'att_paid',
                'state': 'submitting', 'body': body, 'request_sha256': rec.canonical_hash(body),
                'inputs': [{'file': 'm.mp4', 'sha256': '1' * 64}, {'file': 'r.png', 'sha256': '2' * 64}],
                'preview': {'credits': 10, 'unit': 'platform_credits', 'billing_mode': 'standard'},
                'budget_root': str(project), 'budget_authorization_id': 'account_balance',
                'video_call_id': 'vc_' + '1' * 64,
            }
            (project / 'requests/lampstage/req_att_paid.json').write_text(json.dumps(record), encoding='utf-8')

            class Transport:
                def request(self, method, path, body_arg=None):
                    if (method, path) == ('GET', '/account/usage'):
                        return {'billing': {'unit': 'platform_credits', 'credit_balance': 90}}
                    return {
                        'id': record['video_call_id'], 'request_id': 'req_att_paid',
                        'contract_version': 'video-call@2', 'input_contract': 'video-call-input@1',
                        'mode': 'reference_video',
                        'motion_asset': {'asset_id': 'm1', 'sha256': '1' * 64},
                        'reference_assets': [{'picture': 1, 'asset_id': 'a1', 'role': 'start_state',
                                              'label': 'start', 'sha256': '2' * 64}],
                        'revision': 2, 'status': 'attention',
                        'execution': {'code': 'manual_review', 'reason_code': 'submission_unconfirmed',
                                      'next_action': 'manual_review', 'poll_after_seconds': 5},
                        'output': None, 'output_sha256': None,
                        'billing_receipt_status': 'available',
                        'billing_receipt': {
                            'id': 'pbr_' + 'a' * 64, 'revision': 1, 'unit': 'platform_credits',
                            'state': 'charged', 'charged': 10, 'refunded': 0, 'net': 10,
                            'debit_id': 'video_call_consume_' + '1' * 64, 'refund_id': None, 'observed_at': '2026-11-27T00:00:00.000Z',
                        },
                    }

            calls = CustomerCalls(Transport(), project)
            res = calls.follow(str(project), 'req_att_paid', max_polls=3, sleep_fn=lambda _: None)
            self.assertEqual(res['remote_status'], 'attention')
            cost_rows = rec.read(project, 'cost')
            self.assertEqual(len(cost_rows), 1)
            self.assertEqual(cost_rows[0]['net'], 10)
            self.assertEqual(cost_rows[0]['resolution'], 'unresolved_paid')
            self.assertFalse((project / '.vrd-locks/submission.lock.meta.json').exists())

    def test_nine_segments_and_leading_flash_skip_pass_both_validators(self):
        with tempfile.TemporaryDirectory() as tmp:
            project, plan, media, _ = self._build_v2_project(Path(tmp))
            media['streams'][0]['duration'] = '11.700000'
            media['streams'][0]['nb_frames'] = '351'
            media['format_duration'] = '11.700000'
            src_sha = plan['source']['sha256']
            probe_path = project / 'evidence/source-probe.json'
            probe_path.write_text(json.dumps({
                'schema': 'vrd-source-probe@1', 'source_sha256': src_sha,
                'media': media, 'full_decode': 'pass',
            }), encoding='utf-8')
            probe_item = rc.evidence_item(project, 'evidence/source-probe.json', 'technical_report')
            plan['source']['probe_evidence'] = probe_item
            assets_path = project / 'records/assets.jsonl'
            rows = [json.loads(line) for line in assets_path.read_text(encoding='utf-8').splitlines() if line.strip()]
            for r in rows:
                if r.get('id') == 'asset-reference':
                    r['observed_metadata'] = media
            assets_path.write_text('\n'.join(json.dumps(r) for r in rows) + '\n', encoding='utf-8')
            plan['source_duration_s'] = 11.7
            plan['source_review']['observed_ranges_s'] = [[0.0, 11.7]]
            plan['source_review']['evidence'] = [probe_item]
            shots = detect_shots.build_shots(351, 30.0, [2, 30, 51, 69, 92, 109, 165, 217, 259])
            valid_shots = shots[1:]  # skip S01 (0..2) flash
            base_seg = plan['segments'][0]
            plan['required_actions'] = []
            plan['segments'] = []
            for idx, shot in enumerate(valid_shots, 1):
                sid = f'S{idx + 1:02d}'
                aid = f'act_{idx}'
                w = [shot['start_s'], shot['end_s']]
                dur = round(w[1] - w[0], 6)
                plan['required_actions'].append({
                    'id': aid, 'description': f'action {idx}', 'source_window_s': w,
                })
                seg = json.loads(json.dumps(base_seg))
                seg['id'] = sid
                seg['source_window_s'] = w
                seg['request_duration_s'] = 3
                seg['action'] = f'do action {idx}'
                seg['source_fact'] = f'the source shot performs physical action {idx}'
                seg['uncertainties'] = []
                seg['observed_frames'] = list(range(
                    shot['start_frame'],
                    min(shot['last_frame'] + 1, shot['start_frame'] + 4),
                ))
                seg['required_action_ids'] = [aid]
                prompt_bytes = f'video prompt for segment {idx}'.encode()
                prompt_path = project / f'prompts/{sid}.txt'
                prompt_path.write_bytes(prompt_bytes)
                seg['prompt'] = {
                    'file': f'prompts/{sid}.txt',
                    'sha256': _sha_bytes(prompt_bytes),
                }
                seg['guide_spec'] = {
                    'source_asset_id': 'asset-reference',
                    'source_sha256': src_sha,
                    'source_window_s': w,
                    'guide_retime': 1.0 if dur < 1.5 else round(3.0 / dur, 10),
                    **({'short_shot_mode': 'tail_hold'} if dur < 1.5 else {}),
                    'fps': 30,
                    'audio_policy': 'source_or_silence',
                }
                plan['segments'].append(seg)
            plan['delivery_plan'] = {
                'ordered_segment_ids': [s['id'] for s in plan['segments']],
                'omitted_segments': [],
            }
            sample.fill(project, plan, shots=shots)
            self.assertEqual(detect_shots.check_plan_against_shots(plan, shots), [])
            with patch.object(rec, 'probe', return_value=media), \
                 patch.object(rec, 'validate_media', return_value=media):
                ok_res = validate_plan.validate(plan, project)
                self.assertTrue(ok_res['ok'], ok_res['errors'])
                self.assertEqual(len(ok_res['ready_for_review']), 9)

                over_2x = json.loads(json.dumps(plan))
                short_dur = over_2x['segments'][0]['source_window_s'][1] - over_2x['segments'][0]['source_window_s'][0]
                over_2x['segments'][0]['guide_spec'] = {
                    **over_2x['segments'][0]['guide_spec'],
                    'short_shot_mode': 'slow_motion',
                    'guide_retime': round(3.0 / short_dur, 10),
                }
                over_res = validate_plan.validate(over_2x, project)
                self.assertFalse(over_res['ok'])
                self.assertIn({'code': 'retiming_ratio', 'location': 'segments[0]'}, over_res['errors'])

                too_late = json.loads(json.dumps(plan))
                too_late['segments'][0]['source_window_s'] = [0.5, too_late['segments'][0]['source_window_s'][1]]
                too_late['segments'][0]['guide_spec']['source_window_s'] = too_late['segments'][0]['source_window_s']
                too_late['required_actions'][0]['source_window_s'] = too_late['segments'][0]['source_window_s']
                late_res = validate_plan.validate(too_late, project)
                self.assertFalse(late_res['ok'])
                self.assertTrue(any(e['code'] == 'source_coverage' for e in late_res['errors']))

                gapped = json.loads(json.dumps(plan))
                gapped['segments'][2]['source_window_s'] = [1.8, gapped['segments'][2]['source_window_s'][1]]
                gapped['segments'][2]['guide_spec']['source_window_s'] = gapped['segments'][2]['source_window_s']
                gapped['required_actions'][2]['source_window_s'] = gapped['segments'][2]['source_window_s']
                gap_res = validate_plan.validate(gapped, project)
                self.assertFalse(gap_res['ok'])
                self.assertTrue(any(e['code'] == 'source_coverage' for e in gap_res['errors']))

    def test_reference_plan_rejects_static_image_prompt_in_video_prompt(self):
        with tempfile.TemporaryDirectory() as tmp:
            project, plan, media, _ = self._build_v2_project(
                Path(tmp),
                prompt_bytes='生成一张写实方图首帧，输出单张完整场景图'.encode(),
            )
            with patch.object(rec, 'probe', return_value=media), \
                 patch.object(rec, 'validate_media', return_value=media):
                outcome = validate_plan.validate(plan, project)

            self.assertFalse(outcome['ok'])
            self.assertIn(
                {'code': 'static_image_prompt_in_video_plan', 'location': 'segments[0].prompt'},
                outcome['errors'],
            )

    def test_reference_plan_rejects_duplicate_segment_boilerplate(self):
        with tempfile.TemporaryDirectory() as tmp:
            project, plan, media, _ = self._build_v2_project(Path(tmp))
            source_sha = plan['source']['sha256']
            second_prompt = b'unique second video prompt'
            (project / 'prompts/B.txt').write_bytes(second_prompt)
            second_ref = project / 'references/start_B.png'
            second_ref.write_bytes(b'synthetic-png-B')
            second_ref_sha = _sha_bytes(second_ref.read_bytes())
            second_obs = project / 'evidence/obs-B.jpg'
            second_obs.write_bytes(b'synthetic-obs-jpg-B')
            second_obs_item = rc.evidence_item(project, 'evidence/obs-B.jpg', 'frames')
            first = plan['segments'][0]
            second = json.loads(json.dumps(first))
            second.update({
                'id': 'B',
                'source_window_s': [3.0, 6.0],
                'action': 'distinct second action',
                'required_action_ids': ['act_2'],
                'prompt': {'file': 'prompts/B.txt', 'sha256': _sha_bytes(second_prompt)},
                'references': [{
                    'asset_id': 'ref-start-B', 'role': 'start_state', 'label': 'start frame B',
                    'file': 'references/start_B.png', 'sha256': second_ref_sha,
                    'review': {
                        'verdict': 'pass', 'sha256': second_ref_sha,
                        'reviewed_at': '2026-11-25T10:00:00+08:00',
                        'reviewer': {'kind': 'human', 'id': 'user_1', 'method': 'visual'},
                        'evidence': [second_obs_item],
                    },
                }],
                'guide_spec': {
                    'source_asset_id': 'asset-reference',
                    'source_sha256': source_sha,
                    'source_window_s': [3.0, 6.0],
                    'guide_retime': 1.0,
                    'fps': 30,
                    'audio_policy': 'source_or_silence',
                },
            })
            plan['source_duration_s'] = 6.0
            plan['source_review']['observed_ranges_s'] = [[0.0, 6.0]]
            plan['required_actions'] = [
                {'id': 'act_1', 'description': 'first action', 'source_window_s': [0.0, 3.0]},
                {'id': 'act_2', 'description': 'second action', 'source_window_s': [3.0, 6.0]},
            ]
            plan['segments'] = [first, second]
            plan['delivery_plan'] = {'ordered_segment_ids': ['A', 'B'], 'omitted_segments': []}
            plan['source']['probe_evidence'] = rc.evidence_item(
                project, 'evidence/source-probe.json', 'technical_report',
            )
            (project / 'evidence/source-probe.json').write_text(json.dumps({
                'schema': 'vrd-source-probe@1', 'source_sha256': source_sha,
                'media': {**media, 'format_duration': '6.000000'}, 'full_decode': 'pass',
            }), encoding='utf-8')
            media['format_duration'] = '6.000000'
            media['streams'][0]['duration'] = '6.000000'
            media['streams'][0]['nb_frames'] = '180'
            assets_path = project / 'records/assets.jsonl'
            assets = [json.loads(line) for line in assets_path.read_text().splitlines() if line.strip()]
            assets[0]['observed_metadata'] = media
            assets_path.write_text('\n'.join(json.dumps(row) for row in assets) + '\n')

            with patch.object(rec, 'probe', return_value=media), \
                 patch.object(rec, 'validate_media', return_value=media):
                action_duplicate = json.loads(json.dumps(plan))
                action_duplicate['segments'][1]['action'] = action_duplicate['segments'][0]['action']
                action_result = validate_plan.validate(action_duplicate, project)
                self.assertFalse(action_result['ok'])
                self.assertIn(
                    {'code': 'duplicate_segment_boilerplate', 'location': 'segments[1].action'},
                    action_result['errors'],
                )

                description_duplicate = json.loads(json.dumps(plan))
                description_duplicate['required_actions'][1]['description'] = (
                    description_duplicate['required_actions'][0]['description']
                )
                description_result = validate_plan.validate(description_duplicate, project)
                self.assertFalse(description_result['ok'])
                self.assertIn(
                    {'code': 'duplicate_segment_boilerplate', 'location': 'required_actions[1]'},
                    description_result['errors'],
                )

                prompt_duplicate = json.loads(json.dumps(plan))
                prompt_duplicate['segments'][1]['prompt'] = prompt_duplicate['segments'][0]['prompt']
                prompt_result = validate_plan.validate(prompt_duplicate, project)
                self.assertFalse(prompt_result['ok'])
                self.assertIn(
                    {'code': 'duplicate_segment_boilerplate', 'location': 'segments[1].prompt'},
                    prompt_result['errors'],
                )

    def test_reference_plan_rejects_negative_video_prompts_in_english_and_chinese(self):
        negative_prompts = (
            b'no extra objects',
            b'never change the layout',
            b'without a transition',
            b'rather than changing the state',
            '不要改变布局'.encode(),
            '禁止出现无关元素'.encode(),
            '没有额外物体'.encode(),
        )
        for prompt_bytes in negative_prompts:
            with self.subTest(prompt=prompt_bytes):
                with tempfile.TemporaryDirectory() as tmp:
                    project, plan, media, _ = self._build_v2_project(
                        Path(tmp), prompt_bytes=prompt_bytes,
                    )
                    with patch.object(rec, 'probe', return_value=media), \
                         patch.object(rec, 'validate_media', return_value=media):
                        outcome = validate_plan.validate(plan, project)
                    self.assertIn(
                        {'code': 'negative_prompt_forbidden', 'location': 'segments[0].prompt'},
                        outcome['errors'],
                    )

    def test_reference_plan_requires_balanced_full_restyle_picture_slots(self):
        with tempfile.TemporaryDirectory() as tmp:
            project, plan, media, _ = self._build_v2_project(
                Path(tmp), prompt_bytes=b'<Picture 1> start state <Picture 2> subject',
            )
            plan['segments'][0]['replication_style'] = 'full_restyle'
            with patch.object(rec, 'probe', return_value=media), \
                 patch.object(rec, 'validate_media', return_value=media):
                outcome = validate_plan.validate(plan, project)

            self.assertIn(
                {'code': 'full_restyle_three_slots_required', 'location': 'segments[0].references'},
                outcome['errors'],
            )
            self.assertIn(
                {'code': 'missing_picture_slot_tag', 'location': 'segments[0].prompt'},
                outcome['errors'],
            )

    def test_reference_plan_rejects_picture_slot_outside_reference_count(self):
        with tempfile.TemporaryDirectory() as tmp:
            project, plan, media, _ = self._build_v2_project(
                Path(tmp), prompt_bytes=b'<Picture 1> start state <Picture 4> invalid slot',
            )
            with patch.object(rec, 'probe', return_value=media), \
                 patch.object(rec, 'validate_media', return_value=media):
                outcome = validate_plan.validate(plan, project)

            self.assertIn(
                {'code': 'picture_slot_mismatch', 'location': 'segments[0].prompt'},
                outcome['errors'],
            )

    def test_reference_plan_rejects_uncertainties_and_invalid_observed_frames(self):
        with tempfile.TemporaryDirectory() as tmp:
            project, plan, media, _ = self._build_v2_project(Path(tmp))
            plan['segments'][0]['uncertainties'] = ['the transition is unclear']
            plan['segments'][0]['observed_frames'] = [0, 2, 2, -1]
            with patch.object(rec, 'probe', return_value=media), \
                 patch.object(rec, 'validate_media', return_value=media):
                outcome = validate_plan.validate(plan, project)

            self.assertIn(
                {'code': 'unresolved_segment_uncertainties', 'location': 'segments[0].uncertainties'},
                outcome['errors'],
            )
            self.assertIn(
                {'code': 'invalid_observed_frames', 'location': 'segments[0].observed_frames'},
                outcome['errors'],
            )

    def test_1_0_10_account_budget_image_projection_and_reserve_details(self):
        import customer_cost_report as ccr
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / 'budget'
            root.mkdir()
            ev = Path(tmp) / 'approval.txt'
            ev.write_text('approved 18 images', encoding='utf-8')
            sha = _sha_bytes(ev.read_bytes())
            ccr.initialize(root, 'auth_1010', 140, 18, ev, sha, max_video_attempts=14)
            conn = type('C', (), {'request': staticmethod(
                lambda m, p, b=None: {'billing': {'unit': 'platform_credits', 'credit_balance': 572}}
            )})()
            status = ccr.report_account(root, conn)
            self.assertEqual(status['max'], {'credits': 572, 'images': 18})
            self.assertEqual(status['remaining'], {'credits': 572, 'images': 18})
            self.assertEqual(status['legacy_local_budget']['max']['images'], 18)

            with self.assertRaises(ApiError) as caught:
                ccr.reserve_images(root, 'img_try_1', 'a' * 64, 9)
            self.assertEqual(caught.exception.code, 'invalid_arguments')
            self.assertEqual(caught.exception.details, {'reason': 'image_count_must_be_1_to_4', 'image_count': 9})

    def test_1_0_10_call_core_surfaces_validation_errors_and_mcp_version(self):
        import lampstage_customer_mcp as mcp
        core = CallCore(type('T', (), {'request': staticmethod(lambda *a: {})})(), Path('.'))
        with patch.object(sb, 'prepare_binding', side_effect=ValueError('negative_prompt_forbidden')):
            with self.assertRaises(ApiError) as caught:
                core._binding(Path('.'), {}, 'A', 'x', None, [])
            self.assertEqual(caught.exception.code, 'negative_prompt_forbidden')
        with patch.object(sb, 'prepare_binding', side_effect=ValueError('some_future_error')):
            with self.assertRaises(ApiError) as caught:
                core._binding(Path('.'), {}, 'A', 'x', None, [])
            self.assertEqual(caught.exception.code, 'plan_not_ready')
            self.assertEqual(caught.exception.details, {'binding_error': 'some_future_error'})

        init_res = mcp.response({'jsonrpc': '2.0', 'id': 1, 'method': 'initialize', 'params': {}})
        expected_ver = mcp._expert_version()
        self.assertEqual(init_res['result']['serverInfo']['version'], expected_ver)
        fake_session = type('S', (), {'check': staticmethod(lambda: {'authenticated': True})})()
        with patch.object(mcp, 'session', return_value=fake_session):
            conn_res = mcp.execute('vrd_check_connection', {})
        self.assertEqual(conn_res['expert_version'], expected_ver)

    def test_validate_plan_rejects_small_product_reference_and_allows_512_anchor(self):
        with tempfile.TemporaryDirectory() as tmp:
            project, plan, media, obs_item = self._build_v2_project(
                Path(tmp),
                prompt_bytes=b'<Picture 1> start state <Picture 2> subject <Picture 3> product anchor',
            )
            char_img = project / 'references/char.png'
            char_img.write_bytes(b'synthetic-char-png')
            char_sha = _sha_bytes(char_img.read_bytes())
            prod_img = project / 'references/prod.png'
            prod_img.write_bytes(b'synthetic-prod-png')
            prod_sha = _sha_bytes(prod_img.read_bytes())
            plan['segments'][0]['references'] = [
                plan['segments'][0]['references'][0],
                {
                    'asset_id': 'ref-char-A',
                    'role': 'character',
                    'label': 'subject face',
                    'file': 'references/char.png',
                    'sha256': char_sha,
                    'review': {
                        'verdict': 'pass',
                        'sha256': char_sha,
                        'reviewed_at': '2026-11-25T10:00:00+08:00',
                        'reviewer': {'kind': 'agent', 'id': 'r1', 'method': 'visual'},
                        'evidence': [obs_item],
                    },
                },
                {
                    'asset_id': 'ref-prod-A',
                    'role': 'product_detail',
                    'label': 'product anchor',
                    'file': 'references/prod.png',
                    'sha256': prod_sha,
                    'review': {
                        'verdict': 'pass',
                        'sha256': prod_sha,
                        'reviewed_at': '2026-11-25T10:00:00+08:00',
                        'reviewer': {'kind': 'agent', 'id': 'r1', 'method': 'visual'},
                        'evidence': [obs_item],
                    },
                },
            ]

            def fake_validate_media(dims_by_name):
                def _inner(path, kind):
                    if kind == 'video':
                        return media
                    w, h = dims_by_name[Path(path).name]
                    return {'streams': [{'codec_type': 'video', 'codec_name': 'png', 'width': w, 'height': h}]}
                return _inner

            sample.fill(project, plan)
            for role in ('product_detail', 'product'):
                plan['segments'][0]['references'][2]['role'] = role
                for small_dims in ((270, 270), (172, 172), (300, 900)):
                    with patch.object(rec, 'probe', return_value=media), \
                         patch.object(rec, 'validate_media', side_effect=fake_validate_media({
                             'start_A.png': (144, 256), 'char.png': (720, 1280), 'prod.png': small_dims,
                         })):
                        outcome = validate_plan.validate(plan, project)
                    self.assertFalse(outcome['ok'])
                    self.assertIn(
                        {'code': 'product_reference_too_small', 'location': 'segments[0].references[2]'},
                        outcome['errors'],
                    )
                for valid_dims in ((512, 512), (1024, 1024)):
                    with patch.object(rec, 'probe', return_value=media), \
                         patch.object(rec, 'validate_media', side_effect=fake_validate_media({
                             'start_A.png': (144, 256), 'char.png': (720, 1280), 'prod.png': valid_dims,
                         })):
                        outcome = validate_plan.validate(plan, project)
                    self.assertTrue(outcome['ok'], outcome['errors'])

    def test_call_core_surfaces_product_reference_too_small(self):
        import lampstage_call_core as core_mod
        core = CallCore(type('T', (), {'request': staticmethod(lambda *a: {})})(), Path('.'))
        with patch.object(sb, 'prepare_binding', side_effect=ValueError('product_reference_too_small')):
            with self.assertRaises(ApiError) as caught:
                core._binding(Path('.'), {}, 'A', 'x', None, [])
            self.assertEqual(caught.exception.code, 'product_reference_too_small')
        self.assertEqual(core_mod.safe_reasons(['product_reference_too_small']), ['product_reference_too_small'])

    def test_init_expert_project_warns_on_small_supplied_product_and_skips_for_large(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            src_file = root / 'source.mp4'
            src_file.write_bytes(b'init-src')
            small_prod = root / 'prod_270.jpg'
            small_prod.write_bytes(b'small-prod-270')
            large_prod = root / 'prod_1024.jpg'
            large_prod.write_bytes(b'large-prod-1024-clean')

            video_media = {
                'streams': [{'codec_type': 'video', 'codec_name': 'h264', 'width': 720, 'height': 1280,
                             'avg_frame_rate': '30/1', 'duration': '3.000000', 'nb_frames': '90'}],
                'format_duration': '3.000000',
            }

            def fake_validate(path, kind):
                if kind == 'video':
                    return video_media
                if Path(path).suffix.lower() == '.jpg' and Path(path).stat().st_size == len(b'small-prod-270'):
                    return {'streams': [{'codec_type': 'video', 'codec_name': 'mjpeg', 'width': 270, 'height': 270}]}
                return {'streams': [{'codec_type': 'video', 'codec_name': 'mjpeg', 'width': 1024, 'height': 1024}]}

            small_dest = root / 'proj_small'
            with patch.object(rec, 'validate_media', side_effect=fake_validate), patch('subprocess.run'):
                res_small = init_expert_project.initialize(small_dest, src_file, [small_prod], [])
            self.assertEqual(len(res_small['product_anchor_warnings']), 1)
            warn = res_small['product_anchor_warnings'][0]
            self.assertEqual(warn['width'], 270)
            self.assertEqual(warn['height'], 270)
            self.assertEqual(warn['action'], 'generate_clean_standard_product_anchor_before_start_frames')
            assets_rows = rec.read(small_dest, 'assets')
            prod_row = next(r for r in assets_rows if r['role'] == 'product')
            self.assertTrue(prod_row['observed_metadata']['needs_product_anchor_generation'])

            large_dest = root / 'proj_large'
            with patch.object(rec, 'validate_media', side_effect=fake_validate), patch('subprocess.run'):
                res_large = init_expert_project.initialize(large_dest, src_file, [large_prod], [])
            self.assertNotIn('product_anchor_warnings', res_large)

    def test_keyframe_review_requires_human_reviewer_and_distinct_comparison_evidence(self):
        with tempfile.TemporaryDirectory() as tmp:
            project, plan, media, obs_item = self._build_v2_project(Path(tmp))
            with patch.object(rec, 'probe', return_value=media), \
                 patch.object(rec, 'validate_media', return_value=media):
                ok_res = validate_plan.validate(plan, project)
                self.assertTrue(ok_res['ok'], ok_res['errors'])

                agent_plan = json.loads(json.dumps(plan))
                agent_plan['segments'][0]['references'][0]['review']['reviewer']['kind'] = 'agent'
                agent_res = validate_plan.validate(agent_plan, project)
                self.assertFalse(agent_res['ok'])
                self.assertIn(
                    {'code': 'keyframe_human_approval_required', 'location': 'segments[0].references[0]'},
                    agent_res['errors'],
                )

                self_ref = agent_plan['segments'][0]['references'][0]
                self_ev_plan = json.loads(json.dumps(plan))
                self_ev_plan['segments'][0]['references'][0]['review']['evidence'] = [{
                    'file': self_ref['file'],
                    'sha256': self_ref['sha256'],
                    'kind': 'frames',
                }]
                self_ev_res = validate_plan.validate(self_ev_plan, project)
                self.assertFalse(self_ev_res['ok'])
                self.assertIn(
                    {'code': 'keyframe_comparison_evidence_required', 'location': 'segments[0].references[0]'},
                    self_ev_res['errors'],
                )

        core = CallCore(type('T', (), {'request': staticmethod(lambda *a: {})})(), Path('.'))
        for code in ('keyframe_human_approval_required', 'keyframe_comparison_evidence_required', 'source_fact_tampered'):
            with patch.object(sb, 'prepare_binding', side_effect=ValueError(code)):
                with self.assertRaises(ApiError) as caught:
                    core._binding(Path('.'), {}, 'A', 'x', None, [])
                self.assertEqual(caught.exception.code, code)

    def test_keyframe_grid_approve_and_source_fact_anti_tampering_end_to_end(self):
        with tempfile.TemporaryDirectory() as tmp:
            project = Path(tmp) / 'kf_proj'
            for folder in ('inputs', 'references', 'prompts', 'evidence', 'edit', 'records'):
                (project / folder).mkdir(parents=True, exist_ok=True)
            src = project / 'inputs/reference.mp4'
            subprocess.run([
                'ffmpeg', '-v', 'error', '-y',
                '-f', 'lavfi', '-i', 'testsrc2=s=360x640:r=30:d=3.0',
                '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3.0',
                '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', str(src),
            ], check=True)
            start_img = project / 'references/start_A.png'
            subprocess.run([
                'ffmpeg', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=blue:s=360x640',
                '-frames:v', '1', str(start_img),
            ], check=True)
            media = rec.probe(src)
            src_sha = rec.sha256_file(src)
            img_sha = rec.sha256_file(start_img)
            dur = float(media['format_duration'])
            probe_path = project / 'evidence/source-probe.json'
            probe_path.write_text(json.dumps({
                'schema': 'vrd-source-probe@1', 'source_sha256': src_sha, 'media': media, 'full_decode': 'pass',
            }), encoding='utf-8')
            probe_item = rc.evidence_item(project, 'evidence/source-probe.json', 'technical_report')
            prompt_path = project / 'prompts/A.txt'
            prompt_path.write_text('<Picture 1> opening motion sequence', encoding='utf-8')
            (project / 'project.json').write_text(json.dumps({
                'id': 'kf_proj', 'project_id': 'proj-kf', 'revision_id': 'rev-kf',
                'execution_profile': 'lampstage_expert', 'schema_version': '0.1',
            }), encoding='utf-8')
            rec.append(project, 'assets', {
                'id': 'asset-reference', 'path_or_source': 'inputs/reference.mp4', 'sha256': src_sha,
                'kind': 'video', 'role': 'reference_source', 'origin': 'supplied', 'parents': [], 'observed_metadata': media,
            })
            plan = {
                'schema': 'vrd-production-plan@2',
                'source_duration_s': dur,
                'project_id': 'proj-kf',
                'revision_id': 'rev-kf',
                'plan_origin': {'kind': 'reference_analysis'},
                'source': {'asset_id': 'asset-reference', 'file': 'inputs/reference.mp4', 'sha256': src_sha, 'probe_evidence': probe_item},
                'source_review': {
                    'status': 'complete',
                    'reviewer': {'kind': 'agent', 'id': 'r1', 'method': 'normal_playback'},
                    'reviewed_at': '2026-11-30T10:00:00+08:00',
                    'visual_method': 'normal_playback',
                    'observed_ranges_s': [[0.0, dur]],
                    'audio_result': 'source_copy_technical_verified',
                    'evidence': [probe_item],
                },
                'required_actions': [{'id': 'act_a', 'description': 'open front fastener smoothly', 'source_window_s': [0.0, dur]}],
                'segments': [{
                    'id': 'A',
                    'source_window_s': [0.0, dur],
                    'request_duration_s': 3,
                    'before_state': 'open jacket on flat surface',
                    'action': 'smoothly close left side',
                    'after_state': 'closed jacket',
                    'camera': 'overhead fixed',
                    'source_fact': 'observed closed zipper in source frames 0 to 89',
                    'observed_frames': [0, 20, 50, 89],
                    'uncertainties': [],
                    'required_action_ids': ['act_a'],
                    'start_from_segment': None,
                    'references': [{
                        'asset_id': 'start-a', 'role': 'start_state', 'label': 'start frame',
                        'file': 'references/start_A.png', 'sha256': img_sha,
                        'review': {
                            'verdict': 'pass', 'sha256': img_sha, 'reviewed_at': '2026-11-30T10:00:00+08:00',
                            'reviewer': {'kind': 'agent', 'id': 'r1', 'method': 'visual'},
                            'evidence': [{'file': 'references/start_A.png', 'sha256': img_sha, 'kind': 'frames'}],
                        },
                    }],
                    'prompt': {'file': 'prompts/A.txt', 'sha256': rec.sha256_file(prompt_path)},
                    'guide_spec': {
                        'source_asset_id': 'asset-reference', 'source_sha256': src_sha,
                        'source_window_s': [0.0, dur], 'guide_retime': 1.0, 'fps': 30, 'audio_policy': 'source_or_silence',
                    },
                }],
                'unresolved_conflicts': [],
                'delivery_plan': {'ordered_segment_ids': ['A'], 'omitted_segments': []},
                'revision_manifest': None,
            }
            plan_path = project / 'edit/production-plan.json'
            plan_path.write_text(json.dumps(plan), encoding='utf-8')

            sample.fill(project, plan, approved=False)
            # Agent self-approved start_state with self-referential evidence fails before approve-keyframes.
            pre_outcome = validate_plan.validate(plan, project)
            self.assertFalse(pre_outcome['ok'])
            self.assertIn({'code': 'keyframe_human_approval_required', 'location': 'segments[0].references[0]'}, pre_outcome['errors'])

            with patch.object(sys, 'argv', ['record_review.py', 'keyframe-grid', '--project', str(project)]), \
                 patch('builtins.print') as mock_print:
                self.assertEqual(record_review.main(), 0)
                grid_out = json.loads(mock_print.call_args[0][0])
            self.assertTrue(grid_out['ok'])
            self.assertTrue((project / grid_out['grid_file']).is_file())
            self.assertTrue((project / grid_out['comparisons'][0]['file']).is_file())
            rec.validate_media(project / grid_out['grid_file'], 'image')

            with patch.object(sys, 'argv', [
                'record_review.py', 'approve-keyframes', '--project', str(project),
                '--reviewer-id', 'boss_human', '--approval-note', 'Visual grid matches source posture and structure',
                '--grid', grid_out['grid_file'],
            ]), patch('builtins.print') as mock_print:
                self.assertEqual(record_review.main(), 0)
                app_out = json.loads(mock_print.call_args[0][0])
            self.assertTrue(app_out['ok'])
            self.assertEqual(app_out['approved_segments'], ['A'])

            updated_plan = rec.read_json_object(plan_path)
            self.assertEqual(updated_plan['segments'][0]['references'][0]['review']['reviewer']['kind'], 'human')
            self.assertEqual(len(rec.read(project, 'keyframe_approvals')), 1)
            self.assertEqual(rec.read(project, 'source_facts')[0]['schema'], 'vrd-source-fact-baseline@1')
            ok_outcome = validate_plan.validate(updated_plan, project)
            self.assertTrue(ok_outcome['ok'], ok_outcome['errors'])

            # Simulating fix_G.py silently altering source_fact triggers source_fact_tampered!
            updated_plan['segments'][0]['source_fact'] = 'rewritten open jacket fact matching wrong image'
            plan_path.write_text(json.dumps(updated_plan), encoding='utf-8')
            tampered_outcome = validate_plan.validate(updated_plan, project)
            self.assertFalse(tampered_outcome['ok'])
            self.assertIn({'code': 'source_fact_tampered', 'location': 'segments[0].source_fact'}, tampered_outcome['errors'])

            # Explicit human update-source-fact with evidence unlocks and logs override.
            with patch.object(sys, 'argv', [
                'record_review.py', 'update-source-fact', '--project', str(project),
                '--segment-id', 'A', '--reviewer-id', 'boss_human',
                '--reason', 'Human re-checked frame 0..89 and confirmed jacket starts open',
                '--evidence', f'{grid_out["grid_file"]}:frames',
            ]), patch('builtins.print') as mock_print:
                self.assertEqual(record_review.main(), 0)
                ov_out = json.loads(mock_print.call_args[0][0])
            self.assertTrue(ov_out['ok'])
            self.assertEqual(ov_out['schema'], 'vrd-source-fact-override@1')
            self.assertEqual(len(rec.read(project, 'source_facts')), 2)
            final_outcome = validate_plan.validate(updated_plan, project)
            self.assertIn('keyframe_comparison_evidence_required', [e['code'] for e in final_outcome['errors']])
            # 纠错后重新对照并确认，旧图格不能复用。
            with patch.object(sys, 'argv', ['record_review.py', 'keyframe-grid', '--project', str(project)]), patch('builtins.print') as out:
                self.assertEqual(record_review.main(), 0)
                new_grid = json.loads(out.call_args[0][0])['grid_file']
            with patch.object(sys, 'argv', ['record_review.py', 'approve-keyframes', '--project', str(project),
                    '--reviewer-id', 'boss_human', '--approval-note', 'rechecked', '--grid', new_grid]), patch('builtins.print'):
                self.assertEqual(record_review.main(), 0)
            final_outcome = validate_plan.validate(rec.read_json_object(plan_path), project)
            self.assertTrue(final_outcome['ok'], final_outcome['errors'])

    def test_full_restyle_accepts_four_refs_only_when_fourth_is_end_state(self):
        import lampstage_customer_mcp as mcp
        with tempfile.TemporaryDirectory() as tmp:
            project, plan, media, _ = self._build_v2_project(
                Path(tmp),
                prompt_bytes=b'<Picture 1> start state <Picture 2> subject <Picture 3> product <Picture 4> end frame',
            )
            seg = plan['segments'][0]
            seg['replication_style'] = 'full_restyle'
            obs_item = seg['references'][0]['review']['evidence'][0]
            extra_defs = [
                ('ref-char-A', 'character', 'model front', 'references/char_A.png', b'char-bytes'),
                ('ref-prod-A', 'product', 'product studio anchor', 'references/prod_A.png', b'prod-bytes'),
                ('ref-end-A', 'end_state', 'verified end state', 'references/end_A.png', b'end-bytes'),
            ]
            for aid, role, label, rel, payload in extra_defs:
                fpath = project / rel
                fpath.write_bytes(payload)
                fsha = _sha_bytes(payload)
                seg['references'].append({
                    'asset_id': aid, 'role': role, 'label': label,
                    'file': rel, 'sha256': fsha,
                    'review': {
                        'verdict': 'pass', 'sha256': fsha,
                        'reviewed_at': '2026-11-30T10:00:00+08:00',
                        'reviewer': {'kind': 'human', 'id': 'user_1', 'method': 'visual'},
                        'evidence': [obs_item],
                    },
                })
            sample.fill(project, plan)
            prod_media = {**media, 'streams': [{'codec_type': 'video', 'codec_name': 'png', 'width': 1024, 'height': 1024}]}
            with patch.object(rec, 'probe', return_value=media), \
                 patch.object(rec, 'validate_media', side_effect=lambda p, kind: media if kind == 'video' else prod_media):
                ok_out = validate_plan.validate(plan, project)
                self.assertTrue(ok_out['ok'], ok_out['errors'])

                seg['references'][3]['role'] = 'product'
                bad_out = validate_plan.validate(plan, project)
                self.assertIn({'code': 'full_restyle_end_state_fourth_slot', 'location': 'segments[0].references'}, bad_out['errors'])

        base_args = {
            'project': str(Path(tempfile.gettempdir()) / 'p'),
            'budget_root': str(Path(tempfile.gettempdir()) / 'b'),
            'request_id': 'req_4ref',
            'segment_id': 'A',
            'prompt': '<Picture 1> s <Picture 2> c <Picture 3> p <Picture 4> e',
            'plan_origin': 'reference_analysis',
            'motion_file': 'edit/guides/A.mp4',
            'motion_asset_id': 'mot_1',
            'max_platform_credits': 10,
            'replication_style': 'full_restyle',
            'reference_assets': [
                {'asset_id': 'a1', 'file': 'references/1.png', 'role': 'start_state', 'label': 'start'},
                {'asset_id': 'a2', 'file': 'references/2.png', 'role': 'character', 'label': 'char'},
                {'asset_id': 'a3', 'file': 'references/3.png', 'role': 'product', 'label': 'prod'},
                {'asset_id': 'a4', 'file': 'references/4.png', 'role': 'end_state', 'label': 'end'},
            ],
        }
        checked = mcp.checked_args('vrd_prepare_platform_video', base_args)
        self.assertEqual(len(checked['reference_assets']), 4)
        bad_args = {**base_args, 'reference_assets': [*base_args['reference_assets'][:3], {'asset_id': 'a4', 'file': 'references/4.png', 'role': 'product', 'label': 'not end'}]}
        with self.assertRaises(mcp.ApiError) as caught:
            mcp.checked_args('vrd_prepare_platform_video', bad_args)
        self.assertEqual(caught.exception.code, 'invalid_arguments')


if __name__ == '__main__':
    unittest.main(verbosity=2)
