"""Dependency graph for immutable semantic component versions."""
from __future__ import annotations
import argparse, json
from dataclasses import dataclass, asdict
from pathlib import Path
from typing import Any, Iterable, Mapping

@dataclass(frozen=True)
class ComponentVersion:
    component_id: str
    version: int
    kind: str
    semantic_role: str
    dependencies: tuple[str, ...] = ()
    parent_version: int | None = None
    parameters: dict[str, Any] | None = None
    metadata: dict[str, Any] | None = None
    def to_dict(self) -> dict[str, Any]:
        return {"componentId": self.component_id, "version": self.version, "kind": self.kind, "semanticRole": self.semantic_role, "dependencies": list(self.dependencies), "parentVersion": self.parent_version, "parameters": self.parameters or {}, "metadata": self.metadata or {}}

class ComponentGraph:
    def __init__(self): self._versions: dict[str, list[ComponentVersion]] = {}
    @property
    def components(self) -> dict[str, ComponentVersion]: return {key: values[-1] for key, values in self._versions.items() if values}
    def add_component(self, component_id: str, kind: str, semantic_role: str, dependencies: Iterable[str] = (), *, parameters: dict[str, Any] | None = None, parent_version: int | None = None, metadata: Mapping[str, Any] | None = None) -> ComponentVersion:
        history = self._versions.setdefault(component_id, [])
        version = len(history) + 1
        if history and parent_version != history[-1].version:
            raise ValueError(f"parent version required: expected {history[-1].version}")
        if not history and parent_version is not None: raise ValueError("initial component cannot have a parent version")
        deps = tuple(dict.fromkeys(dependencies))
        missing = [dep for dep in deps if dep not in self._versions]
        if missing: raise ValueError(f"unknown dependencies: {', '.join(missing)}")
        record = ComponentVersion(component_id, version, kind, semantic_role, deps, parent_version, parameters, dict(metadata or {}))
        history.append(record); return record
    def latest(self, component_id: str) -> ComponentVersion: return self._versions[component_id][-1]
    def history(self, component_id: str) -> tuple[ComponentVersion, ...]: return tuple(self._versions.get(component_id, ()))
    def dependents(self, component_id: str) -> set[str]:
        found: set[str] = set(); changed = True
        while changed:
            changed = False
            for cid, versions in self._versions.items():
                if cid not in found and any(dep == component_id or dep in found for dep in versions[-1].dependencies): found.add(cid); changed = True
        return found
    def impact_scope(self, component_id: str) -> set[str]: return {component_id, *self.dependents(component_id)}
    def to_dict(self) -> dict[str, Any]: return {"components": [v.to_dict() for values in self._versions.values() for v in values]}
    def save(self, path: str | Path) -> Path:
        target = Path(path); target.write_text(json.dumps(self.to_dict(), indent=2, ensure_ascii=False) + "\n", encoding="utf-8"); return target

def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(); p.add_argument("output"); args = p.parse_args(argv); ComponentGraph().save(args.output); return 0
if __name__ == "__main__": raise SystemExit(main())
