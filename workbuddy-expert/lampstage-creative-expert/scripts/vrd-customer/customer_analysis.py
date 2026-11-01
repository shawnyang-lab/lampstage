"""Explicit host-observed material adapter; reading a file is not a model observation."""
from __future__ import annotations
import copy
from pathlib import Path
import uuid
import analysis_store as store
import analysis_reuse as reuse
import analysis_metrics as metrics
import source_bindings as sb
import vrd_records as rec
from lampstage_call_core import ApiError

def _path(value):
    try: return rec.safe_absolute_path(value)
    except (OSError,ValueError): raise ApiError('invalid_input_path') from None

def _json(value):
    try: return rec.read_json_object(_path(value))
    except (OSError,ValueError): raise ApiError('invalid_material_file') from None

def find(session,library_root,source):
    owner=session.owner()
    return store.find_analysis(_path(library_root),owner,_path(source))

def _found(session,library_root,source,analysis_id):
    value=find(session,library_root,source)
    if value['status']!='hit': raise ApiError(value['reasons'][0] if value['reasons'] else 'analysis_not_found')
    if value['analysis_id']!=analysis_id: raise ApiError('analysis_head_changed')
    return value

def save(session,*,project,library_root,observation_file,observation_sha256,evidence_map_file,parameters_file):
    owner=session.owner(); project=_path(project)
    config=_json(project/'project.json'); plan=_json(project/'edit/production-plan.json')
    if config.get('project_id')!=plan.get('project_id') or not sb.identifier(config.get('project_id')):
        raise ApiError('project_identity_mismatch')
    observation=_path(observation_file)
    if not observation.is_relative_to(project) or rec.sha256_file(observation)!=observation_sha256:
        raise ApiError('analysis_evidence_invalid')
    record=copy.deepcopy(_json(observation)); parameters=reuse._parameters(_json(parameters_file))
    sb.source_media(project,plan); source=sb.local(project,plan['source']['file'])
    if (record.get('origin_project_id')!=config['project_id'] or record.get('source',{}).get('sha256')!=rec.sha256_file(source)
            or parameters['source_sha256']!=rec.sha256_file(source)
            or record.get('review',{}).get('versions')!=parameters['analysis_versions']):
        raise ApiError('analysis_context_mismatch')
    record['parameters']=parameters
    mapping=_json(evidence_map_file)
    if any(not isinstance(k,str) or not isinstance(v,str) or not Path(v).is_absolute() for k,v in mapping.items()):
        raise ApiError('analysis_evidence_invalid')
    run_id='run-'+uuid.uuid4().hex
    origin='synthetic_fixture' if record.get('review',{}).get('synthetic') is True else 'local_monotonic'
    # Only actual parsing, review validation and material copying are measured here.
    with reuse._operation(project,run_id,'material_prepare','first',origin):
        packed=reuse._copy_evidence_inputs(project,source,run_id,record,mapping)
        saved=store.save_analysis(_path(library_root),owner,source,record,packed)
    return saved | {'metrics':metrics.analysis_metrics_summary(project),'model_call_count':'unknown'}

def assess(session,*,library_root,source,analysis_id,current_parameters_file,proposed_plan_file):
    found=_found(session,library_root,source,analysis_id)
    previous=found['record'].get('parameters')
    if not isinstance(previous,dict): raise ApiError('analysis_parameters_unavailable')
    return reuse.assess_reuse(found['record'],previous,_json(current_parameters_file),_json(proposed_plan_file))

def create_revision(session,*,dest,parent_project,change_file,library_root,source,analysis_id,current_parameters_file,run_directory,recheck_materials_file=None,material_root=None):
    found=_found(session,library_root,source,analysis_id)
    previous=found['record'].get('parameters')
    if not isinstance(previous,dict): raise ApiError('analysis_parameters_unavailable')
    rows=None
    if recheck_materials_file is not None:
        wrapper=_json(recheck_materials_file)
        if set(wrapper)!={'recheck_materials'} or not isinstance(wrapper['recheck_materials'],list): raise ApiError('invalid_material_file')
        rows=wrapper['recheck_materials']
    return reuse._initialize_reuse_revision(_path(dest),_path(parent_project),_path(change_file),_path(library_root),
        session.owner(),_path(source),previous,_json(current_parameters_file),run_directory=_path(run_directory),
        analysis_id=analysis_id,recheck_materials=rows,material_root=None if material_root is None else _path(material_root))
