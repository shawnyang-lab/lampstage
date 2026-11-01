"""Reusable semantic component records built on the immutable component graph."""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
import hashlib
import json
from typing import Any, Iterable, Mapping

from scripts.project.component_graph import ComponentGraph


REUSABLE_COMPONENT_KINDS = frozenset({"script", "caption", "audio", "graphic", "effect", "broll"})


class ComponentRecordError(ValueError):
    """Raised when a reusable component record violates its local contract."""


@dataclass(frozen=True)
class VariantImpact:
    changed: frozenset[str]
    locked: frozenset[str]
    impacted: frozenset[str]
    blocked: frozenset[str]

    def to_dict(self) -> dict[str, list[str]]:
        return {
            "changed": sorted(self.changed),
            "locked": sorted(self.locked),
            "impacted": sorted(self.impacted),
            "blocked": sorted(self.blocked),
        }


@dataclass(frozen=True)
class ComponentRecord:
    component_id: str
    version: int
    kind: str
    semantic_role: str
    owner: str
    rights: Mapping[str, Any]
    input_hashes: tuple[str, ...]
    input_refs: tuple[Mapping[str, Any], ...]
    output_refs: tuple[Mapping[str, Any], ...]
    provider_suitability: tuple[str, ...]
    known_limitations: tuple[str, ...]
    dependencies: tuple[str, ...]
    parameters: Mapping[str, Any]
    reusable: bool
    provenance: Mapping[str, Any]

    def to_dict(self) -> dict[str, Any]:
        return {
            "componentId": self.component_id,
            "version": self.version,
            "kind": self.kind,
            "semanticRole": self.semantic_role,
            "owner": self.owner,
            "rights": dict(self.rights),
            "inputHashes": list(self.input_hashes),
            "inputRefs": [dict(value) for value in self.input_refs],
            "outputRefs": [dict(value) for value in self.output_refs],
            "providerSuitability": list(self.provider_suitability),
            "knownLimitations": list(self.known_limitations),
            "dependencies": list(self.dependencies),
            "parameters": dict(self.parameters),
            "reusable": self.reusable,
            "provenance": dict(self.provenance),
        }


def _now() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def _as_strings(values: Iterable[Any] | None) -> tuple[str, ...]:
    return tuple(str(value) for value in (values or ()))


def _as_refs(values: Iterable[Mapping[str, Any]] | None) -> tuple[Mapping[str, Any], ...]:
    refs: list[Mapping[str, Any]] = []
    for value in values or ():
        if not isinstance(value, Mapping):
            raise ComponentRecordError("component references must be objects")
        refs.append(dict(value))
    return tuple(refs)


def _content_hash(payload: Mapping[str, Any]) -> str:
    canonical = json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return "sha256:" + hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def _validate_inputs(
    *, component_id: str, kind: str, semantic_role: str, owner: str, rights: Mapping[str, Any]
) -> None:
    if not component_id.strip():
        raise ComponentRecordError("component_id is required")
    if kind not in REUSABLE_COMPONENT_KINDS:
        raise ComponentRecordError(f"unsupported reusable component kind: {kind}")
    if not semantic_role.strip():
        raise ComponentRecordError("semantic_role is required")
    if not owner.strip():
        raise ComponentRecordError("owner is required")
    if not isinstance(rights, Mapping) or not rights:
        raise ComponentRecordError("rights must be a non-empty object")


def build_component_record(
    graph: ComponentGraph,
    *,
    component_id: str,
    kind: str,
    semantic_role: str,
    owner: str,
    rights: Mapping[str, Any],
    input_hashes: Iterable[str] | None = None,
    input_refs: Iterable[Mapping[str, Any]] | None = None,
    output_refs: Iterable[Mapping[str, Any]] | None = None,
    provider_suitability: Iterable[str] | None = None,
    known_limitations: Iterable[str] | None = None,
    dependencies: Iterable[str] = (),
    parameters: Mapping[str, Any] | None = None,
    reusable: bool = True,
    parent_version: int | None = None,
    created_by: str = "local",
) -> ComponentRecord:
    """Validate and add one immutable component version to ``graph``."""

    _validate_inputs(
        component_id=component_id,
        kind=kind,
        semantic_role=semantic_role,
        owner=owner,
        rights=rights,
    )
    input_hash_values = _as_strings(input_hashes)
    input_ref_values = _as_refs(input_refs)
    output_ref_values = _as_refs(output_refs)
    provider_values = _as_strings(provider_suitability)
    limitation_values = _as_strings(known_limitations)
    dependency_values = _as_strings(dependencies)
    parameter_values = dict(parameters or {})
    history = graph.history(component_id)
    next_version = len(history) + 1
    if history:
        expected_parent = history[-1].version
        if parent_version != expected_parent:
            raise ComponentRecordError(f"parent version required: expected {expected_parent}")
        parent_hash = history[-1].metadata.get("content_hash") if history[-1].metadata else None
    elif parent_version is not None:
        raise ComponentRecordError("initial component cannot have a parent version")
    else:
        parent_hash = None

    payload = {
        "componentId": component_id,
        "version": next_version,
        "kind": kind,
        "semanticRole": semantic_role,
        "owner": owner,
        "rights": dict(rights),
        "inputHashes": list(input_hash_values),
        "inputRefs": [dict(value) for value in input_ref_values],
        "outputRefs": [dict(value) for value in output_ref_values],
        "providerSuitability": list(provider_values),
        "knownLimitations": list(limitation_values),
        "dependencies": list(dependency_values),
        "parameters": parameter_values,
        "reusable": bool(reusable),
        "parentVersion": parent_version,
        "parentHash": parent_hash,
    }
    content_hash = _content_hash(payload)
    created_at = _now()
    provenance = {
        "createdAt": created_at,
        "updatedAt": created_at,
        "createdBy": created_by,
        "status": "draft",
        "parentVersion": str(parent_version) if parent_version is not None else None,
        "parentHash": {"algorithm": "sha256", "value": parent_hash.removeprefix("sha256:")} if parent_hash else None,
        "contentHash": {"algorithm": "sha256", "value": content_hash.removeprefix("sha256:")},
        "immutable": True,
    }
    metadata = {
        "owner": owner,
        "rights": dict(rights),
        "input_hashes": list(input_hash_values),
        "input_refs": [dict(value) for value in input_ref_values],
        "output_refs": [dict(value) for value in output_ref_values],
        "provider_suitability": list(provider_values),
        "known_limitations": list(limitation_values),
        "reusable": bool(reusable),
        "content_hash": content_hash,
    }
    version = graph.add_component(
        component_id,
        kind,
        semantic_role,
        dependency_values,
        parameters=parameter_values,
        parent_version=parent_version,
        metadata=metadata,
    )
    record = ComponentRecord(
        component_id=component_id,
        version=version.version,
        kind=kind,
        semantic_role=semantic_role,
        owner=owner,
        rights=dict(rights),
        input_hashes=input_hash_values,
        input_refs=input_ref_values,
        output_refs=output_ref_values,
        provider_suitability=provider_values,
        known_limitations=limitation_values,
        dependencies=dependency_values,
        parameters=parameter_values,
        reusable=bool(reusable),
        provenance=provenance,
    )
    validate_component_record(record.to_dict())
    return record


def validate_component_record(value: Mapping[str, Any]) -> None:
    """Validate the required fields of a reusable component record."""

    required = (
        "componentId",
        "version",
        "kind",
        "semanticRole",
        "owner",
        "rights",
        "inputHashes",
        "providerSuitability",
        "knownLimitations",
        "provenance",
    )
    missing = [field for field in required if field not in value]
    if missing:
        raise ComponentRecordError("missing component fields: " + ", ".join(missing))
    _validate_inputs(
        component_id=str(value["componentId"]),
        kind=str(value["kind"]),
        semantic_role=str(value["semanticRole"]),
        owner=str(value["owner"]),
        rights=value["rights"],
    )
    if not isinstance(value["version"], int) or value["version"] < 1:
        raise ComponentRecordError("version must be a positive integer")
    for field in ("inputHashes", "providerSuitability", "knownLimitations"):
        if not isinstance(value[field], list):
            raise ComponentRecordError(f"{field} must be an array")
    if not isinstance(value["provenance"], Mapping) or "contentHash" not in value["provenance"]:
        raise ComponentRecordError("provenance contentHash is required")


def compute_variant_impact(
    graph: ComponentGraph,
    *,
    changed: Iterable[str],
    locked: Iterable[str],
) -> VariantImpact:
    """Compute changed, impacted, and locked conflicts for a child variant."""

    changed_set = frozenset(str(value) for value in changed)
    locked_set = frozenset(str(value) for value in locked)
    impacted: set[str] = set()
    for component_id in changed_set:
        if component_id not in graph.components:
            raise ComponentRecordError(f"unknown changed component: {component_id}")
        impacted.update(graph.impact_scope(component_id))
    return VariantImpact(changed_set, locked_set, frozenset(impacted), frozenset(impacted & locked_set))


__all__ = [
    "ComponentRecord",
    "ComponentRecordError",
    "REUSABLE_COMPONENT_KINDS",
    "VariantImpact",
    "build_component_record",
    "compute_variant_impact",
    "validate_component_record",
]
