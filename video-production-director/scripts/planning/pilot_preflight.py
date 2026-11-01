"""Offline single-shot Pilot preflight and fake outcome records."""
from __future__ import annotations

from dataclasses import dataclass, field
import hashlib
import json
from pathlib import Path
from typing import Any, Iterable, Mapping

from scripts.providers.registry import ProviderCapability, RouteDecision, RouteRequest, route


OFFLINE_MODES = frozenset({"offline", "dry-run", "dry_run"})
OUTCOMES = frozenset({"queued", "running", "completed", "failed", "rejected"})
CRITICALITY_RANK = {"P0": 0, "P1": 1, "P2": 2}


@dataclass(frozen=True)
class PilotIssue:
    code: str
    message: str
    severity: str = "error"

    def to_dict(self) -> dict[str, str]:
        return {"code": self.code, "message": self.message, "severity": self.severity}


@dataclass(frozen=True)
class PilotPreflightReport:
    ready: bool
    dry_run_ready: bool
    execution_ready: bool
    execution_mode: str
    scene_id: str | None
    provider: str | None
    request_hash: str
    issues: tuple[PilotIssue, ...] = ()
    checklist: Mapping[str, str] = field(default_factory=dict)
    rollback: Mapping[str, Any] = field(default_factory=dict)
    stop_conditions: tuple[str, ...] = ()

    def errors(self) -> tuple[PilotIssue, ...]:
        return tuple(issue for issue in self.issues if issue.severity == "error")

    def warnings(self) -> tuple[PilotIssue, ...]:
        return tuple(issue for issue in self.issues if issue.severity == "warning")

    def to_dict(self) -> dict[str, Any]:
        return {
            "ready": self.ready,
            "dry_run_ready": self.dry_run_ready,
            "execution_ready": self.execution_ready,
            "execution_mode": self.execution_mode,
            "scene_id": self.scene_id,
            "provider": self.provider,
            "request_hash": self.request_hash,
            "issues": [issue.to_dict() for issue in self.issues],
            "checklist": dict(self.checklist),
            "rollback": dict(self.rollback),
            "stop_conditions": list(self.stop_conditions),
        }


def _issue(issues: list[PilotIssue], code: str, message: str, severity: str = "error") -> None:
    issues.append(PilotIssue(code, message, severity))


def _scene_key(scene: Mapping[str, Any]) -> tuple[int, float, str]:
    criticality = str(scene.get("criticality", "unknown")).upper()
    return (CRITICALITY_RANK.get(criticality, 3), -float(scene.get("risk_score", 0) or 0), str(scene.get("id", "")))


def _request_hash(project_id: str, scene: Mapping[str, Any], provider: str | None) -> str:
    payload = {"project_id": project_id, "provider": provider, "scene": scene}
    canonical = json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def _scene_inputs(scene: Mapping[str, Any]) -> list[Mapping[str, Any]]:
    values = scene.get("inputs", [])
    if isinstance(values, Mapping):
        values = [values]
    return [value for value in values if isinstance(value, Mapping)]


def _route_scene(scene: Mapping[str, Any], registry: Iterable[ProviderCapability] | None) -> RouteDecision:
    inputs = _scene_inputs(scene)
    request = RouteRequest.from_dict(
        {
            "media_type": scene.get("media_type", "video"),
            "operation": scene.get("operation", "generate"),
            "duration": scene.get("duration", scene.get("requested_duration")),
            "input_kinds": scene.get("input_kinds", [item.get("kind", item.get("type")) for item in inputs]),
            "aspect_ratio": scene.get("aspect_ratio"),
            "resolution": scene.get("resolution"),
            "requires_reference": scene.get("requires_reference", False),
            "requires_audio": scene.get("requires_audio", False),
        }
    )
    return route(request, registry=registry, preferred=scene.get("preferred_providers", []))


def preflight_pilot(
    plan: Mapping[str, Any],
    *,
    registry: Iterable[ProviderCapability] | None = None,
    check_paths: bool = True,
) -> PilotPreflightReport:
    """Validate one highest-risk scene without network or Provider side effects."""

    issues: list[PilotIssue] = []
    checklist: dict[str, str] = {}
    project_id = str(plan.get("project_id", ""))
    if not project_id:
        _issue(issues, "project_id_missing", "project_id is required")

    execution_mode = str(plan.get("execution_mode", "offline")).strip().lower()
    if execution_mode not in OFFLINE_MODES | {"live"}:
        _issue(issues, "execution_mode_invalid", "execution_mode must be offline, dry-run, or live")

    credential_status = str(plan.get("credential_status", "unconfigured")).strip().lower()
    if credential_status not in {"configured", "unconfigured"}:
        _issue(issues, "credential_status_invalid", "credential_status must be configured or unconfigured")
    if execution_mode == "live" and credential_status != "configured":
        _issue(issues, "credential_not_configured", "live Pilot requires configured host credentials")
    if execution_mode == "live" and plan.get("live_authorized") is not True:
        _issue(issues, "live_authorization_missing", "live Pilot requires explicit authorization")
    checklist["credentials"] = "pass" if credential_status == "configured" or execution_mode in OFFLINE_MODES else "fail"

    if plan.get("rights_authorized") is not True:
        _issue(issues, "rights_not_authorized", "authorized input rights are required")
        checklist["rights"] = "fail"
    else:
        checklist["rights"] = "pass"

    budget = plan.get("budget")
    if not isinstance(budget, Mapping):
        _issue(issues, "budget_missing", "budget with max_amount and estimated_amount is required")
        checklist["budget"] = "fail"
    else:
        try:
            maximum = float(budget["max_amount"])
            estimated = float(budget["estimated_amount"])
            if maximum < 0 or estimated < 0:
                raise ValueError
            if estimated > maximum:
                _issue(issues, "budget_exceeded", "estimated Pilot cost exceeds the budget")
                checklist["budget"] = "fail"
            else:
                checklist["budget"] = "pass"
        except (KeyError, TypeError, ValueError):
            _issue(issues, "budget_invalid", "budget amounts must be non-negative numbers")
            checklist["budget"] = "fail"

    rollback = plan.get("rollback")
    if not isinstance(rollback, Mapping) or rollback.get("parent_immutable") is not True or not str(rollback.get("restore_ref", "")).strip():
        _issue(issues, "rollback_not_ready", "rollback requires immutable parent and restore_ref")
        checklist["rollback"] = "fail"
    else:
        checklist["rollback"] = "pass"

    raw_stop_conditions = plan.get("stop_conditions", [])
    stop_conditions = tuple(str(value) for value in raw_stop_conditions if str(value).strip()) if isinstance(raw_stop_conditions, list) else ()
    if not stop_conditions:
        _issue(issues, "stop_conditions_missing", "at least one Pilot stop condition is required")
        checklist["stop_conditions"] = "fail"
    else:
        checklist["stop_conditions"] = "pass"

    scenes = plan.get("scenes", plan.get("segments", []))
    if not isinstance(scenes, list) or not scenes:
        _issue(issues, "no_scenes", "at least one scene is required for a Pilot")
        checklist["highest_risk_scene"] = "fail"
        return PilotPreflightReport(False, False, False, execution_mode, None, "", tuple(issues), checklist, dict(rollback or {}), stop_conditions)
    ranked_scenes = sorted((scene for scene in scenes if isinstance(scene, Mapping)), key=_scene_key)
    if not ranked_scenes:
        _issue(issues, "scenes_invalid", "Pilot scenes must be objects")
        checklist["highest_risk_scene"] = "fail"
        return PilotPreflightReport(False, False, False, execution_mode, None, "", tuple(issues), checklist, dict(rollback or {}), stop_conditions)
    requested_scene_id = plan.get("pilot_scene_id")
    if requested_scene_id is not None:
        selected = next((scene for scene in scenes if isinstance(scene, Mapping) and str(scene.get("id")) == str(requested_scene_id)), None)
        if selected is None:
            _issue(issues, "pilot_scene_missing", "pilot_scene_id does not match a scene")
            selected = ranked_scenes[0]
        elif ranked_scenes and str(selected.get("id")) != str(ranked_scenes[0].get("id")):
            _issue(issues, "pilot_not_highest_risk", "pilot_scene_id must select the highest-risk scene")
    else:
        selected = ranked_scenes[0]
    scene_id = str(selected.get("id", ""))
    checklist["highest_risk_scene"] = "pass" if scene_id else "fail"
    if not scene_id:
        _issue(issues, "scene_id_missing", "selected Pilot scene must have an id")

    inputs = _scene_inputs(selected)
    if not inputs:
        _issue(issues, "inputs_missing", "highest-risk scene must declare inputs")
    for item in inputs:
        required = bool(item.get("required", True))
        path = item.get("path")
        ref = item.get("ref")
        if required and not path and not ref:
            _issue(issues, "input_incomplete", "required input needs a local path or reference")
        if check_paths and required and path and not Path(str(path)).exists():
            _issue(issues, "input_missing", f"required input does not exist: {path}")
    checklist["inputs"] = "fail" if any(issue.code in {"inputs_missing", "input_incomplete", "input_missing"} for issue in issues) else "pass"

    try:
        decision = _route_scene(selected, registry)
    except (KeyError, TypeError, ValueError):
        decision = None
        _issue(issues, "capability_mismatch", "Pilot scene cannot be converted into a route request")
    provider = decision.provider if decision and decision.ok else None
    if not decision or not decision.ok:
        _issue(issues, "capability_mismatch", "no registered Provider capability satisfies the Pilot scene")
        checklist["provider_capability"] = "fail"
        provider_verified = False
    else:
        provider_verified = decision.capability is not None and decision.capability.availability == "verified"
        checklist["provider_capability"] = "pass" if provider_verified else "warning"
        if not provider_verified:
            _issue(issues, "provider_unverified", f"{provider} is not verified for live execution", "warning")

    request_hash = _request_hash(project_id, selected, provider)
    declared_hash = plan.get("request_hash")
    if declared_hash is not None and str(declared_hash) != request_hash:
        _issue(issues, "request_hash_mismatch", "declared request_hash does not match the frozen Pilot request")

    ready = not any(issue.severity == "error" for issue in issues)
    dry_run_ready = ready and execution_mode in OFFLINE_MODES
    execution_ready = ready and execution_mode == "live" and credential_status == "configured" and plan.get("live_authorized") is True and provider_verified
    checklist["dry_run_isolation"] = "pass"
    return PilotPreflightReport(ready, dry_run_ready, execution_ready, execution_mode, scene_id, provider, request_hash, tuple(issues), checklist, dict(rollback or {}), stop_conditions)


def build_dry_run_record(report: PilotPreflightReport, *, outcome: str = "completed") -> dict[str, Any]:
    """Create a fake Pilot outcome that is explicit about being non-live."""

    if not report.dry_run_ready:
        raise ValueError("Pilot preflight is not ready for a dry-run")
    if outcome not in OUTCOMES:
        raise ValueError(f"outcome must be one of {sorted(OUTCOMES)}")
    return {
        "kind": "pilot_dry_run",
        "status": outcome,
        "execution_mode": report.execution_mode,
        "dry_run": True,
        "network": False,
        "paid_service": False,
        "scene_id": report.scene_id,
        "provider": report.provider,
        "request_hash": report.request_hash,
        "remote_call_id": "fake_" + report.request_hash[:16],
        "acceptance": "unverified",
        "rollback": dict(report.rollback),
        "stop_conditions": list(report.stop_conditions),
    }


__all__ = ["PilotIssue", "PilotPreflightReport", "build_dry_run_record", "preflight_pilot"]
