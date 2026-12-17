"""Explicit customer budget authorization and safe accounting projection."""
from __future__ import annotations
import argparse
import json
import os
from pathlib import Path
import test_budget
import vrd_records as rec
from lampstage_call_core import ApiError, digest, identifier

SCHEMA='vrd-customer-budget-authorization@1'

def _header(root):
    try:
        path=rec.safe_absolute_path(root)/'authorization.json'
        value=rec.read_json_object(path)
    except (OSError,ValueError):
        raise ApiError('customer_authorization_required') from None
    if (value.get('schema')!=SCHEMA or value.get('audience')!='customer'
            or value.get('unit')!='platform_credits'):
        raise ApiError('customer_budget_unit_mismatch')
    return value

def status(root):
    _header(root)
    try: return test_budget.status(root)
    except test_budget.BudgetError: raise ApiError('customer_budget_invalid') from None

def initialize(root,authorization_id,max_credits,max_images,evidence_file,evidence_sha256,*,max_video_attempts=None):
    if (not identifier(authorization_id) or type(max_credits) is not int or max_credits<0
            or type(max_images) is not int or max_images<0 or not digest(evidence_sha256)
            or (max_video_attempts is not None and
                (type(max_video_attempts) is not int or max_video_attempts<0))):
        raise ApiError('invalid_authorization')
    try:
        root=rec.safe_absolute_path(root); evidence=rec.safe_absolute_path(evidence_file)
        if not evidence.is_file() or rec.sha256_file(evidence)!=evidence_sha256:
            raise ApiError('authorization_evidence_mismatch')
        amount=test_budget._format_credit(test_budget._credit(max_credits))
        with rec.project_lock(root):
            auth=root/'authorization.json'
            if auth.exists() or (root/'records/budget.jsonl').exists():
                raise ApiError('authorization_already_exists')
            with auth.open('x',encoding='utf-8') as out:
                header={'schema':SCHEMA,'audience':'customer','unit':'platform_credits',
                    'authorization_id':authorization_id,'max_credits':amount,'max_images':max_images,
                    'evidence':'explicit_local_authorization','evidence_file':str(evidence),
                    'evidence_sha256':evidence_sha256}
                if max_video_attempts is not None:
                    header['max_video_attempts']=max_video_attempts
                json.dump(header,out,allow_nan=False)
                out.flush(); os.fsync(out.fileno())
        return status(root)
    except (OSError,ValueError,test_budget.BudgetError):
        raise ApiError('invalid_authorization') from None

def project_gate(project,root):
    status(root) # Header is checked before any project billing history is read.
    try: rows=rec.read(Path(project),'cost')
    except (OSError,ValueError,SystemExit): raise ApiError('customer_cost_invalid') from None
    if any(row.get('schema')!='vrd-customer-cost@1' or row.get('unit')!='platform_credits' for row in rows):
        raise ApiError('customer_budget_unit_mismatch')

def report(root):
    out=status(root)
    return {k:v for k,v in out.items() if k not in ('unit','attempts')} | {'unit':'Token'}

def report_account(root, connection):
    """Project status backed by the authenticated account balance.

    The account balance is authoritative for new requests. A local authorization
    file is only read when present so historical projects remain inspectable.
    """
    raw=connection.request('GET','/account/usage')
    billing=raw.get('billing') if isinstance(raw,dict) else None
    if (not isinstance(billing,dict) or billing.get('unit')!='platform_credits'
            or type(billing.get('credit_balance')) is not int or billing['credit_balance'] < 0):
        raise ApiError('account_balance_unavailable')
    balance=billing['credit_balance']
    result={'source':'account_balance',
            'account_balance':balance,'unit':'Token',
            'max':{'credits':balance,'images':0},'committed':{'credits':0,'images':0},
            'reserved':{'credits':0,'images':0},'remaining':{'credits':balance,'images':0},
            'exceeded':{'credits':0,'images':0}}
    auth_path=rec.safe_absolute_path(root)/'authorization.json'
    if auth_path.exists():
        # A stale/corrupt local ledger must not block the authenticated account
        # balance. Keep it visible as historical diagnostics and project local
        # image authorization limits so image callers see accurate image quota.
        try:
            local=report(root)
            result['legacy_local_budget']=local
            for key in ('max','committed','reserved','remaining','exceeded'):
                if isinstance(local.get(key),dict) and 'images' in local[key]:
                    result[key]['images']=local[key]['images']
        except ApiError as error:
            result['legacy_local_budget']={'status':'unavailable','error':error.code}
    return result

def reserve_images(root,attempt_id,request_sha256,image_count):
    status(root)
    if not identifier(attempt_id):
        raise ApiError('invalid_arguments',details={'reason':'invalid_attempt_id'})
    if not digest(request_sha256):
        raise ApiError('invalid_arguments',details={'reason':'invalid_request_sha256'})
    if type(image_count) is not int or not 1<=image_count<=4:
        raise ApiError('invalid_arguments',details={'reason':'image_count_must_be_1_to_4','image_count':image_count})
    value=test_budget.reserve_once(root,attempt_id,request_sha256,0,image_count)
    return {'reserved':True,'attempt_id':attempt_id,'image_count':image_count,
        'remaining_images':value['remaining']['images'],'generation_authorized':False}

def main():
    p=argparse.ArgumentParser(description='Initialize an explicit local customer budget; never authenticates an account.')
    p.add_argument('--root',required=True); p.add_argument('--authorization-id',required=True)
    p.add_argument('--max-credits',required=True,type=int); p.add_argument('--max-images',required=True,type=int)
    p.add_argument('--max-video-attempts',type=int)
    p.add_argument('--evidence-file',required=True); p.add_argument('--evidence-sha256',required=True)
    a=p.parse_args()
    try:
        initialize(a.root,a.authorization_id,a.max_credits,a.max_images,a.evidence_file,a.evidence_sha256,
                   max_video_attempts=a.max_video_attempts)
        print(json.dumps(report(a.root),allow_nan=False)); return 0
    except (ApiError,rec.ProjectBusy) as error:
        print(json.dumps({'error':error.code if isinstance(error,ApiError) else 'budget_busy'})); return 1
if __name__=='__main__': raise SystemExit(main())
