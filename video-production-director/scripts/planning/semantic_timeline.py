"""Offline semantic timeline builder and validator."""
from __future__ import annotations
import argparse, json
from dataclasses import dataclass, asdict
from pathlib import Path
from typing import Any, Iterable

KINDS = {"action", "caption", "audio"}
@dataclass(frozen=True)
class TimelineEvent:
    event_id: str
    kind: str
    start_seconds: float
    duration_seconds: float
    status: str = "planned"
    action: str | None = None
    text: str | None = None
    source: str | None = None
    preconditions: tuple[str, ...] = ()
    postconditions: tuple[str, ...] = ()
    evidence: tuple[str, ...] = ()
    def to_dict(self) -> dict[str, Any]:
        d = {"eventId": self.event_id, "kind": self.kind, "startSeconds": self.start_seconds, "durationSeconds": self.duration_seconds, "status": self.status}
        for key, value in (("action", self.action), ("text", self.text), ("source", self.source)):
            if value is not None: d[key] = value
        if self.preconditions: d["preconditions"] = list(self.preconditions)
        if self.postconditions: d["postconditions"] = list(self.postconditions)
        if self.evidence: d["evidence"] = list(self.evidence)
        return d

class SemanticTimeline:
    def __init__(self, timeline_id: str = "timeline-01", *, fps: float = 30, duration: float = 0):
        self.timeline_id, self.fps, self.duration = timeline_id, fps, duration
        self.events: list[TimelineEvent] = []
    def add_event(self, event_id: str, kind: str, start_seconds: float, duration_seconds: float, **kwargs: Any) -> TimelineEvent:
        event = TimelineEvent(event_id, kind, float(start_seconds), float(duration_seconds), **kwargs)
        self.events.append(event); self.validate(); return event
    def add_action(self, event_id: str, start_seconds: float, duration_seconds: float, action: str, *, preconditions: Iterable[str] = (), postconditions: Iterable[str] = (), evidence: Iterable[str] = (), **kwargs: Any) -> TimelineEvent:
        return self.add_event(event_id, "action", start_seconds, duration_seconds, action=action, preconditions=tuple(preconditions), postconditions=tuple(postconditions), evidence=tuple(evidence), **kwargs)
    def add_caption(self, event_id: str, start_seconds: float, duration_seconds: float, text: str, **kwargs: Any) -> TimelineEvent:
        return self.add_event(event_id, "caption", start_seconds, duration_seconds, text=text, **kwargs)
    def add_audio(self, event_id: str, start_seconds: float, duration_seconds: float, source: str, **kwargs: Any) -> TimelineEvent:
        return self.add_event(event_id, "audio", start_seconds, duration_seconds, source=source, **kwargs)
    def validate(self) -> list[str]:
        errors: list[str] = []; seen: set[str] = set()
        if self.fps <= 0: errors.append("fps must be positive")
        for event in self.events:
            if not event.event_id or event.event_id in seen: errors.append(f"duplicate or empty event id: {event.event_id}")
            seen.add(event.event_id)
            if event.kind not in KINDS: errors.append(f"unsupported event kind: {event.kind}")
            if event.start_seconds < 0 or event.duration_seconds < 0: errors.append(f"negative range: {event.event_id}")
            if event.kind == "action" and not event.action: errors.append(f"action text required: {event.event_id}")
            if event.kind == "caption" and not event.text: errors.append(f"caption text required: {event.event_id}")
            if event.kind == "audio" and not event.source: errors.append(f"audio source required: {event.event_id}")
            if event.kind == "action" and (not event.preconditions or not event.postconditions): errors.append(f"action requires preconditions and postconditions: {event.event_id}")
            if self.duration and event.start_seconds + event.duration_seconds > self.duration: errors.append(f"event exceeds timeline duration: {event.event_id}")
        if errors: raise ValueError("; ".join(errors))
        return errors
    def to_dict(self) -> dict[str, Any]:
        self.validate(); return {"timelineId": self.timeline_id, "frameRate": self.fps, "durationSeconds": self.duration, "events": [e.to_dict() for e in self.events], "provenance": {"source": "local", "network": False}}
    def save(self, path: str | Path) -> Path:
        target = Path(path); target.write_text(json.dumps(self.to_dict(), indent=2, ensure_ascii=False) + "\n", encoding="utf-8"); return target

def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(); p.add_argument("timeline"); args = p.parse_args(argv)
    data = json.loads(Path(args.timeline).read_text(encoding="utf-8")); print(f"valid: {data.get('timelineId', 'unknown')}"); return 0
if __name__ == "__main__": raise SystemExit(main())
