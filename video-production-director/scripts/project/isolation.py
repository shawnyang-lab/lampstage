"""Project/run/candidate isolation primitives.

A dry-run receives its own directory below ``runs/_dryrun``.  The helper never writes
into candidates, final, results, or a regular run and rejects path escapes.
"""
from __future__ import annotations
from dataclasses import dataclass
from hashlib import sha256
from pathlib import Path
from typing import Iterable

FORMAL_DIRS = ("projects", "candidates", "results", "final", "runs")

@dataclass(frozen=True)
class RunScope:
    project_root: Path
    run_id: str
    dry_run: bool
    root: Path
    output_dir: Path
    candidate_dir: Path
    qa_dir: Path

    def assert_path(self, path: str | Path) -> Path:
        candidate = Path(path).resolve()
        if self.dry_run:
            allowed = self.root.resolve()
        else:
            allowed = self.root.resolve()
        try: candidate.relative_to(allowed)
        except ValueError as exc: raise ValueError(f"path escapes run scope: {candidate}") from exc
        return candidate


def _safe_id(value: str) -> str:
    if not value or value in {".", ".."} or any(c in value for c in "/\\"):
        raise ValueError("run_id must be a non-empty path-safe identifier")
    return value


def ensure_project_layout(project_root: str | Path) -> Path:
    root = Path(project_root).resolve(); root.mkdir(parents=True, exist_ok=True)
    for name in FORMAL_DIRS: (root / name).mkdir(exist_ok=True)
    return root


def create_run_scope(project_root: str | Path, run_id: str, dry_run: bool = False, create: bool = True) -> RunScope:
    root = ensure_project_layout(project_root); run_id = _safe_id(run_id)
    run_root = root / "runs" / ("_dryrun" if dry_run else "formal") / run_id
    scope = RunScope(root, run_id, dry_run, run_root, run_root / "outputs", run_root / "candidates", run_root / "qa")
    if create:
        for directory in (scope.root, scope.output_dir, scope.candidate_dir, scope.qa_dir): directory.mkdir(parents=True, exist_ok=True)
    return scope


def snapshot_tree(root: str | Path, exclude: Iterable[str] = ()) -> dict[str, str]:
    root = Path(root).resolve(); excluded = {str(Path(x).resolve()) for x in exclude}; result: dict[str, str] = {}
    if not root.exists(): return result
    for path in root.rglob("*"):
        if not path.is_file() or any(str(path).startswith(x + str(Path('/'))) or str(path) == x for x in excluded): continue
        result[str(path.relative_to(root))] = sha256(path.read_bytes()).hexdigest()
    return result


def verify_dry_run_unchanged(before: dict[str, str], after: dict[str, str], formal_root: str | Path | None = None) -> bool:
    """Return True only if formal snapshot is byte-for-byte unchanged."""
    return before == after

__all__ = ["RunScope", "ensure_project_layout", "create_run_scope", "snapshot_tree", "verify_dry_run_unchanged"]
