"""Customer call policy and native authenticated connection lifecycle."""
from __future__ import annotations
import copy
import os
import re
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlencode
import customer_cost_report as budget
import customer_receipt as receipt
import customer_workflow as workflow
import test_budget
import vrd_records as rec
from lampstage_call_core import (ApiError, CallCore, checked_project, digest, identifier,
                                  read_json, safe_reasons, state_path, verified_media, write_json)

_READINESS_VERSION = 'lampstage-video-readiness@1'
QUEUE_STALL_SECONDS = 10 * 60
_QUEUE_REASONS = frozenset({'pool_unavailable', 'pool_busy'})


def queue_stall_state(previous_marker, started_at, current_marker, now, threshold=QUEUE_STALL_SECONDS):
    if previous_marker != current_marker or started_at is None:
        return current_marker, now, False
    return current_marker, started_at, now - started_at >= threshold


def remember_uploaded_asset(registry, result, kind):
    if not isinstance(registry, dict) or kind not in ('image', 'video') or not isinstance(result, dict):
        return
    asset_sha = result.get('sha256')
    if not digest(asset_sha):
        return
    for key in ('asset_id', 'id'):
        asset_id = result.get(key)
        if identifier(asset_id):
            registry[asset_id] = {'kind': kind, 'sha256': asset_sha}


def uploaded_asset_matches(registry, asset_id, kind, asset_sha):
    return uploaded_asset_status(registry, asset_id, kind, asset_sha) == 'match'


def uploaded_asset_status(registry, asset_id, kind, asset_sha):
    item = registry.get(asset_id) if isinstance(registry, dict) else None
    if not isinstance(item, dict):
        return 'unknown'
    if item.get('kind') == kind and item.get('sha256') == asset_sha:
        return 'match'
    return 'mismatch'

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
        self._uploaded_assets={}
        self._revoked=False
    def close(self):
        import analysis_store as store
        if self._owner is not None: store._OWNERS.pop(self._owner,None)
        self.generation=object(); self._owner=None; self._key=None; self._environment_key=None
        self._uploaded_assets.clear()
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
    def upload(self,*args,**kwargs):
        result = self._call('upload',*args,**kwargs)
        remember_uploaded_asset(self._uploaded_assets, result, kwargs.get('kind'))
        return result

    def uploaded_asset_matches(self, asset_id, kind, asset_sha):
        return uploaded_asset_matches(self._uploaded_assets, asset_id, kind, asset_sha)

    def uploaded_asset_status(self, asset_id, kind, asset_sha):
        return uploaded_asset_status(self._uploaded_assets, asset_id, kind, asset_sha)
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
        billing=raw.get('billing')
        safe_billing=None
        if (isinstance(billing,dict) and billing.get('unit')=='platform_credits'
                and type(billing.get('credit_balance')) is int and billing['credit_balance'] >= 0):
            safe_billing={'unit':'platform_credits',
                          'credit_balance':billing['credit_balance']}
        return {'authenticated':True,'billing_unit':'Token','billing':safe_billing,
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
_PROVIDER_ID = re.compile(r'[A-Za-z0-9_.:-]{1,256}\Z')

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
    provider_task_id = raw.get('provider_task_id', record.get('provider_task_id'))
    if provider_task_id is not None and (not isinstance(provider_task_id, str) or not _PROVIDER_ID.fullmatch(provider_task_id)):
        raise ApiError('invalid_provider_task_id')
    if raw.get('contract_version')!='video-call@2':
        if record.get('state') in (None,'prepared','submitting') or raw.get('contract_version') not in (None,'video-call@1'):
            raise ApiError('unsupported_call_contract')
        # Legacy observations are read/download only. No fabricated status or receipt revision.
        status=raw.get('status') if raw.get('status') in _STATUSES else 'unknown'
        out={'video_call_id':vid,'state':'remote_observed','remote_status':status,
            'legacy_read_only':True,'billing_receipt_status':'unavailable','receipt_outcome':'unavailable',
            'execution':{'code':'unknown','reason_code':'legacy_execution_disabled','next_action':'manual_review','poll_after_seconds':None}}
        if provider_task_id is not None: out['provider_task_id']=provider_task_id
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
    if raw.get('error') in _QUEUE_REASONS:
        current['queue_reason'] = raw['error']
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
    if 'queue_reason' in current:
        out['queue_reason'] = current['queue_reason']
    if provider_task_id is not None: out['provider_task_id']=provider_task_id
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
        # 历史零扣费记录仍可读取；新报价另由 _check_platform_quote 要求正数。
        return type(credits) is int and ((mode in (None,"standard") and credits>0) or (mode=="internal_test" and credits==0))
    @staticmethod
    def _preview_quote(record):
        preview = record.get('preview')
        if (not isinstance(preview, dict) or type(preview.get('credits')) is not int
                or preview['credits'] < 0 or preview.get('unit') != 'platform_credits'):
            return None
        return {key: preview[key] for key in ('credits', 'unit')}
    @staticmethod
    def _summarize(record):
        result={key:record.get(key) for key in ('request_id','segment_id','state','video_call_id','provider_task_id','remote_status','queue_reason','request_sha256','output_sha256','execution','billing_receipt_status') if key in record}
        bill=_current_receipt(record)
        receipt_status='available' if bill is not None else 'unavailable'
        if 'billing_receipt_status' in result: result['billing_receipt_status']=receipt_status
        quote=CustomerCalls._preview_quote(record)
        result['billing']={'status':'available' if quote is not None else 'unknown',
            'unit':None if quote is None else quote['unit'],
            'quote':None if quote is None else quote['credits'],
            'current':None if bill is None else {k:bill[k] for k in ('revision','state','charged','refunded','net')}}
        if 'receipt_outcome' in record or 'receipt_snapshot' in record:
            result['billing_receipt'] = None if bill is None else dict(bill)
            result['receipt_outcome'] = record.get('receipt_outcome', 'unavailable')
        execution = result.get('execution') or {}
        if workflow.awaiting_original(result.get('remote_status'), execution):
            result['recovery'] = {'action': 'poll_original_request_only', 'resubmit': False,
                                  'reason': 'interrupted', 'poll_after_seconds': execution['poll_after_seconds']}
        elif (result.get('remote_status') == 'attention'
                or isinstance(execution, dict) and execution.get('next_action') == 'manual_review'):
            result['recovery'] = {'action': 'check_original_request_only', 'resubmit': False,
                                  'task_id_present': bool(record.get('provider_task_id')),
                                  'reason': 'submission_unconfirmed' if isinstance(execution, dict)
                                  and execution.get('reason_code') == 'submission_unconfirmed' else 'manual_review'}
        return result | {'generation_authorized':False,'candidate_acceptance':'unreviewed'}

    @staticmethod
    def _output_verification(output):
        media = output.get('media') if isinstance(output, dict) else None
        media = media if isinstance(media, dict) else {}
        return {key: output.get(key) for key in ('file_path', 'sha256', 'size_bytes')} | {
            'duration': media.get('duration'),
            'width': media.get('width'),
            'height': media.get('height'),
            'fps': media.get('fps'),
            'frame_count': media.get('frame_count'),
            'has_audio': media.get('has_audio'),
            'asset_id': output.get('asset_id'),
        }

    @staticmethod
    def _follow_summary(record, *, download_status, output=None, failure_code=None):
        result = CustomerCalls._summarize(record)
        raw_execution = result.get('execution')
        if isinstance(raw_execution, dict):
            result['raw_execution'] = dict(raw_execution)
        result['provider_status'] = record.get('remote_status')
        result['download_status'] = download_status
        result['output_verified'] = download_status == 'verified'
        result['candidate_acceptance'] = 'pending_local_review' if result['output_verified'] else None
        result['output_verification'] = None
        if output is not None:
            result['output'] = dict(output)
            result['output']['candidate_acceptance'] = 'pending_local_review'
            result['output_verification'] = CustomerCalls._output_verification(output)
        if failure_code is not None:
            result['failure_code'] = failure_code
        return result

    @staticmethod
    def _enrich_existing_output(project, record, request_id, output, output_path):
        metadata = rec.validate_media(output_path, 'video')
        enriched = dict(output) | {
            'size_bytes': output_path.stat().st_size,
            'media': verified_media(metadata),
            'candidate_acceptance': 'pending_local_review',
            'generation_authorized': False,
        }
        stored = dict(enriched)
        stored['file_path'] = rec.relpath(project, output_path)
        workflow_record = dict(record.get('workflow'))
        workflow_record.update({'status': 'output_verified', 'output': stored})
        record['workflow'] = workflow_record
        write_json(state_path(project, request_id), record)
        return enriched
    def _platform_authorization(self,record=None):
        if self.transport is None:
            if (record is not None
                    and record.get('budget_authorization_id') == 'account_balance'):
                return {'authorization_id':'account_balance','unit':'platform_credits',
                        'account_balance':None,'remaining':None,'attempts':{}}
            current=budget.status(self.budget_root)
            if record is not None:
                if record.get('budget_root')!=str(self.budget_root) or record.get('budget_authorization_id')!=current['authorization_id']:
                    raise ApiError('budget_authorization_mismatch')
                claim=current['attempts'].get(record['attempt_id'])
                if claim is not None and claim['request_hash']!=record['request_sha256']:
                    raise ApiError('budget_request_conflict')
            return current
        raw=self.transport.request('GET','/account/usage')
        billing=raw.get('billing') if isinstance(raw,dict) else None
        if (not isinstance(billing,dict) or billing.get('unit')!='platform_credits'
                or type(billing.get('credit_balance')) is not int
                or billing['credit_balance'] < 0):
            raise ApiError('account_balance_unavailable')
        return {'authorization_id':'account_balance','unit':'platform_credits',
                'account_balance':billing['credit_balance'],
                'remaining':billing['credit_balance'],'attempts':{}}

    def _uses_local_budget(self):
        return False

    def _check_platform_quote(self, quote):
        if type(quote.get('credits')) is not int or quote['credits'] <= 0:
            raise ApiError('invalid_platform_quote')
        current=self._platform_authorization()
        if quote['credits'] > current['account_balance']:
            raise ApiError('insufficient_account_balance')

    def _reserve_platform_attempt(self, record, amount, video_units):
        if type(amount) is not int or amount <= 0:
            raise ApiError('invalid_platform_quote')
        current=self._platform_authorization(record)
        if amount > current['account_balance']:
            raise ApiError('insufficient_account_balance')
        local_attempt = None
        if video_units > 1:
            # Bounded retry is an explicit opt-in. Keep its separate local
            # attempt cap without making the local credit ledger the source of
            # truth for normal account-backed video calls.
            local_attempt = test_budget.reserve_once(
                self.budget_root, record['attempt_id'], record['request_sha256'],
                0, 0, video_units=video_units)
        return {'source':'account_balance',
                'account_balance':current['account_balance'],
                'reserved_credits':0,'video_units':video_units,
                'local_attempt':local_attempt is not None}
    def _observation_failed(self,record,error):
        if isinstance(error,ApiError) and error.code!="network_error": raise error
        record["state"]="submission_unknown"
        record["workflow"] = workflow.merge(record)
    def _load(self,project,request_id):
        raw=read_json(state_path(project,request_id))
        if raw.get('audience')!='customer' or raw.get('budget_unit')!='platform_credits': raise ApiError('customer_budget_unit_mismatch')
        return super()._load(project,request_id)

    def restore_confirmed_unaccepted(self, project, request_id, *, evidence, authorization):
        """运维显式恢复已证实回滚的提交；不暴露为MCP工具、不联网、不重新prepare。"""
        project = checked_project(project)
        with rec.project_lock(project):
            record = read_json(state_path(project, request_id))
            events = [e for e in rec.read(project, 'jobs')
                      if e.get('attempt_id') == record.get('attempt_id')
                      and e.get('engine_step') == 'lampstage_single_call']
            if (record.get('state') == 'prepared' and record.get('submission_recovery_id')
                    and not rec.submission_intent_unresolved(record, events)):
                return self._summarize(record)
            if (record.get('schema') != 'vrd-lampstage-call@2' or record.get('audience') != 'customer'
                    or record.get('budget_unit') != 'platform_credits'
                    or record.get('state') not in ('submitting', 'submission_unknown')
                    or record.get('request_id') != request_id or not identifier(record.get('attempt_id'))
                    or not digest(record.get('request_sha256'))
                    or not isinstance(record.get('body'), dict)
                    or rec.canonical_hash(record['body']) != record['request_sha256']
                    or record['body'].get('request_id') != request_id
                    or record['body'].get('delivery_policy') is not None
                    or record.get('submission_recovery_id')
                    or any(e.get('event') == 'submission_recovered_unaccepted' for e in events)):
                raise ApiError('submission_recovery_not_allowed')
            try:
                if rec.safe_absolute_path(Path(record['budget_root'])) != self.budget_root:
                    raise ValueError('budget root mismatch')
            except (KeyError, TypeError, ValueError, OSError):
                raise ApiError('submission_recovery_not_allowed') from None
            previous_workflow = record.get('workflow', {})
            if (not isinstance(previous_workflow, dict)
                    or previous_workflow.get('status') not in (None, 'prepared', 'unknown', 'submission_unknown')
                    or any(record.get(k) is not None for k in ('video_call_id', 'provider_task_id', 'remote_status',
                        'status_snapshot', 'receipt_snapshot', 'billing_receipt_status', 'output', 'output_sha256'))
                    or any(previous_workflow.get(k) is not None for k in ('video_call_id', 'provider_task_id', 'output'))
                    or not events or events[-1].get('state') not in ('submitting', 'submission_unknown')
                    or any(e.get('request_sha256') != record['request_sha256']
                           or e.get('state') == 'remote_observed' or e.get('remote_call_id') is not None
                           or e.get('remote_status') is not None for e in events)):
                raise ApiError('submission_recovery_not_allowed')
            quote = record.get('preview', {})
            if (not isinstance(quote, dict) or type(quote.get('credits')) is not int or quote['credits'] <= 0
                    or quote.get('unit') != 'platform_credits' or quote['credits'] != record['body'].get('max_credits')):
                raise ApiError('invalid_local_record')
            if not isinstance(authorization, str) or not authorization.strip() or not isinstance(evidence, dict):
                raise ApiError('submission_recovery_evidence_required')
            identity = ('request_id', 'request_sha256', 'project_id', 'revision_id')
            counts = ('video_jobs', 'settlements', 'ledger_rows', 'permits')
            if (any(evidence.get(k) != record.get(k) for k in identity)
                    or evidence.get('source') != 'production_database_readonly'
                    or evidence.get('transaction_rolled_back') is not True
                    or evidence.get('database_error_code') != '23514'
                    or evidence.get('constraint') != 'VideoCallSettlement_facts_check'
                    or evidence.get('pending_constraint_validated') is not True
                    or not re.fullmatch(r'vc_[a-f0-9]{64}', str(evidence.get('call_id', '')))
                    or any(type(evidence.get(k)) is not int or evidence[k] != 0 for k in counts)):
                raise ApiError('submission_recovery_evidence_invalid')
            try:
                checked = datetime.fromisoformat(evidence['checked_at'])
                last = datetime.fromisoformat(events[-1]['occurred_at'])
                age = (datetime.now(timezone.utc) - checked).total_seconds()
                if not checked.tzinfo or not last.tzinfo or not 0 <= age <= 900 or checked <= last:
                    raise ValueError('stale evidence')
                relative = evidence['error_evidence_file']
                if not isinstance(relative, str) or Path(relative).is_absolute():
                    raise ValueError('invalid evidence path')
                error_file = rec.safe_absolute_path(project / relative)
                if not error_file.is_relative_to(project) or rec.sha256_file(error_file) != evidence['error_evidence_sha256']:
                    raise ValueError('changed evidence')
                failure = rec.read_json_object(error_file)
                if (failure.get('request_id') != request_id or failure.get('error_code') != 'video_call_unavailable'
                        or failure.get('durable_state_after_error', {}).get('request_sha256') != record['request_sha256']):
                    raise ValueError('unbound failure')
            except (KeyError, TypeError, ValueError, OSError):
                raise ApiError('submission_recovery_evidence_invalid') from None
            try:
                local_budget = test_budget.status(self.budget_root)
            except test_budget.BudgetError as error:
                if error.code != 'not_initialized' or (self.budget_root / 'records/budget.jsonl').exists():
                    raise ApiError('invalid_budget_record') from None
                local_budget = {'attempts': {}}
            if record['attempt_id'] in local_budget['attempts']:
                raise ApiError('submission_recovery_local_claim')
            self._inputs_unchanged(project, record)
            proof = {k: record[k] for k in (*identity, 'attempt_id', 'segment_id')}
            proof.update(schema='vrd-unaccepted-recovery@1', verification=copy.deepcopy(evidence),
                         authorization=authorization, prior_events_sha256=rec.canonical_hash(events),
                         prior_record_sha256=rec.canonical_hash(record))
            recovery_id = rec.canonical_hash(proof)
            rec.append(project, 'jobs', {'job_id': request_id, 'attempt_id': record['attempt_id'],
                'engine_step': 'lampstage_single_call', 'segment_id': record['segment_id'], 'state': 'prepared',
                'request_sha256': record['request_sha256'], 'event': 'submission_recovered_unaccepted',
                'recovery_id': recovery_id, 'recovery_proof': proof, 'prior_record': copy.deepcopy(record)})
            record.update(state='prepared', submission_recovery_id=recovery_id)
            record['workflow'] = workflow.initial(record)
            write_json(state_path(project, request_id), record)
            return self._summarize(record)
    def _record(self,project,record):
        record['audience']='customer'
        record['workflow'] = workflow.merge(record)
        rec.append(project,'jobs',{'job_id':record['request_id'],'attempt_id':record['attempt_id'],
            'engine_step':'lampstage_single_call','state':record['state'],'request_sha256':record['request_sha256'],
            'remote_call_id':record.get('video_call_id'),'remote_status':record.get('remote_status'),'segment_id':record['segment_id']})
        write_json(state_path(project,record['request_id']),record)
        self._settle_platform(record,project)
    def _settle_platform(self,record,project):
        remote_status=record.get('remote_status')
        if record.get('state')!='remote_observed' or remote_status not in ('completed','failed','cancelled','attention'):
            return
        bill=_current_receipt(record)
        if bill is None or bill['state'] not in ('charged','refunded','no_charge'): return
        if remote_status=='attention' and bill['state'] not in ('charged','refunded'): return
        # Idempotent crash repair: one cost row per receipt revision, then exact net settlement.
        rows=rec.read(project,'cost')
        same=[r for r in rows if r.get('attempt_id')==record['attempt_id'] and r.get('receipt_revision')==bill['revision']]
        row={'schema':'vrd-customer-cost@1','unit':'platform_credits','attempt_id':record['attempt_id'],
            'task_id':record['request_id'],'call_id':record['video_call_id'],'receipt_id':bill['id'],
            'receipt_revision':bill['revision'],'state':bill['state'],'charged':bill['charged'],'refunded':bill['refunded'],'net':bill['net']}
        if remote_status=='attention':
            row['resolution']='unresolved_paid' if bill['state']=='charged' else 'unresolved_refunded'
        if same and any(any(old.get(k)!=v for k,v in row.items() if k!='resolution') for old in same): raise ApiError('receipt_revision_conflict')
        if not same: rec.append(project,'cost',row)
        # The account ledger is the source of truth. Local budget settlement is
        # intentionally skipped for new account-backed requests.
    def _observed(self,raw,record,known_id=None):
        observed = project_response(raw,record,known_id)
        observed['workflow'] = workflow.merge(record, observed)
        return observed
    def prepare(self,**args):
        if args.get('max_platform_credits') is None: raise ApiError('customer_authorization_required')
        return super().prepare(**args)
    def prepare_original(self,**args):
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

    def follow(self, project, request_id, *, max_polls=20, sleep_fn=None, clock_fn=None):
        """Poll the original call and download a verified output once complete.

        This method never submits or retries. The persisted workflow record makes
        a new process resume from the same request and preserves terminal failures.
        """
        import time
        if type(max_polls) is not int or not 1 <= max_polls <= 100:
            raise ApiError('invalid_poll_limit')
        if sleep_fn is None:
            sleep_fn = time.sleep
        if clock_fn is None:
            clock_fn = time.monotonic
        if not callable(sleep_fn):
            raise ApiError('invalid_poll_waiter')
        project_path = checked_project(project)
        with rec.project_lock(project_path):
            existing = self._load(project_path, request_id)
            saved_workflow = existing.get('workflow')
            saved_output = saved_workflow.get('output') if isinstance(saved_workflow, dict) else None
            if (isinstance(saved_workflow, dict) and saved_workflow.get('status') == 'output_verified'
                    and isinstance(saved_output, dict) and isinstance(saved_output.get('file_path'), str)):
                output_path = (project_path / saved_output['file_path']).resolve()
                if (output_path.is_relative_to(project_path) and output_path.is_file()
                        and rec.sha256_file(output_path) == saved_output.get('sha256')):
                    media = saved_output.get('media')
                    if (isinstance(media, dict)
                            and all(key in media for key in ('duration', 'width', 'height', 'fps',
                                                             'frame_count', 'has_audio'))
                            and type(saved_output.get('size_bytes')) is int):
                        output = dict(saved_output)
                    else:
                        try:
                            output = self._enrich_existing_output(project_path, existing, request_id,
                                                                  saved_output, output_path)
                        except (OSError, ValueError):
                            return self._follow_summary(existing, download_status='failed',
                                                        failure_code='invalid_output_media')
                    return self._follow_summary(existing, download_status='verified', output=output)
        last = None
        queue_marker = None
        queue_started_at = None
        for _ in range(max_polls):
            last = self.recover(project, request_id)
            with rec.project_lock(project_path):
                record = self._load(project_path, request_id)
                status = record.get('remote_status')
                execution = record.get('execution') if isinstance(record.get('execution'), dict) else {}
                marker = (status, record.get('queue_reason'), record.get('status_snapshot', {}).get('revision'))
                if (status == 'queued' and record.get('queue_reason') in _QUEUE_REASONS
                        and not record.get('provider_task_id')):
                    queue_marker, queue_started_at, stalled = queue_stall_state(
                        queue_marker, queue_started_at, marker, clock_fn(),
                    )
                    if stalled:
                        return last | {'workflow_status': 'queue_stalled',
                                       'failure_code': 'queue_stalled',
                                       'next_action': 'manual_review'}
                else:
                    queue_marker = None
                    queue_started_at = None
                if (status in ('failed', 'cancelled', 'unknown')
                        or status == 'attention' and not workflow.awaiting_original(status, execution)
                        or execution.get('next_action') in ('manual_review', 'none')
                        or record.get('state') == 'submission_unknown'):
                    return last
                delay = execution.get('poll_after_seconds')
                if type(delay) is not int or delay < 0:
                    delay = 0
            if status == 'completed':
                try:
                    output = self.download(project_path, request_id)
                except ApiError as error:
                    with rec.project_lock(project_path):
                        record = self._load(project_path, request_id)
                        record['workflow'] = workflow.merge(record)
                        record['workflow'].update({'status': 'download_failed', 'failure_code': error.code})
                        self._record(project_path, record)
                        return self._follow_summary(record, download_status='failed', failure_code=error.code) | {
                            'output_error': error.code}
                with rec.project_lock(project_path):
                    record = self._load(project_path, request_id)
                    record['workflow'] = workflow.merge(record)
                    stored_output = dict(output)
                    output_path = Path(output.get('file_path', ''))
                    if output_path.is_absolute():
                        stored_output['file_path'] = rec.relpath(project_path, output_path)
                    record['workflow'].update({'status': 'output_verified', 'output': stored_output})
                    self._record(project_path, record)
                    return self._follow_summary(record, download_status='verified', output=output)
            if delay:
                sleep_fn(delay)
        return last | {'workflow_status': 'poll_limit_reached'}
