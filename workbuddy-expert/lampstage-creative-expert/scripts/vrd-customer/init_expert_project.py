#!/usr/bin/env python3
"""Initialize a local Lampstage expert project from supplied media, without network calls.

The project is built in a sibling staging directory and committed only after
every source copy is byte-identical and fully decodable. No provider credentials,
model request, cost authorization, or acceptance decision is created here.
"""
from __future__ import annotations

import argparse
import json
import re
import shutil
import subprocess
import uuid
from pathlib import Path

import vrd_records as rec

ENGINE_VERSION = '0.5.0-dev'
MIN_PRODUCT_REFERENCE_EDGE = 512

BRIEF = """# Brief

- 执行入口：lampstage_expert；skill 编排、审查及本地合成，Lampstage 调配单次模型 API。
- 来源及选用理由：<填写；源 SHA-256 见 records/assets.jsonl>
- 商品事实与未知项：<填写；没有证据的结构保持未知>
- 人物版本：<平台真实版本或未知>
- 锁定要求：<人物、商品、场景、镜头、动作、原声的保留/改变项>
- 声音：<按用户要求确认>
- 父项目：{parent}
- 交付规格：<按用户要求和平台能力确认>
- 预算上限：<金额与单位未知；由平台当前报价及用户授权决定>
"""

ACTION_ANALYSIS = """# 动作分析

- 输入：{reference}
- 技术信息与源 SHA-256：见 records/assets.jsonl
- 事实、推断和未知：<逐项记录>

| ID | 源区间 | 前态 | 接触/操作 | 后态 | 镜头 | 合法停顿 | 保留/改变 | 商品证据 | 依赖的已验收段 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |

分段数量由动作语义与真实平台能力决定。
"""


def _write_json(path: Path, value: dict) -> None:
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2), encoding='utf-8')


def _copy_verified(source: Path, target: Path, kind: str) -> dict:
    """Snapshot source once; reject edits during copying and decode all visual frames."""
    before = rec.sha256_file(source)
    shutil.copy2(source, target)
    if rec.sha256_file(target) != before or rec.sha256_file(source) != before:
        raise ValueError('source changed while copying')
    media = rec.validate_media(target, kind)
    subprocess.run(['ffmpeg', '-v', 'error', '-xerror', '-i', str(target),
                    '-map', '0:v:0', '-f', 'null', '-'], check=True, capture_output=True)
    if rec.sha256_file(target) != before or rec.sha256_file(source) != before:
        raise ValueError('copied media changed while validating')
    return media


def initialize(dest: Path, reference: Path, products: list[Path], identities: list[Path],
               parent: str | None = None, *, _prepublish=None) -> dict:
    dest = rec.safe_absolute_path(dest)
    reference = rec.safe_absolute_path(reference)
    if dest.exists():
        raise ValueError('destination_exists')
    dest.parent.mkdir(parents=True, exist_ok=True)
    with rec.initialization_workspace(dest) as work:
        for folder in ('inputs/guides', 'references/generated', 'prompts', 'requests', 'edit',
                       'candidates', 'evidence', 'final', 'records'):
            (work / folder).mkdir(parents=True, exist_ok=True)
        target = work / 'inputs' / f'reference{reference.suffix.lower()}'
        media = _copy_verified(reference, target, 'video')
        reference_rel = target.relative_to(work).as_posix()
        project_id, revision_id = 'project-' + uuid.uuid4().hex, 'revision-' + uuid.uuid4().hex
        source_sha = rec.sha256_file(target)
        probe_path = work / 'evidence/source-probe.json'
        _write_json(probe_path, {'schema': 'vrd-source-probe@1', 'source_sha256': source_sha,
                                 'media': media, 'full_decode': 'pass'})
        rec.register_asset(work, target, asset_id='asset-reference', kind='video',
                           role='reference_source', origin='supplied',
                           metadata={'original_name': reference.name, **media})
        product_anchor_warnings = []
        for role, sources in (('product', products), ('identity', identities)):
            for number, source in enumerate(sources, 1):
                source = Path(source).resolve()
                copied = work / 'references' / f'{role}_{number:02d}{source.suffix.lower()}'
                image_media = _copy_verified(source, copied, 'image')
                extra_metadata = {}
                if role == 'product':
                    visual = next(
                        (s for s in image_media.get('streams', [])
                         if isinstance(s, dict) and s.get('codec_type') == 'video'),
                        None,
                    )
                    width = visual.get('width') if isinstance(visual, dict) else None
                    height = visual.get('height') if isinstance(visual, dict) else None
                    if (isinstance(width, (int, float)) and isinstance(height, (int, float))
                            and min(int(width), int(height)) < MIN_PRODUCT_REFERENCE_EDGE):
                        extra_metadata['needs_product_anchor_generation'] = True
                        product_anchor_warnings.append({
                            'asset_id': f'asset-product-{number:02d}',
                            'file': f'references/product_{number:02d}{source.suffix.lower()}',
                            'width': int(width),
                            'height': int(height),
                            'min_edge_required': MIN_PRODUCT_REFERENCE_EDGE,
                            'action': 'generate_clean_standard_product_anchor_before_start_frames',
                        })
                rec.register_asset(work, copied, asset_id=f'asset-{role}-{number:02d}',
                                   kind='image', role=role, origin='supplied',
                                   metadata={'original_name': source.name, **image_media, **extra_metadata})
        _write_json(work / 'project.json', {
            'id': dest.name, 'project_id': project_id, 'revision_id': revision_id,
            'schema_version': '0.1', 'mode': 'new_replication',
            'execution_profile': 'lampstage_expert', 'engine': 'lampstage',
            'engine_version': ENGINE_VERSION,
            'baseline': {'asset_id': 'asset-reference', 'status': 'supplied_reference_only'},
            'parent': parent, 'status': 'analysis_pending',
            'record_paths': ['BRIEF.md', 'ACTION-ANALYSIS.md', 'PROGRESS.md', 'records/', 'edit/'],
            'updated_at': rec.now_iso(),
            'budget': {'amount': None, 'unit': None, 'basis': 'platform_quote_pending'},
        })
        (work / 'BRIEF.md').write_text(BRIEF.format(parent=parent or '无'), encoding='utf-8')
        (work / 'ACTION-ANALYSIS.md').write_text(
            ACTION_ANALYSIS.format(reference=reference_rel), encoding='utf-8')
        (work / 'PROGRESS.md').write_text(f'# Progress\n\n- {rec.now_iso()} 项目建立。\n',
                                           encoding='utf-8')
        _write_json(work / 'edit/segment-plan.json', {
            'source': reference_rel, 'source_asset_id': 'asset-reference', 'segments': [],
        })
        try:
            measured_duration = float(media['format_duration'])
        except (KeyError, TypeError, ValueError):
            measured_duration = None
        _write_json(work / 'edit/production-plan.json', {
            'schema': 'vrd-production-plan@2', 'source_duration_s': measured_duration,
            'project_id': project_id, 'revision_id': revision_id,
            'plan_origin': {'kind': 'reference_analysis'},
            'source': {'asset_id': 'asset-reference', 'file': reference_rel, 'sha256': source_sha,
                       'probe_evidence': {'file': 'evidence/source-probe.json',
                                          'sha256': rec.sha256_file(probe_path)}},
            'creator_id': None,
            'brief': {'mode': None, 'keep': None, 'protected': None, 'changes': [],
                      'aspect': None, 'audio': None, 'delivery': None},
            'source_review': {'status': 'pending', 'access': None, 'audio_played': False, 'evidence': []},
            'required_actions': [], 'segments': [], 'unresolved_conflicts': [],
            'delivery_plan': {'ordered_segment_ids': [], 'omitted_segments': []},
            'revision_manifest': None,
        })
        _write_json(work / 'edit/action-matrix.json', {
            'schema': 'action-acceptance@3', 'reference': {'asset_id': 'asset-reference'},
            'items': [], 'product_checks': {},
            'layers': {key: 'unverified' for key in
                       ('technical', 'visual', 'action', 'audio', 'playback')}
            | {'user_acceptance': 'pending'},
        })
        rec.append(work, 'jobs', {'job_id': 'init', 'engine_step': 'init_expert_project',
                                  'state': 'succeeded', 'engine_version': ENGINE_VERSION})
        if dest.exists():
            raise ValueError('destination_exists')
        if _prepublish is not None:
            _prepublish(work)
        rec.publish_initialization(work, dest)
    return {
        'project': str(dest),
        'reference': media,
        **({'product_anchor_warnings': product_anchor_warnings} if product_anchor_warnings else {}),
    }


def initialize_original(dest, authored_project, creation_assets, creation_reviews,
                        segment_references, request_durations, *, _prepublish=None):
    """Publish supplied, already reviewed creation assets without inventing a source."""
    import copy
    import original_bindings
    import source_bindings as sb
    import validate_plan
    dest, authored_project = rec.safe_absolute_path(dest), rec.safe_absolute_path(authored_project)
    if dest.exists():
        raise ValueError('destination_exists')
    supplied = {'creation_assets': copy.deepcopy(creation_assets),
                'creation_reviews': copy.deepcopy(creation_reviews)}
    draft = original_bindings.creation_draft(authored_project, supplied)
    if (not isinstance(segment_references, dict) or not isinstance(request_durations, dict)
            or set(segment_references) != set(draft['delivery_order'])
            or set(request_durations) != set(draft['delivery_order'])):
        raise ValueError('script_segment_coverage')
    closure = {}
    def collect(value):
        if isinstance(value, dict):
            if {'file','sha256'} <= value.keys():
                path = sb.bound_file(authored_project, value)
                name = path.relative_to(authored_project).as_posix()
                if name.split('/')[0] not in ('inputs','references','prompts','evidence','edit'):
                    raise ValueError('creation_asset_location')
                if name.startswith('edit/') and not name.startswith('edit/creation/'):
                    raise ValueError('creation_asset_location')
                if name not in closure:
                    closure[name] = (path, value['sha256'])
                    if path.suffix.lower() == '.json':
                        # All authored JSON bindings are content, never executable instructions.
                        raw = rec.strict_json_loads(b'{"bound":'+path.read_bytes()+b'}')['bound']
                        collect(raw)
            for child in value.values():
                collect(child)
        elif isinstance(value, list):
            for child in value:
                collect(child)
    collect(supplied)
    collect(segment_references)
    project_id, revision_id = 'project-'+uuid.uuid4().hex, 'revision-'+uuid.uuid4().hex
    segments = []
    for shot in draft['segments']:
        sid = shot['segment_id']
        prompt = shot['prompt']['text']
        name = f'prompts/original-{sid}.txt'
        if name in closure:
            raise ValueError('prompt_location_conflict')
        segment = {k:copy.deepcopy(shot[k]) for k in original_bindings.FIELDS}
        segment.update(id=sid, request_duration_s=request_durations[sid],
                       references=copy.deepcopy(segment_references[sid]), prompt={'file':name})
        segments.append((segment, prompt))
    actions = []
    for action in draft['required_actions']:
        windows = [s['script_window_s'] for s in draft['segments'] if s['segment_id'] in action['shot_ids']]
        actions.append({'id':action['action_id'], 'description':action['description'],
                        'script_window_s':[min(w[0] for w in windows), max(w[1] for w in windows)]})
    dest.parent.mkdir(parents=True, exist_ok=True)
    with rec.initialization_workspace(dest) as work:
        for folder in ('inputs','references','prompts','requests','edit','candidates','evidence','final','records'):
            (work/folder).mkdir(parents=True, exist_ok=True)
        for name, (source, sha) in closure.items():
            target = work/name
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(source, target)
            if rec.sha256_file(target) != sha or rec.sha256_file(source) != sha:
                raise ValueError('creation_binding_changed')
        for segment, text in segments:
            path = work/segment['prompt']['file']
            path.write_text(text, encoding='utf-8')
            segment['prompt']['sha256'] = rec.sha256_file(path)
        plan = {'schema':'vrd-production-plan@2', 'project_id':project_id, 'revision_id':revision_id,
                'plan_origin':{'kind':'original_script'}, **supplied,
                'target_duration_s':sum(s['target_duration_s'] for s in draft['segments']),
                'required_actions':actions, 'segments':[s for s,_ in segments],
                'unresolved_conflicts':[], 'delivery_plan':{'ordered_segment_ids':draft['delivery_order'],
                'omitted_segments':[]}, 'revision_manifest':None,
                **{key:copy.deepcopy(draft[key]) for key in ('selling_points','voiceover','subtitles','cta','audio_policy')}}
        _write_json(work/'project.json', {'id':dest.name,'project_id':project_id,'revision_id':revision_id,
            'schema_version':'0.1','mode':'original_creation','execution_profile':'lampstage_expert',
            'engine':'lampstage','engine_version':ENGINE_VERSION,'status':'plan_review_pending',
            'updated_at':rec.now_iso(),'budget':{'amount':None,'unit':None,'basis':'platform_quote_pending'}})
        _write_json(work/'edit/production-plan.json', plan)
        _write_json(work/'edit/segment-plan.json', {'plan_origin':{'kind':'original_script'},
            'segments':[{'id':s['id'],'script_window_s':s['script_window_s']} for s,_ in segments]})
        (work/'BRIEF.md').write_text('# Original creation\n\n- 声音：'+
            ('none' if draft['audio_policy']['mode']=='none' else 'reviewed script audio')+'\n', encoding='utf-8')
        (work/'PROGRESS.md').write_text('# Progress\n\nOriginal assets copied; plan review pending.\n',encoding='utf-8')
        checked = validate_plan.validate(plan, work)
        if not checked['ok']:
            raise ValueError(checked['errors'][0]['code'])
        rec.append(work,'jobs',{'job_id':'init','engine_step':'init_original_project','state':'succeeded'})
        if _prepublish is not None:
            _prepublish(work)
        # Re-read both original and staged bytes before atomic publication.
        for name,(source,sha) in closure.items():
            if rec.sha256_file(source)!=sha or rec.sha256_file(work/name)!=sha:
                raise ValueError('creation_binding_changed')
        if not validate_plan.validate(plan, work)['ok']:
            raise ValueError('creation_binding_changed')
        rec.publish_initialization(work,dest)
    return {'project':str(dest),'project_id':project_id,'revision_id':revision_id,
            'plan_origin':'original_script','generation_authorized':False,'model_api_calls':'unknown'}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dest', required=True, type=Path)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument('--reference', type=Path)
    source.add_argument('--parent-project', type=Path)
    source.add_argument('--original-project', type=Path)
    parser.add_argument('--creation-spec', type=Path)
    parser.add_argument('--change', type=Path)
    parser.add_argument('--product', nargs='*', type=Path, default=[])
    parser.add_argument('--identity', nargs='*', type=Path, default=[])
    parser.add_argument('--parent')
    args = parser.parse_args()
    if args.creation_spec and not args.original_project:
        parser.error('--creation-spec requires --original-project')
    if args.original_project:
        if not args.creation_spec or args.change or args.parent or args.product or args.identity:
            parser.error('original requires --creation-spec with authored bindings and segment inputs')
        try:
            spec = rec.read_json_object(args.creation_spec)
            output = initialize_original(args.dest, args.original_project, spec['creation_assets'],
                spec['creation_reviews'],spec['segment_references'],spec['request_durations'])
        except (ValueError,OSError,KeyError,TypeError,subprocess.SubprocessError) as exc:
            code = str(exc) if isinstance(exc,ValueError) and re.fullmatch(r'[a-z][a-z0-9_]{0,79}',str(exc)) else 'original_initialization_invalid'
            print(json.dumps({'ok':False,'status':'needs_review','errors':[{'code':code}],
                              'generation_authorized':False}))
            return 2
    elif args.parent_project:
        if not args.change or args.parent or args.product or args.identity:
            parser.error('revision requires --change and cannot include reference inputs or --parent note')
        from revision_creation import initialize_revision, RevisionError
        try:
            output = initialize_revision(args.dest, args.parent_project, args.change)
        except RevisionError as exc:
            print(json.dumps({'ok': False, 'errors': [{'code': exc.code}], 'generation_authorized': False}))
            return 2
    else:
        if args.change:
            parser.error('--change requires --parent-project')
        output = initialize(args.dest, args.reference, args.product, args.identity, args.parent)
    print(json.dumps(output, ensure_ascii=False, indent=2))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
