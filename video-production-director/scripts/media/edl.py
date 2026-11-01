"""Pure local EDL validation and deterministic timeline mapping."""
from __future__ import annotations
from dataclasses import dataclass, asdict
from typing import Any, Iterable

@dataclass(frozen=True)
class EDLClip:
    id: str
    source: str
    source_in: float
    source_out: float
    timeline_in: float
    timeline_out: float
    locked: bool = False
    metadata: dict[str, Any] | None = None
    def to_dict(self): return asdict(self)
    @property
    def duration(self): return self.source_out - self.source_in

def validate_interval(start: float, end: float, *, name: str = "interval") -> None:
    if not isinstance(start, (int, float)) or not isinstance(end, (int, float)):
        raise ValueError(f"{name} must be numeric")
    if start < 0 or end <= start: raise ValueError(f"{name} must satisfy 0 <= start < end")

def validate_edl(clips: Iterable[EDLClip]) -> tuple[EDLClip, ...]:
    items = tuple(clips); previous = -1.0
    for clip in items:
        validate_interval(clip.source_in, clip.source_out, name=f"{clip.id}.source")
        validate_interval(clip.timeline_in, clip.timeline_out, name=f"{clip.id}.timeline")
        if abs(clip.duration - (clip.timeline_out - clip.timeline_in)) > 1e-6: raise ValueError(f"{clip.id} duration mismatch")
        if clip.timeline_in < previous: raise ValueError("timeline clips must be ordered and non-overlapping")
        previous = clip.timeline_out
    return items

def map_time(clip: EDLClip, source_time: float) -> float:
    validate_interval(clip.source_in, clip.source_out, name="source")
    if source_time < clip.source_in or source_time >= clip.source_out: raise ValueError("source time outside half-open clip")
    return clip.timeline_in + source_time - clip.source_in

def lock_clips(clips: Iterable[EDLClip], ids: Iterable[str] | None = None) -> tuple[EDLClip, ...]:
    wanted = None if ids is None else set(ids)
    return tuple(EDLClip(**{**c.to_dict(), "locked": True if wanted is None or c.id in wanted else c.locked}) for c in validate_edl(clips))

def edl_from_dicts(records: Iterable[dict[str, Any]]) -> tuple[EDLClip, ...]:
    return validate_edl(EDLClip(**r) for r in records)

__all__ = ["EDLClip", "validate_interval", "validate_edl", "map_time", "lock_clips", "edl_from_dicts"]
