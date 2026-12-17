#!/usr/bin/env python3
"""Estimate affected segments for a proposed variant without creating one.

This checks declared structure and evidence references only. It never reads media,
copies parent records, accepts QA, approves spend, or authorizes generation.
"""
from __future__ import annotations

import argparse
import copy
import json
from pathlib import Path
import re


SHA256 = re.compile(r'[0-9a-f]{64}\Z')
DISPOSITIONS = {'compatible', 'adapted', 'omitted', 'unknown'}


def _text(value):
    return isinstance(value, str) and bool(value.strip())


def _evidence(value, *, allow_empty=False):
    return (isinstance(value, list) and (allow_empty or bool(value))
            and all(_text(item) for item in value))


def _identifier(value):
    return isinstance(value, str) and 0 < len(value) <= 256 and bool(value.strip())


def fixed_reference_keys(before, after, kind):
    # 静态参考只约束外观。仅在完整新旧计划证明其未变化时，才可排除这条传播路径。
    if (kind != 'local_edit' or not isinstance(before, dict) or not isinstance(after, dict)
            or before.get('schema') != 'vrd-production-plan@2'
            or before.get('plan_origin') != {'kind': 'reference_analysis'}
            or {k:v for k,v in before.items() if k!='segments'} != {k:v for k,v in after.items() if k!='segments'}):
        return set()
    first, second = before.get('segments'), after.get('segments')
    if not isinstance(first,list) or not isinstance(second,list) or len(first)!=len(second):
        return set()
    can_skip, forbidden, owners = set(), set(), {}
    for old, new in zip(first,second):
        if not isinstance(old, dict) or not isinstance(new, dict):
            return set()
        diff = {k for k in set(old)|set(new) if k not in old or k not in new or old[k]!=new[k]}
        if diff - {'prompt','guide_spec','camera'}:
            return set()
        refs = old.get('references')
        # 显式声明每镜的接续关系，空数组表示独立。零散旧工程保持旧策略。
        if not isinstance(refs,list) or not isinstance(old.get('continuity_from'),list):
            return set()
        for ref in refs:
            if not isinstance(ref,dict):
                return set()
            asset, digest = ref.get('asset_id'), ref.get('sha256')
            if not _identifier(asset) or not isinstance(digest,str) or not SHA256.fullmatch(digest):
                return set()
            if owners.setdefault(asset,digest) != digest:
                return set()
            keys = {('asset',asset),('sha',digest)}
            if ref.get('role') in ('character','product') and 'from_segment' not in ref and 'tail_source' not in ref:
                can_skip.update(keys)
            else:
                forbidden.update(keys)
    return can_skip-forbidden


def neighbor_review(plan, affected):
    # 只标出需重看拼接的附近镜头，不自动重做，也不继承原审核。
    order=[s['id'] for s in plan['segments']]
    todo=set(affected)
    return [key for i,key in enumerate(order) if key not in todo and
            ((i and order[i-1] in todo) or (i+1<len(order) and order[i+1] in todo))]


def dependency_closure(plan, seeds, locked_segments=(), *, fixed_keys=()):
    """Compute structural impact only, without reading assets or approving reuse."""
    codes = []
    result = {'ok': False, 'affected_segments': [], 'reusable_segments': [],
              'conflicts': [], 'errorcodes': codes, 'generation_authorized': False}

    def fail(code):
        if code not in codes:
            codes.append(code)

    if not isinstance(plan, dict):
        fail('plan_object_required')
        return result
    if plan.get('schema') not in ('vrd-production-plan@1', 'vrd-production-plan@2'):
        fail('unsupported_plan_schema')
    v2 = plan.get('schema') == 'vrd-production-plan@2'
    original = plan.get('plan_origin') == {'kind': 'original_script'}
    segments = plan.get('segments')
    if not isinstance(segments, list) or not segments:
        fail('segments_required')
        return result
    ids, seen = [], set()
    for segment in segments:
        if not isinstance(segment, dict) or not _identifier(segment.get('id')):
            fail('invalid_segment')
            continue
        sid = segment['id']
        if sid in seen:
            fail('duplicate_segment')
            continue
        ids.append(sid)
        seen.add(sid)
    if codes:
        return result

    def checked_ids(value, *, empty_ok):
        if not isinstance(value, (list, tuple)) or (not empty_ok and not value):
            fail('invalid_impact_ids')
            return set()
        if any(not _identifier(sid) for sid in value):
            fail('invalid_impact_ids')
            return set()
        if len(set(value)) != len(value):
            fail('duplicate_impact_id')
        if any(sid not in seen for sid in value):
            fail('unknown_segment')
        return set(value) & seen

    seed_set = checked_ids(seeds, empty_ok=True)
    lock_set = checked_ids(locked_segments, empty_ok=True)
    if codes:
        return result

    edges = {sid: set() for sid in ids}
    shared = {}
    mapping_unknown = False
    for segment in segments:
        sid = segment['id']
        parent = segment.get('start_from_segment')
        if parent is not None:
            if not _identifier(parent) or parent not in seen or ids.index(parent) >= ids.index(sid):
                fail('dependency_order')
                if v2:
                    mapping_unknown = True
            else:
                edges[parent].add(sid)
        if not v2:
            continue
        continuity = segment.get('continuity_from', [])
        if not isinstance(continuity, list) or any(not _identifier(x) or x not in seen or x == sid for x in continuity):
            mapping_unknown = True
        else:
            for predecessor in continuity:
                edges[predecessor].add(sid)
        facts = segment.get('fact_ids' if original else 'product_fact_ids', [])
        if not isinstance(facts, list) or any(not _identifier(x) for x in facts):
            mapping_unknown = True
        elif not original:
            for fact in facts:
                shared.setdefault(('fact', fact), set()).add(sid)
        refs = segment.get('references')
        if not isinstance(refs, list):
            mapping_unknown = True
            continue
        for ref in refs:
            if not isinstance(ref, dict):
                mapping_unknown = True
                continue
            if 'from_segment' in ref:
                source = ref['from_segment']
                if not _identifier(source) or source not in seen or source != parent:
                    mapping_unknown = True
                # A pure placeholder gets its edge from start_from_segment.
                if not any(key in ref for key in ('asset_id', 'file', 'sha256', 'review', 'tail_source')):
                    continue
            asset = ref.get('asset_id')
            sha = ref.get('sha256')
            if 'file' in ref and (not _text(ref['file']) or len(ref['file']) > 4096):
                mapping_unknown = True
            if 'asset_id' in ref and not _identifier(asset):
                mapping_unknown = True
            if 'sha256' in ref and (not isinstance(sha, str) or not SHA256.fullmatch(sha)):
                mapping_unknown = True
            if asset is None and sha is None:
                mapping_unknown = True
            if asset is not None and _identifier(asset):
                shared.setdefault(('asset', asset), set()).add(sid)
            if isinstance(sha, str) and SHA256.fullmatch(sha):
                shared.setdefault(('sha', sha), set()).add(sid)
    if mapping_unknown:
        fail('dependency_mapping_unknown')
        result['affected_segments'] = ids[:]
        for sid in ids:
            if sid in lock_set:
                result['conflicts'].append({'code': 'locked_segment_conflict', 'segment_id': sid})
                fail('locked_segment_conflict')
        return result
    if codes:
        return result
    # Original revisions compare every bound fact and shot explicitly. A shared
    # unchanged picture/fact does not make an independent script edit contagious.
    for key, members in (() if original else shared.items()):
        if key in fixed_keys:
            continue
        for sid in members:
            edges[sid].update(members - {sid})
    affected = set(seed_set)
    pending = list(seed_set)
    while pending:
        for child in edges[pending.pop()]:
            if child not in affected:
                affected.add(child)
                pending.append(child)
    result['affected_segments'] = [sid for sid in ids if sid in affected]
    result['reusable_segments'] = [sid for sid in ids if sid not in affected]
    for sid in ids:
        if sid in affected and sid in lock_set:
            result['conflicts'].append({'code': 'locked_segment_conflict', 'segment_id': sid})
            fail('locked_segment_conflict')
    result['ok'] = not codes
    return result


def assess(plan: dict, change: dict, *, fixed_keys=()) -> dict:
    """Return a read-only estimate; all approval and reuse claims remain unverified."""
    codes = []

    def fail(code):
        if code not in codes:
            codes.append(code)

    result = {
        'schema': 'vrd-variant-impact@1', 'ok': False,
        'affected_segments': [], 'reusable_segments': [], 'conflicts': [],
        'errorcodes': codes, 'generation_authorized': False,
        'candidate_reuse_requires_hash_review': True, 'parent': None,
        'note': ('Structural impact estimate only; no variant has been created. '
                 'Reusable segments are candidates requiring hash review; parent QA, '
                 'acceptance, approval, cost, and delivery state are not inherited.'),
    }
    if not isinstance(plan, dict):
        fail('plan_object_required')
        return result
    v2 = plan.get('schema') == 'vrd-production-plan@2'
    if plan.get('schema') not in ('vrd-production-plan@1', 'vrd-production-plan@2'):
        fail('unsupported_plan_schema')
    segments = plan.get('segments')
    if not isinstance(segments, list) or not segments:
        fail('segments_required')
        segments = []
    ids, seen, dependencies = [], set(), {}
    for segment in segments:
        if not isinstance(segment, dict) or not _text(segment.get('id')):
            fail('invalid_segment')
            continue
        sid = segment['id']
        if sid in seen:
            fail('duplicate_segment')
            continue
        dependency = segment.get('start_from_segment')
        if dependency is not None:
            if not _text(dependency) or dependency not in seen:
                fail('dependency_order')
            else:
                dependencies[sid] = dependency
        ids.append(sid)
        seen.add(sid)

    if not isinstance(change, dict):
        fail('change_object_required')
        return result
    parent = change.get('parent')
    if not isinstance(parent, dict):
        fail('parent_required')
    else:
        if not _text(parent.get('project_id')):
            fail('parent_project_id_required')
        accepted_segments = v2 and parent.get('kind') == 'accepted_segments'
        if accepted_segments:
            if not _text(parent.get('revision_id')):
                fail('parent_revision_id_required')
            sha = parent.get('plan_sha256')
            if not isinstance(sha, str) or not SHA256.fullmatch(sha):
                fail('parent_plan_hash_required')
        else:
            if v2 and parent.get('kind') not in (None, 'accepted_delivery'):
                fail('parent_kind_invalid')
            sha = parent.get('delivery_sha256')
            if not isinstance(sha, str) or not SHA256.fullmatch(sha):
                fail('parent_delivery_hash_required')
            if not _evidence(parent.get('acceptance_evidence')):
                fail('parent_acceptance_evidence_required')
        if not any(code.startswith('parent_') for code in codes):
            if accepted_segments:
                result['parent'] = {key: parent[key] for key in
                                    ('kind', 'project_id', 'revision_id', 'plan_sha256')}
            else:
                safe_parent = {
                    'project_id': parent['project_id'],
                    'delivery_sha256': parent['delivery_sha256'],
                    'acceptance_evidence': parent['acceptance_evidence'],
                }
                if v2 and parent.get('kind') == 'accepted_delivery':
                    safe_parent['kind'] = 'accepted_delivery'
                result['parent'] = copy.deepcopy(safe_parent)

    changed = change.get('changed_segments')
    locked = change.get('locked_segments')
    original = plan.get('plan_origin') == {'kind': 'original_script'}
    for value, name, allow_empty in ((changed, 'changed', v2 and (original or change.get('kind') == 'product_swap')),
                                     (locked, 'locked', True)):
        if not isinstance(value, list) or (not allow_empty and not value) or any(not _text(x) for x in value):
            fail(f'{name}_segments_required')
        elif len(set(value)) != len(value):
            fail(f'duplicate_{name}_segment')
        if isinstance(value, list):
            for sid in value:
                if not _text(sid) or sid not in seen:
                    fail('unknown_segment')

    kind = change.get('kind')
    if kind not in ('local_edit', 'product_swap'):
        fail('invalid_change_kind')
    fit = change.get('product_fit')
    product_affected = set()
    if kind == 'product_swap':
        if not isinstance(fit, dict):
            fail('product_fit_required')
        else:
            if not _evidence(fit.get('facts_evidence')):
                fail('product_facts_evidence_required')
            actions = fit.get('actions')
            if not isinstance(actions, list):
                fail('product_actions_required')
            else:
                action_ids = set()
                for action in actions:
                    if not isinstance(action, dict) or not _text(action.get('segment_id')):
                        fail('invalid_product_action')
                        continue
                    sid = action['segment_id']
                    if sid in action_ids:
                        fail('duplicate_product_action')
                    action_ids.add(sid)
                    if sid not in seen:
                        fail('unknown_segment')
                    disposition = action.get('disposition')
                    if not isinstance(disposition, str) or disposition not in DISPOSITIONS:
                        fail('invalid_product_disposition')
                    evidence = action.get('evidence')
                    if not _evidence(evidence, allow_empty=disposition == 'unknown'):
                        fail('compatible_evidence_required' if disposition == 'compatible'
                             else 'product_action_evidence_required')
                    if disposition == 'unknown':
                        fail('product_fit_unknown')
                    if disposition in ('adapted', 'omitted') and sid in seen:
                        product_affected.add(sid)
                if action_ids != seen:
                    fail('product_fit_coverage')

    # On malformed structure the inferred graph is untrustworthy. Report only codes.
    structural = {'plan_object_required', 'unsupported_plan_schema', 'segments_required',
                  'invalid_segment', 'duplicate_segment', 'dependency_order',
                  'change_object_required', 'changed_segments_required',
                  'locked_segments_required', 'duplicate_changed_segment',
                  'duplicate_locked_segment', 'unknown_segment', 'invalid_change_kind'}
    if v2:
        structural.remove('dependency_order')
    if codes and any(code in structural for code in codes):
        return result

    if v2:
        graph = dependency_closure(plan, list(set(changed) | product_affected), locked, fixed_keys=fixed_keys)
        for code in graph['errorcodes']:
            fail(code)
        for key in ('affected_segments', 'reusable_segments', 'conflicts'):
            result[key] = graph[key]
        result['ok'] = not codes
        return result

    affected = set(changed) | product_affected
    # A segment's start state can propagate through arbitrarily many descendants.
    for sid in ids:
        if dependencies.get(sid) in affected:
            affected.add(sid)
    result['affected_segments'] = [sid for sid in ids if sid in affected]
    result['reusable_segments'] = [sid for sid in ids if sid not in affected]
    if isinstance(locked, list):
        for sid in ids:
            if sid in affected and sid in locked:
                result['conflicts'].append({'code': 'locked_segment_conflict', 'segment_id': sid})
                fail('locked_segment_conflict')
    result['ok'] = not codes
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--plan', required=True)
    parser.add_argument('--change', required=True)
    args = parser.parse_args()
    try:
        plan = json.loads(Path(args.plan).read_text(encoding='utf-8'))
        change = json.loads(Path(args.change).read_text(encoding='utf-8'))
        output = assess(plan, change)
    except (OSError, UnicodeError, ValueError):
        output = {'schema': 'vrd-variant-impact@1', 'ok': False,
                  'affected_segments': [], 'reusable_segments': [], 'conflicts': [],
                  'errorcodes': ['unreadable_input'], 'generation_authorized': False,
                  'candidate_reuse_requires_hash_review': True, 'parent': None,
                  'note': 'No variant has been created.'}
    print(json.dumps(output, ensure_ascii=False, indent=2))
    return 0 if output['ok'] else 2


if __name__ == '__main__':
    raise SystemExit(main())
