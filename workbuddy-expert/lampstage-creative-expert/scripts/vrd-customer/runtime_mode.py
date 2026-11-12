"""Project execution mode helpers."""
from __future__ import annotations

import json
from pathlib import Path

MODES = frozenset(("acceptance", "development"))


def project_mode(project: Path) -> str:
    try:
        value = json.loads((Path(project) / "project.json").read_text(encoding="utf-8")).get("execution_mode", "acceptance")
    except (OSError, ValueError, TypeError, AttributeError):
        return "acceptance"
    return value if value in MODES else "acceptance"


def is_development(project: Path) -> bool:
    return project_mode(project) == "development"


SOFT_GATE_CODES = frozenset(("source_review_incomplete", "plan_review_missing_or_stale"))
