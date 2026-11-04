"""Offline production-plan validation and pre-generation pilot gate."""
from __future__ import annotations
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Iterable, Mapping
from scripts.providers.registry import ProviderCapability, RouteRequest, RouteDecision, is_valid_duration, route

@dataclass(frozen=True)
class GateIssue:
    code: str
    message: str
    scene_id: str | None = None
    severity: str = "error"
    def to_dict(self) -> dict[str, Any]: return {"code": self.code, "message": self.message, "scene_id": self.scene_id, "severity": self.severity}

@dataclass(frozen=True)
class GateReport:
    ready: bool
    issues: tuple[GateIssue, ...] = ()
    routes: Mapping[str, RouteDecision] = field(default_factory=dict)
    def errors(self) -> tuple[GateIssue, ...]: return tuple(i for i in self.issues if i.severity == "error")
    def warnings(self) -> tuple[GateIssue, ...]: return tuple(i for i in self.issues if i.severity == "warning")
    @property
    def execution_ready(self) -> bool: return self.ready and not self.warnings()
    def to_dict(self) -> dict[str, Any]:
        return {"ready": self.ready, "execution_ready": self.execution_ready, "issues": [i.to_dict() for i in self.issues], "routes": {k: {"provider": v.provider, "ok": v.ok, "reasons": list(v.reasons)} for k, v in self.routes.items()}}


def _scene_inputs(scene: Mapping[str, Any]) -> list[Mapping[str, Any]]:
    values = scene.get("inputs", [])
    if isinstance(values, Mapping): values = [values]
    return [v if isinstance(v, Mapping) else {"kind": "unknown", "path": str(v)} for v in values]


def validate_plan(plan: Mapping[str, Any], registry: Iterable[ProviderCapability] | None = None, check_paths: bool = True) -> GateReport:
    """Validate durations, inputs and provider capability compatibility without side effects."""
    issues: list[GateIssue] = []; routes: dict[str, RouteDecision] = {}
    scenes = plan.get("scenes", plan.get("segments", []))
    if not scenes: issues.append(GateIssue("no_scenes", "plan must contain at least one scene"))
    ratio_max = float(plan.get("duration_ratio_max", 1.15))
    for index, scene in enumerate(scenes):
        sid = str(scene.get("id", f"scene-{index + 1}"))
        duration = scene.get("duration", scene.get("requested_duration"))
        source_duration = scene.get("source_duration")
        if duration is None: issues.append(GateIssue("duration_missing", "scene has no requested duration", sid)); continue
        raw_duration = duration
        try: duration = float(duration)
        except (TypeError, ValueError): issues.append(GateIssue("duration_invalid", "duration must be numeric", sid)); continue
        if duration <= 0: issues.append(GateIssue("duration_non_positive", "duration must be > 0", sid))
        if scene.get("operation", "generate") in {"generate", "reference_generate"} and not is_valid_duration(raw_duration):
            issues.append(GateIssue("duration_invalid", "Lampstage generation duration must be an integer from 5 to 15", sid))
        if source_duration is not None:
            try:
                ratio = duration / float(source_duration)
                if ratio > ratio_max + 1e-9: issues.append(GateIssue("duration_ratio_exceeded", f"output/source ratio {ratio:.3f} exceeds {ratio_max:.3f}", sid))
            except (TypeError, ValueError, ZeroDivisionError): issues.append(GateIssue("source_duration_invalid", "source_duration must be numeric and non-zero", sid))
        for item in _scene_inputs(scene):
            kind = item.get("kind", item.get("type"))
            if not kind: issues.append(GateIssue("input_kind_missing", "input kind is required", sid))
            path = item.get("path")
            required = bool(item.get("required", True))
            if check_paths and required and path and not Path(path).exists(): issues.append(GateIssue("input_missing", f"required input does not exist: {path}", sid))
        req = RouteRequest.from_dict({"media_type": scene.get("media_type", "video"), "operation": scene.get("operation", "generate"), "duration": raw_duration, "input_kinds": scene.get("input_kinds", [i.get("kind", i.get("type")) for i in _scene_inputs(scene) if i.get("kind", i.get("type"))]), "aspect_ratio": scene.get("aspect_ratio"), "resolution": scene.get("resolution"), "requires_reference": scene.get("requires_reference", False), "requires_audio": scene.get("requires_audio", False)})
        decision = route(req, registry=registry, preferred=scene.get("preferred_providers", [])); routes[sid] = decision
        if not decision.ok: issues.append(GateIssue("capability_mismatch", "; ".join(decision.reasons) or "no provider can satisfy scene", sid))
        elif decision.capability and decision.capability.availability != "local":
            issues.append(GateIssue("provider_unverified", f"{decision.provider} is external/unverified; connection check required before execution", sid, "warning"))
        if decision.ok and decision.capability:
            unreliable = set(float(x) for x in decision.capability.metadata.get("observed_unreliable_durations", []))
            if duration in unreliable:
                issues.append(GateIssue("duration_observed_unreliable", f"{decision.provider} has observed failures/rejections at {duration:g}s; require pilot confirmation", sid, "warning"))
    return GateReport(ready=not any(i.severity == "error" for i in issues), issues=tuple(issues), routes=routes)

pilot_gate = validate_plan
__all__ = ["GateIssue", "GateReport", "validate_plan", "pilot_gate"]



