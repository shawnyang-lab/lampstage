"""Local-only media inspection and deterministic placeholder interface."""
from __future__ import annotations
from dataclasses import dataclass, asdict
from hashlib import sha256
from pathlib import Path
import json
import mimetypes
import subprocess
from typing import Any

@dataclass(frozen=True)
class MediaInspection:
    path: str
    exists: bool
    size_bytes: int
    sha256: str | None
    media_type: str | None
    format: str | None = None
    duration: float | None = None
    width: int | None = None
    height: int | None = None
    frame_rate: float | None = None
    has_audio: bool | None = None
    decoder: str = "local"
    errors: tuple[str, ...] = ()
    def to_dict(self) -> dict[str, Any]: return asdict(self)


def _hash(path: Path) -> str:
    digest = sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""): digest.update(chunk)
    return digest.hexdigest()


def inspect_media(path: str | Path, use_ffprobe: bool = True) -> MediaInspection:
    file = Path(path); media_type = mimetypes.guess_type(file.name)[0]
    if not file.exists(): return MediaInspection(str(file), False, 0, None, media_type, errors=("missing",))
    errors: list[str] = []; fmt = duration = width = height = frame_rate = has_audio = None
    if use_ffprobe:
        try:
            raw = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=format_name,duration:stream=codec_type,width,height,r_frame_rate", "-of", "json", str(file)], capture_output=True, text=True, check=False, timeout=10)
            if raw.returncode == 0:
                data = json.loads(raw.stdout or "{}"); streams = data.get("streams", []); info = data.get("format", {})
                fmt = info.get("format_name"); duration = float(info["duration"]) if info.get("duration") else None
                has_audio = any(s.get("codec_type") == "audio" for s in streams)
                video = next((s for s in streams if s.get("codec_type") == "video"), None)
                if video:
                    width, height = video.get("width"), video.get("height")
                    rate = video.get("r_frame_rate")
                    if rate and "/" in rate:
                        n, d = rate.split("/", 1); frame_rate = float(n) / float(d) if float(d) else None
            else: errors.append("ffprobe_failed")
        except (FileNotFoundError, subprocess.TimeoutExpired, ValueError, json.JSONDecodeError): errors.append("ffprobe_unavailable")
    return MediaInspection(str(file), True, file.stat().st_size, _hash(file), media_type, fmt, duration, width, height, frame_rate, has_audio, errors=tuple(errors))


def write_placeholder_manifest(output: str | Path, *, operation: str, inputs: list[str | Path], parameters: dict[str, Any] | None = None) -> Path:
    """Write a truthful placeholder manifest; it never claims to be playable media."""
    destination = Path(output); destination.parent.mkdir(parents=True, exist_ok=True)
    manifest = {"placeholder": True, "operation": operation, "inputs": [], "parameters": parameters or {}, "network": "disabled", "paid_service": "not_called"}
    for item in inputs:
        inspection = inspect_media(item, use_ffprobe=False); manifest["inputs"].append({"path": inspection.path, "exists": inspection.exists, "sha256": inspection.sha256})
    destination.write_text(json.dumps(manifest, indent=2, sort_keys=True), encoding="utf-8")
    return destination

__all__ = ["MediaInspection", "inspect_media", "write_placeholder_manifest"]
