"""Local deterministic assembly manifest builder; never performs network/media encoding."""
from __future__ import annotations
import json
from pathlib import Path
from typing import Any, Iterable
from scripts.media.local_media import inspect_media
from scripts.media.edl import edl_from_dicts

def assemble(manifest: dict[str, Any] | str | Path, output: str | Path, *, media_root: str | Path | None = None) -> Path:
    if isinstance(manifest, (str, Path)): data = json.loads(Path(manifest).read_text(encoding="utf-8"))
    else: data = dict(manifest)
    root = Path(media_root) if media_root else None; included=[]; rejected=[]
    for item in data.get("clips", data.get("segments", [])):
        qa = item.get("qa", {}); overall = qa.get("overall")
        statuses = [x.get("status") for x in qa.get("layers", []) if isinstance(x, dict)]
        if overall == "fail" or "fail" in statuses:
            rejected.append({"id": item.get("id"), "reason": "qa_fail"}); continue
        path = Path(item.get("path", item.get("source", ""))); path = root / path if root and not path.is_absolute() else path
        info = inspect_media(path, use_ffprobe=False) if str(path) else None
        included.append({"id": item.get("id"), "path": str(path), "exists": bool(info and info.exists), "sha256": info.sha256 if info else None, "qa": qa})
    edl = []
    if data.get("edl"): edl = [c.to_dict() for c in edl_from_dicts(data["edl"])]
    result = {"assembly": "local", "network": "disabled", "source_manifest": data.get("source_manifest"), "clips": included, "rejected": rejected, "edl": edl, "trace": {"operation": "assemble", "input_count": len(included)+len(rejected)}}
    dest=Path(output); dest.parent.mkdir(parents=True, exist_ok=True); dest.write_text(json.dumps(result, indent=2, sort_keys=True), encoding="utf-8"); return dest

__all__=["assemble"]
