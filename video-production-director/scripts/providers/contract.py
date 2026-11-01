"""Structural checks for the provider adapter boundary.

The contract is intentionally local and side-effect free. It lets the offline
engine reject incomplete adapters before a real provider call is considered.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Any


REQUIRED_ADAPTER_METHODS = (
    "getCapability",
    "prepare",
    "submit",
    "getStatus",
    "recover",
    "download",
    "cancel",
    "normalizeResult",
)


@dataclass(frozen=True)
class AdapterContractReport:
    """Result of a pure structural adapter check."""

    valid: bool
    missing_methods: tuple[str, ...] = ()


def validate_adapter(adapter: Any) -> AdapterContractReport:
    """Report missing contract methods without invoking provider code."""

    missing = tuple(
        name for name in REQUIRED_ADAPTER_METHODS if not callable(getattr(adapter, name, None))
    )
    return AdapterContractReport(valid=not missing, missing_methods=missing)


def require_valid_adapter(adapter: Any) -> Any:
    """Return an adapter or raise a local contract error before execution."""

    report = validate_adapter(adapter)
    if not report.valid:
        missing = ", ".join(report.missing_methods)
        raise TypeError(f"provider adapter missing required methods: {missing}")
    return adapter


__all__ = [
    "AdapterContractReport",
    "REQUIRED_ADAPTER_METHODS",
    "require_valid_adapter",
    "validate_adapter",
]
