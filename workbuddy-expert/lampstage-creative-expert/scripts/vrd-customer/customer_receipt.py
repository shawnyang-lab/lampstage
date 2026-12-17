"""Pure parser for the authenticated public video-call billing projection.

The caller must verify the identity of the *whole* response before calling this
module. A public account_subject cannot reproduce the owner's private receipt ID.
All amounts are platform_credits (shown to users as Token), never provider costs.
"""

from __future__ import annotations

import re
from datetime import datetime


_CALL = re.compile(r"vc_[0-9a-f]{64}\Z")
_RECEIPT = re.compile(r"pbr_[0-9a-f]{64}\Z")
_DEBIT = re.compile(r"video_call_consume_([0-9a-f]{64})\Z")
_REFUND = re.compile(r"video_call_refund_([0-9a-f]{64})\Z")
_TIME = re.compile(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z\Z")
_FIELDS = ("id", "revision", "unit", "state", "charged",
           "refunded", "net", "debit_id", "refund_id", "observed_at")
_MAX_INT = 2_147_483_647  # VideoCallSettlement.revision is Prisma Int.
_MAX_SAFE = 9_007_199_254_740_991  # JavaScript Number.MAX_SAFE_INTEGER.


class ReceiptError(ValueError):
    """A stable, safe code without raw platform response or customer data."""

    def __init__(self, code: str):
        self.code = code
        super().__init__(code)


def _fail(code: str = "invalid_receipt") -> None:
    raise ReceiptError(code)


def _uint(value: object, maximum: int = _MAX_SAFE) -> bool:
    return type(value) is int and 0 <= value <= maximum


def _receipt(value: object) -> dict:
    if type(value) is not dict or any(field not in value for field in _FIELDS):
        _fail()
    r = {field: value[field] for field in _FIELDS}
    if not isinstance(r["id"], str) or not _RECEIPT.fullmatch(r["id"]):
        _fail()
    if not _uint(r["revision"], _MAX_INT) or r["revision"] == 0:
        _fail()
    if r["unit"] != "platform_credits":
        _fail()
    if r["state"] not in ("pending", "charged", "refunded", "no_charge", "unknown"):
        _fail()
    # 旧回执仍校验原有模式与金额的关系，标准化结果只保留公开费用事实。
    if "billing_mode" in value:
        mode = value["billing_mode"]
        if (mode not in (None, "standard", "internal_test")
                or r["state"] in ("pending", "charged", "refunded") and mode != "standard"
                or r["state"] == "no_charge" and mode != "internal_test"):
            _fail()
    time = r["observed_at"]
    if not isinstance(time, str) or not _TIME.fullmatch(time):
        _fail()
    try:
        datetime.fromisoformat(time.replace("Z", "+00:00"))
    except ValueError:
        _fail()
    if r["state"] == "unknown":
        if any(r[field] is not None for field in ("charged", "refunded", "net", "debit_id", "refund_id")):
            _fail()
        return r
    if any(not _uint(r[field]) for field in ("charged", "refunded", "net")):
        _fail()
    if r["refunded"] > r["charged"] or r["net"] != r["charged"] - r["refunded"]:
        _fail()
    if r["state"] in ("pending", "no_charge"):
        if any(r[field] != 0 for field in ("charged", "refunded", "net")) or r["debit_id"] is not None or r["refund_id"] is not None:
            _fail()
        return r
    if r["charged"] <= 0:
        _fail()
    debit = r["debit_id"]
    if not isinstance(debit, str) or not (match := _DEBIT.fullmatch(debit)):
        _fail()
    if r["state"] == "charged":
        if r["refunded"] != 0 or r["net"] != r["charged"] or r["refund_id"] is not None:
            _fail()
    else:
        refund = r["refund_id"]
        if r["refunded"] != r["charged"] or r["net"] != 0 or not isinstance(refund, str) or not (refund_match := _REFUND.fullmatch(refund)) or refund_match.group(1) != match.group(1):
            _fail()
    return r


def parse_receipt(expected_call_id: str, response_call_id: str,
                  receipt_status: str, receipt: object) -> dict:
    """Return only call_id, receipt_status, receipt; validate complete F projection.

    Unknown extra fields are discarded. This does not grant generation or settle
    money. The initial pbr_ ID is validated only for format; later merges pin it.
    """
    if not isinstance(expected_call_id, str) or not _CALL.fullmatch(expected_call_id) or not isinstance(response_call_id, str) or not _CALL.fullmatch(response_call_id):
        _fail("invalid_call_id")
    if expected_call_id != response_call_id:
        _fail("receipt_call_mismatch")
    if receipt_status not in ("available", "unavailable"):
        _fail("invalid_receipt_status")
    if receipt_status == "unavailable":
        if receipt is not None:
            _fail()
        return {"call_id": expected_call_id, "receipt_status": "unavailable", "receipt": None}
    return {"call_id": expected_call_id, "receipt_status": "available", "receipt": _receipt(receipt)}


def _parsed(value: object, error_code: str) -> dict:
    try:
        if type(value) is not dict or set(value) != {"call_id", "receipt_status", "receipt"}:
            _fail()
        return parse_receipt(value["call_id"], value["call_id"], value["receipt_status"], value["receipt"])
    except ReceiptError:
        _fail(error_code)


def _snapshot(value: object) -> dict:
    if type(value) is not dict or set(value) != {"call_id", "receipt_status", "receipt", "last_known"}:
        _fail("invalid_snapshot")
    parsed = _parsed({key: value[key] for key in ("call_id", "receipt_status", "receipt")}, "invalid_snapshot")
    if parsed["receipt_status"] != "available":
        _fail("invalid_snapshot")
    known = value["last_known"]
    if known is not None:
        try:
            known = _receipt(known)
        except ReceiptError:
            _fail("invalid_snapshot")
        if known["state"] == "unknown" or known["id"] != parsed["receipt"]["id"] or known["revision"] > parsed["receipt"]["revision"]:
            _fail("invalid_snapshot")
    current = parsed["receipt"]
    if current["state"] != "unknown" and known != current:
        _fail("invalid_snapshot")
    if current["state"] == "unknown" and known is not None and known["revision"] >= current["revision"]:
        _fail("invalid_snapshot")
    return {**parsed, "last_known": known}


def _compatible(previous: dict, current: dict) -> bool:
    if previous["state"] == "pending":
        return current["state"] in ("pending", "charged", "refunded")
    if previous["state"] == "no_charge":
        return current["state"] == "no_charge"
    return (current["state"] in ("charged", "refunded") and
            current["charged"] == previous["charged"] and
            current["debit_id"] == previous["debit_id"] and
            (previous["state"] != "refunded" or current["state"] == "refunded") and
            current["refunded"] >= previous["refunded"])


def merge_receipt(previous: dict | None, current: dict) -> dict:
    """Return {outcome, snapshot}. No side effects or budget release directive.

    Outcomes: changed, duplicate, stale, unavailable. The snapshot retains the
    highest available revision and the latest compatible known financial facts.
    Caller owned snapshots are structurally checked, not cryptographically signed.
    """
    incoming = _parsed(current, "invalid_receipt")
    old = None if previous is None else _snapshot(previous)
    if old is not None and old["call_id"] != incoming["call_id"]:
        _fail("receipt_call_mismatch")
    if incoming["receipt_status"] == "unavailable":
        return {"outcome": "unavailable", "snapshot": old}
    new = incoming["receipt"]
    if old is not None:
        existing = old["receipt"]
        if existing["id"] != new["id"]:
            _fail("receipt_id_mismatch")
        if new["revision"] < existing["revision"]:
            return {"outcome": "stale", "snapshot": old}
        if new["revision"] == existing["revision"]:
            if any(existing[key] != new[key] for key in _FIELDS if key != "observed_at"):
                _fail("receipt_revision_conflict")
            return {"outcome": "duplicate", "snapshot": old}
        known = old["last_known"]
        if known is not None and new["state"] != "unknown" and not _compatible(known, new):
            _fail("receipt_fact_conflict")
    else:
        known = None
    return {"outcome": "changed", "snapshot": {**incoming,
            "last_known": new if new["state"] != "unknown" else known}}
