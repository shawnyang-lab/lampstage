"""Bind reviewed original creation assets to a source-free production plan."""
from __future__ import annotations

from copy import deepcopy
from pathlib import Path
import subprocess

import product_creation_plan as creation
import original_call_contract as original_call
import review_contract as rc
import source_bindings as sb
import vrd_records as rec


FIELDS = ('script_window_s', 'target_duration_s', 'before_state', 'action', 'after_state',
          'character', 'scene', 'camera', 'product_locks', 'fact_ids', 'required_action_ids',
          'selling_point_ids', 'voiceover_ids', 'subtitle_ids', 'cta_ids')


def is_original(plan):
    return isinstance(plan, dict) and plan.get('plan_origin') == {'kind': 'original_script'}


def _json_bound(project, binding, *, list_value=False):
    raw = sb.bound_bytes(project, binding)
    if list_value:
        return rec.strict_json_loads(b'{"reviews":' + raw + b'}')['reviews']
    return rec.strict_json_loads(raw)


def _creation_evidence(project, value):
    """Add every Stage A evidence read to the surrounding binding read session."""
    if isinstance(value, dict):
        evidence = value.get('evidence')
        if isinstance(evidence, list):
            for item in evidence:
                if isinstance(item, dict) and {'file', 'sha256', 'kind'} <= item.keys():
                    sb.bound_bytes(project, item)
        for child in value.values():
            _creation_evidence(project, child)
    elif isinstance(value, list):
        for child in value:
            _creation_evidence(project, child)


def creation_draft(project, plan):
    """Return the Stage A result for the current bound assets; never authorize generation."""
    try:
        assets = plan['creation_assets']
        if not isinstance(assets, dict) or set(assets) != {'product_brief', 'concepts', 'script'}:
            raise ValueError('creation_assets_invalid')
        bindings, docs = {}, {}
        for kind in ('product_brief', 'concepts', 'script'):
            binding = assets[kind]
            if not isinstance(binding, dict) or set(binding) != {'file', 'sha256', 'version'}:
                raise ValueError('creation_assets_invalid')
            docs[kind] = _json_bound(project, binding)
            if (not isinstance(docs[kind], dict) or type(binding['version']) is not int
                    or docs[kind].get('version') != binding['version']):
                raise ValueError('creation_version_mismatch')
            bindings[kind] = {'file': binding['file'], 'sha256': binding['sha256']}
            _creation_evidence(project, docs[kind])
        reviews = _json_bound(project, plan['creation_reviews'], list_value=True)
        if not isinstance(reviews, list):
            raise ValueError('creation_reviews_invalid')
        _creation_evidence(project, reviews)
        result = creation.build_creation_draft(project, bindings['product_brief'], bindings['concepts'],
                                               bindings['script'], reviews)
        if not result['ok']:
            code = result['errors'][0]['code'] if result['errors'] else 'creation_review_required'
            raise ValueError(code)
        return deepcopy(result['draft'])
    except (KeyError, TypeError, OSError, UnicodeError) as exc:
        raise ValueError('creation_binding_invalid') from exc


def _window(value):
    return (isinstance(value, list) and len(value) == 2
            and all(sb.number(x) for x in value)
            and 0 <= value[0] < value[1])


def _same(a, b):
    # Python numeric equality is intentional for JSON duration values.
    return a == b


def plan_errors(project, plan):
    errors = []
    def fail(code, location):
        errors.append({'code': code, 'location': location})
    if not is_original(plan):
        fail('unsupported_origin', 'plan_origin')
        return errors
    try:
        config = rec.read_json_object(sb.local(project, 'project.json'))
        if (config.get('execution_profile') != 'lampstage_expert'
                or any(not sb.identifier(plan.get(k)) or config.get(k) != plan[k]
                       for k in ('project_id', 'revision_id'))):
            fail('project_identity_mismatch', 'project_id')
    except (OSError, ValueError, TypeError, KeyError):
        config = None
        fail('project_identity_mismatch', 'project_id')
    forbidden = ('source', 'source_duration_s', 'source_review', 'analysis_use')
    for key in forbidden:
        if key in plan:
            fail('original_source_field', key)
    if isinstance(config, dict) and config.get('analysis_use') is not None:
        fail('original_source_field', 'project.json.analysis_use')
    try:
        draft = creation_draft(project, plan)
        script = _json_bound(project, plan['creation_assets']['script'])
    except (ValueError, KeyError, TypeError) as exc:
        fail(str(exc) if str(exc) and len(str(exc)) < 80 else 'creation_binding_invalid', 'creation_assets')
        return errors
    segments = plan.get('segments')
    if not isinstance(segments, list):
        fail('segments_required', 'segments')
        return errors
    if plan.get('unresolved_conflicts') != []:
        fail('unresolved_conflicts', 'unresolved_conflicts')
    if not 1 <= len(segments) <= 24:
        fail('segment_count', 'segments')
    shots = draft['segments']
    if len(segments) != len(shots):
        fail('script_segment_coverage', 'segments')
    ids = []
    for i, shot in enumerate(shots):
        loc = f'segments[{i}]'
        if i >= len(segments) or not isinstance(segments[i], dict):
            continue
        seg = segments[i]
        ids.append(seg.get('id'))
        if seg.get('id') != shot['segment_id']:
            fail('script_segment_order', loc + '.id')
        for key in ('source_window_s', 'guide_spec'):
            if key in seg:
                fail('original_source_field', loc + '.' + key)
        for key in ('start_from_segment', 'continuity_from', 'from_segment'):
            if key in seg:
                fail('original_continuity_unsupported', loc + '.' + key)
        for key in FIELDS:
            if not _same(seg.get(key), shot[key]):
                fail('script_segment_mismatch', loc + '.' + key)
        if not _window(seg.get('script_window_s')) or not sb.number(seg.get('target_duration_s')):
            fail('script_window_invalid', loc + '.script_window_s')
        request_duration = seg.get('request_duration_s')
        if not original_call.valid_duration(request_duration):
            fail('original_request_duration', loc + '.request_duration_s')
        elif (_window(seg.get('script_window_s')) and
              max((seg['script_window_s'][1] - seg['script_window_s'][0]) / request_duration,
                  request_duration / (seg['script_window_s'][1] - seg['script_window_s'][0])) > 1.15 + 1e-9):
            fail('original_retiming_ratio', loc + '.request_duration_s')
        try:
            if sb.normalize_prompt(sb.prompt_text(project, seg)) != sb.normalize_prompt(shot['prompt']['text']):
                fail('prompt_review_mismatch', loc + '.prompt')
        except (ValueError, OSError, TypeError):
            fail('prompt_review_mismatch', loc + '.prompt')
        refs = seg.get('references')
        if not isinstance(refs, list) or len(refs) != 3:
            fail('original_references_required', loc + '.references')
            continue
        distinct_id, distinct_sha = set(), set()
        for j, ref in enumerate(refs):
            where = f'{loc}.references[{j}]'
            try:
                if (not isinstance(ref, dict)
                        or set(ref) != {'asset_id', 'role', 'label', 'file', 'sha256', 'review'}
                        or not sb.identifier(ref.get('asset_id'))):
                    raise ValueError()
                if ref['asset_id'] in distinct_id or ref.get('sha256') in distinct_sha:
                    raise ValueError()
                distinct_id.add(ref['asset_id'])
                distinct_sha.add(ref.get('sha256'))
                if (ref.get('role') not in ('product', 'character', 'scene', 'product_detail', 'start_state', 'end_state')
                        or not isinstance(ref.get('label'), str) or not 0 < len(ref['label'].strip()) <= 80):
                    raise ValueError()
                sb.bound_bytes(project, ref)
                image = sb.local(project, ref['file'])
                if image.suffix.lower() not in ('.jpg', '.jpeg', '.png', '.webp') or image.stat().st_size > 5*1024*1024:
                    raise ValueError()
                rec.validate_media(image, 'image')
                sb.bound_bytes(project, ref)
                review = ref.get('review')
                if (not isinstance(review, dict) or review.get('verdict') != 'pass'
                        or review.get('authorized_for_generation') is not True
                        or review.get('sha256') != ref['sha256']
                        or not sb.timestamp(review.get('reviewed_at'))
                        or not rc.reviewer_valid(review, 'visual')
                        or not sb.evidence_valid(project, review)):
                    raise ValueError()
            except (ValueError, OSError, TypeError, KeyError):
                fail('reference_binding_mismatch', where)
        if original_call.valid_duration(request_duration):
            try:
                original_call.parse_original_input({
                    'input_contract': 'video-call-input@2', 'mode': 'original_images',
                    'reference_assets': [{key: ref[key] for key in ('asset_id', 'role', 'label')}
                                         for ref in refs],
                    'prompt': shot['prompt']['text'], 'duration': request_duration,
                }, preview=True)
            except (original_call.OriginalCallError, KeyError, TypeError, ValueError):
                fail('reference_contract_invalid', loc + '.references')
    if (plan.get('delivery_plan') != {'ordered_segment_ids': script['shot_order'], 'omitted_segments': []}
            or ids != script['shot_order']):
        fail('delivery_plan_mismatch', 'delivery_plan')
    if not sb.number(plan.get('target_duration_s')) or abs(plan['target_duration_s'] - script['total_duration_s']) > 1e-6:
        fail('duration_mismatch', 'target_duration_s')
    expected_actions = []
    for action in script['required_actions']:
        windows = [shot['script_window_s'] for shot in shots if shot['segment_id'] in action['shot_ids']]
        expected_actions.append((action, [min(w[0] for w in windows), max(w[1] for w in windows)]))
    actual_actions = plan.get('required_actions')
    if not isinstance(actual_actions, list) or len(actual_actions) != len(expected_actions):
        fail('required_actions_mismatch', 'required_actions')
    else:
        for i, (actual, (expected, span)) in enumerate(zip(actual_actions, expected_actions)):
            if (not isinstance(actual, dict) or actual.get('id') != expected['action_id']
                    or actual.get('description') != expected['description']
                    or not _window(actual.get('script_window_s'))
                    or abs(actual['script_window_s'][0] - span[0]) > 1e-6
                    or abs(actual['script_window_s'][1] - span[1]) > 1e-6):
                fail('required_actions_mismatch', f'required_actions[{i}]')
    for key, expected in (('selling_points', draft['selling_points']), ('voiceover', draft['voiceover']),
                          ('subtitles', draft['subtitles']), ('cta', draft['cta']), ('audio_policy', draft['audio_policy'])):
        if plan.get(key) != expected:
            fail('script_content_mismatch', key)
    if draft['subtitles']['mode'] != 'none':
        fail('original_subtitle_rendering_unavailable', 'subtitles')
    if draft['audio_policy']['mode'] == 'required' and draft['audio_policy']['source'] == 'local_asset':
        policy = draft['audio_policy']
        audio_edl = {'audio': {'mode':'source_copy', 'source':policy['asset']['file'],
                              'source_window_s':policy['source_window_s']}}
        for code in rc.original_audio_errors(project, plan, audio_edl):
            fail(code, 'audio_policy')
        try:
            audio_path = sb.bound_file(project, policy['asset'])
            subprocess.run(['ffmpeg','-v','error','-xerror','-i',str(audio_path),
                            '-map','0:a:0','-f','null','-'],check=True,capture_output=True)
            sb.bound_file(project, policy['asset'])
        except (OSError, ValueError, TypeError, subprocess.SubprocessError):
            fail('original_audio_source_missing','audio_policy')
    if 'revision_manifest' not in plan:
        fail('revision_manifest_required', 'revision_manifest')
    elif plan['revision_manifest'] is not None:
        try:
            sb.bound_bytes(project, plan['revision_manifest'])
            import revision_creation
            errors.extend(revision_creation.revision_errors(project, plan))
        except (OSError, ValueError, TypeError):
            fail('parent_snapshot_mismatch', 'revision_manifest')
    elif isinstance(config, dict) and config.get('mode') == 'revision':
        fail('parent_snapshot_mismatch', 'revision_manifest')
    return errors


def prepare_binding(project, plan, segment_id, prompt, references):
    """Return a stable local review binding before any remote preview."""
    from validate_plan import validate, plan_context_sha256
    if plan.get('schema') != 'vrd-production-plan@2':
        raise ValueError('legacy_plan_requires_revision')
    with rc.evidence_read_session() as snapshots, sb.binding_read_session() as reads:
        before = sb.context_files(project)
        outcome = validate(plan, Path(project))
        if not outcome['ok']:
            raise ValueError(outcome['errors'][0]['code'])
        if segment_id not in outcome['ready_for_review']:
            raise ValueError('dependency_not_ready')
        segment = next(s for s in plan['segments'] if s['id'] == segment_id)
        if sb.normalize_prompt(prompt) != sb.normalize_prompt(sb.prompt_text(project, segment)):
            raise ValueError('prompt_review_mismatch')
        if not isinstance(references, list) or len(references) != 3:
            raise ValueError('plan_reference_mismatch')
        for ref, expected in zip(references, segment['references']):
            if (not isinstance(ref, dict) or set(ref) != {'asset_id', 'role', 'label', 'file'}
                    or any(ref.get(k) != expected.get(k) for k in ('asset_id', 'role', 'label'))
                    or sb.local(project, ref['file']) != sb.local(project, expected['file'])):
                raise ValueError('plan_reference_mismatch')
        row = sb.latest_plan_review(project, plan, segment_id)
        script = plan['creation_assets']['script']
        sb.bound_bytes(project, script)
        if (sb.normalize_prompt(prompt) != sb.normalize_prompt(sb.prompt_text(project, segment)) or sb.latest_plan_review(project, plan, segment_id) != row
                or plan_context_sha256(rec.read_json_object(sb.local(project, 'edit/production-plan.json')), segment_id)
                    != plan_context_sha256(plan, segment_id)
                or not rc.snapshots_current(snapshots) or sb.context_files(project) != before
                or not sb.bindings_current(reads)):
            raise ValueError('plan_review_missing_or_stale')
        return {'project_id': plan['project_id'], 'revision_id': plan['revision_id'],
                'script_digest': script['sha256'], 'plan_review_event_id': row['event_id'],
                'plan_context_sha256': plan_context_sha256(plan, segment_id)}
