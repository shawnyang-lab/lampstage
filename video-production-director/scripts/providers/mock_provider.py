"""Deterministic in-memory provider adapter for offline contract tests."""
from __future__ import annotations

from dataclasses import dataclass
from hashlib import sha256
from typing import Any, Mapping

from scripts.providers.registry import ProviderCapability


@dataclass(frozen=True)
class MockJob:
    call_id: str
    request_hash: str
    status: str = "queued"
    result: Mapping[str, Any] | None = None


class MockProvider:
    name = "mock.offline"

    def __init__(self) -> None:
        self._jobs: dict[str, MockJob] = {}

    def getCapability(self) -> ProviderCapability:
        return ProviderCapability(
            provider=self.name,
            media_type="video",
            operations=frozenset({"generate", "reference_generate"}),
            input_kinds=frozenset({"prompt", "reference_video", "reference_image"}),
            min_duration=0.1,
            max_duration=120.0,
            supports_reference=True,
            deterministic=True,
            availability="local",
            metadata={"network": False, "paid_service": False, "output": "manifest_only"},
        )

    @staticmethod
    def _request_hash(request: Mapping[str, Any]) -> str:
        return str(request.get("request_hash") or sha256(repr(sorted(request.items())).encode()).hexdigest())

    def prepare(self, request: Mapping[str, Any]) -> dict[str, Any]:
        """Create a serializable request envelope without network side effects."""
        request_hash = self._request_hash(request)
        return {
            "prepared": True,
            "request_hash": request_hash,
            "operation": str(request.get("operation", "generate")),
            "network": False,
            "paid_service": False,
        }

    def submit(self, request: Mapping[str, Any]) -> dict[str, Any]:
        prepared = request if request.get("prepared") else self.prepare(request)
        request_hash = str(prepared["request_hash"])
        call_id = "mock_" + request_hash[:16]
        self._jobs[call_id] = MockJob(call_id, request_hash, "completed", {"manifest_only": True, "request_hash": request_hash})
        return {"remote_call_id": call_id, "status": "completed", "request_hash": request_hash, "network": False, "paid_service": False, "attempt": 1}

    def getStatus(self, call_id: str) -> dict[str, Any]:
        job = self._jobs.get(call_id)
        if job is None:
            return {"remote_call_id": call_id, "status": "unknown", "network": False}
        return {"remote_call_id": job.call_id, "status": job.status, "result": dict(job.result or {}), "network": False}

    def cancel(self, call_id: str) -> dict[str, Any]:
        job = self._jobs.get(call_id)
        if job is None:
            return {"remote_call_id": call_id, "status": "unknown", "network": False}
        self._jobs[call_id] = MockJob(job.call_id, job.request_hash, "cancelled", job.result)
        return {"remote_call_id": call_id, "status": "cancelled", "network": False}

    def recover(self, call_id: str) -> dict[str, Any]:
        """Read the existing call state without submitting it again."""
        status = self.getStatus(call_id)
        return {
            "remote_call_id": call_id,
            "status": status["status"],
            "request_hash": status.get("result", {}).get("request_hash"),
            "recovered": status["status"] != "unknown",
            "network": False,
            "paid_service": False,
        }

    def download(self, call_id: str) -> dict[str, Any]:
        """Return truthful manifest-only download metadata for an offline job."""
        status = self.getStatus(call_id)
        if status["status"] != "completed":
            return {
                "remote_call_id": call_id,
                "status": status["status"],
                "downloaded": False,
                "artifact_refs": [],
                "network": False,
                "paid_service": False,
            }
        return {
            "remote_call_id": call_id,
            "status": "completed",
            "downloaded": False,
            "artifact_refs": [],
            "manifest_only": True,
            "network": False,
            "paid_service": False,
        }

    def normalizeResult(self, status: Mapping[str, Any]) -> dict[str, Any]:
        return {"status": str(status.get("status", "unknown")), "artifact_refs": [], "network": False, "paid_service": False}


__all__ = ["MockJob", "MockProvider"]
