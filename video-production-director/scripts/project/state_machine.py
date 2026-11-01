"""Candidate/run lifecycle state machine.

The states follow the project SPEC. ``prepared`` and ``cancelled`` are kept as
compatibility aliases for early local fixtures; new projects should use
``planned`` and ``archived``/``rejected``.
"""
from __future__ import annotations
from dataclasses import dataclass
from typing import ClassVar

@dataclass(frozen=True)
class Lifecycle:
    state: str = "draft"
    history: tuple[str, ...] = ()
    ALLOWED: ClassVar[dict[str, frozenset[str]]] = {
        "draft": frozenset({"planned", "prepared", "pilot_required", "cancelled"}),
        "planned": frozenset({"pilot_required", "queued", "cancelled"}),
        "pilot_required": frozenset({"planned", "queued", "rejected", "cancelled"}),
        "prepared": frozenset({"planned", "queued", "cancelled"}),
        "queued": frozenset({"running", "failed", "cancelled"}),
        "running": frozenset({"completed", "failed", "rejected", "cancelled"}),
        "failed": frozenset({"planned", "prepared", "cancelled", "archived"}),
        "rejected": frozenset({"planned", "archived"}),
        "completed": frozenset({"archived"}),
        "cancelled": frozenset({"archived"}),
        "archived": frozenset(),
    }
    def transition(self, target: str) -> "Lifecycle":
        if target not in self.ALLOWED.get(self.state, frozenset()): raise ValueError(f"invalid transition: {self.state} -> {target}")
        return Lifecycle(target, self.history + (target,))

__all__ = ["Lifecycle"]
