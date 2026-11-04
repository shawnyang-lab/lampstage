"""分层离线 QA：探针只证明媒体元数据，内容通过必须有绑定审阅证据。"""
from __future__ import annotations
from dataclasses import dataclass, field
from datetime import datetime, timezone
from math import isfinite
from pathlib import Path
from typing import Any, Mapping
from scripts.media.local_media import inspect_media
from scripts.review.evidence import LAYERS, evaluate_layer, layer_records, valid_hash

@dataclass(frozen=True)
class LayerResult:
    layer: str
    status: str
    checks: Mapping[str, str]
    notes: tuple[str, ...] = ()
    evidence: Mapping[str, Any] = field(default_factory=dict)

    def to_dict(self):
        return {**self.evidence, "status": self.status, "checks": dict(self.checks), "notes": list(self.notes)}

@dataclass(frozen=True)
class QAReport:
    artifact: str
    sha256: str | None
    layers: tuple[LayerResult, ...]
    version: str | None = None

    def to_dict(self):
        return {"schemaVersion": 2, "artifact": self.artifact, "sha256": self.sha256,
                "version": self.version, "layers": {x.layer: x.to_dict() for x in self.layers},
                "overall": self.overall}

    @property
    def overall(self) -> str:
        statuses = {x.status for x in self.layers}
        if statuses & {"fail", "rejected"}:
            return "fail"
        return "pass" if statuses == {"pass"} and len(self.layers) == len(LAYERS) else "unknown"


def run_qa(path: str | Path, expected: Mapping[str, Any] | None = None, version: str | None = None) -> QAReport:
    expected = expected if isinstance(expected, Mapping) else {}
    artifact = Path(path).resolve()
    try:
        info = inspect_media(artifact)
    except (OSError, ValueError):
        # 不将探针不可用降级成文件存在即通过。
        return QAReport(str(artifact), None, tuple(LayerResult(n, "fail" if n == "technical" else "unknown", {}, ("inspection_failed",)) for n in LAYERS), version)
    technical = {"exists": "pass" if info.exists else "fail",
                 "sha256": "pass" if valid_hash(info.sha256) else "fail",
                 "nonEmpty": "pass" if info.size_bytes > 0 else "fail",
                 "probe": "fail" if info.errors else "pass",
                 "videoMetadata": "pass" if info.format and type(info.duration) in (int, float)
                                  and isfinite(info.duration) and info.duration > 0
                                  and info.width and info.width > 0 and info.height and info.height > 0 else "unknown"}
    layers = []
    binding_issues = []
    for key, actual in (("artifact", str(artifact)), ("sha256", info.sha256), ("version", version)):
        if key in expected:
            value = expected[key]
            if key == "artifact":
                try:
                    matches = isinstance(value, str) and Path(value).resolve() == artifact
                except (OSError, ValueError):
                    matches = False
            else:
                matches = value == actual
            if not matches:
                binding_issues.append(key + "_mismatch")
    if expected.get("overall") not in (None, "pass"):
        binding_issues.append("report_not_pass")
    for name in LAYERS:
        status, record, notes = evaluate_layer(expected, name, artifact=artifact, digest=info.sha256,
                                              version=version, duration=info.duration)
        checks = dict(record.get("checks", {}))
        if name == "technical":
            checks.update(technical)
            if "fail" in technical.values():
                status = "fail"
            elif "unknown" in technical.values():
                status = "unknown" if status not in ("fail", "rejected") else status
            elif not layer_records(expected, name):
                # 自动探针有真实执行者/时间，声明范围仅元数据；不声称完整解码。
                status = "pass" if isinstance(version, str) and version.strip() else "unknown"
                record = {"artifact": str(artifact), "sha256": info.sha256, "version": version,
                          "reviewer": "local.ffprobe-metadata", "reviewedAt": datetime.now(timezone.utc).isoformat(),
                          "evidenceRefs": [str(artifact)]}
                if status != "pass":
                    record.pop("version", None)
            notes += tuple(info.errors)
        if binding_issues:
            status = status if status in ("fail", "rejected") else "unknown"
            notes += tuple(binding_issues)
        layers.append(LayerResult(name, status, checks, notes, record))
    return QAReport(str(artifact), info.sha256, tuple(layers), version)

__all__ = ["LAYERS", "LayerResult", "QAReport", "run_qa"]
