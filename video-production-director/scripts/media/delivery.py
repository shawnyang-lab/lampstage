"""Candidate-to-result promotion gates for the local production engine."""
from __future__ import annotations

import json
from datetime import datetime, timezone
from hashlib import sha256
from pathlib import Path
from typing import Any, Iterable, Mapping

REQUIRED_LAYERS = ("technical", "visual", "action", "audio", "playback")


def _file_hash(path: Path) -> str:
    digest = sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _load(value: Mapping[str, Any] | str | Path) -> dict[str, Any]:
    if isinstance(value, Mapping):
        return dict(value)
    return json.loads(Path(value).read_text(encoding="utf-8"))


def _layer_status(qa: Mapping[str, Any], layer: str) -> str | None:
    layers = qa.get("layers", {})
    if isinstance(layers, Mapping):
        item = layers.get(layer)
        if isinstance(item, Mapping):
            return str(item.get("status")) if item.get("status") is not None else None
    return None


def promotion_issues(candidate: Mapping[str, Any] | str | Path, *, media_root: str | Path | None = None, required_layers: Iterable[str] = REQUIRED_LAYERS, allow_unknown: bool = False) -> list[str]:
    data = _load(candidate)
    root = Path(media_root).resolve() if media_root else None
    issues: list[str] = []
    clips = data.get("clips", data.get("segments", []))
    if not isinstance(clips, list) or not clips:
        issues.append("candidate_has_no_clips")
        return issues
    for clip in clips:
        if not isinstance(clip, Mapping):
            issues.append("clip_record_invalid")
            continue
        clip_id = str(clip.get("id", "unknown"))
        path = Path(str(clip.get("path", clip.get("source", ""))))
        if root and not path.is_absolute():
            path = root / path
        if not path.exists() or not path.is_file():
            issues.append(f"{clip_id}:artifact_missing")
        else:
            expected = clip.get("sha256")
            if expected and _file_hash(path) != expected:
                issues.append(f"{clip_id}:artifact_hash_mismatch")
        qa = clip.get("qa", {})
        if not isinstance(qa, Mapping):
            issues.append(f"{clip_id}:qa_missing")
            continue
        if qa.get("overall") == "fail":
            issues.append(f"{clip_id}:qa_overall_fail")
        for layer in required_layers:
            status = _layer_status(qa, layer)
            if status == "fail":
                issues.append(f"{clip_id}:{layer}_fail")
            elif status in {None, "unknown", "pending"} and not allow_unknown:
                issues.append(f"{clip_id}:{layer}_unverified")
    return issues


def promote_candidate(candidate: Mapping[str, Any] | str | Path, result: str | Path, *, media_root: str | Path | None = None, required_layers: Iterable[str] = REQUIRED_LAYERS, allow_unknown: bool = False) -> Path:
    data = _load(candidate)
    issues = promotion_issues(data, media_root=media_root, required_layers=required_layers, allow_unknown=allow_unknown)
    if issues:
        raise ValueError("candidate cannot be promoted: " + ", ".join(issues))
    output = dict(data)
    output["kind"] = "result"
    output["resultStatus"] = "accepted"
    output["promotedAt"] = datetime.now(timezone.utc).isoformat()
    output["promotion"] = {"requiredLayers": list(required_layers), "allowUnknown": allow_unknown, "issues": []}
    destination = Path(result)
    destination.parent.mkdir(parents=True, exist_ok=True)
    destination.write_text(json.dumps(output, indent=2, sort_keys=True), encoding="utf-8")
    return destination


__all__ = ["REQUIRED_LAYERS", "promotion_issues", "promote_candidate"]
