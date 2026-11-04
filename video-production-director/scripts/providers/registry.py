"""Pure-local provider capability registry and routing."""
from __future__ import annotations
from dataclasses import dataclass, field
import json
import math
from pathlib import Path
from typing import Any, Iterable, Mapping

@dataclass(frozen=True)
class ProviderCapability:
    provider: str
    media_type: str
    operations: frozenset[str]
    input_kinds: frozenset[str]
    min_duration: float | None = None
    max_duration: float | None = None
    duration_options: frozenset[float] = frozenset()
    max_resolution: tuple[int, int] | None = None
    aspect_ratios: frozenset[str] = frozenset()
    supports_reference: bool = False
    supports_audio: bool = False
    deterministic: bool = False
    availability: str = "local"
    metadata: Mapping[str, Any] = field(default_factory=dict)
    @classmethod
    def from_dict(cls, value: Mapping[str, Any]) -> "ProviderCapability":
        resolution = value.get("max_resolution")
        return cls(provider=str(value["provider"]), media_type=str(value["media_type"]), operations=frozenset(value.get("operations", [])), input_kinds=frozenset(value.get("input_kinds", [])), min_duration=_float_or_none(value.get("min_duration")), max_duration=_float_or_none(value.get("max_duration")), duration_options=frozenset(float(x) for x in value.get("duration_options", [])), max_resolution=tuple(resolution) if resolution else None, aspect_ratios=frozenset(value.get("aspect_ratios", [])), supports_reference=bool(value.get("supports_reference", False)), supports_audio=bool(value.get("supports_audio", False)), deterministic=bool(value.get("deterministic", False)), availability=str(value.get("availability", "local")), metadata=dict(value.get("metadata", {})))
    def to_dict(self) -> dict[str, Any]:
        return {"provider": self.provider, "media_type": self.media_type, "operations": sorted(self.operations), "input_kinds": sorted(self.input_kinds), "min_duration": self.min_duration, "max_duration": self.max_duration, "duration_options": sorted(self.duration_options), "max_resolution": list(self.max_resolution) if self.max_resolution else None, "aspect_ratios": sorted(self.aspect_ratios), "supports_reference": self.supports_reference, "supports_audio": self.supports_audio, "deterministic": self.deterministic, "availability": self.availability, "metadata": dict(self.metadata)}

@dataclass(frozen=True)
class RouteRequest:
    media_type: str
    operation: str
    duration: float | None = None
    input_kinds: frozenset[str] = frozenset()
    aspect_ratio: str | None = None
    resolution: tuple[int, int] | None = None
    requires_reference: bool = False
    requires_audio: bool = False
    @classmethod
    def from_dict(cls, value: Mapping[str, Any]) -> "RouteRequest":
        resolution = value.get("resolution")
        return cls(media_type=str(value.get("media_type", "video")), operation=str(value["operation"]), duration=_duration_or_invalid(value.get("duration")), input_kinds=frozenset(value.get("input_kinds", [])), aspect_ratio=value.get("aspect_ratio"), resolution=tuple(resolution) if resolution else None, requires_reference=bool(value.get("requires_reference", False)), requires_audio=bool(value.get("requires_audio", False)))

@dataclass(frozen=True)
class RouteDecision:
    provider: str | None
    capability: ProviderCapability | None
    reasons: tuple[str, ...]
    considered: tuple[str, ...]
    @property
    def ok(self) -> bool: return self.provider is not None

DEFAULT_REGISTRY: tuple[ProviderCapability, ...] = (
    ProviderCapability(provider="local.ffmpeg", media_type="video", operations=frozenset({"inspect", "cut", "concat", "reverse", "transcode"}), input_kinds=frozenset({"video", "audio", "image"}), deterministic=True),
    ProviderCapability(provider="lampstage.video", media_type="video", operations=frozenset({"generate", "reference_generate"}), input_kinds=frozenset({"reference_video", "reference_image", "guide_video", "prompt"}), min_duration=5.0, max_duration=15.0, duration_options=frozenset(float(value) for value in range(5, 16)), max_resolution=(1536, 2752), aspect_ratios=frozenset({"9:16", "16:9", "1:1"}), supports_reference=True, availability="external-unverified", metadata={"historical_observed_unreliable_durations": [4.0, 6.0], "historical_observed_stable_duration": 5.0}),
    ProviderCapability(provider="minimax.h3", media_type="video", operations=frozenset({"generate", "reference_generate"}), input_kinds=frozenset({"reference_image", "prompt"}), min_duration=1.0, max_duration=11.0, duration_options=frozenset({11.0}), max_resolution=(768, 1376), aspect_ratios=frozenset({"9:16"}), supports_reference=True, availability="external-unverified", metadata={"observed_output_may_exceed_requested_duration": True}),
)

def _float_or_none(value: Any) -> float | None: return None if value is None else float(value)


def _duration_or_invalid(value: Any) -> float | None:
    if value is None:
        return None
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return math.nan
    return float(value) if math.isfinite(value) else math.nan


def is_valid_duration(value: Any) -> bool:
    return (not isinstance(value, bool) and isinstance(value, (int, float))
            and math.isfinite(value) and float(value).is_integer() and 5 <= value <= 15)

def load_registry(source: str | Path | Mapping[str, Any] | Iterable[Mapping[str, Any]] | None = None) -> tuple[ProviderCapability, ...]:
    if source is None: return DEFAULT_REGISTRY
    data = json.loads(Path(source).read_text(encoding="utf-8")) if isinstance(source, (str, Path)) else source
    entries = data.get("providers", data) if isinstance(data, Mapping) else data
    return tuple(ProviderCapability.from_dict(item) for item in entries)

def _mismatches(cap: ProviderCapability, request: RouteRequest) -> list[str]:
    reasons: list[str] = []
    if cap.media_type != request.media_type: reasons.append("media_type_mismatch")
    if request.operation not in cap.operations: reasons.append("operation_unsupported")
    missing = request.input_kinds - cap.input_kinds
    if missing: reasons.append("missing_input:" + ",".join(sorted(missing)))
    if request.duration is not None:
        if (isinstance(request.duration, bool) or not isinstance(request.duration, (int, float))
                or not math.isfinite(request.duration)):
            reasons.append("duration_invalid")
            return reasons
        if cap.min_duration is not None and request.duration < cap.min_duration: reasons.append("duration_below_min")
        if cap.max_duration is not None and request.duration > cap.max_duration: reasons.append("duration_above_max")
        if cap.duration_options and request.duration not in cap.duration_options: reasons.append("duration_option_unavailable")
    if request.aspect_ratio and cap.aspect_ratios and request.aspect_ratio not in cap.aspect_ratios: reasons.append("aspect_ratio_unsupported")
    if request.resolution and cap.max_resolution and (request.resolution[0] > cap.max_resolution[0] or request.resolution[1] > cap.max_resolution[1]): reasons.append("resolution_exceeds_max")
    if request.requires_reference and not cap.supports_reference: reasons.append("reference_unsupported")
    if request.requires_audio and not cap.supports_audio: reasons.append("audio_unsupported")
    return reasons

def route(request: RouteRequest | Mapping[str, Any], registry: Iterable[ProviderCapability] | None = None, preferred: Iterable[str] = ()) -> RouteDecision:
    req = request if isinstance(request, RouteRequest) else RouteRequest.from_dict(request)
    caps = DEFAULT_REGISTRY if registry is None else tuple(registry); preference = tuple(preferred)
    ordered = sorted(caps, key=lambda c: (preference.index(c.provider) if c.provider in preference else len(preference), c.provider))
    considered: list[str] = []; failures: list[str] = []
    for cap in ordered:
        considered.append(cap.provider); mismatches = _mismatches(cap, req)
        if not mismatches: return RouteDecision(cap.provider, cap, tuple(), tuple(considered))
        failures.extend(f"{cap.provider}:{reason}" for reason in mismatches)
    return RouteDecision(None, None, tuple(failures), tuple(considered))

__all__ = ["ProviderCapability", "RouteRequest", "RouteDecision", "DEFAULT_REGISTRY", "load_registry", "route", "is_valid_duration"]
