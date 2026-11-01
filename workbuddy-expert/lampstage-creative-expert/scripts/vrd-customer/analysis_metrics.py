"""离线分析操作计量；不调度观察或模型。"""

from __future__ import annotations

import json
import copy
import math
import os
import re
import stat
import tempfile
import time
from contextlib import contextmanager
from datetime import datetime
from pathlib import Path

PHASES = frozenset(('lookup', 'full_analysis', 'partial_analysis', 'plan_prepare',
                    'material_prepare', 'generation_wait', 'review', 'rework', 'total'))
OUTCOMES = frozenset(('success', 'failure', 'cancelled'))
MODES = frozenset(('first', 'reuse'))
ORIGINS = frozenset(('local_monotonic', 'host_reported', 'synthetic_fixture'))
REQUIRED = frozenset(('event_id', 'operation_id', 'run_id', 'project_id', 'analysis_id',
                      'phase', 'started_at', 'elapsed_ms', 'outcome', 'observation_mode',
                      'measurement_origin', 'observed_ranges', 'human_intervention'))
OPTIONAL = frozenset(('failure_reason', 'model_call_id', 'model_call_origin'))
LOG = 'analysis-metrics.jsonl'
IDENTIFIER = re.compile(r'^[A-Za-z0-9_.:-]{1,128}$')
REASON_CODE = re.compile(r'^[a-z][a-z0-9_]{0,63}$')


class MetricsError(Exception):
    def __init__(self, code: str):
        self.code = code
        super().__init__(code)


def _safe_path(path: Path) -> None:
    if not path.is_absolute() or '..' in path.parts or '\x00' in str(path) or str(path).startswith(('\\\\', '//')):
        raise MetricsError('invalid_path')
    absolute = Path(os.path.abspath(path))
    for component in (absolute, *absolute.parents):
        try:
            info = component.lstat()
        except FileNotFoundError:
            continue
        if stat.S_ISLNK(info.st_mode) or getattr(info, 'st_file_attributes', 0) & 0x400:
            raise MetricsError('invalid_path')


def _json(data):
    def pairs(items):
        result = {}
        for key, value in items:
            if key in result:
                raise ValueError('duplicate_key')
            result[key] = value
        return result
    def invalid_constant(_):
        raise ValueError('nonfinite')
    return json.loads(data, object_pairs_hook=pairs, parse_constant=invalid_constant)


def _project(project: Path) -> tuple[Path, str]:
    try:
        path = Path(project)
    except (TypeError, ValueError):
        raise MetricsError('invalid_path') from None
    _safe_path(path)
    if not path.is_dir():
        raise MetricsError('invalid_project')
    config = path / 'project.json'
    _safe_path(config)
    try:
        data = _json(config.read_bytes())
    except (OSError, UnicodeError, ValueError) as exc:
        raise MetricsError('invalid_project') from exc
    project_id = data.get('project_id', data.get('id')) if isinstance(data, dict) else None
    if not isinstance(project_id, str) or not IDENTIFIER.fullmatch(project_id):
        raise MetricsError('invalid_project')
    return path, project_id


def _finite_number(value: object) -> bool:
    try:
        return type(value) in (float, int) and math.isfinite(value) and value >= 0
    except OverflowError:
        return False


def _validate(event: object, project_id: str) -> dict:
    if not isinstance(event, dict) or set(event) - (REQUIRED | OPTIONAL) or REQUIRED - set(event):
        raise MetricsError('invalid_event')
    event = copy.deepcopy(event)
    for key in ('event_id', 'operation_id', 'run_id', 'project_id'):
        if not isinstance(event[key], str) or not IDENTIFIER.fullmatch(event[key]):
            raise MetricsError('invalid_event')
    if event['project_id'] != project_id:
        raise MetricsError('project_mismatch')
    if event['analysis_id'] is not None and (not isinstance(event['analysis_id'], str) or not IDENTIFIER.fullmatch(event['analysis_id'])):
        raise MetricsError('invalid_event')
    if any(not isinstance(event[key], str) for key in ('phase', 'outcome', 'observation_mode', 'measurement_origin')):
        raise MetricsError('invalid_event')
    if event['phase'] not in PHASES or event['outcome'] not in OUTCOMES or event['observation_mode'] not in MODES or event['measurement_origin'] not in ORIGINS:
        raise MetricsError('invalid_event')
    if not isinstance(event['started_at'], str):
        raise MetricsError('invalid_event')
    try:
        timestamp = datetime.fromisoformat(event['started_at'])
        if timestamp.tzinfo is None or timestamp.utcoffset() is None:
            raise ValueError()
    except ValueError as exc:
        raise MetricsError('invalid_event') from exc
    if not _finite_number(event['elapsed_ms']):
        raise MetricsError('invalid_event')
    if type(event['human_intervention']) is not bool or not isinstance(event['observed_ranges'], list):
        raise MetricsError('invalid_event')
    for interval in event['observed_ranges']:
        if not isinstance(interval, list) or len(interval) != 2 or not all(_finite_number(x) for x in interval) or interval[0] > interval[1]:
            raise MetricsError('invalid_event')
    if 'failure_reason' in event and event['failure_reason'] is not None and (not isinstance(event['failure_reason'], str) or not REASON_CODE.fullmatch(event['failure_reason'])):
        raise MetricsError('invalid_event')
    if ('model_call_id' in event) != ('model_call_origin' in event):
        raise MetricsError('invalid_event')
    if 'model_call_id' in event and (not isinstance(event['model_call_id'], str) or not IDENTIFIER.fullmatch(event['model_call_id']) or event['model_call_origin'] != 'host_receipt' or event['measurement_origin'] != 'host_reported'):
        raise MetricsError('invalid_event')
    return dict(event)


@contextmanager
def _lock(path: Path):
    # 独占目录锁；可等活动写者释放，但绝不删除或按时间接管遗留锁。
    _safe_path(path)
    deadline = time.monotonic() + 1
    while True:
        try:
            path.mkdir()
            break
        except FileExistsError:
            _safe_path(path)
            if time.monotonic() >= deadline:
                raise MetricsError('metrics_busy') from None
            time.sleep(0.01)
    try:
        yield
    finally:
        _safe_path(path)
        path.rmdir()


def _read(log: Path, project_id: str) -> tuple[bytes, list[dict]]:
    _safe_path(log)
    try:
        raw = log.read_bytes() if log.exists() else b''
        if raw and not raw.endswith(b'\n'):
            raise MetricsError('corrupt_log')
        events = []
        seen = {}
        operations = {}
        run_modes = {}
        run_synthetic = {}
        for line in raw.splitlines():
            item = _validate(_json(line.decode('utf-8')), project_id)
            if item['event_id'] in seen:
                raise MetricsError('corrupt_log')
            if item['operation_id'] in operations or (item['run_id'] in run_modes and run_modes[item['run_id']] != item['observation_mode']):
                raise MetricsError('corrupt_log')
            synthetic = item['measurement_origin'] == 'synthetic_fixture'
            if item['run_id'] in run_synthetic and run_synthetic[item['run_id']] != synthetic:
                raise MetricsError('corrupt_log')
            seen[item['event_id']] = True
            operations[item['operation_id']] = True
            run_modes[item['run_id']] = item['observation_mode']
            run_synthetic[item['run_id']] = synthetic
            events.append(item)
        return raw, events
    except (OSError, UnicodeError, ValueError, TypeError) as exc:
        raise MetricsError('corrupt_log') from exc
    except MetricsError as exc:
        raise MetricsError('corrupt_log') from exc


def _prepare(project: Path) -> tuple[Path, str, Path]:
    path, project_id = _project(project)
    records = path / 'records'
    _safe_path(records)
    if not records.is_dir():
        raise MetricsError('invalid_project')
    return path, project_id, records


def record_analysis_event(project: Path, event: dict) -> dict:
    """保存一项已发生的动作；相同event_id同事实重放返回duplicate。"""
    try:
        _, project_id, records = _prepare(project)
        item = _validate(event, project_id)
        log = records / LOG
        with _lock(records / '.analysis-metrics.lock'):
            if _project(project)[1] != project_id:
                raise MetricsError('project_mismatch')
            raw, events = _read(log, project_id)
            for old in events:
                if old['run_id'] == item['run_id'] and old['observation_mode'] != item['observation_mode']:
                    return {'status': 'blocked', 'reasons': ['run_conflict']}
                if old['run_id'] == item['run_id'] and ((old['measurement_origin'] == 'synthetic_fixture') != (item['measurement_origin'] == 'synthetic_fixture')):
                    return {'status': 'blocked', 'reasons': ['run_origin_conflict']}
                if old['event_id'] == item['event_id']:
                    return {'status': 'duplicate' if old == item else 'blocked',
                            'reasons': [] if old == item else ['event_conflict']}
                if old['operation_id'] == item['operation_id']:
                    same_fact = {key: value for key, value in old.items() if key != 'event_id'} == {key: value for key, value in item.items() if key != 'event_id'}
                    return {'status': 'duplicate' if same_fact else 'blocked',
                            'reasons': [] if same_fact else ['operation_conflict']}
            encoded = json.dumps(item, sort_keys=True, ensure_ascii=False, allow_nan=False, separators=(',', ':')).encode('utf-8') + b'\n'
            temp_name = None
            try:
                with tempfile.NamedTemporaryFile(dir=records, prefix='.analysis-metrics-', suffix='.tmp', delete=False) as temp:
                    temp_name = Path(temp.name)
                    temp.write(raw + encoded)
                    temp.flush()
                    os.fsync(temp.fileno())
                _safe_path(log)
                if _project(project)[1] != project_id:
                    raise MetricsError('project_mismatch')
                if (log.read_bytes() if log.exists() else b'') != raw:
                    raise MetricsError('log_changed')
                os.replace(temp_name, log)
            finally:
                if temp_name is not None and temp_name.exists():
                    temp_name.unlink()
        return {'status': 'recorded', 'reasons': []}
    except MetricsError as exc:
        return {'status': 'blocked', 'reasons': [exc.code]}
    except OSError:
        return {'status': 'blocked', 'reasons': ['write_failed']}


def analysis_metrics_summary(project: Path) -> dict:
    """只读汇总；每个run的total只取显式total事件，不拼阶段耗时。"""
    try:
        _, project_id, records = _prepare(project)
        lock = records / '.analysis-metrics.lock'
        _safe_path(lock)
        if lock.exists():
            raise MetricsError('metrics_busy')
        # 写者以replace发布完整版本；读者见旧版或新版。
        _, events = _read(records / LOG, project_id)
    except MetricsError as exc:
        return {'status': 'blocked', 'reasons': [exc.code]}
    except OSError:
        return {'status': 'blocked', 'reasons': ['read_failed']}
    runs = {}
    for item in events:
        run = runs.setdefault(item['run_id'], {'observation_mode': item['observation_mode'],
                                                'operation_counts': {phase: 0 for phase in PHASES},
                                                'outcomes': {outcome: 0 for outcome in OUTCOMES},
                                                'measurement_origins': [], 'total_elapsed_ms': None,
                                                'model_api_calls': 'unknown'})
        run['operation_counts'][item['phase']] += 1
        run['outcomes'][item['outcome']] += 1
        if item['measurement_origin'] not in run['measurement_origins']:
            run['measurement_origins'].append(item['measurement_origin'])
        if item['phase'] == 'total' and run['operation_counts']['total'] == 1:
            run['total_elapsed_ms'] = item['elapsed_ms']
        elif item['phase'] == 'total':
            run['total_elapsed_ms'] = None
    for run_id, run in runs.items():
        analysis_events = [item for item in events if item['run_id'] == run_id and item['phase'] in ('full_analysis', 'partial_analysis')]
        if analysis_events and all(item.get('model_call_origin') == 'host_receipt' and item['measurement_origin'] == 'host_reported' for item in analysis_events):
            run['model_api_calls'] = len({item['model_call_id'] for item in analysis_events})
    return {'status': 'ok', 'reasons': [], 'event_count': len(events), 'runs': runs}
