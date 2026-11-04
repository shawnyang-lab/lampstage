"""统一六层、产物绑定证据与实时技术检查的本地晋升门禁。"""
from __future__ import annotations
import json
from hashlib import sha256
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterable, Mapping
from scripts.review.qa import run_qa
from scripts.review.evidence import LAYERS, layer_records, valid_hash

REQUIRED_LAYERS = LAYERS


def _unique_object(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
    """在 JSON 对象折叠前拒绝同名键，错误信息不回显键或值。"""
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("duplicate JSON object key")
        result[key] = value
    return result


def _load(value: Mapping[str, Any] | str | Path) -> dict[str, Any]:
    if isinstance(value, Mapping):
        return dict(value)
    return json.loads(Path(value).read_text(encoding="utf-8"), object_pairs_hook=_unique_object)


def promotion_issues(candidate: Mapping[str, Any] | str | Path, *, media_root: str | Path | None = None,
                     required_layers: Iterable[str] = REQUIRED_LAYERS, allow_unknown: bool = False) -> list[str]:
    data = _load(candidate)
    root = Path(media_root).resolve() if media_root else None
    issues = []
    clips = data.get("clips", data.get("segments", []))
    if not isinstance(clips, list) or not clips:
        return ["candidate_has_no_clips"]
    # 兼容参数只可加严，不能缩减六层或把 unknown 当 accepted。
    extras = set(required_layers) - set(REQUIRED_LAYERS)
    if extras:
        issues.append("unsupported_required_layers")
    for clip in clips:
        if not isinstance(clip, Mapping):
            issues.append("clip_record_invalid")
            continue
        clip_id = str(clip.get("id", "unknown"))
        path = Path(str(clip.get("path", clip.get("source", ""))))
        if root and not path.is_absolute():
            path = root / path
        if not path.is_file():
            issues.append(f"{clip_id}:artifact_missing")
            continue
        try:
            hasher = sha256()
            with path.open("rb") as stream:
                for chunk in iter(lambda: stream.read(1024 * 1024), b""):
                    hasher.update(chunk)
            actual_digest = hasher.hexdigest()
        except OSError:
            issues.append(f"{clip_id}:artifact_unreadable")
            continue
        version = clip.get("version", data.get("version"))
        digest = clip.get("sha256")
        if not valid_hash(digest):
            issues.append(f"{clip_id}:artifact_hash_missing_or_invalid")
        elif digest != actual_digest:
            issues.append(f"{clip_id}:artifact_hash_mismatch")
        if not isinstance(version, str) or not version.strip():
            issues.append(f"{clip_id}:artifact_version_missing")
        qa = clip.get("qa")
        if not isinstance(qa, Mapping):
            issues.append(f"{clip_id}:qa_missing")
            continue
        for layer in REQUIRED_LAYERS:
            if not layer_records(qa, layer):
                issues.append(f"{clip_id}:{layer}_evidence_missing")
        # 传完整报告重新验证，不从整体pass或历史层名投影生成通过。
        report = run_qa(path, expected=qa, version=version)
        if report.sha256 != digest:
            issues.append(f"{clip_id}:artifact_hash_mismatch")
        for layer in report.layers:
            if layer.status != "pass":
                issues.append(f"{clip_id}:{layer.layer}_{layer.status}")
    return issues


def promote_candidate(candidate: Mapping[str, Any] | str | Path, result: str | Path, *,
                      media_root: str | Path | None = None, required_layers: Iterable[str] = REQUIRED_LAYERS,
                      allow_unknown: bool = False) -> Path:
    data = _load(candidate)
    issues = promotion_issues(data, media_root=media_root, required_layers=required_layers, allow_unknown=allow_unknown)
    if issues:
        raise ValueError("candidate cannot be promoted: " + ", ".join(issues))
    output = dict(data)
    output.update(kind="result", resultStatus="accepted", promotedAt=datetime.now(timezone.utc).isoformat())
    output["promotion"] = {"requiredLayers": list(REQUIRED_LAYERS), "allowUnknown": False,
                           "contractVersion": 2, "issues": []}
    destination = Path(result)
    destination.parent.mkdir(parents=True, exist_ok=True)
    destination.write_text(json.dumps(output, indent=2, sort_keys=True), encoding="utf-8")
    return destination

__all__ = ["REQUIRED_LAYERS", "promotion_issues", "promote_candidate"]
