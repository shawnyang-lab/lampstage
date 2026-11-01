"""本地不可变观察档案。客户适配器登记实际认证连接，独立CLI默认关闭。

摘要用于完整性复核，不是签名；同进程任意Python代码及同OS用户不在隔离边界内。
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import re
import shutil
import uuid
import weakref
from contextlib import contextmanager
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
from pathlib import Path, PurePosixPath
from urllib.parse import urlsplit

__all__ = ['save_analysis', 'find_analysis', 'load_analysis', 'rebuild_index']
SCHEMA = 'vrd-analysis@1'
INDEX_SCHEMA = 'vrd-analysis-index@1'
HASH = re.compile(r'^[0-9a-f]{64}$')


class _OwnerContext:
    """不提供产品构造器；只有后续受信适配器可登记当前会话句柄。"""
    pass


_OWNERS = weakref.WeakKeyDictionary()


class _Invalid(Exception):
    def __init__(self, code, status='blocked'):
        self.code, self.status = code, status


def _result(status, *reasons, **values):
    return {'status': status, 'analysis_id': None, 'record_sha256': None,
            'reasons': list(reasons), **values}


def _owner(owner):
    if type(owner) is not _OwnerContext or owner not in _OWNERS:
        raise _Invalid('owner_context_unavailable')
    origin, connection, session, generation = _OWNERS[owner]
    validator = getattr(session, '_validate_connection', None)
    if validator is not None:
        try:
            validator()
        except Exception:
            raise _Invalid('owner_context_unavailable') from None
    if (session.generation is not generation or not isinstance(connection, dict)
            or set(connection) != {'contract_version', 'account_subject'}
            or connection.get('contract_version') != 'lampstage-connection@1'
            or not isinstance(connection.get('account_subject'), str)
            or not re.fullmatch(r'[A-Za-z0-9_-]{1,256}', connection['account_subject'])
            or not isinstance(origin, str)):
        raise _Invalid('owner_context_unavailable')
    try:
        parsed = urlsplit(origin)
        if (parsed.scheme != 'https' or not parsed.hostname or parsed.username or parsed.password
                or parsed.path not in ('', '/') or parsed.query or parsed.fragment
                or not re.fullmatch(r'[A-Za-z0-9.-]+', parsed.hostname)):
            raise ValueError('origin')
        canonical = 'https://' + parsed.hostname.lower()
        if parsed.port not in (None, 443):
            canonical += ':' + str(parsed.port)
    except ValueError:
        raise _Invalid('owner_context_unavailable') from None
    identity = ['vrd-analysis-owner@1', canonical, connection['account_subject']]
    return hashlib.sha256(json.dumps(identity, separators=(',', ':')).encode()).hexdigest()


def _safe(path, boundary=None):
    if not isinstance(path, (str, Path)):
        raise _Invalid('invalid_path')
    path = Path(path)
    if not path.is_absolute() or '\x00' in str(path) or str(path).startswith(('\\\\', '//')):
        raise _Invalid('invalid_path')
    for part in (path, *path.parents):
        if part.is_symlink():
            raise _Invalid('linked_path_forbidden')
        try:
            attributes = getattr(part.lstat(), 'st_file_attributes', 0)
        except FileNotFoundError:
            attributes = 0
        if attributes & 0x400:
            raise _Invalid('linked_path_forbidden')
    resolved = path.resolve()
    if boundary is not None and not resolved.is_relative_to(boundary):
        raise _Invalid('path_outside_root')
    return resolved


def _relative(value):
    if (not isinstance(value, str) or not value or '\\' in value or ':' in value
            or value.startswith('/') or any(p in ('', '.', '..') for p in value.split('/'))):
        raise _Invalid('invalid_relative_path')
    return PurePosixPath(value)


def _local(root, name):
    return _safe(root / _relative(name), root)


def _hash(path, missing='source_unavailable'):
    path = _safe(path)
    if not path.is_file():
        raise _Invalid(missing, 'needs_review')
    sha, size = hashlib.sha256(), 0
    with path.open('rb') as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b''):
            sha.update(chunk)
            size += len(chunk)
    if size == 0:
        raise _Invalid(missing, 'needs_review')
    return sha.hexdigest(), size


def _json_bytes(data, code):
    def pairs(items):
        result = {}
        for key, value in items:
            if key in result:
                raise ValueError('duplicate key')
            result[key] = value
        return result
    def reject_constant(value):
        raise ValueError('nonfinite number')
    try:
        value = json.loads(data, object_pairs_hook=pairs, parse_constant=reject_constant)
    except (ValueError, UnicodeError):
        raise _Invalid(code, 'needs_review') from None
    if not isinstance(value, dict):
        raise _Invalid(code, 'needs_review')
    return value


def _read_json(path, code, expected=None):
    path = _safe(path)
    if not path.is_file() or path.stat().st_size > 16 * 1024 * 1024:
        raise _Invalid(code, 'needs_review')
    data = path.read_bytes()
    sha = hashlib.sha256(data).hexdigest()
    if expected is not None and sha != expected:
        raise _Invalid('evidence_hash_mismatch', 'needs_review')
    return _json_bytes(data, code), sha


def _encoded(value):
    try:
        return json.dumps(value, ensure_ascii=False, sort_keys=True,
                          separators=(',', ':'), allow_nan=False).encode('utf-8')
    except (ValueError, TypeError):
        raise _Invalid('invalid_record') from None


def _text(value):
    return isinstance(value, str) and 0 < len(value.strip()) <= 4096


def _number(value):
    if type(value) not in (int, float):
        return False
    try:
        return math.isfinite(value)
    except OverflowError:
        return False


def _reviewer(value):
    return (isinstance(value, dict) and value.get('kind') in ('human', 'agent')
            and _text(value.get('id')) and _text(value.get('method')))


def _validate(record):
    """只校验已有观察声明和证据关系；不补造观看、听音或清权结论。"""
    if not isinstance(record, dict) or record.get('schema') != SCHEMA:
        raise _Invalid('unsupported_schema')
    if type(record.get('analysis_version')) is not int or record['analysis_version'] != 1:
        raise _Invalid('unsupported_analysis_version')
    if not _text(record.get('origin_project_id')):
        raise _Invalid('invalid_record')
    source, observations = record.get('source'), record.get('observations')
    review, provenance = record.get('review'), record.get('provenance')
    applicability = record.get('applicability')
    if any(not isinstance(x, dict) for x in (source, observations, review, provenance, applicability)):
        raise _Invalid('invalid_record')
    metadata = source.get('media_metadata')
    if (not isinstance(source.get('sha256'), str) or not HASH.fullmatch(source['sha256'])
            or type(source.get('size_bytes')) is not int or source['size_bytes'] <= 0
            or type(source.get('persist_media')) is not bool or not isinstance(metadata, dict)
            or not _number(metadata.get('duration_s')) or metadata['duration_s'] <= 0
            or type(metadata.get('frames_decoded')) is not int or metadata['frames_decoded'] <= 0
            or type(metadata.get('has_audio')) is not bool):
        raise _Invalid('invalid_source')
    duration = metadata['duration_s']
    refs = {}
    def evidence(items, optional=False):
        if not isinstance(items, list) or (not items and not optional):
            raise _Invalid('evidence_required')
        for item in items:
            if (not isinstance(item, dict) or not isinstance(item.get('sha256'), str)
                    or not HASH.fullmatch(item['sha256'])):
                raise _Invalid('invalid_evidence')
            name = str(_relative(item.get('file')))
            if name in refs and refs[name] != item['sha256']:
                raise _Invalid('evidence_hash_conflict')
            refs[name] = item['sha256']
    def window(value):
        return (isinstance(value, list) and len(value) == 2 and all(_number(x) for x in value)
                and 0 <= value[0] < value[1] <= duration)
    ranges = observations.get('observed_ranges_s')
    if not isinstance(ranges, list) or not ranges or not all(window(r) for r in ranges):
        raise _Invalid('observation_coverage')
    cursor = 0
    for start, end in sorted(ranges):
        if start > cursor:
            raise _Invalid('observation_coverage')
        cursor = max(cursor, end)
    if cursor != duration:
        raise _Invalid('observation_coverage')
    ids = set()
    for group in ('actions', 'shots', 'rhythm', 'audio_facts'):
        items = observations.get(group)
        if not isinstance(items, list) or not items:
            raise _Invalid('observations_required')
        for item in items:
            if (not isinstance(item, dict) or not _text(item.get('id')) or item['id'] in ids
                    or not window(item.get('range_s')) or not _text(item.get('description'))
                    or item.get('classification') not in ('observed', 'inferred', 'unknown')
                    or not _reviewer(item.get('reviewer'))):
                raise _Invalid('invalid_observation')
            ids.add(item['id'])
            evidence(item.get('evidence'))
    for key in ('constraints', 'unknowns'):
        if (not isinstance(applicability.get(key), list)
                or not all(_text(x) for x in applicability[key])):
            raise _Invalid('invalid_applicability')
    if (review.get('status') != 'complete' or type(review.get('synthetic')) is not bool
            or not _reviewer(review.get('reviewer')) or not isinstance(review.get('versions'), dict)
            or not all(_text(review['versions'].get(k)) for k in ('analyzer', 'host', 'method'))):
        raise _Invalid('invalid_review')
    evidence(review.get('evidence'))
    for key in ('playback', 'audio'):
        check = review.get(key)
        if (not isinstance(check, dict) or check.get('status') not in ('passed', 'unverified', 'not_applicable')
                or check.get('status') == 'not_applicable' and (key != 'audio' or metadata['has_audio'])):
            raise _Invalid('invalid_review')
        evidence(check.get('evidence'), optional=check['status'] == 'unverified')
    if (provenance.get('kind') not in ('local_import', 'source_asset')
            or not _text(provenance.get('declaration'))
            or provenance.get('kind') == 'source_asset' and not _text(provenance.get('source_asset_id'))
            or provenance.get('rights_status') not in ('verified', 'pending', 'prohibited')):
        raise _Invalid('invalid_provenance')
    if provenance['rights_status'] == 'prohibited':
        raise _Invalid('rights_prohibited')
    evidence(provenance.get('evidence'))
    evidence([source.get('inspection_report')])
    parent = record.get('parent')
    if parent is not None:
        if (not isinstance(parent, dict) or not _id(parent.get('analysis_id'))
                or not isinstance(parent.get('record_sha256'), str)
                or not HASH.fullmatch(parent['record_sha256'])):
            raise _Invalid('parent_invalid')
    return refs


def _id(value):
    if not isinstance(value, str):
        return False
    try:
        return str(uuid.UUID(value)) == value and uuid.UUID(value).version == 4
    except ValueError:
        return False


def _base(root, owner):
    namespace = _owner(owner)
    root = _safe(root)
    if root.exists() and not root.is_dir():
        raise _Invalid('invalid_library_root')
    return _safe(root / namespace, root), namespace


def _unlocked(base):
    lock = _safe(base / '.write-lock', base)
    if lock.exists():
        raise _Invalid('library_busy')


@contextmanager
def _write_lock(base, owner):
    _owner(owner)
    _safe(base)
    base.mkdir(parents=True, exist_ok=True)
    _unlocked(base)
    lock = base / '.write-lock'
    try:
        lock.mkdir()
    except FileExistsError:
        raise _Invalid('library_busy') from None
    transaction = {'keep_lock': False}
    try:
        _owner(owner)
        yield transaction
    except BaseException:
        # Never replace the pending cancellation/error with a second cleanup exception.
        if not transaction['keep_lock']:
            try:
                _safe(lock, base).rmdir()
            except BaseException:
                pass
        raise
    else:
        # 只释放本次独占创建的空锁；异常遗留锁不会被其它操作按时间抢占。
        if not transaction['keep_lock']:
            try:
                _safe(lock, base).rmdir()
            except OSError:
                pass


def _write_bytes(path, data):
    _safe(path)
    with path.open('xb') as stream:
        stream.write(data)
        stream.flush()
        os.fsync(stream.fileno())


def _write_index(base, value, owner):
    temporary = _safe(base / ('.index-' + uuid.uuid4().hex), base)
    try:
        _write_bytes(temporary, _encoded(value))
        if _owner(owner) != value['owner_namespace']:
            raise _Invalid('owner_context_unavailable')
        os.replace(temporary, _safe(base / 'index.json', base))
        # replace is the commit point; the caller verifies actual index bytes if cancelled.
    except BaseException:
        try:
            if temporary.exists():
                temporary.unlink()
        except BaseException:
            pass
        raise


def _empty(namespace):
    return {'schema': INDEX_SCHEMA, 'owner_namespace': namespace, 'sources': {}}


def _meta(base, namespace, source_sha, analysis_id):
    folder = _safe(base / 'analyses' / source_sha / analysis_id, base)
    record_path = _safe(folder / 'record.json', folder)
    sidecar = _safe(folder / 'record.sha256', folder)
    if not sidecar.is_file():
        raise _Invalid('record_hash_missing', 'needs_review')
    expected = sidecar.read_text(encoding='ascii').strip()
    if not HASH.fullmatch(expected):
        raise _Invalid('record_hash_mismatch', 'needs_review')
    if not record_path.is_file():
        raise _Invalid('record_unavailable', 'needs_review')
    data = record_path.read_bytes()
    actual = hashlib.sha256(data).hexdigest()
    if actual != expected:
        raise _Invalid('record_hash_mismatch', 'needs_review')
    record = _json_bytes(data, 'invalid_record')
    if record.get('schema') != SCHEMA:
        raise _Invalid('unsupported_schema', 'needs_review')
    if (record.get('owner_namespace') != namespace or record.get('analysis_id') != analysis_id
            or not isinstance(record.get('source'), dict) or record['source'].get('sha256') != source_sha
            or type(record.get('sequence')) is not int or record['sequence'] <= 0
            or not _text(record.get('created_at'))):
        raise _Invalid('record_identity_mismatch', 'needs_review')
    return record, actual, folder


def _inventory(base, namespace):
    analyses = _safe(base / 'analyses', base)
    heads, entries = {}, []
    if not analyses.exists():
        return heads, entries
    for source in sorted(analyses.iterdir()):
        _safe(source, analyses)
        if not source.is_dir() or not HASH.fullmatch(source.name):
            raise _Invalid('archive_layout_invalid', 'needs_review')
        versions = []
        for folder in sorted(source.iterdir()):
            _safe(folder, source)
            if not folder.is_dir() or not _id(folder.name):
                raise _Invalid('archive_layout_invalid', 'needs_review')
            record, sha, _ = _meta(base, namespace, source.name, folder.name)
            versions.append({'analysis_id': folder.name, 'record_sha256': sha, 'sequence': record['sequence']})
            entries.append((source.name, folder.name))
        if versions:
            versions.sort(key=lambda v: v['sequence'])
            if [v['sequence'] for v in versions] != list(range(1, len(versions) + 1)):
                raise _Invalid('version_sequence_invalid', 'needs_review')
            heads[source.name] = versions[-1]
    return heads, entries


def _index(base, namespace):
    heads, _ = _inventory(base, namespace)
    path = _safe(base / 'index.json', base)
    if not path.exists():
        if heads:
            raise _Invalid('index_missing', 'needs_review')
        return _empty(namespace)
    value, _ = _read_json(path, 'index_invalid')
    if (value.get('schema') != INDEX_SCHEMA or value.get('owner_namespace') != namespace
            or not isinstance(value.get('sources'), dict)):
        raise _Invalid('index_invalid', 'needs_review')
    for sha, head in value['sources'].items():
        if (not HASH.fullmatch(sha) or not isinstance(head, dict)
                or set(head) != {'analysis_id', 'record_sha256', 'sequence'}
                or not _id(head.get('analysis_id')) or type(head.get('sequence')) is not int
                or head['sequence'] <= 0 or not isinstance(head.get('record_sha256'), str)
                or not HASH.fullmatch(head['record_sha256'])):
            raise _Invalid('index_invalid', 'needs_review')
    if value['sources'] != heads:
        raise _Invalid('index_stale', 'needs_review')
    return value


def _copy_verified(source, dest, expected):
    _safe(source)
    _safe(dest)
    sha, size = hashlib.sha256(), 0
    with source.open('rb') as src, dest.open('xb') as dst:
        for chunk in iter(lambda: src.read(1024 * 1024), b''):
            sha.update(chunk)
            size += len(chunk)
            dst.write(chunk)
        dst.flush()
        os.fsync(dst.fileno())
    if sha.hexdigest() != expected or size == 0 or _hash(source)[0] != expected:
        raise _Invalid('input_changed', 'needs_review')


def _extension(path):
    return path.suffix.lower() if re.fullmatch(r'\.[a-zA-Z0-9]{1,12}', path.suffix) else '.bin'


def _inspection(report, record):
    metadata = record['source']['media_metadata']
    if not isinstance(report, dict):
        raise _Invalid('inspection_invalid', 'needs_review')
    if 'full_decode' in report:
        media = report.get('media')
        streams = media.get('streams') if isinstance(media, dict) else None
        if (report.get('full_decode') != 'pass' or report.get('pts_irregular_deltas') != []
                or not isinstance(streams, list) or not streams
                or any(not isinstance(s, dict) or not isinstance(s.get('codec_type'), str) for s in streams)
                or type(report.get('has_audio')) is not bool):
            raise _Invalid('inspection_invalid', 'needs_review')
        videos = [s for s in streams if s['codec_type'] == 'video']
        has_audio = any(s['codec_type'] == 'audio' for s in streams)
        if not videos or report['has_audio'] is not has_audio:
            raise _Invalid('inspection_invalid', 'needs_review')
        # Match inspect_media's video duration preference; only a missing stream duration
        # may use the report's actual container probe duration, never record metadata.
        duration = videos[0].get('duration', media.get('format_duration'))
        count = report.get('frames_decoded')
    elif (report.get('status') == 'complete' and isinstance(report.get('review_status'), dict)
          and report['review_status'].get('technical') == 'passed'):
        media = report.get('metadata')
        video = media.get('video') if isinstance(media, dict) else None
        tracks = media.get('audio_tracks') if isinstance(media, dict) else None
        if (not isinstance(video, dict) or not isinstance(tracks, list)
                or any(not isinstance(t, dict) or not _text(t.get('codec')) for t in tracks)):
            raise _Invalid('inspection_invalid', 'needs_review')
        duration = video.get('duration_seconds')
        has_audio = bool(tracks)
        count = report.get('frame_count_decoded')
    else:
        raise _Invalid('inspection_invalid', 'needs_review')
    try:
        if not (_number(duration) or isinstance(duration, str) and 0 < len(duration) <= 128):
            raise ValueError('duration')
        measured = Decimal(str(duration))
        if not measured.is_finite() or not math.isfinite(float(measured)) or measured <= 0:
            raise ValueError('duration')
        # Decimal normalization accepts 4, 4.0 and "4.000000" equally; no duration
        # tolerance can turn a shortened observation interval into complete coverage.
        duration_matches = measured == Decimal(str(metadata['duration_s']))
    except (ValueError, TypeError, InvalidOperation, OverflowError):
        raise _Invalid('inspection_invalid', 'needs_review') from None
    if (report.get('sha256') != record['source']['sha256'] or type(count) is not int
            or count != metadata['frames_decoded']
            or not duration_matches or has_audio is not metadata['has_audio']
            or report.get('synthetic', False) is not record['review']['synthetic']):
        raise _Invalid('inspection_invalid', 'needs_review')


def _load(base, namespace, source_sha, analysis_id):
    record, record_sha, folder = _meta(base, namespace, source_sha, analysis_id)
    refs = _validate(record)
    stored = record.get('evidence_files')
    if not isinstance(stored, dict) or set(stored) != set(refs):
        raise _Invalid('invalid_evidence', 'needs_review')
    checked = [(folder / 'record.json', record_sha)]
    inspection = None
    for name, expected in refs.items():
        entry = stored[name]
        if not isinstance(entry, dict) or entry.get('sha256') != expected:
            raise _Invalid('evidence_hash_mismatch', 'needs_review')
        path = _local(folder, entry.get('file'))
        if not path.is_relative_to(folder / 'evidence'):
            raise _Invalid('path_outside_root')
        if name == record['source']['inspection_report']['file']:
            inspection, actual = _read_json(path, 'inspection_invalid', expected)
        else:
            actual, _ = _hash(path, 'evidence_unavailable')
        if actual != expected:
            raise _Invalid('evidence_hash_mismatch', 'needs_review')
        checked.append((path, actual))
    _inspection(inspection, record)
    storage = record['source'].get('storage')
    if not isinstance(storage, dict):
        raise _Invalid('invalid_source', 'needs_review')
    if storage.get('kind') == 'stored' and record['source']['persist_media']:
        source = _local(folder, storage.get('file'))
        if not source.is_relative_to(folder / 'source'):
            raise _Invalid('path_outside_root')
    elif storage.get('kind') == 'project_reference' and not record['source']['persist_media']:
        descriptor = _local(folder, storage.get('file'))
        reference, descriptor_sha = _read_json(descriptor, 'source_unavailable')
        if descriptor_sha != storage.get('sha256') or not isinstance(reference.get('root'), str):
            raise _Invalid('source_reference_invalid', 'needs_review')
        boundary = _safe(reference['root'])
        source = _safe(reference.get('file'), boundary)
        checked.append((descriptor, descriptor_sha))
    else:
        raise _Invalid('invalid_source', 'needs_review')
    actual, size = _hash(source)
    if actual != source_sha or size != record['source']['size_bytes']:
        raise _Invalid('source_hash_mismatch', 'needs_review')
    checked.append((source, actual))
    parent = record.get('parent')
    if parent is not None:
        parent_record, parent_sha, parent_folder = _meta(base, namespace, source_sha, parent['analysis_id'])
        if parent_sha != parent['record_sha256'] or parent_record['sequence'] >= record['sequence']:
            raise _Invalid('parent_invalid', 'needs_review')
        checked.append((parent_folder / 'record.json', parent_sha))
    for path, sha in checked:
        if _hash(path)[0] != sha:
            raise _Invalid('archive_changed_during_read', 'needs_review')
    reasons = ['rights_unverified'] if record['provenance']['rights_status'] == 'pending' else []
    for dimension in ('playback', 'audio'):
        if record['review'][dimension]['status'] == 'unverified':
            reasons.append(dimension + '_unverified')
    if any(item['classification'] == 'unknown'
           for group in ('actions', 'shots', 'rhythm', 'audio_facts') for item in record['observations'][group]):
        reasons.append('observations_incomplete')
    return _result('needs_review' if reasons else 'hit', *reasons,
                   analysis_id=analysis_id, record_sha256=record_sha, record=record)


def _remove_owned(path, base):
    """仅清理本次生成的stage/UUID目录；解析结果必须仍在本namespace内。"""
    resolved = _safe(path, base)
    if resolved == base or not (resolved.name.startswith('.staging-') or _id(resolved.name)):
        raise _Invalid('cleanup_boundary_invalid')
    if resolved.exists():
        shutil.rmtree(resolved)


def _index_stamp(base):
    path = _safe(base / 'index.json', base)
    if not path.exists():
        return None
    _, sha = _read_json(path, 'index_invalid')
    return sha


def _recover_save(base, namespace, before_stamp, intended_stamp, source_sha, analysis_id,
                  record_sha, stage, target, stage_created, rename_attempted):
    """Run under the still-held write lock; uncertainty never authorizes deletion."""
    if not _safe(base / '.write-lock', base).is_dir():
        raise _Invalid('commit_state_unknown')
    actual = _index_stamp(base)
    if intended_stamp is not None and actual == intended_stamp:
        if not rename_attempted or stage.exists():
            raise _Invalid('commit_state_unknown')
        loaded = _load(base, namespace, source_sha, analysis_id)
        if loaded['record_sha256'] != record_sha or _index_stamp(base) != actual:
            raise _Invalid('commit_state_unknown')
        return  # New index and complete immutable version agree: preserve the committed version.
    if actual != before_stamp:
        raise _Invalid('commit_state_unknown')
    # A rename can succeed and then raise before Python receives the return. Infer ownership
    # from the exact transaction identity, never from a moved flag or pathname alone.
    if rename_attempted:
        if target.exists():
            if stage.exists() or record_sha is None:
                raise _Invalid('commit_state_unknown')
            _, actual_record_sha, _ = _meta(base, namespace, source_sha, analysis_id)
            if actual_record_sha != record_sha:
                raise _Invalid('commit_state_unknown')
            _remove_owned(target, base)
        elif not stage.exists():
            raise _Invalid('commit_state_unknown')
    if stage.exists():
        if not stage_created:
            raise _Invalid('commit_state_unknown')
        _remove_owned(stage, base)
    if _index_stamp(base) != before_stamp:
        raise _Invalid('commit_state_unknown')


def save_analysis(root, owner_context, source, record, evidence_files):
    """输入证据必须位于源文件所在目录树；source.persist_media显式控制源片复制。"""
    try:
        base, namespace = _base(root, owner_context)
        source = _safe(source)
        record = _json_bytes(_encoded(record), 'invalid_record')
        refs = _validate(record)
        sha, size = _hash(source)
        if (sha, size) != (record['source']['sha256'], record['source']['size_bytes']):
            raise _Invalid('source_hash_mismatch', 'needs_review')
        if not isinstance(evidence_files, dict) or set(evidence_files) != set(refs):
            raise _Invalid('invalid_evidence')
        inputs = {}
        for name, expected in refs.items():
            path = _safe(evidence_files[name], source.parent)
            if _hash(path, 'evidence_unavailable')[0] != expected:
                raise _Invalid('evidence_hash_mismatch', 'needs_review')
            inputs[name] = path
        with _write_lock(base, owner_context) as transaction:
            index = _index(base, namespace)
            before_stamp = _index_stamp(base)
            previous = index['sources'].get(sha)
            if previous:
                _load(base, namespace, sha, previous['analysis_id'])
            parent = record.get('parent')
            if parent is not None:
                parent_record, parent_sha, _ = _meta(base, namespace, sha, parent['analysis_id'])
                if parent_sha != parent['record_sha256']:
                    raise _Invalid('parent_invalid')
            analysis_id = str(uuid.uuid4())
            sequence = previous['sequence'] + 1 if previous else 1
            record.update(analysis_id=analysis_id, sequence=sequence, owner_namespace=namespace,
                          created_at=datetime.now(timezone.utc).isoformat())
            stage = _safe(base / ('.staging-' + analysis_id), base)
            target = _safe(base / 'analyses' / sha / analysis_id, base)
            stage_created = rename_attempted = False
            record_sha = intended_stamp = None
            transaction['keep_lock'] = True
            try:
                stage.mkdir()
                stage_created = True
                (stage / 'evidence').mkdir()
                stored = {}
                for name, path in inputs.items():
                    relative = 'evidence/' + refs[name] + _extension(path)
                    dest = stage / relative
                    if not dest.exists():
                        _copy_verified(path, dest, refs[name])
                    stored[name] = {'file': relative, 'sha256': refs[name]}
                record['evidence_files'] = stored
                if record['source']['persist_media']:
                    (stage / 'source').mkdir()
                    relative = 'source/reference' + _extension(source)
                    _copy_verified(source, stage / relative, sha)
                    record['source']['storage'] = {'kind': 'stored', 'file': relative}
                else:
                    data = _encoded({'root': str(source.parent), 'file': str(source)})
                    _write_bytes(stage / 'source-reference.json', data)
                    record['source']['storage'] = {'kind': 'project_reference', 'file': 'source-reference.json',
                                                   'sha256': hashlib.sha256(data).hexdigest()}
                data = _encoded(record)
                record_sha = hashlib.sha256(data).hexdigest()
                _write_bytes(stage / 'record.json', data)
                _write_bytes(stage / 'record.sha256', record_sha.encode('ascii'))
                # 所有路径/拷贝核验完后才发布，写锁挡住半完成目录及旧索引读取。
                target.parent.mkdir(parents=True, exist_ok=True)
                _safe(target, base)
                if target.exists():
                    raise _Invalid('analysis_id_conflict')
                if _owner(owner_context) != namespace:
                    raise _Invalid('owner_context_unavailable')
                rename_attempted = True
                os.rename(stage, target)
                result = _load(base, namespace, sha, analysis_id)
                if _hash(source)[0] != sha or any(_hash(p)[0] != refs[n] for n, p in inputs.items()):
                    raise _Invalid('input_changed', 'needs_review')
                index['sources'][sha] = {'analysis_id': analysis_id, 'record_sha256': record_sha, 'sequence': sequence}
                intended_stamp = hashlib.sha256(_encoded(index)).hexdigest()
                _write_index(base, index, owner_context)
                transaction['keep_lock'] = False
                return result
            except BaseException:
                try:
                    _recover_save(base, namespace, before_stamp, intended_stamp, sha, analysis_id,
                                  record_sha, stage, target, stage_created, rename_attempted)
                    transaction['keep_lock'] = False
                except BaseException:
                    transaction['keep_lock'] = True
                raise
    except _Invalid as error:
        return _result(error.status, error.code)
    except (OSError, UnicodeError):
        return _result('blocked', 'storage_io_error')


def find_analysis(root, owner_context, source):
    try:
        base, namespace = _base(root, owner_context)
        _unlocked(base)
        source_sha, _ = _hash(_safe(source))
        index = _index(base, namespace)
        head = index['sources'].get(source_sha)
        if head is None:
            if _owner(owner_context) != namespace:
                raise _Invalid('owner_context_unavailable')
            _unlocked(base)
            return _result('miss')
        result = _load(base, namespace, source_sha, head['analysis_id'])
        if _owner(owner_context) != namespace:
            raise _Invalid('owner_context_unavailable')
        _unlocked(base)
        if _hash(source)[0] != source_sha or _index(base, namespace) != index:
            raise _Invalid('archive_changed_during_read', 'needs_review')
        return result
    except _Invalid as error:
        return _result(error.status, error.code)
    except (OSError, UnicodeError):
        return _result('blocked', 'storage_io_error')


def load_analysis(root, owner_context, analysis_id, source_sha256):
    try:
        base, namespace = _base(root, owner_context)
        if not _id(analysis_id) or not isinstance(source_sha256, str) or not HASH.fullmatch(source_sha256):
            raise _Invalid('invalid_identifier')
        _unlocked(base)
        folder = _safe(base / 'analyses' / source_sha256 / analysis_id, base)
        if not folder.exists():
            return _result('miss')
        result = _load(base, namespace, source_sha256, analysis_id)
        if _owner(owner_context) != namespace:
            raise _Invalid('owner_context_unavailable')
        _unlocked(base)
        return result
    except _Invalid as error:
        return _result(error.status, error.code)
    except (OSError, UnicodeError):
        return _result('blocked', 'storage_io_error')


def rebuild_index(root, owner_context):
    """仅扫描显式账号namespace；任何坏版本都阻止重建，绝不选择旧pass回退。"""
    try:
        base, namespace = _base(root, owner_context)
        with _write_lock(base, owner_context):
            heads, entries = _inventory(base, namespace)
            reasons = set()
            for source_sha, analysis_id in entries:
                result = _load(base, namespace, source_sha, analysis_id)
                reasons.update(result['reasons'])
            _write_index(base, {**_empty(namespace), 'sources': heads}, owner_context)
            return _result('needs_review' if reasons else 'hit', *sorted(reasons), records_checked=len(entries))
    except _Invalid as error:
        return _result(error.status, error.code)
    except (OSError, UnicodeError):
        return _result('blocked', 'storage_io_error')


def main():
    parser = argparse.ArgumentParser(description='Local analysis archive; authenticated host adapter not connected')
    parser.add_argument('--library-root', required=True)
    parser.parse_args()
    print(json.dumps(_result('blocked', 'owner_context_unavailable')))
    return 2


if __name__ == '__main__':
    raise SystemExit(main())
