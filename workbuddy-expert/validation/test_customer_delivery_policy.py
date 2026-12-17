"""客户可选重试策略的纯合同回归，不发起真实视频调用。"""
import sys
import unittest
from pathlib import Path

SOURCE = Path(__file__).resolve().parent.parent / 'lampstage-creative-expert/scripts/vrd-customer'
sys.path.insert(0, str(SOURCE))
import lampstage_customer_mcp as mcp
import original_call_contract as original
from lampstage_call_core import ApiError, CallCore


class DeliveryPolicyTests(unittest.TestCase):
    def test_mcp_policy_is_optional_and_exact(self):
        schema = mcp.BY_NAME['vrd_prepare_platform_video']['inputSchema']
        self.assertNotIn('delivery_policy', schema['required'])
        self.assertEqual(schema['properties']['delivery_policy']['enum'], ['bounded_retry@1'])
        self.assertNotIn('replication_style', schema['required'])
        self.assertNotIn('target_subject', schema['required'])
        self.assertEqual(schema['properties']['replication_style']['enum'], ['full_restyle', 'preserve_scene'])

    def test_replication_style_validation_and_preview_forwarding(self):
        base_args = {
            'project': str(Path('.').resolve()), 'budget_root': str(Path('.').resolve()),
            'request_id': 'req_1', 'segment_id': 'seg_1', 'prompt': 'zip closed',
            'plan_origin': 'reference_analysis', 'max_platform_credits': 10,
            'motion_file': 'clips/s1.mp4', 'motion_asset_id': 'motion_1',
            'reference_assets': [{'asset_id': 'a1', 'file': 'img/1.png', 'role': 'start_state', 'label': 'start'}],
        }
        with self.assertRaises(ApiError):
            mcp.checked_args('vrd_prepare_platform_video', base_args)
        with self.assertRaises(ApiError):
            mcp.checked_args('vrd_prepare_platform_video', {**base_args, 'replication_style': 'preserve_scene'})
        full = {**base_args, 'reference_assets': [*base_args['reference_assets'],
                {'asset_id': 'a2', 'file': 'img/2.png', 'role': 'character', 'label': 'id'},
                {'asset_id': 'a3', 'file': 'img/3.png', 'role': 'product', 'label': 'prod'}]}
        self.assertEqual(mcp.checked_args('vrd_prepare_platform_video', full)['plan_origin'], 'reference_analysis')
        with self.assertRaises(ApiError):
            mcp.checked_args('vrd_prepare_platform_video', {**full, 'reference_assets': full['reference_assets'][::-1]})
        preserve = mcp.checked_args('vrd_prepare_platform_video', {
            **base_args, 'replication_style': 'preserve_scene', 'target_subject': 'the baby',
        })
        self.assertEqual(preserve['replication_style'], 'preserve_scene')
        with self.assertRaises(ApiError):
            mcp.checked_args('vrd_prepare_platform_video', {**base_args, 'target_subject': 'the baby'})
        with self.assertRaises(ApiError):
            mcp.checked_args('vrd_prepare_platform_video', {
                **base_args, 'replication_style': 'preserve_scene',
                'reference_assets': [
                    {'asset_id': 'a1', 'file': 'img/1.png', 'role': 'start_state', 'label': 'start'},
                    {'asset_id': 'a2', 'file': 'img/2.png', 'role': 'character', 'label': 'id'},
                    {'asset_id': 'a3', 'file': 'img/3.png', 'role': 'product', 'label': 'prod'},
                ],
            })
        sent = []
        def request(method, path, body):
            sent.append((method, path, body))
            return {'available': False, 'reasons': []}
        core = CallCore(type('Transport', (), {'request': staticmethod(request)})(), Path('.'),
                        original_generation_enabled=True)
        with self.assertRaises(ApiError):
            core._preview({'motion_asset_id': 'm', 'reference_assets': [], 'prompt': 'x', 'duration': 3,
                           'replication_style': 'preserve_scene', 'target_subject': 'the baby'}, [])
        self.assertEqual(sent[-1][2]['replication_style'], 'preserve_scene')
        self.assertEqual(sent[-1][2]['target_subject'], 'the baby')

    def test_preview_forwards_policy_only_when_selected(self):
        sent = []
        def request(method, path, body):
            sent.append((method, path, body))
            return {'available': False, 'reasons': []}
        core = CallCore(type('Transport', (), {'request': staticmethod(request)})(), Path('.'),
                        original_generation_enabled=True)
        for mode in ('reference_video', 'original_images'):
            body = {'input_contract': 'video-call-input@2', 'mode': mode,
                    'motion_asset_id': 'motion', 'reference_assets': [], 'prompt': 'x',
                    'duration': 5, 'delivery_policy': 'bounded_retry@1'}
            with self.assertRaises(ApiError):
                core._preview(body, [])
            self.assertEqual(sent[-1][2]['delivery_policy'], 'bounded_retry@1')
            del body['delivery_policy']
            with self.assertRaises(ApiError):
                core._preview(body, [])
            self.assertNotIn('delivery_policy', sent[-1][2])

    def test_original_policy_changes_input_digest_not_content_digest(self):
        refs = [{'asset_id': str(i), 'sha256': str(i) * 64, 'mime': 'image/png',
                 'size_bytes': 1} for i in range(1, 4)]
        base = {'input_contract': 'video-call-input@2', 'mode': 'original_images',
                'reference_assets': [{'asset_id': str(i)} for i in range(1, 4)],
                'prompt': 'x', 'duration': 5}
        selected = {**base, 'delivery_policy': 'bounded_retry@1'}
        frozen = original.original_frozen_input_digest(base, refs)
        self.assertEqual(original.original_frozen_input_digest(selected, refs), frozen)
        create = {**base, 'request_id': 'r1', 'max_credits': 1,
                  'review_binding': {'version': 1, 'project_id': 'p', 'revision_id': 'r',
                    'script_digest': 'a' * 64, 'plan_digest': 'b' * 64,
                    'frozen_input_digest': frozen}}
        self.assertNotEqual(original.original_input_digest(create, refs),
                            original.original_input_digest({**create, 'delivery_policy': 'bounded_retry@1'}, refs))
        self.assertEqual(list(original.parse_original_input({**create, 'delivery_policy': 'bounded_retry@1'}))[-1],
                         'delivery_policy')


if __name__ == '__main__':
    unittest.main()
