"""Create a self-contained, locally recoverable project workspace."""
from __future__ import annotations
import argparse, json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

DIRS = ("reference", "components", "runs", "candidates", "results", "qa", "provenance")

def _now() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")

def _record(identifier: str, status: str = "draft", **extra: Any) -> dict[str, Any]:
    now = _now()
    return {"id": identifier, "schema_version": "1.0", "created_at": now, "updated_at": now, "status": status, **extra}

def _write_json(path: Path, value: Any) -> None:
    path.write_text(json.dumps(value, indent=2, ensure_ascii=False, sort_keys=True) + "\n", encoding="utf-8")

def init_project(root: str | Path, project_id: str = "project-01", name: str | None = None, mode: str = "brief-to-video", *, overwrite: bool = False) -> Path:
    """Initialize a project directory using only local filesystem operations."""
    root = Path(root).expanduser().resolve()
    root.mkdir(parents=True, exist_ok=True)
    for directory in DIRS:
        (root / directory).mkdir(parents=True, exist_ok=True)
    project = _record(project_id, "draft", projectId=project_id, name=name or project_id, mode=mode,
                      brief={"id": "brief-01", "status": "draft"},
                      timeline={"id": "timeline-01", "status": "draft"},
                      materials=[], components=[], candidates=[],
                      provenance={"source": "local", "network": False})
    files: dict[str, Any] = {
        "project.json": project,
        "brief.json": _record("brief-01", objective="", production_mode=mode, deliverable="", must_keep=[], must_change=[], allowed_changes=[], rights={}),
        "timeline.json": _record("timeline-01", timelineId="timeline-01", events=[], timebase={"fps": 30, "time_origin": 0, "duration": 0}),
        "materials.json": _record("materials-01", items=[]),
        "components/index.json": _record("components-01", items=[]),
        "runs/index.json": _record("runs-01", items=[]),
        "candidates/index.json": _record("candidates-01", items=[]),
        "results/index.json": _record("results-01", items=[]),
        "qa/index.json": _record("qa-01", items=[]),
        "provenance/index.json": _record("provenance-01", events=[]),
    }
    for relative, payload in files.items():
        target = root / relative
        if overwrite or not target.exists():
            target.parent.mkdir(parents=True, exist_ok=True)
            _write_json(target, payload)
    return root

def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root")
    parser.add_argument("--project-id", default="project-01")
    parser.add_argument("--name")
    parser.add_argument("--mode", default="brief-to-video")
    args = parser.parse_args(argv)
    print(init_project(args.root, args.project_id, args.name, args.mode))
    return 0

if __name__ == "__main__":
    raise SystemExit(main())

