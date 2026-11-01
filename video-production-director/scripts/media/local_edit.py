"""Pure-data local edit and repair planning.

This module plans a bounded edit and its lineage. It does not perform pixel
editing, tracking, masking, rendering, or Provider calls.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
import hashlib
import json
import math
from typing import Any, Iterable, Mapping


TRACKING_STATUSES = frozenset({"verified", "observed", "unknown", "unsupported"})


def _now() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def _hash_payload(value: Mapping[str, Any]) -> str:
    canonical = json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def _number(value: Any, name: str) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(float(value)):
        raise ValueError(f"{name} must be a finite number")
    return float(value)


def _interval(start_s: Any, end_s: Any, duration: float, name: str) -> tuple[float, float]:
    start = _number(start_s, f"{name}.start_s")
    end = _number(end_s, f"{name}.end_s")
    if start < 0 or end <= start or end > duration:
        raise ValueError(f"{name} must satisfy 0 <= start < end <= timeline duration")
    return start, end


def _region(value: Mapping[str, Any]) -> dict[str, float]:
    if not isinstance(value, Mapping):
        raise ValueError("region must be an object")
    result = {key: _number(value.get(key), f"region.{key}") for key in ("x", "y", "width", "height")}
    if result["x"] < 0 or result["y"] < 0 or result["width"] <= 0 or result["height"] <= 0:
        raise ValueError("region must have non-negative origin and positive size")
    if result["x"] + result["width"] > 1 or result["y"] + result["height"] > 1:
        raise ValueError("region must fit inside normalized 0..1 coordinates")
    return result


def _frames(start_s: float, end_s: float, fps: float) -> dict[str, Any]:
    return {
        "start_s": start_s,
        "end_s": end_s,
        "start_frame": math.floor(start_s * fps),
        "end_frame": math.ceil(end_s * fps),
    }


def _gaps(value: Iterable[Mapping[str, Any]], duration: float) -> tuple[dict[str, float], ...]:
    result: list[dict[str, float]] = []
    for index, gap in enumerate(value):
        if not isinstance(gap, Mapping):
            raise ValueError(f"tracking_gaps[{index}] must be an object")
        start, end = _interval(gap.get("start_s"), gap.get("end_s"), duration, f"tracking_gaps[{index}]")
        result.append({"start_s": start, "end_s": end})
    return tuple(result)


@dataclass(frozen=True)
class LocalEditPlan:
    payload: Mapping[str, Any]

    def to_dict(self) -> dict[str, Any]:
        return json.loads(json.dumps(self.payload, ensure_ascii=False))


def build_local_edit_plan(
    *,
    edit_id: str,
    parent_id: str,
    parent_version: int,
    parent_hash: str,
    child_id: str,
    fps: float,
    timeline_duration: float,
    edit_start_s: float,
    edit_end_s: float,
    region: Mapping[str, Any],
    mask_source: str,
    product_lock: Mapping[str, Any] | None,
    tracking_status: str = "unknown",
    tracking_gaps: Iterable[Mapping[str, Any]] = (),
    context_before_frames: int = 0,
    context_after_frames: int = 0,
    audio_policy: str = "preserve",
    parent_clip_hashes: Mapping[str, str] | None = None,
    child_clip_hashes: Mapping[str, str] | None = None,
    changed_clip_ids: Iterable[str] = (),
    created_by: str = "local_edit",
) -> LocalEditPlan:
    """Build a deterministic local edit plan without touching media files."""

    if not str(edit_id).strip() or not str(parent_id).strip() or not str(child_id).strip():
        raise ValueError("edit_id, parent_id, and child_id are required")
    if not isinstance(parent_version, int) or parent_version < 1:
        raise ValueError("parent_version must be a positive integer")
    if not str(parent_hash).strip():
        raise ValueError("parent_hash is required")
    frame_rate = _number(fps, "fps")
    duration = _number(timeline_duration, "timeline_duration")
    if frame_rate <= 0 or duration <= 0:
        raise ValueError("fps and timeline_duration must be > 0")
    edit_start, edit_end = _interval(edit_start_s, edit_end_s, duration, "editRange")
    normalized_region = _region(region)
    if not str(mask_source).strip():
        raise ValueError("mask_source is required")
    if not isinstance(product_lock, Mapping) or not product_lock:
        raise ValueError("product_lock is required")
    if product_lock.get("locked", True) is not True:
        raise ValueError("product_lock.locked must be true")
    tracking_values = _gaps(tracking_gaps, duration)
    if tracking_status not in TRACKING_STATUSES:
        raise ValueError(f"tracking_status must be one of {sorted(TRACKING_STATUSES)}")
    effective_tracking = "unknown" if tracking_values else tracking_status
    mask_status = "blocked" if tracking_values or effective_tracking == "unsupported" else ("review" if effective_tracking == "unknown" else "planned")
    before = int(context_before_frames)
    after = int(context_after_frames)
    if before < 0 or after < 0 or before != context_before_frames or after != context_after_frames:
        raise ValueError("context frame padding must be non-negative integers")
    context_start = max(0.0, edit_start - before / frame_rate)
    context_end = min(duration, edit_end + after / frame_rate)
    changed_ids = tuple(dict.fromkeys(str(value) for value in changed_clip_ids))
    parent_hash_map = {str(key): str(value) for key, value in (parent_clip_hashes or {}).items()}
    child_hash_map = {str(key): str(value) for key, value in (child_clip_hashes or {}).items()}
    if parent_hash_map and child_hash_map:
        validate_untouched_hashes(parent_hash_map, child_hash_map, changed_clip_ids=changed_ids)
    payload: dict[str, Any] = {
        "kind": "local_edit_plan",
        "editId": str(edit_id),
        "parent": {"id": str(parent_id), "version": parent_version, "hash": str(parent_hash)},
        "child": {"id": str(child_id), "version": parent_version + 1, "parentVersion": parent_version, "parentHash": str(parent_hash)},
        "timeline": {"fps": frame_rate, "duration": duration},
        "editRange": _frames(edit_start, edit_end, frame_rate),
        "contextRange": _frames(context_start, context_end, frame_rate),
        "region": normalized_region,
        "mask": {"source": str(mask_source), "status": mask_status},
        "tracking": {"status": effective_tracking, "gaps": [dict(gap) for gap in tracking_values]},
        "productProtection": {"locked": True, **dict(product_lock)},
        "audioPolicy": str(audio_policy),
        "reinsertRange": _frames(edit_start, edit_end, frame_rate),
        "clipHashes": {"parent": parent_hash_map, "child": child_hash_map, "changedClipIds": list(changed_ids)},
        "status": "planned",
    }
    content_hash = _hash_payload(payload)
    payload["provenance"] = {
        "createdAt": _now(),
        "createdBy": str(created_by),
        "status": "planned",
        "contentHash": {"algorithm": "sha256", "value": content_hash},
        "parentVersion": str(parent_version),
        "parentHash": {"algorithm": "sha256", "value": str(parent_hash).removeprefix("sha256:")},
        "immutable": True,
    }
    return LocalEditPlan(payload)


def simulate_repair_clip_hashes(
    parent_clip_hashes: Mapping[str, str], *, changed_clip_id: str, replacement_hash: str
) -> dict[str, str]:
    """Return child clip hashes for a simulated single-clip repair."""

    if changed_clip_id not in parent_clip_hashes:
        raise ValueError(f"changed clip is not in parent: {changed_clip_id}")
    if not str(replacement_hash).strip():
        raise ValueError("replacement_hash is required")
    child = {str(key): str(value) for key, value in parent_clip_hashes.items()}
    child[str(changed_clip_id)] = str(replacement_hash)
    return child


def validate_untouched_hashes(
    parent_clip_hashes: Mapping[str, str],
    child_clip_hashes: Mapping[str, str],
    *,
    changed_clip_ids: Iterable[str],
) -> None:
    """Reject a repair that changes a clip outside its declared scope."""

    changed = {str(value) for value in changed_clip_ids}
    for clip_id, parent_hash in parent_clip_hashes.items():
        if str(clip_id) in changed:
            continue
        if child_clip_hashes.get(clip_id) != parent_hash:
            raise ValueError(f"untouched clip hash changed: {clip_id}")


def plan_from_dict(value: Mapping[str, Any]) -> LocalEditPlan:
    """Build a plan from the snake_case CLI input contract."""

    if not isinstance(value, Mapping):
        raise ValueError("local edit input must be an object")
    return build_local_edit_plan(**dict(value))


__all__ = [
    "LocalEditPlan",
    "TRACKING_STATUSES",
    "build_local_edit_plan",
    "plan_from_dict",
    "simulate_repair_clip_hashes",
    "validate_untouched_hashes",
]
