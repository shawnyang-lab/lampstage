"""Fifteen strict customer MCP tools. Native environment is the sole credential source."""
from __future__ import annotations
import json
import math
import os
from pathlib import Path
import re
import sys
import customer_analysis as analysis
import customer_cost_report as budget
from lampstage_customer_calls import ApiError, ConnectionSession, CustomerCalls
import test_budget
import vrd_records as rec

TEXT={'type':'string','minLength':1}
PATH={**TEXT,'format':'absolute-path'}
IDENT={**TEXT,'pattern':'^[A-Za-z0-9_-]{1,128}$'}
SHA={**TEXT,'pattern':'^[a-f0-9]{64}$'}
def obj(props,required=None): return {'type':'object','properties':props,'required':list(props) if required is None else required,'additionalProperties':False}
def tool(name,description,props,required=None,readonly=False):
    return {'name':name,'description':description,'inputSchema':obj(props,required),
        'annotations':{'readOnlyHint':readonly,'destructiveHint':False,'idempotentHint':readonly,'openWorldHint':not readonly}}
REQUEST={'project':PATH,'budget_root':PATH,'request_id':IDENT}
REF=obj({'asset_id':IDENT,'file':TEXT,'role':TEXT,'label':{**TEXT,'maxLength':80}})
PREPARE=REQUEST|{'segment_id':IDENT,'prompt':TEXT,'plan_origin':{'type':'string','enum':['reference_analysis','original_script']},
    'reference_assets':{'type':'array','items':REF,'minItems':1,'maxItems':4},
    'max_platform_credits':{'type':'integer','minimum':1},'motion_file':TEXT,'motion_asset_id':IDENT,
    'replication_style':{'type':'string','enum':['full_restyle','preserve_scene']},
    'target_subject':{**TEXT,'maxLength':160},
    'delivery_policy':{'type':'string','enum':['bounded_retry@1']}}
FOLLOW=REQUEST|{'max_polls':{'type':'integer','minimum':1,'maximum':100}}
LOOKUP={'library_root':PATH,'source':PATH}
SELECT=LOOKUP|{'analysis_id':IDENT,'current_parameters_file':PATH}
TOOLS=[
 tool('vrd_check_connection','Authenticate the current native connection; enable private library only with a verified owner contract.',{},readonly=True),
 tool('vrd_upload_media','Upload and verify explicitly selected media bytes.',{'file_path':PATH,'kind':{'type':'string','enum':['image','video']}}),
 tool('vrd_prepare_platform_video','Review exact inputs and preview one call against the authenticated account balance; max_platform_credits is only this request cap.',PREPARE,[k for k in PREPARE if k not in ('motion_file','motion_asset_id','replication_style','target_subject','delivery_policy')]),
 tool('vrd_submit_platform_video','Submit one prepared call once; durable unknown submissions retain their original identity.',REQUEST|{'reserve_evidence':TEXT}),
    tool('vrd_follow_platform_video','Poll the original submitted call and download one verified output when complete. Never submits or retries.',FOLLOW),
 tool('vrd_recover_video','Read the original call; explicit reconcile requires the latest allowed action.',REQUEST|{'reconcile':{'type':'boolean'}},list(REQUEST)),
 tool('vrd_download_video','Download original output, verify SHA and decode; candidate remains unreviewed.',REQUEST),
 tool('vrd_call_record','Read a customer call without generation.',REQUEST,readonly=True),
 tool('vrd_budget_status','Read the authenticated account balance; budget_root is retained only to locate historical project records.',{'budget_root':PATH},readonly=True),
 tool('vrd_project_status','Read local project readiness without generation or acceptance.',{'project':PATH},readonly=True),
 tool('vrd_reserve_image_attempt','Reserve image count once; does not generate or grant a new budget.',{'budget_root':PATH,'attempt_id':IDENT,'request_sha256':SHA,'image_count':{'type':'integer','minimum':1,'maximum':4}}),
 tool('vrd_find_analysis','Find existing reviewed source observations under the authenticated owner.',LOOKUP,readonly=True),
 tool('vrd_store_analysis','Validate and store explicit host-observed materials; does not perform semantic observation.',{'project':PATH,'library_root':PATH,'observation_file':PATH,'observation_sha256':SHA,'evidence_map_file':PATH,'parameters_file':PATH}),
 tool('vrd_assess_analysis_reuse','Assess explicit current changes against archived parameters; does not authorize generation.',SELECT|{'proposed_plan_file':PATH},readonly=True),
 tool('vrd_create_reuse_revision','Create an independent child from reviewed changes and explicit recheck evidence.',SELECT|{'dest':PATH,'parent_project':PATH,'change_file':PATH,'run_directory':PATH,'recheck_materials_file':PATH,'material_root':PATH},list(SELECT)+['dest','parent_project','change_file','run_directory']),
]
# Reflect the actual mutual exclusion in the public schema as well as runtime validation.
TOOLS[2]['inputSchema']['oneOf']=[
    {'properties':{'plan_origin':{'const':'reference_analysis'},'replication_style':{'const':'full_restyle'},
                   'reference_assets':{'minItems':3,'maxItems':4}},
     'required':['motion_file','motion_asset_id'],'not':{'required':['target_subject']}},
    {'properties':{'plan_origin':{'const':'reference_analysis'},'replication_style':{'const':'preserve_scene'},
                   'reference_assets':{'minItems':1,'maxItems':2}},
     'required':['motion_file','motion_asset_id','replication_style','target_subject']},
    {'properties':{'plan_origin':{'const':'original_script'},'reference_assets':{'minItems':3,'maxItems':3}},'not':{'anyOf':[{'required':['motion_file']},{'required':['motion_asset_id']},{'required':['replication_style']},{'required':['target_subject']}]}}]
BY_NAME={t['name']:t for t in TOOLS}
_session=None

def _validate(value,schema):
    kind=schema.get('type')
    if kind=='object':
        if not isinstance(value,dict) or set(value)-set(schema['properties']) or any(k not in value for k in schema['required']): raise ApiError('invalid_arguments')
        for k,v in value.items(): _validate(v,schema['properties'][k])
    elif kind=='array':
        if not isinstance(value,list) or not schema.get('minItems',0)<=len(value)<=schema.get('maxItems',10000): raise ApiError('invalid_arguments')
        for v in value: _validate(v,schema['items'])
    elif kind=='string':
        if not isinstance(value,str) or not schema.get('minLength',0)<=len(value)<=schema.get('maxLength',1024*1024): raise ApiError('invalid_arguments')
        if 'pattern' in schema and re.fullmatch(schema['pattern'],value) is None: raise ApiError('invalid_arguments')
        if schema.get('format')=='absolute-path' and not Path(value).is_absolute(): raise ApiError('absolute_path_required')
    elif kind=='boolean':
        if type(value) is not bool: raise ApiError('invalid_arguments')
    elif kind=='integer':
        if type(value) is not int or not schema.get('minimum',-9007199254740991)<=value<=schema.get('maximum',9007199254740991): raise ApiError('invalid_arguments')
    if 'enum' in schema and value not in schema['enum']: raise ApiError('invalid_arguments')

def checked_args(name,args):
    if name not in BY_NAME: raise ApiError('unknown_tool')
    _validate(args,BY_NAME[name]['inputSchema'])
    if name=='vrd_prepare_platform_video':
        original=args['plan_origin']=='original_script'
        if original and (len(args['reference_assets'])!=3 or any(k in args for k in ('motion_file','motion_asset_id','replication_style','target_subject'))):
            raise ApiError('invalid_arguments')
        if not original:
            if any(k not in args for k in ('motion_file','motion_asset_id')): raise ApiError('invalid_arguments')
            style=args.get('replication_style','full_restyle')
            from reference_review import valid_slots
            if not valid_slots(args['reference_assets'], style, args.get('target_subject')):
                raise ApiError('invalid_arguments')
    return args

def _expert_version() -> str:
    try:
        manifest = json.loads((Path(__file__).resolve().parents[2] / '.codebuddy-plugin' / 'plugin.json').read_text(encoding='utf-8'))
        version = manifest.get('version')
        if isinstance(version, str) and version.strip():
            return version.strip()
    except (OSError, ValueError, TypeError):
        pass
    return '0.1.2-dev'


def session():
    global _session
    if _session is None: _session=ConnectionSession()
    return _session

def execute(name,args):
    values=dict(checked_args(name,args))
    if name=='vrd_budget_status': return budget.report_account(values['budget_root'],session())
    if name=='vrd_reserve_image_attempt': return budget.reserve_images(values['budget_root'],values['attempt_id'],values['request_sha256'],values['image_count'])
    if name=='vrd_project_status':
        import expert_status
        return expert_status.summarize(Path(values['project']))
    if name=='vrd_call_record': return CustomerCalls(None,values.pop('budget_root')).inspect(**values)
    connection=session()
    if name=='vrd_check_connection': return {**connection.check(), 'expert_version': _expert_version()}
    if name=='vrd_upload_media': return connection.upload(**values)
    if name=='vrd_find_analysis': return analysis.find(connection,**values)
    if name=='vrd_store_analysis': return analysis.save(connection,**values)
    if name=='vrd_assess_analysis_reuse': return analysis.assess(connection,**values)
    if name=='vrd_create_reuse_revision': return analysis.create_revision(connection,**values)
    calls=CustomerCalls(connection,values.pop('budget_root'))
    if name=='vrd_prepare_platform_video':
        origin=values.pop('plan_origin')
        return (calls.prepare_original if origin=='original_script' else calls.prepare)(**values)
    if name=='vrd_submit_platform_video': return calls.submit_platform(**values)
    if name=='vrd_follow_platform_video': return calls.follow(**values)
    if name=='vrd_recover_video': return calls.recover(**values)
    if name=='vrd_download_video': return calls.download(**values)
    raise ApiError('unknown_tool')


def response(request):
    if not isinstance(request,dict) or request.get('jsonrpc')!='2.0':
        return {'jsonrpc':'2.0','id':None,'error':{'code':-32600,'message':'Invalid request'}}
    if 'id' not in request:
        return None
    rid=request['id']
    if type(rid) not in (int,str) and rid is not None:
        return {'jsonrpc':'2.0','id':None,'error':{'code':-32600,'message':'Invalid request'}}
    method=request.get('method')
    if method=='initialize':
        params=request.get('params',{})
        version=params.get('protocolVersion') if isinstance(params,dict) else None
        if version not in ('2024-11-05','2025-03-26','2025-06-18'):
            version='2024-11-05'
        result={'protocolVersion':version,'capabilities':{'tools':{'listChanged':False}},
                'serverInfo':{'name':'vrd-lampstage-customer','version':_expert_version()}}
    elif method=='ping':
        result={}
    elif method=='tools/list':
        result={'tools':TOOLS}
    elif method=='tools/call':
        try:
            params=request.get('params')
            if not isinstance(params,dict) or set(params)-{'name','arguments','_meta'}:
                raise ApiError('invalid_arguments')
            name=params.get('name')
            if not isinstance(name,str):
                raise ApiError('unknown_tool')
            data=execute(name,params.get('arguments',{}))
            failed=False
        except ApiError as exc:
            data={'error':exc.code}; failed=True
            if exc.reasons: data['reasons']=exc.reasons
            if exc.details: data['details']=exc.details
        except test_budget.BudgetError as exc:
            data={'error':'budget_'+exc.code}; failed=True
        except rec.ProjectBusy:
            data={'error':'project_busy'}; failed=True
        except (Exception,SystemExit):
            data={'error':'local_operation_failed'}; failed=True
        result={'content':[{'type':'text','text':json.dumps(data,ensure_ascii=False,allow_nan=False)}],
                'structuredContent':data,'isError':failed}
    else:
        return {'jsonrpc':'2.0','id':rid,'error':{'code':-32601,'message':'Method not found'}}
    return {'jsonrpc':'2.0','id':rid,'result':result}


def main():
    sys.stdin.reconfigure(encoding='utf-8')
    sys.stdout.reconfigure(encoding='utf-8')
    limit=1024*1024
    while True:
        line=sys.stdin.readline(limit+1)
        if not line:
            break
        if len(line)>limit:
            while line and not line.endswith('\n'):
                line=sys.stdin.readline(limit+1)
            out={'jsonrpc':'2.0','id':None,'error':{'code':-32700,'message':'Input too large'}}
        else:
            try:
                out=response(json.loads(line))
            except (ValueError,TypeError):
                out={'jsonrpc':'2.0','id':None,'error':{'code':-32700,'message':'Parse error'}}
        if out is not None:
            # JSON permits escaped lone surrogates; safely escape them rather than crashing
            # the entire stdio server when an otherwise valid request echoes such an ID.
            print(json.dumps(out,ensure_ascii=True,allow_nan=False),flush=True)
    return 0


if __name__=='__main__':
    raise SystemExit(main())
