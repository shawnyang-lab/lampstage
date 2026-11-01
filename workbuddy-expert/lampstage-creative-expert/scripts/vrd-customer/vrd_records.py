"""Shared helpers for video-replica-director project records.

Append-only JSONL records, SHA-256 hashing, timezone-aware timestamps, and media probing.
Standard library only, plus ffprobe on PATH for probe().
"""

from __future__ import annotations

import hashlib
import json
import math
import os
import stat
import shutil
import subprocess
import tempfile
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Iterable

SHANGHAI = timezone(timedelta(hours=8), "Asia/Shanghai")


def strict_json_loads(data):
    """Parse exactly the supplied bytes; reject ambiguous/non-finite JSON objects."""
    def pairs(items):
        result = {}
        for key, value in items:
            if key in result:
                raise ValueError('invalid_json')
            result[key] = value
        return result
    def finite(value):
        result = float(value)
        if not math.isfinite(result):
            raise ValueError('invalid_json')
        return result
    def constant(value):
        raise ValueError('invalid_json')
    try:
        if isinstance(data, bytes):
            data = data.decode('utf-8')
        result = json.loads(data, object_pairs_hook=pairs, parse_float=finite,
                            parse_constant=constant)
    except (UnicodeError, ValueError, TypeError) as exc:
        raise ValueError('invalid_json') from exc
    if not isinstance(result, dict):
        raise ValueError('invalid_json')
    return result


def read_json_object(path):
    return strict_json_loads(Path(path).read_bytes())


class ProjectBusy(RuntimeError):
    """Another process owns the project's mutation lock."""


def safe_absolute_path(value: Path) -> Path:
    """初始化与受控复制使用的路径；逐层拒绝链接和Windows重解析点。"""
    path = Path(value)
    if ('\x00' in str(path) or '..' in path.parts or str(path).startswith(('\\\\', '//'))):
        raise ValueError('invalid_local_path')
    path = path.absolute()
    for part in (path, *path.parents):
        try:
            info = part.lstat()
        except FileNotFoundError:
            continue
        if stat.S_ISLNK(info.st_mode) or getattr(info, 'st_file_attributes', 0) & 0x400:
            raise ValueError('invalid_local_path')
    return path.resolve()


@contextmanager
def initialization_workspace(dest: Path):
    """同级OS独占锁覆盖检查、构建和发布，不删除永久锁文件。"""
    dest = safe_absolute_path(dest)
    dest.parent.mkdir(parents=True, exist_ok=True)
    lock_name = 'init-' + hashlib.sha256(os.path.normcase(str(dest)).encode()).hexdigest()[:32]
    with project_lock(dest.parent, lock_name):
        if dest.exists():
            raise ValueError('destination_exists')
        with tempfile.TemporaryDirectory(prefix=f'.{dest.name}-init-', dir=dest.parent) as temporary:
            stage = safe_absolute_path(Path(temporary))
            if stage.parent != dest.parent:
                raise ValueError('invalid_local_path')
            yield stage


def publish_initialization(stage: Path, dest: Path) -> None:
    stage, dest = safe_absolute_path(stage), safe_absolute_path(dest)
    if stage.parent != dest.parent or not stage.name.startswith(f'.{dest.name}-init-'):
        raise ValueError('invalid_local_path')
    if dest.exists():
        raise ValueError('destination_exists')
    # 同文件系统rename是提交点；不使用replace覆盖现有工程。
    os.rename(stage, dest)


@contextmanager
def project_lock(project: Path, name: str = "submission"):
    """Nonblocking OS lock; released by the OS even if a worker exits unexpectedly.

    Keep the lock file in place. Unlinking a live lock would allow another process to
    lock a different file at the same name. All paid submitters use the same name.
    """
    if not name.replace("-", "").isalnum():
        raise ValueError("invalid lock name")
    folder = Path(project) / ".vrd-locks"
    folder.mkdir(parents=True, exist_ok=True)
    handle = (folder / f"{name}.lock").open("a+b")
    locked = False
    try:
        if handle.seek(0, 2) == 0:
            handle.write(b"0")
            handle.flush()
        handle.seek(0)
        try:
            if os.name == "nt":
                import msvcrt
                msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl
                fcntl.flock(handle.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
            locked = True
        except OSError as exc:
            raise ProjectBusy("project is busy; inspect the existing attempt, do not submit concurrently") from exc
        yield
    finally:
        if locked:
            handle.seek(0)
            if os.name == "nt":
                import msvcrt
                msvcrt.locking(handle.fileno(), msvcrt.LK_UNLCK, 1)
            else:
                import fcntl
                fcntl.flock(handle.fileno(), fcntl.LOCK_UN)
        handle.close()


def require_research_profile(project: Path) -> None:
    """Legacy local projects remain research-only; expert work must use its connector."""
    config = Path(project) / "project.json"
    if not config.is_file():
        return
    data = json.loads(config.read_text(encoding="utf-8"))
    profile = data.get("execution_profile")
    if profile not in (None, "research_direct") or data.get("engine") not in (None, "vrd_local"):
        raise ValueError("direct provider is restricted to research_direct projects; use the expert connector")


@contextmanager
def frozen_assets(paths: list[Path], expected_hashes: list[str]):
    """Copy inputs once and verify the copies against the already reviewed request."""
    if len(paths) != len(expected_hashes):
        raise ValueError("input hash count mismatch")
    with tempfile.TemporaryDirectory(prefix="vrd-inputs-") as temp:
        copies = []
        for index, (source, expected) in enumerate(zip(paths, expected_hashes)):
            dest = Path(temp) / str(index) / source.name
            dest.parent.mkdir()
            shutil.copyfile(source, dest)
            if sha256_file(dest) != expected:
                raise ValueError("input changed after planning; re-plan and review the changed input")
            copies.append(dest)
        yield copies


def now_iso() -> str:
    return datetime.now(SHANGHAI).isoformat(timespec="seconds")


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with Path(path).open("rb") as handle:
        for chunk in iter(lambda: handle.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def canonical_hash(value: Any) -> str:
    text = json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def records_dir(project: Path) -> Path:
    path = Path(project) / "records"
    path.mkdir(parents=True, exist_ok=True)
    return path


def append(project: Path, name: str, event: dict[str, Any]) -> dict[str, Any]:
    """Append one event to records/<name>.jsonl. Never rewrites history."""
    event = {"occurred_at": now_iso(), **event}
    with (records_dir(project) / f"{name}.jsonl").open("a", encoding="utf-8") as handle:
        handle.write(json.dumps(event, ensure_ascii=False) + "\n")
    return event


def read(project: Path, name: str) -> list[dict[str, Any]]:
    path = Path(project) / "records" / f"{name}.jsonl"
    if not path.exists():
        return []
    events = []
    for line_number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
        if not line.strip():
            continue
        try:
            events.append(json.loads(line))
        except json.JSONDecodeError as exc:
            raise SystemExit(f"{path}:{line_number} is not valid JSON: {exc}") from exc
    return events


def relpath(project: Path, path: Path) -> str:
    try:
        return Path(path).resolve().relative_to(Path(project).resolve()).as_posix()
    except ValueError:
        return str(Path(path).resolve())


def register_asset(project: Path, path: Path, *, asset_id: str, kind: str, role: str,
                   origin: str, parents: Iterable[str] = (), metadata: dict | None = None) -> dict[str, Any]:
    return append(project, "assets", {
        "id": asset_id,
        "path_or_source": relpath(project, path),
        "sha256": sha256_file(path),
        "kind": kind,
        "role": role,
        "origin": origin,
        "parents": list(parents),
        "observed_metadata": metadata or {},
    })


def probe(path: Path) -> dict[str, Any]:
    """Return a compact ffprobe summary: streams with codec/size/fps/duration/frames."""
    completed = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries",
         "stream=codec_type,codec_name,width,height,avg_frame_rate,duration,nb_frames,sample_rate,channels:"
         "format=duration", "-of", "json", str(path)],
        check=True, capture_output=True, text=True, encoding="utf-8", errors="replace",
    )
    raw = json.loads(completed.stdout)
    streams = []
    for stream in raw.get("streams", []):
        item = {key: stream.get(key) for key in (
            "codec_type", "codec_name", "width", "height", "avg_frame_rate",
            "duration", "nb_frames", "sample_rate", "channels") if stream.get(key) is not None}
        streams.append(item)
    return {"streams": streams, "format_duration": raw.get("format", {}).get("duration")}


def has_audio(summary: dict[str, Any]) -> bool:
    return any(stream.get("codec_type") == "audio" for stream in summary.get("streams", []))


def validate_media(path: Path, kind: str) -> dict[str, Any]:
    """Require decodable visual media before registering a generated output as such."""
    try:
        media = probe(path)
        visual = next((s for s in media.get("streams", []) if s.get("codec_type") == "video"), None)
        if (not visual or not visual.get("width") or not visual.get("height")
                or kind == "image" and visual.get("codec_name") not in {"png", "mjpeg", "webp"}):
            raise ValueError("output has no supported visual stream")
        command = ["ffmpeg", "-v", "error", "-xerror", "-i", str(path), "-map", "0:v:0"]
        if kind == "image":
            command += ["-frames:v", "1"]
        subprocess.run(command + ["-f", "null", "-"], check=True, capture_output=True)
        return media
    except (OSError, subprocess.CalledProcessError, StopIteration) as exc:
        raise ValueError("generated output is not decodable visual media") from exc
