"""Customer call policy and native authenticated connection lifecycle."""
from __future__ import annotations
import copy
import os
import re
from pathlib import Path
from urllib.parse import urlencode
import customer_cost_report as budget
import customer_receipt as receipt
import test_budget
import vrd_records as rec
from lampstage_call_core import ApiError, CallCore, checked_project, digest, identifier, read_json, safe_reasons, state_path, write_json

_READINESS_VERSION = 'lampstage-video-readiness@1'

def _unknown_readiness():
    return {'available':False,'reasons':['readiness_unavailable']}

def _video_readiness(raw):
    fallback={'contract_version':_READINESS_VERSION,'checked_at':None,
              'reference_video':_unknown_readiness(),'original_images':_unknown_readiness()}
    if not isinstance(raw,dict) or raw.get('contract_version')!=_READINESS_VERSION:
        return fallback
    stamp=raw.get('checked_at')
    if not isinstance(stamp,str) or re.fullmatch(r'\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z',stamp) is None:
        return fallback
    from datetime import datetime
    try: datetime.fromisoformat(stamp.replace('Z','+00:00'))
    except ValueError: return fallback
    result={'contract_version':_READINESS_VERSION,'checked_at':stamp}
    for mode in ('reference_video','original_images'):
        value=raw.get(mode)
        if not isinstance(value,dict) or type(value.get('available')) is not bool or not isinstance(value.get('reasons'),list):
            result[mode]=_unknown_readiness(); continue
        reasons=safe_reasons(value['reasons'])
        if (len(reasons)!=len(value['reasons']) or value['available']==bool(reasons)):
            result[mode]=_unknown_readiness(); continue
        result[mode]={'available':value['available'],'reasons':reasons}
    return result

class ConnectionSession:
    def __init__(self, transport=None):
        from lampstage_transport import NativeTransport
        if transport is None: transport=NativeTransport()
        if type(transport) is not NativeTransport: raise ApiError('owner_context_unavailable')
        self.transport=transport; self.generation=object(); self._owner=None
        self._key=transport._key; self._environment_key=os.environ.get('LAMPSTAGE_API_KEY')
        self._revoked=False
    def close(self):
        import analysis_store as store
        if self._owner is not None: store._OWNERS.pop(self._owner,None)
        self.generation=object(); self._owner=None; self._key=None; self._environment_key=None
        self.transport._key=None; self._revoked=True
    def _validate_connection(self):
        if (self._revoked or self.transport._key!=self._key
                or os.environ.get('LAMPSTAGE_API_KEY')!=self._environment_key):
            self.close(); raise ApiError('connection_reauthentication_required')
    def _call(self,method,*args,**kwargs):
        self._validate_connection()
        try: return getattr(self.transport,method)(*args,**kwargs)
        except ApiError as error:
            if error.status==401 or error.code in ('network_error','api_key_unconfigured','invalid_api_key','unauthorized'):
                self.close()
            raise
    def request(self,*args,**kwargs): return self._call('request',*args,**kwargs)
    def upload(self,*args,**kwargs): return self._call('upload',*args,**kwargs)
    def download(self,*args,**kwargs): return self._call('download',*args,**kwargs)
    def check(self):
        import analysis_store as store
        raw=self.request('GET','/account/usage')
        if not isinstance(raw,dict) or not isinstance(raw.get('usage'),dict):
            self.close(); raise ApiError('invalid_response')
        if self._owner is not None: store._OWNERS.pop(self._owner,None)
        self._owner=None; self.generation=object()
        context=raw.get('connection_context')
        available=(isinstance(context,dict) and set(context)=={'contract_version','account_subject'}
            and context.get('contract_version')=='lampstage-connection@1'
            and isinstance(context.get('account_subject'),str)
            and re.fullmatch(r'[A-Za-z0-9_-]{1,256}',context['account_subject']))
        if available:
            owner=store._OwnerContext()
            store._OWNERS[owner]=('https://lampstage.com',dict(context),self,self.generation)
            self._owner=owner
        return {'authenticated':True,'billing_unit':'Token',
            'private_library':'available' if available else 'owner_context_unavailable',
            'video_readiness':_video_readiness(raw.get('video_readiness'))}
    def owner(self):
        self._validate_connection()
        if self._owner is None: self.check()
        if self._owner is None: raise ApiError('owner_context_unavailable')
        return self._owner

_CODES={'queued','processing','awaiting_result','recoverable','manual_review','completed','failed','unknown'}
_REASONS={None,'interrupted','submission_unconfirmed','execution_unavailable','identity_conflict','output_unavailable','legacy_execution_disabled','generation_failed','state_unrecognized'}
_ACTIONS={'poll','reconcile','download','manual_review','none'}
_STATUSES={'draft','accepted','queued','preparing','running','processing','generating','assembling','attention','completed','failed','cancelled','unknown'}

def _uint(value): return type(value) is int and 0<=value<=9007199254740991

def _output(value,call_id):
    if value is None: return None
    route='/api/v1/video-calls/'+call_id+'/output'
    if (not isinstance(value,dict) or value.get('kind')!='generated_clip'
            or value.get('review_state')!='pending_local_review' or value.get('mime')!='video/mp4'
            or not digest(value.get('sha256')) or not _uint(value.get('size_bytes')) or value['size_bytes']==0
            or value.get('url')!=route or value.get('download_url')!=route):
        raise ApiError('invalid_output_projection')
    media=value.get('media')
    if not isinstance(media,dict) or any(k not in media for k in ('duration','width','height','fps','frame_count','has_audio')): raise ApiError('invalid_output_projection')
    for key in ('duration','width','height','fps','frame_count'):
        item=media.get(key)
        if item is not None and (type(item) not in (int,float) or not 0<item<1e12):
            raise ApiError('invalid_output_projection')
    if media.get('has_audio') is not None and type(media['has_audio']) is not bool:
        raise ApiError('invalid_output_projection')
    return {k:value[k] for k in ('kind','review_state','mime','sha256','size_bytes')} | {
        'media':{k:media.get(k) for k in ('duration','width','height','fps','frame_count','has_audio')}}

def project_response(raw,record,known_id=None):
    if (not isinstance(raw,dict) or raw.get('request_id')!=record['request_id']
            or not isinstance(raw.get('id'),str) or not re.fullmatch(r'vc_[a-f0-9]{64}',raw['id'])
            or known_id is not None and raw['id']!=known_id): raise ApiError('response_identity_mismatch')
    vid=raw['id']; original=record['body'].get('mode')=='original_images'
    if raw.get('contract_version')!='video-call@2':
        if record.get('state') in (None,'prepared','submitting') or raw.get('contract_version') not in (None,'video-call@1'):
            raise ApiError('unsupported_call_contract')
        # Legacy observations are read/download only. No fabricated status or receipt revision.
        status=raw.get('status') if raw.get('status') in _STATUSES else 'unknown'
        out={'video_call_id':vid,'state':'remote_observed','remote_status':status,
            'legacy_read_only':True,'billing_receipt_status':'unavailable','receipt_outcome':'unavailable',
            'execution':{'code':'unknown','reason_code':'legacy_execution_disabled','next_action':'manual_review','poll_after_seconds':None}}
        if status=='completed' and digest(raw.get('output_sha256')): out['output_sha256']=raw['output_sha256']
        return out
    if (raw.get('input_contract')!=('video-call-input@2' if original else 'video-call-input@1')
            or raw.get('mode')!=('original_images' if original else 'reference_video')):
        raise ApiError('response_identity_mismatch')
    if original:
        if (raw.get('motion_asset') is not None or raw.get('review_binding')!=record['body']['review_binding']
                or raw.get('frozen_input_digest')!=record['preview']['frozen_input_digest']):
            raise ApiError('response_identity_mismatch')
    else:
        if raw.get('motion_asset')!={'asset_id':record['body']['motion_asset_id'],'sha256':record['inputs'][0]['sha256']}:
            raise ApiError('response_identity_mismatch')
    refs=raw.get('reference_assets'); expected=record['body']['reference_assets']
    if not isinstance(refs,list) or len(refs)!=len(expected): raise ApiError('response_identity_mismatch')
    for i,(value,wanted,item) in enumerate(zip(refs,expected,record['inputs'][0 if original else 1:])):
        if (not isinstance(value,dict) or value.get('picture')!=i+1
                or any(value.get(k)!=wanted[k] for k in ('asset_id','role','label'))
                or value.get('sha256')!=item['sha256']): raise ApiError('response_identity_mismatch')
    version=raw.get('revision'); execution=raw.get('execution')
    if (not _uint(version) or raw.get('status') not in _STATUSES or not isinstance(execution,dict)
            or execution.get('code') not in _CODES or execution.get('reason_code') not in _REASONS
            or execution.get('next_action') not in _ACTIONS
            or execution.get('poll_after_seconds') is not None and not _uint(execution['poll_after_seconds'])):
        raise ApiError('invalid_call_projection')
    output=_output(raw.get('output'),vid)
    if raw.get('output_sha256')!=(None if output is None else output['sha256']): raise ApiError('response_identity_mismatch')
    current={'contract_version':'video-call@2','revision':version,'remote_status':raw['status'],
        'execution':{k:execution.get(k) for k in ('code','reason_code','next_action','poll_after_seconds')},'output':output}
    previous=record.get('status_snapshot')
    if previous is not None:
        if version==previous['revision'] and current!=previous: raise ApiError('status_revision_conflict')
        if version<previous['revision']: current=copy.deepcopy(previous)
    try:
        parsed=receipt.parse_receipt(vid,vid,raw.get('billing_receipt_status'),raw.get('billing_receipt'))
        merged=receipt.merge_receipt(record.get('receipt_snapshot'),parsed)
    except receipt.ReceiptError as error: raise ApiError(error.code) from None
    out={'video_call_id':vid,'state':'remote_observed','status_snapshot':current,
        'remote_status':current['remote_status'],'execution':current['execution'],'output':current['output'],
        'receipt_snapshot':merged['snapshot'],'receipt_outcome':merged['outcome'],
        'billing_receipt_status':'unavailable' if merged['outcome']=='stale' else parsed['receipt_status']}
    out['output_sha256']=None if current['output'] is None else current['output']['sha256']
    return out

def _current_receipt(record):
    # A retained snapshot is history unless this observation confirmed its highest revision.
    # This also protects reads/settlement of older records that persisted stale as available.
    snapshot=record.get('receipt_snapshot')
    if (record.get('billing_receipt_status')=='available'
            and record.get('receipt_outcome') in ('changed','duplicate') and snapshot is not None):
        return snapshot['receipt']
    return None


class CustomerCalls(CallCore):
    def __init__(self,transport,budget_root):
        try: budget_root=rec.safe_absolute_path(budget_root)
        except (OSError,ValueError): raise ApiError('invalid_budget_path') from None
        super().__init__(transport,budget_root,original_generation_enabled=True)
    def _platform_quote_valid(self,credits,mode):
        return type(credits) is int and ((mode=="standard" and credits>0) or (mode=="internal_test" and credits==0))
    @staticmethod
    def _summarize(record):
        result={key:record.get(key) for key in ('request_id','segment_id','state','video_call_id','remote_status','request_sha256','output_sha256','execution','billing_receipt_status') if key in record}
        bill=_current_receipt(record)
        status='available' if bill is not None else 'unavailable'
        if 'billing_receipt_status' in result: result['billing_receipt_status']=status
        result['billing']={'status':status,'unit':'Token',
            'current':None if bill is None else {k:bill[k] for k in ('revision','state','charged','refunded','net')}}
        return result | {'generation_authorized':False,'candidate_acceptance':'unreviewed'}
    def _platform_authorization(self,record=None):
        current=budget.status(self.budget_root)
        if record is not None:
            if record.get('budget_root')!=str(self.budget_root) or record.get('budget_authorization_id')!=current['authorization_id']:
                raise ApiError('budget_authorization_mismatch')
            claim=current['attempts'].get(record['attempt_id'])
            if claim is not None and claim['request_hash']!=record['request_sha256']: raise ApiError('budget_request_conflict')
        return current
    def _observation_failed(self,record,error):
        if isinstance(error,ApiError) and error.code!="network_error": raise error
        record["state"]="submission_unknown"
    def _load(self,project,request_id):
        budget.project_gate(project,self.budget_root)
        raw=read_json(state_path(project,request_id))
        if raw.get('audience')!='customer' or raw.get('budget_unit')!='platform_credits': raise ApiError('customer_budget_unit_mismatch')
        return super()._load(project,request_id)
    def _record(self,project,record):
        budget.project_gate(project,self.budget_root)
        record['audience']='customer'
        rec.append(project,'jobs',{'job_id':record['request_id'],'attempt_id':record['attempt_id'],
            'engine_step':'lampstage_single_call','state':record['state'],'request_sha256':record['request_sha256'],
            'remote_call_id':record.get('video_call_id'),'remote_status':record.get('remote_status'),'segment_id':record['segment_id']})
        write_json(state_path(project,record['request_id']),record)
        self._settle_platform(record,project)
    def _settle_platform(self,record,project):
        if record.get('state')!='remote_observed' or record.get('remote_status') not in ('completed','failed','cancelled'):
            return
        bill=_current_receipt(record)
        if bill is None or bill['state']=='unknown': return
        current=self._platform_authorization(record); claim=current['attempts'].get(record['attempt_id'])
        if claim is None: raise ApiError('budget_attempt_missing')
        # Idempotent crash repair: one cost row per receipt revision, then exact net settlement.
        rows=rec.read(project,'cost')
        same=[r for r in rows if r.get('attempt_id')==record['attempt_id'] and r.get('receipt_revision')==bill['revision']]
        row={'schema':'vrd-customer-cost@1','unit':'platform_credits','attempt_id':record['attempt_id'],
            'task_id':record['request_id'],'call_id':record['video_call_id'],'receipt_id':bill['id'],
            'receipt_revision':bill['revision'],'state':bill['state'],'charged':bill['charged'],'refunded':bill['refunded'],'net':bill['net']}
        if same and any(any(old.get(k)!=v for k,v in row.items()) for old in same): raise ApiError('receipt_revision_conflict')
        if not same: rec.append(project,'cost',row)
        if claim['actual_credits']!=bill['net']: test_budget.settle(self.budget_root,record['attempt_id'],bill['net'],0)
    def _observed(self,raw,record,known_id=None): return project_response(raw,record,known_id)
    def prepare(self,**args):
        budget.project_gate(checked_project(args['project']),self.budget_root)
        if args.get('max_platform_credits') is None: raise ApiError('customer_authorization_required')
        return super().prepare(**args)
    def prepare_original(self,**args):
        budget.project_gate(checked_project(args['project']),self.budget_root)
        if args.get('max_platform_credits') is None: raise ApiError('customer_authorization_required')
        return super().prepare_original(**args)
    def recover(self,project,request_id,*,reconcile=False):
        if type(reconcile) is not bool: raise ApiError('invalid_arguments')
        project=checked_project(project)
        with rec.project_lock(project):
            record=self._load(project,request_id)
            if record['state']=='prepared': raise ApiError('request_not_submitted')
            known=record.get('video_call_id')
            path='/video-calls/'+known if known else '/video-calls?'+urlencode({'request_id':request_id})
            # Always refresh the original call before deciding whether a write is permitted.
            raw=self.transport.request('GET',path)
            record.update(self._observed(raw,record,known))
            if reconcile:
                if record.get('execution',{}).get('next_action')!='reconcile': raise ApiError('reconcile_not_allowed')
                raw=self.transport.request('POST','/video-calls/'+record['video_call_id']+'/reconcile',{})
                record.update(self._observed(raw,record,record['video_call_id']))
            self._record(project,record)
            return self._summarize(record)
