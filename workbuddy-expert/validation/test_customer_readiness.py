"""客户侧只用合成响应验证预检契约；不读取真实配置。"""
import hashlib
import json
import os
import shutil
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

SOURCE = Path(__file__).resolve().parent.parent / 'lampstage-creative-expert/scripts/vrd-customer'
sys.path.insert(0, str(SOURCE))
from init_expert_project import initialize
from lampstage_call_core import ApiError, CallCore, write_json
from lampstage_customer_calls import ConnectionSession
from lampstage_transport import NativeTransport
import lampstage_customer_mcp as mcp

READY = {'contract_version':'lampstage-video-readiness@1','checked_at':'2026-10-26T13:00:00.000Z',
         'reference_video':{'available':False,'reasons':['single_call_backend_unavailable']},
         'original_images':{'available':True,'reasons':[]}}
CONTEXT = {'contract_version':'lampstage-connection@1','account_subject':'account_test'}

def connection(raw):
    transport = object.__new__(NativeTransport)
    transport._key = 'synthetic-test-key'
    transport.request = lambda method, path, body=None: raw
    return ConnectionSession(transport)

class CustomerReadinessTests(unittest.TestCase):
    def test_connection_modes_and_old_service(self):
        with patch.dict(os.environ, {'LAMPSTAGE_API_KEY':'synthetic-test-key'}):
            for video, expected in [(READY, READY), (None, None)]:
                raw = {'usage':{},'connection_context':CONTEXT}
                if video is not None: raw['video_readiness'] = video
                checked = connection(raw).check()
                self.assertTrue(checked['authenticated'])
                self.assertEqual(checked['private_library'],'available')
                if expected:
                    self.assertEqual(checked['video_readiness']['reference_video'], expected['reference_video'])
                    self.assertEqual(checked['video_readiness']['original_images'], expected['original_images'])
                else:
                    self.assertFalse(checked['video_readiness']['reference_video']['available'])
                    self.assertEqual(checked['video_readiness']['reference_video']['reasons'],['readiness_unavailable'])
                    self.assertFalse(checked['video_readiness']['original_images']['available'])

    def test_malformed_and_unknown_readiness_fail_closed(self):
        evil = {'contract_version':'future@2','checked_at':'https://evil/key=secret',
                'reference_video':{'available':True,'reasons':['https://evil/key=secret']},
                'original_images':{'available':False,'reasons':[]}}
        with patch.dict(os.environ, {'LAMPSTAGE_API_KEY':'synthetic-test-key'}):
            for value in [evil, {'contract_version':'lampstage-video-readiness@1','checked_at':'bad',
                                  'reference_video':{'available':True,'reasons':['secret']},
                                  'original_images':{'available':False,'reasons':[]}}]:
                checked = connection({'usage':{},'connection_context':CONTEXT,'video_readiness':value}).check()
                self.assertTrue(checked['authenticated'])
                self.assertFalse(checked['video_readiness']['reference_video']['available'])
                self.assertFalse(checked['video_readiness']['original_images']['available'])
                self.assertNotIn('secret', str(checked))

            per_mode = dict(READY)
            per_mode['reference_video'] = {'available':False,'reasons':[]}
            checked = connection({'usage':{},'connection_context':CONTEXT,'video_readiness':per_mode}).check()
            self.assertEqual(checked['video_readiness']['reference_video'],
                             {'available':False,'reasons':['readiness_unavailable']})
            self.assertEqual(checked['video_readiness']['original_images'], READY['original_images'])

    def test_authentication_failure_is_not_readiness(self):
        with patch.dict(os.environ, {'LAMPSTAGE_API_KEY':'synthetic-test-key'}):
            transport = object.__new__(NativeTransport)
            transport._key='synthetic-test-key'
            def reject(*args): raise ApiError('unauthorized',401)
            transport.request=reject
            with self.assertRaises(ApiError) as caught: ConnectionSession(transport).check()
            self.assertEqual(caught.exception.code,'unauthorized')

    def test_preview_reasons_and_no_create(self):
        calls=[]
        def request(method,path,body):
            calls.append((method,path))
            return {'available':False,'reasons':['single_call_backend_unavailable','single_call_price_unconfigured','https://evil/key=secret']}
        core=CallCore(type('Transport',(),{'request':staticmethod(request)})(),Path('.'),
                      original_generation_enabled=True)
        for mode,code in [('reference_video','single_call_unavailable'),('original_images','original_generation_unavailable')]:
            with self.assertRaises(ApiError) as caught:
                core._preview({'mode':mode,'input_contract':'video-call-input@2','motion_asset_id':'motion',
                               'reference_assets':[],'prompt':'x','duration':5},[])
            self.assertEqual(caught.exception.code,code)
            self.assertEqual(str(caught.exception),code)
            self.assertEqual(caught.exception.reasons,['single_call_backend_unavailable','single_call_price_unconfigured'])
        self.assertEqual(calls,[('POST','/video-calls/preview')]*2)

    def test_mcp_error_filter_and_schema(self):
        def reject(*args): raise ApiError('single_call_unavailable',reasons=['video_generation_paused','https://evil/key=secret'])
        with patch.object(mcp,'execute',reject):
            result=mcp.response({'jsonrpc':'2.0','id':1,'method':'tools/call','params':{'name':'vrd_check_connection','arguments':{}}})
        data=result['result']['structuredContent']
        self.assertEqual(data,{'error':'single_call_unavailable','reasons':['video_generation_paused']})
        self.assertNotIn('secret',str(result))
        schema=[(t['name'],t['inputSchema']) for t in mcp.TOOLS]
        self.assertEqual(len(schema),15)
        # 新请求按复刻风格分别声明图槽数和主体，原创合同保持独立。
        forms = dict(schema)['vrd_prepare_platform_video']['oneOf']
        self.assertEqual([f['properties']['reference_assets']['minItems'] for f in forms], [3,1,3])
        self.assertEqual([f['properties']['reference_assets']['maxItems'] for f in forms], [4,2,3])
        self.assertIn('target_subject', forms[1]['required'])
        self.assertEqual(forms[0]['not']['required'], ['target_subject'])
        self.assertEqual(hashlib.sha256(json.dumps(schema,sort_keys=True,separators=(',',':')).encode()).hexdigest(),
                         '78081c17dea68c48c3b02095b34097a194b4a2a27ac22af24c8f383bda192d70')
        self.assertEqual([name for name, _ in schema], [
            'vrd_check_connection', 'vrd_upload_media', 'vrd_prepare_platform_video',
            'vrd_submit_platform_video', 'vrd_follow_platform_video', 'vrd_recover_video',
            'vrd_download_video', 'vrd_call_record', 'vrd_budget_status', 'vrd_project_status',
            'vrd_reserve_image_attempt', 'vrd_find_analysis', 'vrd_store_analysis',
            'vrd_assess_analysis_reuse', 'vrd_create_reuse_revision'])

@unittest.skipUnless(os.name == 'nt', 'Windows ACLs')
class WindowsAclInheritanceTests(unittest.TestCase):
    def assert_acl_inherited(self, path):
        from ctypes import WinDLL, byref, c_uint16, c_uint32, c_void_p, c_wchar_p

        security = WinDLL('advapi32')
        descriptor = c_void_p()
        dacl = c_void_p()
        result = security.GetNamedSecurityInfoW(
            c_wchar_p(str(path)), 1, 4, None, None, byref(dacl), None, byref(descriptor),
        )
        self.assertEqual(result, 0, str(path))
        try:
            control = c_uint16()
            revision = c_uint32()
            self.assertTrue(security.GetSecurityDescriptorControl(descriptor, byref(control), byref(revision)), str(path))
            protected_dacl = 0x1000
            self.assertFalse(control.value & protected_dacl, str(path))
        finally:
            WinDLL('kernel32').LocalFree(descriptor)

    def test_initialized_project_inherits_parent_acl(self):
        with tempfile.TemporaryDirectory() as scratch:
            root = Path(scratch).resolve()
            runs = root / 'runs'
            runs.mkdir()
            reference = root / 'reference.mp4'
            reference.write_bytes(b'local regression fixture')
            project = runs / 'project'

            def copy_reference(source, target, kind):
                shutil.copyfile(source, target)
                return {'format_duration': '5.0'}

            with patch('init_expert_project._copy_verified', side_effect=copy_reference):
                initialize(project, reference, [], [])

            self.assert_acl_inherited(runs)
            self.assert_acl_inherited(project)

    def test_atomic_json_create_and_replace_inherit_parent_acl(self):
        with tempfile.TemporaryDirectory() as scratch:
            records = Path(scratch).resolve() / 'records'
            records.mkdir()
            record = records / 'record.json'
            self.assert_acl_inherited(records)

            write_json(record, {'attempt': 1})
            self.assert_acl_inherited(record)
            write_json(record, {'attempt': 2})
            self.assert_acl_inherited(record)
            self.assertEqual(json.loads(record.read_text(encoding='utf-8')), {'attempt': 2})

            with self.assertRaises(TypeError):
                write_json(record, {'attempt': object()})
            self.assertEqual(json.loads(record.read_text(encoding='utf-8')), {'attempt': 2})
            self.assertEqual(list(records.iterdir()), [record])


if __name__ == '__main__': unittest.main()
