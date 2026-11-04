"""QA 证据读取与绑定校验；只验证记录，不推断视频内容或审阅者真实性。"""
from __future__ import annotations

from datetime import datetime
from math import isfinite
from pathlib import Path
import re
from typing import Any, Mapping

LAYERS = ("technical", "visual", "action", "audio", "playback", "userAcceptance")
STATUSES = {"pass", "fail", "rejected", "unknown", "pending", "skipped"}


def valid_hash(value: Any) -> bool:
    return isinstance(value, str) and re.fullmatch(r"[0-9a-f]{64}", value) is not None


def canonical_name(name: str) -> str:
    return "userAcceptance" if name == "acceptance" else name


def layer_records(report: Mapping[str, Any], name: str) -> list[Any]:
    """保留所有别名/重复项；冲突不能被最后一个 pass 覆盖。"""
    records = []
    layers = report.get("layers")
    if isinstance(layers, Mapping):
        records.extend(v for k, v in layers.items() if canonical_name(str(k)) == name)
    elif isinstance(layers, list):
        for item in layers:
            if not isinstance(item, Mapping) or not isinstance(item.get("layer"), str):
                records.append(None)
            elif canonical_name(item["layer"]) == name:
                records.append(item)
    elif layers is not None:
        records.append(None)
    records.extend(report[k] for k in (name, "acceptance")
                   if k in report and (k == name or name == "userAcceptance"))
    return records


def evidence_issues(record: Mapping[str, Any], *, artifact: Path,
                    digest: str | None, version: str | None, layer: str,
                    duration: float | None = None) -> list[str]:
    issues = []
    if not valid_hash(digest) or record.get("sha256") != digest:
        issues.append("sha256_unbound")
    if not isinstance(version, str) or not version.strip() or record.get("version") != version:
        issues.append("version_unbound")
    target = record.get("artifact")
    try:
        bound = isinstance(target, str) and bool(target.strip()) and Path(target).resolve() == artifact.resolve()
    except (OSError, ValueError):
        bound = False
    if not bound:
        issues.append("artifact_unbound")
    if not isinstance(record.get("reviewer"), str) or not record["reviewer"].strip():
        issues.append("reviewer_missing")
    try:
        stamp = datetime.fromisoformat(record.get("reviewedAt", "").replace("Z", "+00:00"))
        if stamp.utcoffset() is None:
            raise ValueError("timezone required")
    except (TypeError, ValueError, AttributeError):
        issues.append("review_time_invalid")
    refs = record.get("evidenceRefs")
    if not isinstance(refs, list) or not refs:
        issues.append("evidence_missing")
    else:
        for ref in refs:
            try:
                exists = isinstance(ref, str) and bool(ref.strip()) and Path(ref).is_file() and Path(ref).stat().st_size > 0
            except (OSError, ValueError):
                exists = False
            if not exists:
                issues.append("evidence_unreadable")
    if layer == "action":
        duration_valid = type(duration) in (int, float) and isfinite(duration) and duration > 0
        if not duration_valid:
            issues.append("media_duration_unverified")
        events = record.get("events")
        if not isinstance(events, list) or not events:
            issues.append("action_events_missing")
        else:
            for event in events:
                if not isinstance(event, Mapping):
                    issues.append("action_event_invalid")
                    continue
                start, end = event.get("start"), event.get("end")
                if (not isinstance(event.get("eventId"), str) or not event["eventId"].strip()
                        or type(start) not in (int, float) or type(end) not in (int, float)
                        or not isfinite(start) or not isfinite(end) or not 0 <= start < end):
                    issues.append("action_event_invalid")
                elif duration_valid and end > duration:
                    issues.append("action_event_outside_media")
    checks = record.get("checks")
    if checks is not None and (not isinstance(checks, Mapping) or any(v != "pass" for v in checks.values())):
        issues.append("checks_not_pass")
    required = {"audio": ("listened",), "playback": ("normalSpeed", "completePlayback")}.get(layer, ())
    if required and (not isinstance(checks, Mapping) or any(checks.get(k) != "pass" for k in required)):
        issues.append("content_checks_missing")
    return issues


def evaluate_layer(report: Mapping[str, Any], layer: str, *, artifact: Path,
                   digest: str | None, version: str | None,
                   duration: float | None = None) -> tuple[str, dict[str, Any], tuple[str, ...]]:
    records = layer_records(report, layer)
    if not records:
        return "unknown", {}, ("requires evidence",)
    states = [r.get("status") if isinstance(r, Mapping) else None for r in records]
    # 明确拒收/失败优先；其余非 pass 均保守保留，不接受别名覆盖。
    for state in ("rejected", "fail", "unknown", "pending", "skipped"):
        if state in states:
            return state, {}, ("non-pass review",)
    if any(state != "pass" for state in states):
        return "unknown", {}, ("invalid status",)
    for record in records:
        checks = record.get("checks")
        if isinstance(checks, Mapping) and any(v == "fail" for v in checks.values()):
            return "fail", {}, ("failed check",)
    issues = [issue for r in records for issue in evidence_issues(
        r, artifact=artifact, digest=digest, version=version, layer=layer, duration=duration)]
    if issues:
        return "unknown", {}, tuple(issues)
    fields = {"artifact", "sha256", "version", "reviewer", "reviewedAt", "evidenceRefs", "checks", "events"}
    record = {key: value for key, value in records[0].items() if key in fields}
    return "pass", record, ()
