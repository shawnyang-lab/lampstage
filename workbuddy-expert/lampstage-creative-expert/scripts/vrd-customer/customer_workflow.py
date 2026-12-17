"""持久化客户视频状态与有界重试判定。"""

from __future__ import annotations

from datetime import datetime, timezone


RETRY_POLICY = "bounded_retry@1"
MAX_RETRY_ATTEMPTS = 3
_RETRYABLE_FAILURES = frozenset({"provider_failed", "single_call_failed", "provider_task_failed"})


def _timestamp(value: object) -> float | None:
    if not isinstance(value, str):
        return None
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00")).timestamp()
    except ValueError:
        return None


def initial(record: dict) -> dict:
    preview = record.get("preview") if isinstance(record.get("preview"), dict) else {}
    body = record.get("body") if isinstance(record.get("body"), dict) else {}
    return {
        "version": 1,
        "request_id": record.get("request_id"),
        "video_call_id": record.get("video_call_id"),
        "provider_task_id": record.get("provider_task_id"),
        "request_sha256": record.get("request_sha256"),
        "quote": preview.get("credits"),
        "unit": preview.get("unit"),
        "status": "prepared" if record.get("state") == "prepared" else "unknown",
        "poll_count": 0,
        "retry": {
            "policy": body.get("delivery_policy"),
            "attempts": 0,
            "max_attempts": MAX_RETRY_ATTEMPTS if body.get("delivery_policy") == RETRY_POLICY else 1,
            "last_decision": "disabled" if body.get("delivery_policy") != RETRY_POLICY else "pending",
        },
    }


def awaiting_original(status, execution):
    """平台正在核对已有产物时，允许的动作仅为按建议间隔查询原单。"""
    return (status == "attention" and isinstance(execution, dict)
            and execution.get("code") == "awaiting_result"
            and execution.get("reason_code") == "interrupted"
            and execution.get("next_action") == "poll"
            and type(execution.get("poll_after_seconds")) is int
            and 1 <= execution["poll_after_seconds"] <= 60)


def merge(record: dict, observed: dict | None = None) -> dict:
    current = record.get("workflow")
    workflow = dict(current) if isinstance(current, dict) else initial(record)
    workflow.pop("billing_mode", None)
    observed = observed or {}
    for key in ("request_id", "request_sha256"):
        if key in record:
            workflow[key] = record[key]
    for key in ("video_call_id", "provider_task_id"):
        value = observed.get(key, record.get(key))
        if value is not None:
            workflow[key] = value
    preview = record.get("preview")
    if isinstance(preview, dict):
        for key in ("credits", "unit"):
            if key in preview:
                workflow[{"credits": "quote", "unit": "unit"}[key]] = preview[key]
    status = observed.get("remote_status", record.get("remote_status"))
    execution = observed.get("execution", record.get("execution"))
    manual = isinstance(execution, dict) and execution.get("next_action") == "manual_review"
    if awaiting_original(status, execution):
        workflow["status"] = "awaiting_result"
    elif status == "attention" or (manual and status not in {"completed", "failed", "cancelled", "unknown"}):
        workflow["status"] = "manual_review"
        if isinstance(execution, dict) and execution.get("reason_code") == "submission_unconfirmed":
            workflow["submission_unconfirmed_seen"] = True
    elif status in {"draft", "accepted", "queued", "preparing", "running", "processing", "generating", "assembling"}:
        workflow["status"] = status
    elif status == "completed":
        workflow["status"] = "completed" if workflow.get("status") != "output_verified" else "output_verified"
    elif status in {"failed", "cancelled"}:
        workflow["status"] = "provider_failed"
    elif status == "unknown" or record.get("state") == "submission_unknown":
        workflow["status"] = "unknown" if record.get("state") != "submission_unknown" else "submission_unknown"
    workflow["poll_count"] = int(workflow.get("poll_count", 0)) + (1 if observed else 0)
    if isinstance(execution, dict):
        workflow["execution"] = {key: execution.get(key) for key in ("code", "reason_code", "next_action", "poll_after_seconds")}
        if workflow.get("status") == "provider_failed":
            workflow["failure_code"] = execution.get("reason_code") or execution.get("code")
            workflow.setdefault("failure_observed_at", datetime.now(timezone.utc).isoformat(timespec="seconds"))
    return workflow


def retry_decision(record: dict, *, provider_status: str, budget_remaining: int,
                   attempts_remaining: int, lease_expires_at: str | None,
                   account_ready: bool, now: float | None = None) -> dict:
    """Return a fail-closed retry decision without performing a retry."""
    body = record.get("body") if isinstance(record.get("body"), dict) else {}
    workflow = record.get("workflow") if isinstance(record.get("workflow"), dict) else {}
    retry = workflow.get("retry") if isinstance(workflow.get("retry"), dict) else {}
    policy = body.get("delivery_policy")
    if policy != RETRY_POLICY:
        return {"allowed": False, "reason": "delivery_policy_omitted"}
    execution = record.get("execution") or workflow.get("execution") or {}
    if (record.get("state") in ("submitting", "submission_unknown", "unknown")
            or record.get("remote_status") in ("attention", "unknown", "cancelled")
            or workflow.get("status") in ("manual_review", "submission_unknown", "awaiting_result")
            or workflow.get("submission_unconfirmed_seen")
            or not isinstance(execution, dict) or execution.get("next_action") == "manual_review"
            or execution.get("reason_code") == "submission_unconfirmed"):
        return {"allowed": False, "reason": "original_request_review_required"}
    if provider_status not in _RETRYABLE_FAILURES:
        return {"allowed": False, "reason": "failure_not_retryable"}
    if type(budget_remaining) is not int or budget_remaining < MAX_RETRY_ATTEMPTS:
        return {"allowed": False, "reason": "budget_evidence_insufficient"}
    if type(attempts_remaining) is not int or attempts_remaining < 1:
        return {"allowed": False, "reason": "attempt_evidence_exhausted"}
    if not account_ready:
        return {"allowed": False, "reason": "account_evidence_missing"}
    expires = _timestamp(lease_expires_at)
    now = datetime.now(timezone.utc).timestamp() if now is None else now
    if expires is None or expires <= now:
        return {"allowed": False, "reason": "retry_lease_expired"}
    used = retry.get("attempts", 0)
    if type(used) is not int or used >= MAX_RETRY_ATTEMPTS:
        return {"allowed": False, "reason": "retry_limit_reached"}
    return {"allowed": True, "reason": "bounded_retry_evidence_valid", "next_attempt": used + 1}
