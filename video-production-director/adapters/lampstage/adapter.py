"""Lampstage provider adapter with an injected, side-effect-free transport.

The adapter owns request normalization and response classification. It does not
contain credentials or an HTTP client; a future host may inject an authorized
transport after a separate readiness gate.
"""
from __future__ import annotations

from hashlib import sha256
import json
from typing import Any, Callable, Mapping

from scripts.providers.registry import ProviderCapability, is_valid_duration


Transport = Callable[[str, Mapping[str, Any]], Mapping[str, Any]]
FAILURE_CLASSES = frozenset({"capability_mismatch", "request_failure", "transport_failure"})
KNOWN_STATUSES = frozenset({"queued", "running", "completed", "failed", "rejected", "cancelled", "unknown"})
_CREDENTIAL_FIELDS = frozenset({"api_key", "apikey", "token", "access_token", "secret", "password", "credential"})


class LampstageTransportUnavailable(RuntimeError):
    """Raised internally when no live transport was supplied."""


def _request_hash(request: Mapping[str, Any]) -> str:
    payload = {key: value for key, value in request.items() if key not in {"request_hash", "attempt"}}
    canonical = json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return sha256(canonical.encode("utf-8")).hexdigest()


def _safe_payload(request: Mapping[str, Any]) -> dict[str, Any]:
    return {
        str(key): value
        for key, value in request.items()
        if str(key).lower() not in _CREDENTIAL_FIELDS
    }


def _artifact_refs(value: Any) -> list[dict[str, Any]]:
    if not isinstance(value, list):
        return []
    refs: list[dict[str, Any]] = []
    for item in value:
        if not isinstance(item, Mapping):
            continue
        ref = {key: item[key] for key in ("id", "version", "hash") if key in item}
        if {"id", "version", "hash"}.issubset(ref):
            refs.append(ref)
    return refs


class LampstageAdapter:
    name = "lampstage.video"

    def __init__(self, transport: Transport | None = None, *, max_attempts: int = 3) -> None:
        if not isinstance(max_attempts, int) or max_attempts < 1:
            raise ValueError("max_attempts must be a positive integer")
        self._transport = transport
        self._max_attempts = max_attempts
        self._receipts: dict[str, dict[str, Any]] = {}

    def getCapability(self) -> ProviderCapability:
        return ProviderCapability(
            provider=self.name,
            media_type="video",
            operations=frozenset({"generate", "reference_generate"}),
            input_kinds=frozenset({"reference_video", "reference_image", "guide_video", "prompt"}),
            min_duration=5.0,
            max_duration=15.0,
            duration_options=frozenset(float(value) for value in range(5, 16)),
            max_resolution=(1536, 2752),
            aspect_ratios=frozenset({"9:16", "16:9", "1:1"}),
            supports_reference=True,
            availability="external-unverified",
            metadata={
                "transport": "injected",
                "live_transport": "unverified",
                "historical_observed_unreliable_durations": [4.0, 6.0],
                "historical_observed_stable_duration": 5.0,
            },
        )

    def prepare(self, request: Mapping[str, Any]) -> dict[str, Any]:
        if not isinstance(request, Mapping):
            raise ValueError("provider request must be an object")
        operation = str(request.get("operation", "")).strip()
        if not operation:
            raise ValueError("provider request operation is required")
        parameters = request.get("parameters")
        duration = request.get("duration") if "duration" in request else parameters.get("duration") if isinstance(parameters, Mapping) else None
        if operation in {"generate", "reference_generate"} and not is_valid_duration(duration):
            raise ValueError("invalid_duration")
        attempt = request.get("attempt", 1)
        if not isinstance(attempt, int) or attempt < 1:
            raise ValueError("provider request attempt must be a positive integer")
        request_hash = str(request.get("request_hash") or _request_hash(request))
        parent_hash = request.get("parent_hash")
        return {
            "prepared": True,
            "provider": self.name,
            "operation": operation,
            "request_hash": request_hash,
            "parent_hash": str(parent_hash) if parent_hash is not None else None,
            "attempt": attempt,
            "payload": _safe_payload(request),
            "network": False,
            "paid_service": "unknown",
        }

    def _receipt_key(self, prepared: Mapping[str, Any]) -> str:
        return f"{prepared['request_hash']}:{prepared['attempt']}"

    def _context_for_call(self, call_id: Any) -> dict[str, Any]:
        for receipt in self._receipts.values():
            if receipt.get("remote_call_id") == call_id:
                return receipt
        return {}

    def _invoke(self, operation: str, payload: Mapping[str, Any]) -> tuple[Mapping[str, Any] | None, Exception | None]:
        if self._transport is None:
            return None, LampstageTransportUnavailable("transport is not configured")
        try:
            response = self._transport(operation, payload)
            if not isinstance(response, Mapping):
                return None, TypeError("provider transport response must be an object")
            return response, None
        except Exception as error:  # transport boundary deliberately classifies, never rethrows
            return None, error

    def _normalize(self, response: Mapping[str, Any], base: Mapping[str, Any]) -> dict[str, Any]:
        status = str(response.get("status", "unknown"))
        if status not in KNOWN_STATUSES:
            status = "unknown"
        failure_class = response.get("failure_class")
        if failure_class not in FAILURE_CLASSES:
            failure_class = "request_failure" if status in {"failed", "rejected"} else None
        result: dict[str, Any] = {
            "remote_call_id": response.get("remote_call_id", base.get("remote_call_id")),
            "status": status,
            "request_hash": response.get("request_hash", base.get("request_hash")),
            "parent_hash": response.get("parent_hash", base.get("parent_hash")),
            "attempt": response.get("attempt", base.get("attempt")),
            "artifact_refs": _artifact_refs(response.get("artifact_refs", [])),
            "network": response.get("network", "unknown"),
            "paid_service": response.get("paid_service", "unknown"),
        }
        if failure_class:
            result["failure_class"] = failure_class
        if response.get("error_code") is not None:
            result["error_code"] = str(response["error_code"])
        return result

    def submit(self, prepared: Mapping[str, Any]) -> dict[str, Any]:
        if not isinstance(prepared, Mapping) or not prepared.get("prepared") or not prepared.get("request_hash"):
            return {"status": "rejected", "failure_class": "request_failure", "error_code": "invalid_prepared_request", "network": False, "paid_service": "unknown"}
        operation = str(prepared.get("operation", "")).strip()
        payload = prepared.get("payload")
        payload_operation = str(payload.get("operation", "")).strip() if isinstance(payload, Mapping) else ""
        generation_operations = {"generate", "reference_generate"}
        if operation in generation_operations or payload_operation in generation_operations:
            if operation != payload_operation or operation not in generation_operations:
                return {"status": "rejected", "failure_class": "request_failure", "error_code": "operation_mismatch", "network": False, "paid_service": "unknown"}
        if operation in generation_operations and payload_operation != operation:
            return {"status": "rejected", "failure_class": "request_failure", "error_code": "operation_mismatch", "network": False, "paid_service": "unknown"}
        parameters = payload.get("parameters") if isinstance(payload, Mapping) else None
        duration = payload.get("duration") if isinstance(payload, Mapping) and "duration" in payload else parameters.get("duration") if isinstance(parameters, Mapping) else None
        if operation in {"generate", "reference_generate"} and not is_valid_duration(duration):
            return {"status": "rejected", "failure_class": "request_failure", "error_code": "invalid_duration", "network": False, "paid_service": "unknown"}
        attempt = int(prepared.get("attempt", 1))
        base = {
            "request_hash": str(prepared["request_hash"]),
            "parent_hash": prepared.get("parent_hash"),
            "attempt": attempt,
        }
        key = self._receipt_key(prepared)
        if key in self._receipts:
            return {**self._receipts[key], "idempotent": True}
        if attempt > self._max_attempts:
            receipt = {**base, "status": "rejected", "failure_class": "request_failure", "error_code": "retry_limit_exceeded", "network": False, "paid_service": "unknown"}
            self._receipts[key] = receipt
            return dict(receipt)
        response, error = self._invoke("submit", {"request": dict(payload or {}), **base, "attempt": attempt})
        if error:
            receipt = {**base, "remote_call_id": None, "status": "unknown", "failure_class": "transport_failure", "error_code": type(error).__name__.lower(), "network": "unknown", "paid_service": "unknown"}
        else:
            receipt = self._normalize(response or {}, base)
        self._receipts[key] = receipt
        return dict(receipt)

    def getStatus(self, call_id: str | None) -> dict[str, Any]:
        context = self._context_for_call(call_id)
        response, error = self._invoke("status", {"remote_call_id": call_id})
        if error:
            return {"remote_call_id": call_id, "status": "unknown", "request_hash": context.get("request_hash"), "parent_hash": context.get("parent_hash"), "attempt": context.get("attempt"), "failure_class": "transport_failure", "error_code": type(error).__name__.lower(), "artifact_refs": [], "network": "unknown", "paid_service": "unknown"}
        return self._normalize(response or {}, {"remote_call_id": call_id, **context})

    def recover(self, call_id: str | None) -> dict[str, Any]:
        status = self.getStatus(call_id)
        return {**status, "recovered": status.get("status") != "unknown"}

    def download(self, call_id: str | None) -> dict[str, Any]:
        context = self._context_for_call(call_id)
        response, error = self._invoke("download", {"remote_call_id": call_id})
        if error:
            return {"remote_call_id": call_id, "status": "unknown", "request_hash": context.get("request_hash"), "failure_class": "transport_failure", "error_code": type(error).__name__.lower(), "artifact_refs": [], "downloaded": False, "network": "unknown", "paid_service": "unknown"}
        result = self._normalize(response or {}, {"remote_call_id": call_id, **context})
        result["downloaded"] = bool((response or {}).get("downloaded", result["status"] == "completed" and result["artifact_refs"]))
        return result

    def cancel(self, call_id: str | None) -> dict[str, Any]:
        context = self._context_for_call(call_id)
        response, error = self._invoke("cancel", {"remote_call_id": call_id})
        if error:
            return {"remote_call_id": call_id, "status": "unknown", "request_hash": context.get("request_hash"), "failure_class": "transport_failure", "error_code": type(error).__name__.lower(), "artifact_refs": [], "network": "unknown", "paid_service": "unknown"}
        return self._normalize(response or {}, {"remote_call_id": call_id, **context})

    def normalizeResult(self, status: Mapping[str, Any]) -> dict[str, Any]:
        return self._normalize(status, status)


__all__ = ["LampstageAdapter", "LampstageTransportUnavailable", "Transport"]
