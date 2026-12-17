"""Shared local call state machine; audience-specific persistence is supplied by a facade."""
from __future__ import annotations
import json
import os
from pathlib import Path
import re
from urllib.parse import urlencode
import test_budget
import validate_plan
import vrd_records as rec
import source_bindings as sb

SAFE_REASONS = frozenset({
    'single_call_backend_unavailable', 'original_backend_unavailable',
    'single_call_price_unconfigured', 'video_generation_paused',
    'private_storage_unavailable', 'single_call_worker_unavailable',
    'readiness_unavailable', 'asset_not_ready', 'input_not_ready',
    'motion_asset_not_found', 'motion_audio_required', 'motion_content_changed',
    'unsupported_motion_media', 'reference_asset_not_found',
    'reference_content_changed', 'asset_not_found', 'invalid_duration',
    'delivery_policy_unavailable', 'invalid_motion_asset_id',
    'invalid_references', 'duplicate_references', 'duplicate_reference_content',
    'product_reference_too_small',
})


def safe_reasons(value):
    if not isinstance(value, list):
        return []
    return list(dict.fromkeys(reason for reason in value
                              if isinstance(reason, str) and reason in SAFE_REASONS))


def safe_details(value):
    if not isinstance(value, dict):
        return None
    if set(value) <= {'reason', 'image_count'} and 'reason' in value:
        reason = value.get('reason')
        if not isinstance(reason, str) or not re.fullmatch(r'[a-z0-9_]{1,64}', reason):
            return None
        out = {'reason': reason}
        if 'image_count' in value and type(value['image_count']) is int:
            out['image_count'] = value['image_count']
        return out
    if set(value) == {'binding_error'}:
        err = value.get('binding_error')
        if isinstance(err, str) and re.fullmatch(r'[a-z0-9_]{1,80}', err):
            return {'binding_error': err}
        return None
    allowed = {'offset', 'mode', 'expected_excerpt', 'actual_excerpt'}
    if set(value) - allowed:
        return None
    offset = value.get('offset')
    mode = value.get('mode')
    expected = value.get('expected_excerpt')
    actual = value.get('actual_excerpt')
    if (type(offset) is not int or not 0 <= offset <= 12000
            or mode not in ('exact_and_folded',)
            or not isinstance(expected, str) or not isinstance(actual, str)
            or len(expected) > 96 or len(actual) > 96
            or any(ord(char) < 32 and char not in '\n\r\t' for char in expected + actual)):
        return None
    return {'offset': offset, 'mode': mode,
            'expected_excerpt': expected, 'actual_excerpt': actual}


class ApiError(Exception):
    def __init__(self, code, status=None, *, reasons=None, details=None):
        self.code = code
        self.status = status
        self.reasons = safe_reasons(reasons)
        self.details = safe_details(details)
        super().__init__(code)


def identifier(value):
    return isinstance(value, str) and re.fullmatch(r'[A-Za-z0-9_-]{1,128}', value) is not None


def digest(value):
    return isinstance(value, str) and re.fullmatch(r'[a-f0-9]{64}', value) is not None


def read_json(path):
    try:
        return rec.read_json_object(path)
    except (OSError, ValueError):
        raise ApiError('invalid_local_record') from None


def write_json(path, value):
    """Atomic replacement, including Windows. Caller holds the project lock."""
    path.parent.mkdir(parents=True, exist_ok=True)
    with rec.staging_file(path.parent, prefix='.write-', suffix='.json') as (tmp, out):
        json.dump(value, out, ensure_ascii=False, allow_nan=False, indent=2)
        out.flush()
        os.fsync(out.fileno())
        out.close()
        os.replace(tmp, path)


def checked_project(project):
    p = Path(project).resolve()
    data = read_json(p/'project.json')
    if not isinstance(data, dict) or data.get('execution_profile') != 'lampstage_expert':
        raise ApiError('expert_project_required')
    return p


def local_file(project, value):
    if not isinstance(value, str) or not value:
        raise ApiError('invalid_input_path')
    p = (project/value).resolve()
    if not p.is_relative_to(project) or not p.is_file():
        raise ApiError('invalid_input_path')
    return p


def state_path(project, request_id):
    if not identifier(request_id):
        raise ApiError('invalid_request_id')
    return project/'requests'/'lampstage'/f'{request_id}.json'


def _float_value(value):
    try:
        return None if value is None else float(value)
    except (TypeError, ValueError):
        return None


def _int_value(value):
    number = _float_value(value)
    return None if number is None else int(number)


def _fps_value(value):
    if isinstance(value, str) and '/' in value:
        numerator, denominator = value.split('/', 1)
        denominator_value = _float_value(denominator)
        if denominator_value:
            return (_float_value(numerator) or 0) / denominator_value
    return _float_value(value)


def verified_media(metadata):
    streams = metadata.get('streams', []) if isinstance(metadata, dict) else []
    visual = next((stream for stream in streams if stream.get('codec_type') == 'video'), {})
    return {
        'duration': _float_value(metadata.get('format_duration') or visual.get('duration')),
        'width': _int_value(visual.get('width')),
        'height': _int_value(visual.get('height')),
        'fps': _fps_value(visual.get('avg_frame_rate')),
        'frame_count': _int_value(visual.get('nb_frames')),
        'has_audio': rec.has_audio(metadata),
    }


def _is_local_placeholder_asset_id(project, asset_id):
    if asset_id.lower().startswith(('asset-', 'guide-', 'local-', 'seg-')):
        return True
    try:
        rows = rec.read(project, 'assets')
    except (OSError, ValueError):
        return False
    return any(isinstance(row, dict) and row.get('id') == asset_id and row.get('origin') != 'uploaded'
               for row in rows)


class CallCore:
    _legacy_unit = None

    def _platform_quote_valid(self, credits, mode):
        return type(credits) is int and credits > 0 and mode in (None, "standard")

    def _uses_local_budget(self):
        return True

    def _check_platform_quote(self, quote):
        return None

    def _reserve_platform_attempt(self, record, amount, video_units):
        return test_budget.reserve_once(self.budget_root, record['attempt_id'], record['request_sha256'], amount, 0,
                                        video_units=video_units)

    def _observation_failed(self, record, error):
        record["state"] = "submission_unknown"

    def __init__(self, transport, budget_root, *, original_generation_enabled=False):
        self.transport = transport
        self.budget_root = Path(budget_root).resolve()
        self.original_generation_enabled = original_generation_enabled is True


    def _load(self, project, request_id):
        r = read_json(state_path(project, request_id))
        if (not isinstance(r, dict) or r.get('schema') not in ('vrd-lampstage-call@1', 'vrd-lampstage-call@2')
                or r.get('request_id') != request_id or not identifier(r.get('attempt_id'))
                or not digest(r.get('request_sha256')) or not isinstance(r.get('inputs'), list)
                or rec.canonical_hash(r.get('body')) != r.get('request_sha256')):
            raise ApiError('invalid_local_record')
        if r.get('budget_unit') == 'platform_credits':
            preview = r.get('preview')
            maximum = r['body'].get('max_credits')
            if (not isinstance(preview, dict) or type(maximum) is not int
                    or type(preview.get('credits')) is not int or preview['credits'] != maximum
                    or preview.get('unit') != 'platform_credits'
                    or not self._platform_quote_valid(maximum, preview.get('billing_mode'))):
                raise ApiError('invalid_local_record')
            self._platform_authorization(r)
        elif r.get('budget_unit') not in (None, self._legacy_unit) or r['body'].get('max_credits') != 0:
            raise ApiError('invalid_local_record')
        # A crash between append and snapshot replacement must never erase submission intent.
        try:
            events = [e for e in rec.read(project, 'jobs')
                      if e.get('attempt_id') == r['attempt_id'] and e.get('engine_step') == 'lampstage_single_call']
        except (SystemExit, ValueError, OSError):
            raise ApiError('invalid_local_record') from None
        if r['state'] == 'prepared' and rec.submission_intent_unresolved(r, events):
            r['state'] = 'submission_unknown'
        if r['state'] == 'prepared' and self._uses_local_budget():
            # The authorization ledger is shared across copies/projects. A claim may survive a
            # crash before this project's intent was written. It never grants a second dispatch.
            try:
                claim = test_budget.status(self.budget_root)['attempts'].get(r['attempt_id'])
            except test_budget.BudgetError as exc:
                if exc.code != 'not_initialized':
                    raise ApiError('invalid_budget_record') from None
                claim = None
            if claim is not None:
                if claim['request_hash'] != r['request_sha256']:
                    raise ApiError('budget_request_conflict')
                r['state'] = 'submission_unknown'
        return r


    def _inputs_unchanged(self, project, record):
        plan = read_json(project/'edit/production-plan.json')
        if not validate_plan.request_matches_plan(plan, record):
            raise ApiError('plan_changed')
        for item in record['inputs']:
            if rec.sha256_file(local_file(project, item['file'])) != item['sha256']:
                raise ApiError('input_changed')
        segment = next((s for s in plan['segments'] if s['id'] == record['segment_id']), None)
        if segment is not None and segment.get('start_from_segment') is not None:
            outcome = validate_plan.validate(plan, project)
            if not outcome['ok'] or record['segment_id'] not in outcome['ready_for_review']:
                raise ApiError('dependency_not_ready')
        if record.get('schema') == 'vrd-lampstage-call@2':
            original = record['body'].get('mode') == 'original_images'
            references = [{**ref, 'file': item['file']}
                          for ref, item in zip(record['body']['reference_assets'], record['inputs'][0 if original else 1:])]
            binding = self._binding(project, plan, record['segment_id'], record['body']['prompt'],
                                    None if original else record['inputs'][0]['file'], references)
            if any(record.get(key) != value for key, value in binding.items()):
                raise ApiError('plan_review_missing_or_stale')
            if not original:
                from reference_review import valid_slots
                segment = next(s for s in plan['segments'] if s['id'] == record['segment_id'])
                style = record['body'].get('replication_style', 'full_restyle')
                subject = record['body'].get('target_subject')
                if (not valid_slots(references, style, subject) or style != segment.get('replication_style', 'full_restyle')
                        or subject != segment.get('target_subject') or record['body']['duration'] != segment['request_duration_s']):
                    raise ApiError('plan_reference_mismatch')
            if original:
                expected = {'version': 1, 'project_id': binding['project_id'],
                            'revision_id': binding['revision_id'], 'script_digest': binding['script_digest'],
                            'plan_digest': binding['plan_context_sha256'],
                            'frozen_input_digest': record['preview']['frozen_input_digest']}
                if record['body'].get('review_binding') != expected:
                    raise ApiError('plan_review_missing_or_stale')


    def _binding(self, project, plan, segment_id, prompt, motion_file, references):
        try:
            return sb.prepare_binding(project, plan, segment_id, prompt, motion_file, references)
        except sb.PromptMismatchError as exc:
            raise ApiError('prompt_review_mismatch', details=exc.details) from None
        except ValueError as exc:
            allowed = {
                'legacy_plan_requires_revision', 'unsupported_origin', 'project_identity_mismatch',
                'source_binding_mismatch', 'source_review_incomplete', 'guide_binding_mismatch',
                'prompt_review_mismatch', 'plan_reference_mismatch', 'reference_binding_mismatch',
                'plan_review_missing_or_stale', 'dependency_not_ready',
                'actions_and_segments_required', 'source_coverage', 'output_duration',
                'retiming_ratio', 'semantic_states', 'action_mapping', 'unknown_action',
                'split_required_action', 'dependency_order', 'references', 'start_state_role',
                'reference_role', 'dependency_reference', 'reference_identity', 'reference_hash',
                'local_reference_changed', 'local_reference_unavailable', 'reference_review',
                'action_coverage', 'unresolved_conflicts', 'delivery_plan_mismatch',
                'revision_manifest_required', 'static_image_prompt_in_video_plan',
                'duplicate_segment_boilerplate', 'negative_prompt_forbidden',
                'full_restyle_three_slots_required', 'full_restyle_end_state_fourth_slot', 'missing_picture_slot_tag',
                'picture_slot_mismatch', 'unresolved_segment_uncertainties',
                'invalid_observed_frames', 'product_reference_too_small',
                'keyframe_human_approval_required', 'keyframe_comparison_evidence_required',
                'source_fact_tampered', 'source_fact_record_invalid', 'shot_report_mismatch',
                'shot_observation_invalid', 'shot_landmarks_required', 'reference_brief_required',
                'leading_trim_not_approved', 'visual_playback_required', 'event_observation_invalid',
                'unapproved_direction', 'event_required',
                'wear_guard_required', 'wear_framing_required', 'wear_contact_too_small',
                'wear_prompt_rules_required', 'wear_plan_review_required',
                'sleeve_path_required','sleeve_action_mismatch','sleeve_stage_mismatch','sleeve_side_changed',
                'sleeve_count_mismatch','sleeve_cuff_outside_contact','sleeve_armhole_required',
                'sleeve_connection_unverified','sleeve_axis_invalid','sleeve_occlusion_conflict',
                'sleeve_hand_outside_contact','sleeve_wrong_entry','sleeve_exit_mismatch',
                'sleeve_instruction_required','sleeve_keyframes_required','sleeve_duplicate_keyframe',
                'sleeve_stale_keyframe','sleeve_join_mismatch','sleeve_independent_review_required',
                'hand_pose_required','hand_source_unclear','hand_view_unverified','hand_view_mismatch',
                'hand_thumb_mismatch','hand_shape_unverified','hand_fold_unverified','hand_turn_unverified',
                'hand_landmarks_required','hand_wrist_direction','hand_support_mismatch',
                'product_scope_required','invalid_product_scope','product_scope_conflict','product_scope_review_required',
                'bridge_slots_required','bridge_image_mismatch','bridge_source_frame_required',
                'bridge_contact_required','bridge_fixed_area_required','bridge_landmarks_required',
                'bridge_span_unverified','bridge_camera_mismatch','bridge_images_unverified',
            }
            code = str(exc)
            if code in allowed:
                raise ApiError(code) from None
            raise ApiError('plan_not_ready', details={'binding_error': code[:120]}) from None
        except (OSError, TypeError, KeyError):
            raise ApiError('invalid_local_record') from None


    def prepare_original(self, *, project, request_id, segment_id, prompt, reference_assets,
                         max_platform_credits=None, delivery_policy=None):
        """Freeze three reviewed images; local enablement never authorizes spend."""
        if not self.original_generation_enabled:
            raise ApiError('original_generation_unavailable')
        import original_call_contract as contract
        project = checked_project(project)
        state_path(project, request_id)
        platform = max_platform_credits is not None
        if platform and (type(max_platform_credits) is not int or max_platform_credits <= 0):
            raise ApiError('invalid_platform_credit_limit')
        with rec.project_lock(project):
            authorization = self._platform_authorization() if platform else None
            plan = read_json(project/'edit/production-plan.json')
            if plan.get('schema') != 'vrd-production-plan@2' or plan.get('plan_origin') != {'kind':'original_script'}:
                raise ApiError('unsupported_origin')
            # Keep creation diagnostics fixed, while retaining their useful stage codes.
            try:
                import original_bindings
                binding = original_bindings.prepare_binding(project, plan, segment_id, prompt, reference_assets)
                segment = next(s for s in plan['segments'] if s['id'] == segment_id)
                refs = [{k: r[k] for k in ('asset_id','role','label')} for r in reference_assets]
                body = contract.parse_original_input({'input_contract':'video-call-input@2',
                    'mode':'original_images', 'reference_assets':refs, 'prompt':prompt,
                    'duration':segment['request_duration_s'],
                    **({'delivery_policy':delivery_policy} if delivery_policy is not None else {})}, preview=True)
            except (ValueError, KeyError, TypeError, StopIteration) as exc:
                raise ApiError(exc.code if isinstance(exc, contract.OriginalCallError) else
                               str(exc) if isinstance(exc, ValueError) else 'invalid_original_input') from None
            inputs = []
            for ref in reference_assets:
                path = local_file(project, ref['file'])
                mime = {'.jpg':'image/jpeg','.jpeg':'image/jpeg','.png':'image/png','.webp':'image/webp'}[path.suffix.lower()]
                inputs.append({'file':path.relative_to(project).as_posix(), 'sha256':rec.sha256_file(path),
                               'mime':mime, 'size_bytes':path.stat().st_size})
            existing = state_path(project, request_id)
            if existing.exists():
                old = self._load(project, request_id)
                expected = {k: old['body'].get(k) for k in body}
                if (expected != body or old['body'].get('delivery_policy') != body.get('delivery_policy')
                        or old['inputs'] != inputs or old.get('segment_id') != segment_id
                        or any(old.get(k) != v for k, v in binding.items())
                        or old.get('budget_unit') != ('platform_credits' if platform else self._legacy_unit)
                        or platform and old['body']['max_credits'] > max_platform_credits):
                    raise ApiError('request_id_conflict')
                self._inputs_unchanged(project, old)
                return self._summarize(old)
            preview = self._preview(body, inputs, platform=platform, maximum=max_platform_credits)
            body = contract.parse_original_input(body | {'request_id':request_id,
                'max_credits':preview['credits'] if platform else 0,
                'review_binding':{'version':1, 'project_id':binding['project_id'],
                    'revision_id':binding['revision_id'], 'script_digest':binding['script_digest'],
                    'plan_digest':binding['plan_context_sha256'],
                    'frozen_input_digest':preview['frozen_input_digest']}})
            record = {'schema':'vrd-lampstage-call@2', 'request_id':request_id, 'segment_id':segment_id,
                'attempt_id':'ls-'+rec.canonical_hash({'project':plan['project_id'],
                    'revision':plan['revision_id'], 'request':request_id})[:32],
                'body':body, 'request_sha256':rec.canonical_hash(body), 'inputs':inputs,
                'plan_sha256':rec.canonical_hash(plan), 'state':'prepared',
                'budget_unit':'platform_credits' if platform else self._legacy_unit,
                'created_at':rec.now_iso(), 'preview':preview, **binding}
            if platform:
                record.update(budget_root=str(self.budget_root), budget_authorization_id=authorization['authorization_id'])
            # Preview may take time; changes during it must leave no intent or reservation.
            self._inputs_unchanged(project, record)
            self._record(project, record)
            return self._summarize(record)


    def _preview(self, body, inputs, *, platform=False, maximum=None):
        original = body.get('mode') == 'original_images'
        if original and not self.original_generation_enabled:
            raise ApiError('original_generation_unavailable')
        fields = ('input_contract','mode','reference_assets','prompt','duration') if original else ('motion_asset_id','reference_assets','prompt','duration')
        preview_body = {key: body[key] for key in fields}
        if not original:
            if 'replication_style' in body:
                preview_body['replication_style'] = body['replication_style']
            if 'target_subject' in body:
                preview_body['target_subject'] = body['target_subject']
        if 'delivery_policy' in body:
            preview_body['delivery_policy'] = body['delivery_policy']
        raw = self.transport.request('POST', '/video-calls/preview', preview_body)
        if not isinstance(raw, dict) or raw.get('available') is not True:
            raise ApiError('original_generation_unavailable' if original else 'single_call_unavailable',
                           reasons=raw.get('reasons') if isinstance(raw, dict) else None)
        quote = raw.get('quote')
        if (not isinstance(quote, dict) or quote.get('unit') != 'platform_credits'
                or type(quote.get('credits')) is not int or quote['credits'] < 0):
            raise ApiError('invalid_platform_quote')
        if platform:
            self._check_platform_quote(quote)
            if not self._platform_quote_valid(quote['credits'], raw.get('billing_mode')):
                raise ApiError('invalid_platform_quote')
            if maximum is not None and quote['credits'] > maximum:
                raise ApiError('platform_quote_exceeds_limit')
        elif quote['credits'] != 0:
            # A separate image allowance never authorizes platform credits.
            raise ApiError('platform_credit_authorization_missing')
        if original:
            import original_call_contract as contract
            refs = raw.get('reference_assets')
            if (raw.get('input_contract') != 'video-call-input@2' or raw.get('mode') != 'original_images'
                    or raw.get('motion_asset') is not None or not isinstance(refs, list) or len(refs) != 3):
                raise ApiError('remote_input_mismatch')
            frozen_refs = []
            for i, (item, ref) in enumerate(zip(inputs, refs)):
                expected = body['reference_assets'][i]
                if (not isinstance(ref, dict) or ref.get('picture') != i+1
                        or any(ref.get(k) != expected.get(k) for k in ('asset_id','role','label'))
                        or ref.get('sha256') != item['sha256']):
                    raise ApiError('remote_input_mismatch')
                frozen_refs.append({**expected, 'sha256': item['sha256'],
                                    'mime': item['mime'], 'size_bytes': item['size_bytes']})
            try:
                frozen = contract.original_frozen_input_digest(preview_body, frozen_refs)
            except ValueError:
                raise ApiError('remote_input_mismatch') from None
            if raw.get('frozen_input_digest') != frozen:
                raise ApiError('remote_input_mismatch')
            return {'credits': quote['credits'], 'unit': 'platform_credits',
                    'frozen_input_digest': frozen}
        motion = raw.get('motion_asset')
        refs = raw.get('reference_assets')
        if (not isinstance(motion, dict) or motion.get('asset_id') != body['motion_asset_id']
                or motion.get('sha256') != inputs[0]['sha256']
                or not isinstance(refs, list) or len(refs) != len(inputs)-1):
            raise ApiError('remote_input_mismatch')
        for i, item in enumerate(inputs[1:]):
            ref = refs[i]
            if (not isinstance(ref, dict) or ref.get('picture') != i+1
                    or ref.get('asset_id') != body['reference_assets'][i]['asset_id']
                    or ref.get('sha256') != item['sha256']):
                raise ApiError('remote_input_mismatch')
        return {'credits': quote['credits'], 'unit': 'platform_credits'}


    def prepare(self, *, project, request_id, segment_id, prompt, motion_file,
                motion_asset_id, reference_assets, max_platform_credits=None,
                replication_style=None, target_subject=None, delivery_policy=None):
        platform = max_platform_credits is not None
        if platform and (type(max_platform_credits) is not int or max_platform_credits <= 0):
            raise ApiError('invalid_platform_credit_limit')
        if replication_style is not None and replication_style not in ('full_restyle', 'preserve_scene'):
            raise ApiError('invalid_replication_style')
        effective_style = replication_style or 'full_restyle'
        if target_subject is not None:
            if (effective_style != 'preserve_scene' or not isinstance(target_subject, str)
                    or not target_subject.strip() or len(target_subject) > 160
                    or re.search(r'[\x00-\x1f\x7f]', target_subject)):
                raise ApiError('invalid_target_subject')
        if delivery_policy is not None and delivery_policy != 'bounded_retry@1':
            raise ApiError('invalid_delivery_policy')
        project = checked_project(project)
        state_path(project, request_id)
        if (not identifier(segment_id) or not identifier(motion_asset_id)
                or not isinstance(prompt, str) or not prompt.strip() or len(prompt.encode('utf-16-le', errors='surrogatepass'))//2 > 12000
                or re.search(r'[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]', prompt)):
            raise ApiError('invalid_request')
        with rec.project_lock(project):
            authorization = self._platform_authorization() if platform else None
            plan = read_json(project/'edit/production-plan.json')
            if plan.get('schema') != 'vrd-production-plan@2':
                raise ApiError('legacy_plan_requires_revision')
            existing = state_path(project, request_id)
            old = self._load(project, request_id) if existing.exists() else None
            if old is not None and (old['body'].get('prompt') != prompt
                    or old.get('segment_id') != segment_id or old['body'].get('motion_asset_id') != motion_asset_id):
                raise ApiError('request_id_conflict')
            binding = self._binding(project, plan, segment_id, prompt, motion_file, reference_assets)
            segment = next(s for s in plan['segments'] if s['id'] == segment_id)
            from reference_review import valid_slots
            if (not valid_slots(reference_assets, effective_style, target_subject)
                    or effective_style != segment.get('replication_style', 'full_restyle')
                    or target_subject != segment.get('target_subject')
                    or len(reference_assets) != len(segment['references'])):
                raise ApiError('plan_reference_mismatch')
            motion = local_file(project, motion_file)
            motion_sha = rec.sha256_file(motion)
            motion_status = (
                self.transport.uploaded_asset_status(motion_asset_id, 'video', motion_sha)
                if hasattr(self.transport, 'uploaded_asset_status')
                else ('match' if not hasattr(self.transport, 'uploaded_asset_matches')
                      or self.transport.uploaded_asset_matches(motion_asset_id, 'video', motion_sha)
                      else 'unknown')
            )
            if motion_status == 'mismatch':
                raise ApiError('motion_asset_content_mismatch')
            if motion_status == 'unknown' and _is_local_placeholder_asset_id(project, motion_asset_id):
                raise ApiError('motion_asset_not_uploaded')
            inputs = [{'file': motion.relative_to(project).as_posix(), 'sha256': motion_sha}]
            refs = []
            for ref, planned in zip(reference_assets, segment['references']):
                if (not isinstance(ref, dict) or set(ref) != {'asset_id','role','label','file'}
                        or not identifier(ref.get('asset_id')) or ref.get('role') != planned['role']
                        or planned.get('asset_id') not in (None, ref['asset_id'])
                        or not isinstance(ref.get('label'), str) or not ref['label'].strip()
                        or len(ref['label']) > 80 or re.search(r'[\x00-\x1f\x7f]', ref['label'])):
                    raise ApiError('plan_reference_mismatch')
                file = local_file(project, ref['file'])
                sha = rec.sha256_file(file)
                if sha != planned['sha256']:
                    raise ApiError('plan_reference_mismatch')
                inputs.append({'file': file.relative_to(project).as_posix(), 'sha256': sha})
                refs.append({k: ref[k] for k in ('asset_id','role','label')})
            body = {'motion_asset_id': motion_asset_id, 'reference_assets': refs, 'prompt': prompt,
                    'duration': segment['request_duration_s'], 'request_id': request_id, 'max_credits': 0}
            if replication_style is not None:
                body['replication_style'] = replication_style
            if target_subject is not None:
                body['target_subject'] = target_subject
            if delivery_policy is not None:
                body['delivery_policy'] = delivery_policy
            preview = None
            if old is not None:
                candidate_body = {**body, 'max_credits': old['body'].get('max_credits')}
                if (old.get('schema') != 'vrd-lampstage-call@2' or old['body'] != candidate_body
                        or old['inputs'] != inputs or any(old.get(k) != v for k, v in binding.items())
                        or old.get('budget_unit') != ('platform_credits' if platform else self._legacy_unit)
                        or platform and old['body']['max_credits'] > max_platform_credits):
                    raise ApiError('request_id_conflict')
                return self._summarize(old)
            if platform:
                preview = self._preview(body, inputs, platform=True, maximum=max_platform_credits)
                # Freeze the actual quote, not a larger user cap, so a server-side price race
                # cannot consume more than the amount this request reserves locally.
                body['max_credits'] = preview['credits']
            record = {'schema': 'vrd-lampstage-call@2', 'request_id': request_id, 'segment_id': segment_id,
                      'attempt_id': 'ls-'+rec.canonical_hash({'project': plan['project_id'],
                          'revision': plan['revision_id'], 'request': request_id})[:32],
                      'body': body, 'request_sha256': rec.canonical_hash(body), 'inputs': inputs,
                      'plan_sha256': rec.canonical_hash(plan),
                      'plan_context_sha256': validate_plan.plan_context_sha256(plan, segment_id),
                      'state': 'prepared', 'budget_unit': 'platform_credits' if platform else self._legacy_unit,
                      'created_at': rec.now_iso()}
            record.update(binding)
            if platform:
                record.update(budget_root=str(self.budget_root),
                              budget_authorization_id=authorization['authorization_id'])
            record['preview'] = preview if preview is not None else self._preview(body, inputs)
            self._inputs_unchanged(project, record)
            self._record(project, record)
            return self._summarize(record)


    def submit_platform(self, project, request_id, *, reserve_evidence):
        return self._submit(project, request_id, reserve_evidence=reserve_evidence, platform=True)


    def _submit(self, project, request_id, *, reserve_evidence, legacy_reserve=None, platform=False):
        project = checked_project(project)
        with rec.project_lock(project):
            record = self._load(project, request_id)
            expected_unit = 'platform_credits' if platform else self._legacy_unit
            if record.get('budget_unit', self._legacy_unit) != expected_unit:
                raise ApiError('budget_unit_mismatch')
            if record['state'] != 'prepared':
                return self._summarize(record)
            if record.get('schema') != 'vrd-lampstage-call@2':
                raise ApiError('legacy_plan_requires_revision')
            if not isinstance(reserve_evidence, str) or not reserve_evidence.strip():
                raise ApiError('reservation_evidence_required')
            self._inputs_unchanged(project, record)
            preview = self._preview(record['body'], record['inputs'], platform=platform)
            if (record['body'].get('mode') == 'original_images'
                    and preview.get('frozen_input_digest') != record['preview'].get('frozen_input_digest')):
                raise ApiError('remote_input_mismatch')
            if platform and any(preview.get(key) != record['preview'].get(key)
                                for key in ('credits', 'unit')):
                raise ApiError('platform_quote_changed')
            self._inputs_unchanged(project, record)
            try:
                budget = self._platform_authorization(record) if platform else test_budget.status(self.budget_root)
                if budget['unit'] != expected_unit:
                    raise ApiError('budget_unit_mismatch')
                if not platform and (isinstance(legacy_reserve, bool) or not isinstance(legacy_reserve, (int,float)) or legacy_reserve <= 0):
                    raise ApiError(self._legacy_reservation_error)
                amount = record['body']['max_credits'] if platform else legacy_reserve
                video_units = 3 if record['body'].get('delivery_policy') == 'bounded_retry@1' else 1
                if platform:
                    self._reserve_platform_attempt(record, amount, video_units)
                else:
                    test_budget.reserve_once(self.budget_root, record['attempt_id'], record['request_sha256'], amount, 0,
                                             video_units=video_units)
            except test_budget.BudgetError as exc:
                if exc.code == 'attempt_already_reserved':
                    record['state'] = 'submission_unknown'
                    self._record(project, record)
                    return self._summarize(record)
                if platform and not self._uses_local_budget():
                    # Customer platform credits come from the authenticated
                    # account. A local ledger is consulted only for the
                    # explicitly opted-in bounded-retry attempt cap.
                    raise ApiError(exc.code) from None
                raise ApiError('budget_reservation_failed') from None
            record['budget_root'] = str(self.budget_root)
            record['platform_reserved' if platform else 'legacy_reserved'] = amount
            record['reserve_evidence'] = reserve_evidence
            record['state'] = 'submitting'
            self._record(project, record)
            try:
                raw = self.transport.request('POST', '/video-calls', record['body'])
                record.update(self._observed(raw, record))
            except Exception as error:
                self._observation_failed(record, error)
            self._record(project, record)
            return self._summarize(record)


    def recover(self, project, request_id, *, reconcile=False):
        project = checked_project(project)
        with rec.project_lock(project):
            record = self._load(project, request_id)
            if record['state'] == 'prepared':
                raise ApiError('request_not_submitted')
            known = record.get('video_call_id')
            if known is not None and not identifier(known):
                raise ApiError('invalid_local_record')
            method = 'POST' if reconcile and known else 'GET'
            path = ('/video-calls/'+known+('/reconcile' if reconcile else '')) if known else '/video-calls?'+urlencode({'request_id':request_id})
            try:
                raw = self.transport.request(method, path)
                record.update(self._observed(raw, record, known))
            except Exception as error:
                self._observation_failed(record, error)
            self._record(project, record)
            return self._summarize(record)


    def inspect(self, project, request_id):
        project = checked_project(project)
        with rec.project_lock(project):
            return self._summarize(self._load(project, request_id))


    def download(self, project, request_id):
        """Fetch exact output bytes; completion never implies visual acceptance."""
        self.recover(project, request_id)
        project = checked_project(project)
        with rec.project_lock(project):
            record = self._load(project, request_id)
            if (record.get('state') != 'remote_observed' or record.get('remote_status') != 'completed'
                    or not digest(record.get('output_sha256'))):
                raise ApiError('output_not_ready')
            sha = record['output_sha256']
            dest = project/'candidates'/record['segment_id']/f'{request_id}_{sha[:12]}.mp4'
            if not dest.resolve().is_relative_to(project):
                raise ApiError('invalid_output_path')
            asset_id = 'lampstage-'+record['video_call_id']+'-'+sha[:12]
            if dest.exists():
                if rec.sha256_file(dest) != sha:
                    raise ApiError('existing_output_changed')
                try:
                    metadata = rec.validate_media(dest,'video')
                except ValueError:
                    raise ApiError('invalid_output_media') from None
            else:
                dest.parent.mkdir(parents=True,exist_ok=True)
                with rec.staging_directory(dest.parent, prefix='.download-') as folder:
                    tmp=folder/'output.mp4'
                    self.transport.download(record['video_call_id'],tmp)
                    if rec.sha256_file(tmp) != sha:
                        raise ApiError('output_hash_mismatch')
                    try:
                        metadata=rec.validate_media(tmp,'video')
                    except ValueError:
                        raise ApiError('invalid_output_media') from None
                    if dest.exists():
                        raise ApiError('output_exists')
                    tmp.rename(dest)
            try:
                assets=rec.read(project,'assets')
            except (SystemExit, ValueError, OSError):
                raise ApiError('invalid_local_record') from None
            matching=[a for a in assets if a.get('id') == asset_id]
            if matching and any(a.get('sha256') != sha or a.get('path_or_source') != rec.relpath(project,dest)
                                for a in matching):
                raise ApiError('asset_record_conflict')
            if not matching:
                rec.register_asset(project,dest,asset_id=asset_id,kind='video',role='segment_candidate',
                    origin='generated',parents=[record['request_id']],metadata=metadata | {
                        'provider':'lampstage_single_call','video_call_id':record['video_call_id'],
                        'request_sha256':record['request_sha256'], 'segment_id':record['segment_id']})
            output = {'file_path':str(dest), 'sha256':sha, 'asset_id':asset_id,
                      'size_bytes':dest.stat().st_size, 'media':verified_media(metadata),
                      'candidate_acceptance':'pending_local_review', 'generation_authorized':False}
            workflow = record.get('workflow')
            if isinstance(workflow, dict):
                workflow = dict(workflow)
                workflow.update({'status': 'output_verified',
                                 'output': dict(output) | {'file_path': rec.relpath(project, dest)}})
                record['workflow'] = workflow
                write_json(state_path(project, request_id), record)
            return output
