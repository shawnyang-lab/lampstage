"""Layered, offline QA report for candidates and results."""
from __future__ import annotations
from dataclasses import dataclass, asdict
from pathlib import Path
from typing import Any, Mapping
from scripts.media.local_media import inspect_media

LAYERS = ("technical", "visual", "action", "audio", "playback", "acceptance")
@dataclass(frozen=True)
class LayerResult:
    layer: str
    status: str
    checks: Mapping[str, str]
    notes: tuple[str, ...] = ()
    def to_dict(self): return {"layer": self.layer, "status": self.status, "checks": dict(self.checks), "notes": list(self.notes)}
@dataclass(frozen=True)
class QAReport:
    artifact: str
    sha256: str | None
    layers: tuple[LayerResult, ...]
    version: str | None = None
    def to_dict(self): return {"artifact": self.artifact, "sha256": self.sha256, "version": self.version, "layers": [x.to_dict() for x in self.layers], "overall": self.overall}
    @property
    def overall(self) -> str:
        statuses = {x.status for x in self.layers}
        if "fail" in statuses: return "fail"
        if "unknown" in statuses: return "unknown"
        if "skip" in statuses: return "partial"
        return "pass"

def run_qa(path: str | Path, expected: Mapping[str, Any] | None = None, version: str | None = None) -> QAReport:
    expected = expected or {}; info = inspect_media(path); layers: list[LayerResult] = []
    technical = {"exists": "pass" if info.exists else "fail", "sha256": "pass" if info.sha256 else "fail"}
    if info.exists and info.size_bytes == 0: technical["non_empty"] = "fail"
    else: technical["non_empty"] = "pass" if info.exists else "fail"
    layers.append(LayerResult("technical", "fail" if "fail" in technical.values() else "pass", technical, info.errors))
    # Visual/motion/acceptance require human or model evidence; unknown is explicit.
    for name in ("visual", "action", "acceptance"):
        evidence = expected.get(name)
        if evidence is None: layers.append(LayerResult(name, "unknown", {}, ("requires evidence",)))
        else: layers.append(LayerResult(name, "pass" if bool(evidence) else "fail", {"evidence": "pass" if bool(evidence) else "fail"}))
    audio_checks = {"has_audio": "pass" if info.has_audio is True else ("fail" if expected.get("audio_required") and info.has_audio is False else "unknown")}
    layers.append(LayerResult("audio", "fail" if "fail" in audio_checks.values() else ("pass" if "unknown" not in audio_checks.values() else "unknown"), audio_checks))
    playback = "pass" if info.exists and info.size_bytes > 0 else "fail"
    layers.append(LayerResult("playback", playback, {"readable_file": playback}))
    return QAReport(str(Path(path)), info.sha256, tuple(layers), version)

__all__ = ["LAYERS", "LayerResult", "QAReport", "run_qa"]
