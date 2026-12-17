#!/usr/bin/env python3
"""Read-only, fail-closed delivery assessment for a local assembled video.

QA contract: records/qa.jsonl contains independent events with scope technical,
visual, action, audio, playback, or user_acceptance; asset_sha256 binds each event
to the encoded output. Each passing event needs a reviewer and nonempty local hashed evidence.
The technical evidence is a qa_media.py report.json with matching video hash and
full_decode=pass. A newer event for a scope supersedes every earlier event.
"""
from __future__ import annotations

import argparse
import json
import re
import subprocess
from pathlib import Path

import vrd_records as rec
import action_matrix
import review_contract

DIMENSIONS = ('technical', 'visual', 'action', 'audio', 'playback')
HASH = re.compile(r'^[0-9a-f]{64}$')


def _local(project: Path, name: object) -> Path | None:
    if not isinstance(name, str) or not name.strip():
        return None
    path = (project / name).resolve()
    return path if path.is_relative_to(project) and path.is_file() else None


def _json(path: Path) -> dict:
    value = json.loads(path.read_text(encoding='utf-8'))
    if not isinstance(value, dict):
        raise ValueError('expected JSON object')
    return value


def _qa(project: Path) -> list[dict]:
    path = project / 'records/qa.jsonl'
    if not path.is_file():
        return []
    rows = []
    for number, line in enumerate(path.read_text(encoding='utf-8').splitlines(), 1):
        if not line.strip():
            continue
        try:
            row = json.loads(line)
            if not isinstance(row, dict):
                raise ValueError('expected JSON object')
        except ValueError as exc:
            raise ValueError(f'invalid_qa_record:{number}: {exc}') from exc
        rows.append(row)
    return rows


def _evidence(project: Path, event: dict):
    return review_contract.evidence_snapshots(project, event)


def _brief_no_audio(project: Path) -> bool:
    path = project / 'BRIEF.md'
    if not path.is_file():
        return False
    try:
        lines = path.read_text(encoding='utf-8').splitlines()
    except (OSError, UnicodeError):
        return False
    for line in lines:
        if re.search(r'^\s*[-*]?\s*(?:声音|音频|audio)\s*[:：]', line, re.I):
            value = re.split(r'[:：]', line, maxsplit=1)[-1].strip().lower()
            return value in ('无', '无音频', '不需要音频', 'none', 'no audio', 'silent')
    return False


def _technical_report(project: Path, snapshots, sha: str, video_rel: str, frames: int) -> bool:
    for snapshot in snapshots:
        if snapshot.path.name != 'report.json':
            continue
        report = review_contract.snapshot_report(snapshot)
        if report is None:
            continue
        if (report.get('video') == video_rel and report.get('sha256') == sha
                and report.get('full_decode') == 'pass'
                and type(report.get('frames_decoded')) is int
                and report['frames_decoded'] == frames
                and report['frames_decoded'] > 0
                and report.get('pts_irregular_deltas') == []
                and review_contract.snapshots_current([snapshot])):
            return True
    return False


def _assess(project: Path, video: str) -> dict:
    """Return a status document; never write to the project or infer acceptance."""
    project = Path(project).resolve()
    result = {'label': 'preview', 'accepted_by_user': False, 'video': video,
              'sha256': None, 'reviews': {}, 'errors': []}
    errors = result['errors']
    path = _local(project, video)
    if path is None:
        errors.append({'code': 'missing_or_external_video'})
        return result
    video_rel = path.relative_to(project).as_posix()
    result['video'] = video_rel
    try:
        sha = rec.sha256_file(path)
        result['sha256'] = sha
        manifest = _json(Path(str(path) + '.manifest.json'))
    except (OSError, ValueError):
        errors.append({'code': 'missing_or_invalid_manifest'})
        return result
    if manifest.get('output') != video_rel or manifest.get('sha256') != sha:
        errors.append({'code': 'manifest_output_mismatch'})
    if manifest.get('label') != 'candidate' or manifest.get('review_contract') != review_contract.CONTRACT:
        errors.append({'code': 'preview_or_legacy_manifest'})
    if manifest.get('inputs_changed_during_assembly') is not False or manifest.get('coverage_errors') != []:
        errors.append({'code': 'assembly_not_complete'})
    edl = _local(project, manifest.get('edl_file', 'edit/edl.json'))
    if edl is None or manifest.get('edl_sha256') != rec.sha256_file(edl):
        errors.append({'code': 'edl_changed_or_missing'})
    mapping = manifest.get('mapping')
    if not isinstance(mapping, list) or not mapping:
        errors.append({'code': 'missing_mapping'})
    else:
        cursor = 0
        for index, item in enumerate(mapping):
            if not isinstance(item, dict):
                errors.append({'code': 'invalid_mapping', 'index': index})
                continue
            source = _local(project, item.get('file'))
            if (source is None or not HASH.fullmatch(str(item.get('file_sha256', '')))
                    or rec.sha256_file(source) != item['file_sha256']):
                errors.append({'code': 'source_changed_or_missing', 'index': index})
            if item.get('accepted_review') is not True:
                errors.append({'code': 'unaccepted_segment', 'index': index})
            interval = item.get('output_frames')
            if not review_contract.frame_window(interval) or interval[0] != cursor:
                errors.append({'code': 'invalid_output_frame_mapping', 'index': index})
            else:
                cursor = interval[1]
        if type(manifest.get('frames')) is not int or manifest['frames'] != cursor:
            errors.append({'code': 'output_frame_count_mismatch'})
    audio = manifest.get('audio')
    if not isinstance(audio, dict):
        errors.append({'code': 'missing_audio_manifest'})
    elif audio.get('mode') == 'source_copy':
        source = _local(project, audio.get('source'))
        if source is None or audio.get('source_sha256') != rec.sha256_file(source):
            errors.append({'code': 'audio_source_changed_or_missing'})
    elif audio.get('mode') not in ('silent', 'none', 'candidate_concat'):
        errors.append({'code': 'invalid_audio_mode'})
    try:
        qa = _qa(project)
    except (OSError, ValueError):
        errors.append({'code': 'invalid_qa_record'})
        return result
    try:
        plan = review_contract.read_plan(project)
    except (OSError, ValueError):
        errors.append({'code': 'invalid_current_plan'})
        return result
    if manifest.get('plan_sha256') != rec.canonical_hash(plan):
        errors.append({'code': 'plan_changed_or_missing'})
    if manifest.get('plan_file_sha256') != rec.sha256_file(project / 'edit/production-plan.json'):
        errors.append({'code': 'plan_file_changed_or_missing'})
    original = plan.get('plan_origin') == {'kind':'original_script'}
    audio_policy = plan.get('audio_policy') if isinstance(plan.get('audio_policy'),dict) else {}
    if action_matrix.reference(plan):
        try:
            media = rec.probe(path)
        except (OSError, TypeError, ValueError, subprocess.SubprocessError):
            errors.append({'code': 'delivery_audio_unverified'})
            media = {'streams': []}
    if original:
        result.update(creative_status='review_pending', performance_status='performance_unverified')
        if audio and audio.get('mode') == 'candidate_concat' and audio_policy.get('source') != 'candidate':
            errors.append({'code':'original_audio_policy_mismatch'})
        try:
            media = rec.probe(path)
            if audio_policy.get('mode') == 'required' and not rec.has_audio(media):
                errors.append({'code':'original_delivery_audio_missing'})
            elif audio_policy.get('mode') == 'required' and not review_contract.original_audio_timing_valid(
                    path,candidate=True,minimum_duration=plan.get('target_duration_s')):
                errors.append({'code':'original_delivery_audio_timing_unavailable'})
            elif audio_policy.get('mode') == 'none' and rec.has_audio(media):
                errors.append({'code':'original_delivery_unexpected_audio'})
        except (OSError, ValueError, TypeError, subprocess.SubprocessError):
            errors.append({'code':'original_delivery_audio_missing'})
    elif audio and audio.get('mode') == 'candidate_concat':
        errors.append({'code':'invalid_audio_mode'})
    if edl is not None:
        current_edl = _json(edl)
        if action_matrix.reference(plan):
            from fractions import Fraction
            try:
                stream = next(item for item in media['streams'] if item.get('codec_type') == 'video')
                out = current_edl['output']
                if (any(stream[k] != out[k] for k in ('width', 'height'))
                        or abs(float(Fraction(stream['avg_frame_rate'])) - out['fps']) > .001
                        or abs(float(stream['duration']) * out['fps'] - manifest['frames']) > 1.00001):
                    errors.append({'code': 'output_media_mismatch'})
                mode = audio['mode']
                if mode in ('silent', 'none'):
                    if not _brief_no_audio(project) or rec.has_audio(media) != (mode == 'silent'):
                        errors.append({'code': 'silent_delivery_not_confirmed'})
                elif (mode != 'source_copy' or audio.get('source_sha256') != plan['source']['sha256']
                      or audio.get('source_offset_s') != plan['segments'][0]['source_window_s'][0]
                      or not rec.has_audio(media) or abs(float(next(s for s in media['streams']
                           if s['codec_type'] == 'audio')['duration']) - float(stream['duration'])) > .08):
                    errors.append({'code': 'delivery_audio_mismatch'})
            except (KeyError, TypeError, IndexError, StopIteration, ValueError, ZeroDivisionError):
                errors.append({'code': 'output_media_unverified'})
        if manifest.get('review_bindings') != review_contract.review_bindings(project, current_edl, qa):
            errors.append({'code': 'assembly_reviews_changed'})
        coverage = review_contract.coverage_errors(project, plan, current_edl, qa,
                                                   output_mapping=mapping if isinstance(mapping, list) else [])
        errors.extend({'code': code} for code in coverage)
        if 'invalid_current_plan' in coverage or 'invalid_edl_segments' in coverage:
            return result
        expected = current_edl.get('segments', [])
        if not isinstance(mapping, list) or len(mapping) != len(expected):
            errors.append({'code': 'mapping_edl_mismatch'})
        else:
            for item, seg in zip(mapping, expected):
                if (not isinstance(item, dict) or item.get('segment') != seg.get('id')
                        or item.get('file') != seg.get('file')
                        or item.get('source_frames') != [seg.get('in_frame'), seg.get('out_frame')]
                        or item.get('speed') != seg.get('speed', 1.0)
                        or item.get('action_items') != seg.get('action_items')):
                    errors.append({'code': 'mapping_edl_mismatch'})
    if action_matrix.reference(plan) and not errors:
        try:
            if manifest.get('output_actions') != action_matrix.rendered(plan, qa, mapping):
                errors.append({'code': 'output_action_mapping_mismatch'})
        except (KeyError, IndexError, TypeError, ValueError):
            errors.append({'code': 'output_action_mapping_mismatch'})
    latest = {}
    for row in qa:
        if row.get('scope') in (*DIMENSIONS, 'user_acceptance'):
            file = row.get('file')
            if (file == video_rel or file is not None and _local(project, file) == path
                    or file is None and row.get('asset_sha256') == sha):
                latest[row['scope']] = row
    if isinstance(mapping, list):
        for index, item in enumerate(mapping):
            if not isinstance(item, dict):
                continue
            file = item.get('file')
            review = review_contract.latest_segment(project, qa, file)
            if review_contract.segment_errors(project, plan, item.get('segment'), file, review):
                errors.append({'code': 'segment_review_revoked_or_stale', 'index': index})
    wear_specs = []
    if action_matrix.reference(plan) and not errors and any('wear_guard' in s for s in plan['segments']):
        import wear_review
        try:
            wear_specs = wear_review.review_specs(plan,project,mapping)
        except (OSError, ValueError, TypeError, KeyError, AttributeError):
            errors.append({'code':'invalid_delivery_wear_plan'})
    consumed_evidence = []
    for scope in DIMENSIONS:
        event = latest.get(scope, {})
        verdict = event.get('result', 'unverified')
        evidence = _evidence(project, event)
        consumed_evidence.extend(evidence)
        valid = (event.get('schema') == review_contract.CONTRACT
                 and review_contract.reviewer_valid(event, scope)
                 and event.get('asset_sha256') == sha and bool(evidence)
                 and verdict in ('pass', 'not_applicable'))
        if scope == 'technical':
            technical_snapshots = [s for s in evidence if s.kind == 'technical_report']
            valid = valid and verdict == 'pass' and _technical_report(project, technical_snapshots, sha, video_rel, manifest.get('frames'))
        if action_matrix.reference(plan) and valid and verdict == 'pass':
            if scope == 'playback':
                valid = (event.get('normal_playback') is True and event.get('joins_checked') is True
                         and any(s.kind == 'playback_log' for s in evidence))
            elif scope == 'audio':
                valid = (event.get('heard') is True and rec.has_audio(media)
                         and any(s.kind == 'audio_review' for s in evidence))
            elif scope in ('visual', 'action'):
                valid = (event['reviewer']['id'].strip().casefold() != plan['creator_id'].strip().casefold()
                         and event.get('output_actions_sha256') == rec.canonical_hash(manifest.get('output_actions')))
        if scope == 'visual' and wear_specs:
            if not wear_review.reviewed(project,path,sha,wear_specs,event,report_event=latest.get('technical'),
                                       output_actions=manifest.get('output_actions',[]),plan=plan):
                errors.append({'code':'delivery_wear_review_required'})
                valid = False
        if verdict == 'not_applicable':
            valid = (valid and scope == 'audio' and isinstance(event.get('reason'), str)
                     and bool(event['reason'].strip()) and (audio_policy.get('mode') == 'none'
                         if original else _brief_no_audio(project))
                     and isinstance(audio, dict) and audio.get('mode') in ('none', 'silent'))
        result['reviews'][scope] = {'result': verdict if valid or verdict == 'fail' else 'unverified',
                                     'evidence': event.get('evidence', []) if valid else [],
                                     'current_hash': event.get('asset_sha256') == sha}
    acceptance = latest.get('user_acceptance', {})
    acceptance_evidence = _evidence(project, acceptance)
    consumed_evidence.extend(acceptance_evidence)
    accepted = (acceptance.get('result') in ('accepted', 'pass')
                and acceptance.get('schema') == review_contract.CONTRACT
                and review_contract.reviewer_valid(acceptance, 'user_acceptance')
                and acceptance.get('asset_sha256') == sha and bool(acceptance_evidence))
    result['accepted_by_user'] = bool(accepted)
    result['reviews']['user_acceptance'] = {
        'result': 'accepted' if accepted else 'pending',
        'evidence': acceptance.get('evidence', []) if accepted else []}
    if not review_contract.snapshots_current(consumed_evidence):
        _revoke_changed_evidence(result, consumed_evidence)
    qualified = not errors and all(result['reviews'][d]['result'] in ('pass', 'not_applicable') for d in DIMENSIONS)
    result['label'] = 'accepted' if qualified and accepted else 'qualified_delivery' if qualified else 'preview'
    if original:
        result['creative_status'] = 'creative_reviewed' if qualified else 'review_pending'
    return result


def _revoke_changed_evidence(result, snapshots):
    """证据变化时同步撤销顶层、嵌套接受及受影响的维度，保留无关有效声明。"""
    changed = [s for s in snapshots if not review_contract.snapshots_current([s])]
    result['label'] = 'preview'
    result['accepted_by_user'] = False
    result['reviews']['user_acceptance'] = {'result': 'pending', 'evidence': []}
    for scope in DIMENSIONS:
        state = result['reviews'].get(scope, {})
        if any((s.root / item['file']).resolve() == s.path
               for s in changed for item in state.get('evidence', [])
               if isinstance(item, dict) and isinstance(item.get('file'), str)):
            state['result'] = 'unverified'
            state['evidence'] = []
    error = {'code': 'evidence_changed_during_assessment'}
    if error not in result['errors']:
        result['errors'].append(error)


def assess(project: Path, video: str) -> dict:
    """Read current project state, returning fixed error codes for malformed or changing files."""
    try:
        with review_contract.evidence_read_session() as snapshots:
            result = _assess(project, video)
            if not review_contract.snapshots_current(snapshots):
                _revoke_changed_evidence(result, snapshots)
            return result
    except (OSError, UnicodeError, ValueError, TypeError):
        return {'label': 'preview', 'accepted_by_user': False, 'video': str(video),
                'sha256': None, 'reviews': {}, 'errors': [{'code': 'invalid_or_changing_local_data'}]}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--project', required=True, type=Path)
    parser.add_argument('--video', required=True)
    args = parser.parse_args()
    print(json.dumps(assess(args.project, args.video), ensure_ascii=False, indent=2))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
