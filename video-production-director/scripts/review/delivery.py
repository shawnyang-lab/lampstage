"""直接文件晋升也使用与候选清单相同的证据门禁。"""
from __future__ import annotations
from pathlib import Path
from typing import Any
from scripts.media.delivery import promotion_issues


def promote(candidate: str | Path, result: str | Path, *, qa: dict[str, Any] | None = None,
            expected_sha256: str | None = None, version: str | None = None) -> Path:
    src, dst = Path(candidate), Path(result)
    evidence = qa if isinstance(qa, dict) else {}
    clip = {"id": "candidate", "path": str(src), "version": version,
            "sha256": expected_sha256 if expected_sha256 is not None else evidence.get("sha256"), "qa": evidence}
    issues = promotion_issues({"clips": [clip]})
    if issues:
        raise ValueError("candidate QA not promotable: " + ", ".join(issues))
    # 媒体复制不改变内容；manifest并非可通过视频技术检查的产物。
    payload = src.read_bytes()
    from hashlib import sha256
    if sha256(payload).hexdigest() != clip["sha256"]:
        raise ValueError("candidate hash changed after QA")
    dst.parent.mkdir(parents=True, exist_ok=True)
    dst.write_bytes(payload)
    return dst

__all__ = ["promote"]
