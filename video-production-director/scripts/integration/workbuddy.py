"""Pure-local WorkBuddy host readiness checks.

The checker accepts only non-secret connector state flags. It never reads,
prints, stores, or validates credential values.
"""
from __future__ import annotations

from dataclasses import dataclass
import hashlib
import json
from pathlib import Path
import re
import shutil
from typing import Any, Mapping


OFFLINE_MODES = frozenset({"offline", "dry-run", "dry_run"})
SUPPORTED_EXECUTION_MODES = frozenset({"offline", "dry-run", "dry_run", "live"})


@dataclass(frozen=True)
class HostCheck:
    code: str
    status: str
    message: str

    def to_dict(self) -> dict[str, str]:
        return {"code": self.code, "status": self.status, "message": self.message}


@dataclass(frozen=True)
class ManifestReport:
    valid: bool
    checks: tuple[HostCheck, ...]

    def to_dict(self) -> dict[str, Any]:
        return {
            "status": "pass" if self.valid else "fail",
            "checks": [check.to_dict() for check in self.checks],
        }


@dataclass(frozen=True)
class WorkBuddyReadiness:
    status: str
    execution_mode: str
    connector_status: str
    credential_status: str
    checks: tuple[HostCheck, ...]
    secret_checked: bool = False

    def to_dict(self) -> dict[str, Any]:
        return {
            "status": self.status,
            "execution_mode": self.execution_mode,
            "connector_status": self.connector_status,
            "credential_status": self.credential_status,
            "checks": [check.to_dict() for check in self.checks],
            "secret_checked": self.secret_checked,
        }


def _connector_status(state: Mapping[str, Any] | None) -> str:
    if not state or not bool(state.get("configured", False)):
        return "not_configured"
    if bool(state.get("network_error", False)):
        return "network_failed"
    if state.get("authenticated") is False:
        return "auth_failed"
    if bool(state.get("provider_rejected", False)):
        return "provider_rejected"
    if state.get("authenticated") is True:
        return "ready"
    return "auth_failed"


def _safe_relative_path(value: Any) -> Path | None:
    if not isinstance(value, str) or not value.strip():
        return None
    path = Path(value)
    if path.is_absolute() or ".." in path.parts:
        return None
    return path


def _file_hash(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _skill_version(skill_path: Path) -> str | None:
    match = re.search(r"^\s*version:\s*[\"']?([^\"'\s]+)", skill_path.read_text(encoding="utf-8"), re.MULTILINE)
    return match.group(1) if match else None


def validate_workbuddy_manifest(manifest: Mapping[str, Any], skill_root: str | Path) -> ManifestReport:
    """Validate package metadata and file hashes without reading credentials."""

    root = Path(skill_root).expanduser().resolve()
    checks: list[HostCheck] = []
    required = (
        "manifestVersion",
        "skillName",
        "skillVersion",
        "entrypoint",
        "files",
        "runtime",
        "mediaTools",
        "supportedModes",
        "credentialPolicy",
    )
    missing = [field for field in required if field not in manifest]
    if missing:
        for field in missing:
            checks.append(HostCheck("manifest_field_missing", "fail", f"manifest field is missing: {field}"))
    if manifest.get("skillName") != "video-production-director":
        checks.append(HostCheck("manifest_skill_name_invalid", "fail", "manifest skillName is invalid"))

    entrypoint = _safe_relative_path(manifest.get("entrypoint"))
    if entrypoint is None:
        checks.append(HostCheck("manifest_entrypoint_invalid", "fail", "manifest entrypoint must be a safe relative path"))
    else:
        entrypoint_path = root / entrypoint
        if not entrypoint_path.is_file():
            checks.append(HostCheck("manifest_entrypoint_missing", "fail", "manifest entrypoint is missing"))
        else:
            actual_version = _skill_version(entrypoint_path)
            if actual_version != manifest.get("skillVersion"):
                checks.append(HostCheck("manifest_skill_version_mismatch", "fail", "manifest and Skill versions differ"))

    files = manifest.get("files")
    if not isinstance(files, list) or not files:
        checks.append(HostCheck("manifest_files_missing", "fail", "manifest files must be a non-empty array"))
    else:
        for item in files:
            if not isinstance(item, Mapping):
                checks.append(HostCheck("manifest_file_entry_invalid", "fail", "manifest file entry must be an object"))
                continue
            relative = _safe_relative_path(item.get("path"))
            expected = str(item.get("sha256", "")).removeprefix("sha256:")
            if relative is None or not re.fullmatch(r"[0-9a-fA-F]{64}", expected):
                checks.append(HostCheck("manifest_file_entry_invalid", "fail", "manifest file path/hash is invalid"))
                continue
            target = root / relative
            if not target.is_file():
                checks.append(HostCheck("manifest_file_missing", "fail", f"manifest file is missing: {relative.as_posix()}"))
            elif _file_hash(target) != expected.lower():
                checks.append(HostCheck("manifest_file_hash_mismatch", "fail", f"manifest file hash mismatch: {relative.as_posix()}"))

    runtime = manifest.get("runtime")
    if not isinstance(runtime, Mapping) or not isinstance(runtime.get("python"), str):
        checks.append(HostCheck("manifest_runtime_invalid", "fail", "manifest runtime.python is required"))
    if not isinstance(runtime, Mapping) or not isinstance(runtime.get("commands"), list) or not runtime.get("commands") or not all(isinstance(command, str) and command.strip() for command in runtime.get("commands", [])):
        checks.append(HostCheck("manifest_runtime_commands_missing", "fail", "manifest runtime.commands must be a non-empty string array"))

    media_tools = manifest.get("mediaTools")
    if not isinstance(media_tools, Mapping):
        checks.append(HostCheck("manifest_media_tools_invalid", "fail", "manifest mediaTools is required"))
    else:
        for name in ("ffmpeg", "ffprobe"):
            tool = media_tools.get(name)
            if not isinstance(tool, Mapping) or not isinstance(tool.get("command"), str) or not isinstance(tool.get("required"), bool):
                checks.append(HostCheck("manifest_media_tool_invalid", "fail", f"manifest mediaTools.{name} must declare command and required"))

    modes = manifest.get("supportedModes")
    if not isinstance(modes, list) or not set(OFFLINE_MODES).intersection(modes) or "live" not in modes:
        checks.append(HostCheck("manifest_modes_invalid", "fail", "manifest supportedModes must include offline, dry-run, and live"))

    credentials = manifest.get("credentialPolicy")
    if not isinstance(credentials, Mapping) or credentials.get("source") != "host-native":
        checks.append(HostCheck("manifest_credential_policy_invalid", "fail", "credentials must use host-native configuration"))
    else:
        states = credentials.get("recordedStates")
        if set(states or ()) != {"configured", "unconfigured"}:
            checks.append(HostCheck("manifest_credential_states_invalid", "fail", "credential state may only be configured or unconfigured"))
        if credentials.get("secretsSerialized") is not False:
            checks.append(HostCheck("manifest_secrets_serialized", "fail", "manifest must not serialize secrets"))

    return ManifestReport(valid=not any(check.status == "fail" for check in checks), checks=tuple(checks))


def assess_workbuddy_integration(
    root: str | Path,
    *,
    skill_root: str | Path | None = None,
    execution_mode: str = "offline",
    connector_state: Mapping[str, Any] | None = None,
    require_ffprobe: bool = False,
    manifest_path: str | Path | None = None,
    require_manifest: bool = False,
) -> WorkBuddyReadiness:
    """Assess a project and host without network or credential access."""

    project_root = Path(root).expanduser().resolve()
    resolved_skill_root = Path(skill_root).expanduser().resolve() if skill_root else project_root
    checks: list[HostCheck] = []
    if (project_root / "project.json").is_file():
        checks.append(HostCheck("project_present", "pass", "project.json is present"))
    else:
        checks.append(HostCheck("project_missing", "fail", "project.json is missing"))
    if (resolved_skill_root / "SKILL.md").is_file():
        checks.append(HostCheck("skill_present", "pass", "SKILL.md is present"))
    else:
        checks.append(HostCheck("skill_missing", "fail", "SKILL.md is missing"))

    resolved_manifest = Path(manifest_path).expanduser().resolve() if manifest_path else resolved_skill_root / "adapters" / "workbuddy" / "manifest.json"
    if resolved_manifest.is_file():
        try:
            manifest = json.loads(resolved_manifest.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            checks.append(HostCheck("manifest_unreadable", "fail", "WorkBuddy manifest is not readable JSON"))
        else:
            manifest_report = validate_workbuddy_manifest(manifest, resolved_skill_root)
            checks.extend(manifest_report.checks)
            if manifest_report.valid:
                checks.append(HostCheck("manifest_valid", "pass", "WorkBuddy manifest version, hashes, and declarations are valid"))
    elif require_manifest:
        checks.append(HostCheck("manifest_missing", "fail", "WorkBuddy manifest is missing"))

    if require_ffprobe:
        if shutil.which("ffprobe"):
            checks.append(HostCheck("ffprobe_present", "pass", "ffprobe is available"))
        else:
            checks.append(HostCheck("ffprobe_missing", "fail", "ffprobe is not available"))

    normalized_mode = str(execution_mode).strip().lower()
    credential_status = "configured" if bool(connector_state and connector_state.get("configured", False)) else "unconfigured"
    if normalized_mode not in SUPPORTED_EXECUTION_MODES:
        connector_status = "invalid_mode"
        checks.append(HostCheck("execution_mode_invalid", "fail", "execution mode must be offline, dry-run, or live"))
    elif normalized_mode in OFFLINE_MODES:
        connector_status = "offline_ready"
        credential_status = "unconfigured"
        checks.append(HostCheck("connector_offline", "pass", "offline mode does not require a connector"))
    else:
        connector_status = _connector_status(connector_state)
        connector_checks = {
            "not_configured": ("credential_not_configured", "connector is not configured"),
            "auth_failed": ("connector_auth_failed", "connector authentication failed"),
            "network_failed": ("connector_network_failed", "connector network check failed"),
            "provider_rejected": ("provider_rejected", "provider rejected the readiness request"),
            "ready": ("connector_ready", "connector readiness flags are ready"),
        }
        code, message = connector_checks[connector_status]
        checks.append(HostCheck(code, "pass" if connector_status == "ready" else "fail", message))

    ready = all(check.status == "pass" for check in checks)
    return WorkBuddyReadiness(
        status="ready" if ready else "blocked",
        execution_mode=normalized_mode,
        connector_status=connector_status,
        credential_status=credential_status,
        checks=tuple(checks),
        secret_checked=False,
    )


__all__ = ["HostCheck", "ManifestReport", "WorkBuddyReadiness", "assess_workbuddy_integration", "validate_workbuddy_manifest"]
