"""客户侧只用合成响应验证预检契约；不读取真实配置。"""
import hashlib
import json
import os
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

SOURCE = Path(__file__).resolve().parent.parent / 'lampstage-creative-expert/scripts/vrd-customer'
sys.path.insert(0, str(SOURCE))
from lampstage_call_core import ApiError, CallCore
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
        self.assertEqual(hashlib.sha256(json.dumps(schema,sort_keys=True,separators=(',',':')).encode()).hexdigest(),
                         '5dbb2dbabe92d4beebac1b939c3a06b53adb5b3c09d350585c822e5541b2ee3d')
        self.assertEqual([name for name, _ in schema], [
            'vrd_check_connection', 'vrd_upload_media', 'vrd_prepare_platform_video',
            'vrd_submit_platform_video', 'vrd_follow_platform_video', 'vrd_recover_video',
            'vrd_download_video', 'vrd_call_record', 'vrd_budget_status', 'vrd_project_status',
            'vrd_reserve_image_attempt', 'vrd_find_analysis', 'vrd_store_analysis',
            'vrd_assess_analysis_reuse', 'vrd_create_reuse_revision'])

if __name__ == '__main__': unittest.main()
