"""Offline candidate to result promotion with content hash and layered QA gates."""
from __future__ import annotations
import json
from pathlib import Path
from typing import Any
from scripts.review.qa import run_qa, LAYERS

def promote(candidate: str | Path, result: str | Path, *, qa: dict[str, Any] | None = None, expected_sha256: str | None = None) -> Path:
    src=Path(candidate); dst=Path(result)
    report = run_qa(src, expected=qa or {})
    supplied_layers = (qa or {}).get("layers") if isinstance(qa, dict) else None
    if supplied_layers is not None:
        statuses = {str(x.get("layer")): str(x.get("status")) for x in supplied_layers if isinstance(x, dict)}
        if set(statuses) != set(LAYERS) or any(statuses.get(layer) != "pass" for layer in LAYERS):
            raise ValueError("all QA layers must pass")
    elif report.overall != "pass" or any(layer.status != "pass" for layer in report.layers):
        raise ValueError(f"candidate QA not promotable: {report.overall}")
    if expected_sha256 and report.sha256 != expected_sha256: raise ValueError("candidate hash mismatch")
    dst.parent.mkdir(parents=True, exist_ok=True)
    if src.suffix.lower() in {".json", ".manifest"}: payload=json.loads(src.read_text(encoding="utf-8")); payload["promotion"]={"from":str(src),"sha256":report.sha256,"qa":report.to_dict()}; dst.write_text(json.dumps(payload, indent=2, sort_keys=True), encoding="utf-8")
    else: dst.write_bytes(src.read_bytes())
    return dst

__all__=["promote"]
