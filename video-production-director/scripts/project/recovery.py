"""Find the next recoverable local project step without contacting providers."""
from __future__ import annotations
import argparse, json
from pathlib import Path
from typing import Any

_PRIORITY = {"failed": 0, "queued": 1, "running": 2, "planned": 3, "draft": 4, "completed": 9, "succeeded": 9, "passed": 9}

def _read_records(directory: Path) -> list[dict[str, Any]]:
    if not directory.exists(): return []
    records: list[dict[str, Any]] = []
    for path in sorted(directory.rglob("*.json")):
        try:
            value = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError): continue
        if isinstance(value, dict):
            value = dict(value); value.setdefault("_path", str(path)); records.append(value)
        elif isinstance(value, list): records.extend(x for x in value if isinstance(x, dict))
    return records

def discover_next_step(root: str | Path) -> dict[str, Any]:
    """Return a deterministic action describing the next local recovery step."""
    root = Path(root).expanduser().resolve()
    records = []
    for name in ("runs", "candidates", "results"):
        records.extend(_read_records(root / name))
    actionable = [r for r in records if str(r.get("status", "")).lower() in {"failed", "queued", "running", "planned", "draft"}]
    if actionable:
        chosen = sorted(actionable, key=lambda r: (_PRIORITY.get(str(r.get("status", "")), 8), str(r.get("updated_at", "")), str(r.get("id", ""))))[0]
        status = str(chosen.get("status", "draft")).lower()
        action = "inspect_failure" if status == "failed" else ("resume" if status in {"queued", "running"} else "prepare")
        return {"action": action, "status": status, "id": chosen.get("id"), "path": chosen.get("_path"), "network": False}
    if not (root / "timeline.json").exists(): return {"action": "initialize_timeline", "network": False}
    return {"action": "await_input", "status": "complete", "network": False}

def recover_next_step(root: str | Path) -> dict[str, Any]: return discover_next_step(root)

def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(); p.add_argument("root"); args = p.parse_args(argv); print(json.dumps(discover_next_step(args.root), indent=2)); return 0
if __name__ == "__main__": raise SystemExit(main())
