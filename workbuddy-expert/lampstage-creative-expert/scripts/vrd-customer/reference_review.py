"""参考复刻的可执行观察、动作与独立复核。只核对证据，不替人判断画面。"""
from __future__ import annotations

import argparse
import json
import re
from pathlib import Path

import detect_shots
import vrd_records as rec
import sleeve_motion
import sleeve_bridge

FIELDS = ('actor', 'object', 'before', 'contact', 'direction', 'after', 'support', 'occlusion')
VISUAL = ('product', 'identity', 'scene', 'support', 'continuity')
MODES = ('display', 'entry', 'fold', 'detail', 'occlusion', 'motion')


def text(value):
    return isinstance(value, str) and bool(value.strip())


def valid_slots(refs, style, subject):
    if not isinstance(refs, list) or not refs or not all(isinstance(r, dict) for r in refs):
        return False
    roles = [r.get('role') for r in refs]
    if roles[0] != 'start_state':
        return False
    if style == 'preserve_scene':
        return (len(roles) <= 2 and text(subject) and len(subject.encode('utf-16-le', 'surrogatepass')) <= 320
                and not re.search(r'[\x00-\x1f\x7f]', subject))
    return (style == 'full_restyle' and subject is None and len(roles) in (3, 4)
            and roles[1] in ('character', 'product') and roles[2] in ('product', 'product_detail')
            and (len(roles) == 3 or roles[3] == 'end_state'))


def actions(plan, seg):
    index = {a['id']: a for a in plan['required_actions']}
    return [index[key] for key in seg['required_action_ids']]


def facts(plan, seg):
    return rec.canonical_hash([plan['source']['sha256'], plan['source']['shots'], seg['source_window_s'],
                               seg['observed_frames'], seg['source_fact'], seg['camera'], seg['uncertainties'],
                               actions(plan, seg), plan['source_review']['evidence']])


def load_shots(project, plan):
    import source_bindings as sb
    report = rec.strict_json_loads(sb.bound_bytes(project, plan['source']['shots']))
    shots = report['shots']
    if (report.get('schema') != 'vrd-shot-cuts@1' or report.get('video_sha256') != plan['source']['sha256']
            or report.get('time_basis') != 'decoded_frame_pts' or report.get('interval_convention') != '[start,end)'
            or not isinstance(shots, list) or not shots):
        raise ValueError('shot_report_mismatch')
    cursor, end = 0, 0.0
    for shot in shots:
        times = shot['frame_pts_s']
        if (shot['start_frame'] != cursor or not times or shot['end_frame'] != cursor + len(times)
                or shot['last_frame'] != shot['end_frame'] - 1 or abs(shot['start_s'] - end) > .0005
                or abs(times[0] - shot['start_s']) > .0005 or times[-1] >= shot['end_s']
                or any(x >= y for x, y in zip(times, times[1:]))):
            raise ValueError('shot_report_mismatch')
        cursor, end = shot['end_frame'], shot['end_s']
    if cursor != report['total_frames'] or abs(end - plan['source_duration_s']) > .0005:
        raise ValueError('shot_report_mismatch')
    return shots


def frame_range(shots, seg):
    start, end = seg['source_window_s']
    for shot in shots:
        if start >= shot['start_s'] - .0005 and end <= shot['end_s'] + .0005:
            frames = [shot['start_frame'] + i for i, ts in enumerate(shot['frame_pts_s'])
                      if start - .00000051 <= ts < end - .00000051]
            if frames:
                return frames
    raise ValueError('shot_window_mismatch')


def valid_steps(steps, frames, display=False):
    if (not isinstance(steps, list) or len(steps) != 4
            or any(type(f) is not int or f not in frames for f in steps)):
        return False
    if display or len(frames) < 4:
        return steps == sorted(steps) and steps[0] < steps[-1]
    return steps[0] < steps[1] < steps[2] < steps[3]


def observation_errors(project, plan):
    def error(code, loc):
        return {'code': code, 'location': loc}
    try:
        shots = load_shots(project, plan)
    except (ValueError, TypeError, KeyError, IndexError, AttributeError, OSError):
        return [error('shot_report_mismatch', 'source.shots')]
    issues = []
    brief = plan.get('brief')
    if (not isinstance(brief, dict) or brief.get('mode') not in ('strict', 'adapt')
            or not all(text(brief.get(k)) for k in ('keep', 'protected', 'aspect', 'audio', 'delivery'))
            or not isinstance(brief.get('changes'), list) or not all(text(c) for c in brief['changes'])
            or (brief['mode'] == 'strict' and brief['changes'])
            or not text(plan.get('creator_id'))):
        issues.append(error('reference_brief_required', 'brief'))
    review = plan.get('source_review', {})
    if (not isinstance(review, dict) or review.get('access') != 'playback'
            or (review.get('audio_result') == 'heard' and review.get('audio_played') is not True)
            or not any(isinstance(e, dict) and e.get('kind') == 'frames' for e in review.get('evidence', []))):
        issues.append(error('visual_playback_required', 'source_review'))
    for i, seg in enumerate(plan['segments']):
        loc = f'segments[{i}]'
        if not isinstance(seg, dict):
            continue
        try:
            violations = detect_shots.check_plan_against_shots({**plan, 'segments': [seg]}, shots)
            for detail in violations:
                issues.append({**error('shot_observation_invalid', loc), 'detail': detail, 'segment_id': seg['id']})
            if violations:
                continue
            if not valid_slots(seg['references'], seg.get('replication_style', 'full_restyle'), seg.get('target_subject')):
                issues.append(error('plan_reference_mismatch', loc + '.references'))
            if (seg.get('method') not in MODES or not text(seg.get('reason'))
                    or not isinstance(seg.get('changes'), list)
                    or any(c not in brief['changes'] for c in seg['changes'])):
                issues.append(error('unapproved_direction', loc + '.changes'))
            if i == 0 and seg['source_window_s'][0] > 0 and not text(brief.get('approved_lead_trim')):
                issues.append(error('leading_trim_not_approved', loc))
            frames = frame_range(shots, seg)
            seen = seg['observed_frames']
            if (frames[0] not in seen or frames[-1] not in seen
                    or not any(f in seen for f in frames[(len(frames)-1)//2:len(frames)//2+1])):
                issues.append(error('shot_landmarks_required', loc + '.observed_frames'))
            prior = -1
            events = actions(plan, seg)
            issue = sleeve_bridge.event_error(seg,events)
            if issue:
                issues.append(error(issue,loc+'.wear_guard.sleeve.bridge'))
            if not events:
                issues.append(error('event_required', loc))
            for action in events:
                obs, steps = action['observation'], action['source_steps']
                a, b = action['source_window_s']
                eligible = frame_range(shots, action)
                width = min(4, len(eligible))
                if (not all(text(obs.get(k)) for k in FIELDS)
                        or not valid_steps(steps, eligible, seg['method'] == 'display')
                        or not set(steps).issubset(seen) or steps[1] <= prior
                        or not any(steps[1] in eligible[j:j+width] and set(eligible[j:j+width]).issubset(seen)
                                   for j in range(len(eligible)-width+1))
                        or not seg['source_window_s'][0] <= a < b <= seg['source_window_s'][1]):
                    issues.append(error('event_observation_invalid', loc + '.' + action['id']))
                prior = steps[1]
        except (KeyError, ValueError, TypeError, IndexError, AttributeError):
            issues.append(error('event_observation_invalid', loc))
    return issues


def event_signature(plan, seg):
    return [{'id': a['id'], **{k: a['observation'][k] for k in FIELDS}} for a in actions(plan, seg)]


def worn_reference(seg, ref):
    """同一张穿着细节图作为起拉前的证据，不能用平铺图或尾图拼凑。"""
    rules = seg.get('part_states')
    return (ref.get('role') == 'product_detail' and isinstance(rules, dict)
            and any(isinstance(r, dict) and 'opening' in r for r in rules.values()))


def cue_text(cue):
    return '，'.join(cue[k] for k in ('before', 'contact', 'after'))


def valid_cues(seg, prompt=None):
    cues = seg.get('action_cues')
    ids = seg.get('required_action_ids')
    if (not isinstance(cues, list) or not cues or not isinstance(ids, list)
            or not all(isinstance(c, dict) and text(c.get('id')) for c in cues)
            or [c['id'] for c in cues] != ids or len(set(ids)) != len(ids)):
        return False
    offset = 0
    for cue in cues:
        if (not all(text(cue.get(k)) for k in ('before', 'contact', 'after'))
                or cue['before'].strip() == cue['after'].strip()):
            return False
        if prompt is not None:
            phrase = cue_text(cue)
            start = prompt.find(phrase, offset)
            if start < 0:
                return False
            offset = start + len(phrase)
    return True


def _fold_term(value):
    import unicodedata
    return ''.join(ch for ch in unicodedata.normalize('NFKC',value).casefold() if ch.isalnum())


def scope_error(seg, prompt=None):
    """只限制本镜送出的文字，商品事实、原片观察和原图都保留。"""
    import review_contract as rc
    if 'product_scope' not in seg:
        return 'product_scope_required' if sleeve_bridge.bridge(seg) is not None else None
    scope = seg['product_scope']
    if (not isinstance(scope,dict) or set(scope)!={'exclude_terms'}
            or not needs_product_comparison(seg) or not rc.valid_structure_regions(seg['structure_regions'])):
        return 'invalid_product_scope'
    terms = scope['exclude_terms']
    if not isinstance(terms,list) or not terms or not all(text(term) for term in terms):
        return 'invalid_product_scope'
    keys = {_fold_term(term) for term in terms}
    if '' in keys or len(keys)!=len(terms):
        return 'invalid_product_scope'
    if prompt is not None:
        # 同时检查图注，避免手写提示词删了冲突词，传给平台的标签却仍有它。
        refs = seg.get('references')
        if not isinstance(refs,list) or not all(isinstance(r,dict) for r in refs):
            return 'invalid_product_scope'
        labels = [r.get('label','') for r in refs]
        if not all(isinstance(s,str) for s in labels):
            return 'invalid_product_scope'
        for line in [prompt,*labels]:
            folded = _fold_term(line)
            if any(key in folded for key in keys):
                return 'product_scope_conflict'
    return None


def scoped_changes(seg):
    problem = scope_error(seg)
    if problem:
        raise ValueError(problem)
    if 'product_scope' not in seg:
        return seg['changes']
    terms = [_fold_term(t) for t in seg['product_scope']['exclude_terms']]
    return [line for line in seg['changes'] if not any(t in _fold_term(line) for t in terms)]


def prompt_for(plan, seg):
    # 只把当单的镜头、动作和已授权的变化写入正向提示词。
    labels = '，'.join(f"<Picture {i}>为{r['label']}" for i, r in enumerate(seg['references'], 1))
    clauses = ['<Video 1>提供运动节奏', labels, seg['camera'], *scoped_changes(seg)]
    if 'action_cues' in seg:
        if not valid_cues(seg):
            raise ValueError('invalid_action_cues')
        clauses.extend(cue_text(c) for c in seg['action_cues'])
    else:
        for e in event_signature(plan, seg):
            clauses.append('{actor}操作{object}，起初{before}，{contact}，{direction}，最后{after}，{support}'.format(**e))
    if 'wear_guard' in seg:
        clauses.extend(seg['wear_guard'][k] for k in ('contact_rule', 'periphery_rule'))
        if sleeve_motion.path(seg):
            error = sleeve_motion.plan_error(seg)
            if error:
                raise ValueError(error)
            clauses.append(sleeve_motion.instruction(sleeve_motion.path(seg)))
    if 'part_states' in seg:
        import review_contract as rc
        if not rc.valid_part_states(seg):
            raise ValueError('invalid_part_states')
        clauses.extend(rule['instruction'] for rule in seg['part_states'].values()
                       if 'action_cues' not in seg or not any(rule['instruction'] in c for c in clauses))
    prompt = '。'.join(clauses) + '。'
    problem = scope_error(seg,prompt)
    if problem:
        raise ValueError(problem)
    return prompt


def needs_product_comparison(seg):
    """结构敏感的全替换镜头在付费前先比商品，其他模式沿用原审核。"""
    return seg.get('replication_style') == 'full_restyle' and 'structure_regions' in seg


def product_comparison_valid(project, seg, record, *, errors=None):
    """核验独立观察的原商品、实际图序和可见结构覆盖，不代替视觉判断。"""
    import source_bindings as sb
    try:
        comparison = record['product_comparison']
        anchor = comparison['asset_id']
        if not sb.identifier(anchor):
            return False
        assets = [a for a in sb.read_rows(project, 'assets') if a['id'] == anchor]
        if len(assets) != 1:
            return False
        asset = assets[0]
        if (asset['role'] != 'product' or asset['kind'] != 'image' or asset['origin'] != 'supplied'
                or asset.get('parents') or asset['sha256'] != comparison['sha256']):
            return False
        photo = sb.bound_file(project, {'file': asset['path_or_source'], 'sha256': asset['sha256']})
        rec.validate_media(photo, 'image')
        features = comparison['features']
        slots = comparison['slot_reviews']
        if (not isinstance(features, dict) or not features or not isinstance(slots, list)
                or not set(seg['structure_regions']).issubset(features)
                or not all(text(name) and text(fact) for name, fact in features.items())
                or len(slots) != len(seg['references'])):
            return False
        visible, initial, worn = set(), set(), set()
        rules = seg.get('part_states', {})
        for ref, slot in zip(seg['references'], slots):
            checks = slot['checks']
            if (slot['role'] != ref['role'] or slot['sha256'] != ref['sha256']
                    or not isinstance(checks, dict) or checks.keys() != features.keys()):
                return False
            matched = set()
            for name, decision in checks.items():
                if decision['result'] not in ('match', 'not_visible') or not text(decision['reason']):
                    return False
                if decision['result'] == 'match':
                    matched.add(name)
                if name in rules:
                    rule = rules[name]
                    # 商品款式可以一致，展示位置却可能与动作冲突。尾态仅允许出现在尾图。
                    if decision['result'] == 'not_visible':
                        ok = decision.get('phase') == 'hidden' and decision.get('count', -1) is None
                    else:
                        phase = 'after' if ref['role'] == 'end_state' else 'before'
                        if rule['action_id'] is None:
                            phase = 'fixed'
                        ok = (decision.get('phase') == phase and type(decision.get('count')) is int
                              and decision['count'] == rule['count'])
                        if ok and ref['role'] not in ('character', 'end_state'):
                            initial.add(name)
                    if ref['role'] == 'product_detail' and 'opening' in rule:
                        ok = (ok and decision['result'] == 'match' and decision.get('edge') == 'open'
                              and decision.get('lining') == rule['opening']['lining']
                              and type(decision.get('position_pct')) is int and decision['position_pct'] == 0)
                    if not ok:
                        if errors is not None:
                            errors.append({'code': 'part_reference_conflict',
                                           'location': f"{seg['id']}.{slot['role']}.{name}"})
                        return False
            # 人脸照不要求展示商品，也不能单靠它证明服装结构。
            if ref['role'] != 'character':
                if not matched:
                    return False
                visible.update(matched)
                if ref['role'] in ('start_state','end_state') or sleeve_bridge.middle(seg,ref) or worn_reference(seg,ref):
                    worn.update(matched)
        if 'product_scope' in seg:
            review = record.get('product_scope_review')
            if (scope_error(seg) or not isinstance(review,dict)
                    or review.get('exclude_terms')!=seg['product_scope']['exclude_terms']
                    or review.get('regions')!=sorted(seg['structure_regions'])
                    or not set(seg['structure_regions']).issubset(worn)
                    or not text(review.get('observed')) or len(review['observed'].strip())<6):
                if errors is not None:
                    errors.append({'code':'product_scope_review_required','location':seg['id']})
                return False
        if initial != rules.keys():
            if errors is not None:
                errors.append({'code': 'part_reference_unverified', 'location': seg['id']})
            return False
        return visible == features.keys()
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        return False


def independent(project, plan, seg, row, *, candidate=False, errors=None):
    """观察文件由不同审阅人填写。拒绝复用错片、错稿或含未解分歧的结论。"""
    import source_bindings as sb
    try:
        record = rec.strict_json_loads(sb.bound_bytes(project, row['observation']))
        reviewer = row['reviewer']['id'].strip()
        if (not text(reviewer) or reviewer.casefold() == plan['creator_id'].strip().casefold()
                or record['observer'] != reviewer or record['segment_id'] != seg['id']
                or record['source_sha256'] != plan['source']['sha256'] or record['uncertainties'] != []
                or record['access'] not in ('frames', 'playback') or record['isolated'] is not True
                or record['changes'] != seg['changes'] or record['source_events'] != event_signature(plan, seg)
                or record['observed_events'] != record['source_events'] or record['additional_events'] != []
                or not any(e.get('kind') == 'frames' for e in row['evidence'])):
            return False
        if candidate:
            return (record['candidate_sha256'] == row['sha256'] and record['blind_first'] is True
                    and all(record['visual'].get(k) == 'pass' for k in VISUAL)
                    and record['steps'] == [c['steps'] for c in row['action_checks']])
        if ('action_cues' in seg and record.get('action_cues') != seg['action_cues']):
            if errors is not None:
                errors.append({'code': 'action_cue_review_required', 'location': seg['id']})
            return False
        if ('part_states' in seg and
                rec.canonical_hash(record.get('part_states')) != rec.canonical_hash(seg['part_states'])):
            if errors is not None:
                errors.append({'code': 'part_state_review_required', 'location': seg['id']})
            return False
        if 'wear_guard' in seg:
            guard = seg['wear_guard']
            check = record.get('wear_check')
            if (not isinstance(check, dict) or check.get('framing') != guard['framing']
                    or check.get('contact_xywh') != guard['contact_xywh']
                    or not all(text(check.get(key)) for key in ('contact', 'periphery'))
                    or check['contact'].strip() == check['periphery'].strip()):
                if errors is not None:
                    errors.append({'code':'wear_plan_review_required','location':seg['id']})
                return False
            rule = sleeve_motion.path(seg)
            if rule and not sleeve_motion.independent(rule,check):
                if errors is not None:
                    errors.append({'code':'sleeve_independent_review_required','location':seg['id']})
                return False
        if needs_product_comparison(seg) and not product_comparison_valid(project, seg, record, errors=errors):
            if errors is not None:
                errors.append({'code': 'product_comparison_required', 'location': seg['id']})
            return False
        prompt = sb.fold_prompt_whitespace(sb.prompt_text(project, seg))
        excerpts = record['instruction_excerpts']
        if (not isinstance(excerpts, list) or len(excerpts) != len(record['source_events'])
                or not all(text(e) for e in excerpts)):
            return False
        offset = 0
        for excerpt in excerpts:
            excerpt = sb.fold_prompt_whitespace(excerpt)
            offset = prompt.index(excerpt, offset) + len(excerpt)
        return (record['prompt_sha256'] == seg['prompt']['sha256']
                and record['reference_sha256'] == [r['sha256'] for r in seg['references']]
                and record['start_matches'] is True and record['product_matches'] is True
                and record['support_matches'] is True)
    except (KeyError, ValueError, OSError, TypeError, IndexError, AttributeError):
        return False


def image_identity(plan, seg, ref, frames):
    frame = frames[0 if ref['role'] == 'start_state' else -1]
    if sleeve_bridge.middle(seg,ref):
        frame=sleeve_bridge.bridge(seg)['source_frame']
        if frame not in frames:
            raise ValueError('bridge_source_frame_required')
    elif worn_reference(seg, ref):
        pulls = {rule['action_id'] for rule in seg['part_states'].values()
                 if 'opening' in rule and rule['action_id'] is not None}
        if len(pulls) != 1:
            raise ValueError('invalid_opening_action')
        event, = [a for a in actions(plan, seg) if a['id'] in pulls]
        frame = event['source_steps'][0]
        if frame not in frames:
            raise ValueError('shot_window_mismatch')
    return {'segment_id': seg['id'], 'role': ref['role'], 'target_sha256': ref['sha256'],
            'source_sha256': plan['source']['sha256'], 'source_window_s': seg['source_window_s'],
            'source_frame': frame,
            **({'sleeve_sha256':rec.canonical_hash(sleeve_motion.path(seg))} if sleeve_motion.path(seg) else {}),
            'observation_sha256': facts(plan, seg)}


def image_evidence(project, plan, seg, ref, grid):
    import source_bindings as sb
    import review_contract as rc
    sb.bound_bytes(project, grid)
    sb.bound_bytes(project, ref)
    frames = frame_range(load_shots(project, plan), seg)
    identity = image_identity(plan, seg, ref, frames)
    for row in reversed(sb.read_rows(project, 'keyframe_comparisons')):
        if (row.get('grid') == grid and row.get('project_id') == plan['project_id']
                and row.get('revision_id') == plan['revision_id']):
            for pair in row['pairs']:
                if all(pair.get(k) == value for k, value in identity.items()):
                    sb.bound_bytes(project, pair)
                    if pair['sha256'] != ref['sha256']:
                        return [grid, rc.evidence_item(project, pair['file'], 'frames')]
            break
    raise ValueError('keyframe_comparison_evidence_required')


def approved_image(project, plan, seg, ref):
    try:
        evidence = ref['review']['evidence']
        return (ref['review']['verdict'] == 'pass' and ref['review']['sha256'] == ref['sha256']
                and evidence == image_evidence(project, plan, seg, ref, evidence[0]))
    except (KeyError, IndexError, OSError, ValueError, TypeError, AttributeError):
        return False


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='由本单动作生成待审提示词，不写入项目。')
    parser.add_argument('--project', required=True, type=Path)
    parser.add_argument('--segment-id', required=True)
    args = parser.parse_args()
    plan = rec.read_json_object(args.project / 'edit/production-plan.json')
    segment = next(s for s in plan['segments'] if s['id'] == args.segment_id)
    print(json.dumps({'prompt': prompt_for(plan, segment), 'events': event_signature(plan, segment),
                      'generation_authorized': False}, ensure_ascii=False))
