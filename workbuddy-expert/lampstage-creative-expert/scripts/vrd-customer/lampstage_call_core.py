"""Shared local call state machine; audience-specific persistence is supplied by a facade."""
from __future__ import annotations
import json
import os
from pathlib import Path
import re
import tempfile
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
})


def safe_reasons(value):
    if not isinstance(value, list):
        return []
    return list(dict.fromkeys(reason for reason in value
                              if isinstance(reason, str) and reason in SAFE_REASONS))


class ApiError(Exception):
    def __init__(self, code, status=None, *, reasons=None):
        self.code = code
        self.status = status
        self.reasons = safe_reasons(reasons)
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
    handle, tmp = tempfile.mkstemp(prefix='.write-', suffix='.json', dir=path.parent)
    try:
        with os.fdopen(handle, 'w', encoding='utf-8') as out:
            json.dump(value, out, ensure_ascii=False, allow_nan=False, indent=2)
            out.flush()
            os.fsync(out.fileno())
        os.replace(tmp, path)
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)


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


class CallCore:
    _legacy_unit = None

    def _platform_quote_valid(self, credits, mode):
        return type(credits) is int and credits > 0 and mode == "standard"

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
        if any(e.get('state') in {'submitting','submission_unknown','remote_observed'} for e in events) and r['state'] == 'prepared':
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
        except ValueError as exc:
            allowed = {'legacy_plan_requires_revision', 'unsupported_origin', 'project_identity_mismatch',
                       'source_binding_mismatch', 'source_review_incomplete', 'guide_binding_mismatch',
                       'prompt_review_mismatch', 'plan_reference_mismatch', 'reference_binding_mismatch',
                       'plan_review_missing_or_stale', 'dependency_not_ready'}
            raise ApiError(str(exc) if str(exc) in allowed else 'plan_not_ready') from None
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
                    'billing_mode': raw.get('billing_mode'),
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
        result = {'credits': quote['credits'], 'unit': 'platform_credits'}
        if raw.get('billing_mode') in ('standard', 'internal_test'):
            result['billing_mode'] = raw['billing_mode']
        return result


    def prepare(self, *, project, request_id, segment_id, prompt, motion_file,
                motion_asset_id, reference_assets, max_platform_credits=None, delivery_policy=None):
        platform = max_platform_credits is not None
        if platform and (type(max_platform_credits) is not int or max_platform_credits <= 0):
            raise ApiError('invalid_platform_credit_limit')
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
            if not isinstance(reference_assets, list) or len(reference_assets) != len(segment['references']):
                raise ApiError('plan_reference_mismatch')
            motion = local_file(project, motion_file)
            inputs = [{'file': motion.relative_to(project).as_posix(), 'sha256': rec.sha256_file(motion)}]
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
                                for key in ('credits', 'unit', 'billing_mode')):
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
                with tempfile.TemporaryDirectory(prefix='.download-',dir=dest.parent) as folder:
                    tmp=Path(folder)/'output.mp4'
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


