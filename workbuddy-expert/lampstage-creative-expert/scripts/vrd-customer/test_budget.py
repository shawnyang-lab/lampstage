"""Local shared budget for authorized paid tests.

The caller must use the same root on one machine for every project sharing this
authorization. Copying the ledger between machines does not provide exclusion.
"""
from __future__ import annotations

import json
import os
from decimal import Decimal, InvalidOperation
from pathlib import Path

from vrd_records import ProjectBusy, now_iso, project_lock

_SCALE = 1_000_000  # six decimal places of authorized credit units
_MAX_CREDIT_UNITS = 1_000_000_000_000  # bound input size and JSONL replay cost


class BudgetError(RuntimeError):
    """Safe, stable error code without request data."""

    def __init__(self, code: str):
        self.code = code
        super().__init__(code)


def _nonnegative(value):
    return type(value) is int and value >= 0


def _text(value):
    return isinstance(value, str) and bool(value.strip())


def _credit(value, *, stored=False):
    """Convert finite authorized credits to integer millionths, independent of decimal context."""
    if type(value) is bool:
        raise BudgetError("invalid_ledger" if stored else "invalid_input")
    if not stored and not isinstance(value, (int, float, Decimal)):
        raise BudgetError("invalid_input")
    if stored and not isinstance(value, (str, int, float)):
        raise BudgetError("invalid_ledger")
    raw = str(value)
    if len(raw) > 256:
        raise BudgetError("invalid_ledger" if stored else "invalid_input")
    try:
        amount = Decimal(raw)
    except (InvalidOperation, ValueError) as exc:
        raise BudgetError("invalid_ledger" if stored else "invalid_input") from exc
    if not amount.is_finite() or amount < 0:
        raise BudgetError("invalid_ledger" if stored else "invalid_input")
    digits = ''.join(str(digit) for digit in amount.as_tuple().digits)
    exponent = amount.as_tuple().exponent
    if not digits.strip('0'):
        return 0
    trailing = len(digits) - len(digits.rstrip('0'))
    digits = digits[:-trailing] if trailing else digits
    exponent += trailing
    if exponent < -6 or exponent > 12 or len(digits) > 19:
        raise BudgetError("invalid_ledger" if stored else "invalid_input")
    micros = int(digits) * 10 ** (exponent + 6)
    if micros > _MAX_CREDIT_UNITS * _SCALE:
        raise BudgetError("invalid_ledger" if stored else "invalid_input")
    return micros


def _format_credit(micros):
    whole, fraction = divmod(micros, _SCALE)
    return str(whole) if not fraction else f"{whole}.{fraction:06d}".rstrip('0')


def _present(micros):
    if micros % _SCALE == 0:
        return micros // _SCALE
    exact = _format_credit(micros)
    displayed = float(exact)
    return displayed if Decimal(str(displayed)) == Decimal(exact) else exact


def _paths(root):
    base = Path(root)
    return base / "authorization.json", base / "records" / "budget.jsonl"


def _authorization(root):
    auth_path, _ = _paths(root)
    try:
        data = json.loads(auth_path.read_text(encoding="utf-8"))
    except FileNotFoundError as exc:
        raise BudgetError("not_initialized") from exc
    except (OSError, UnicodeError, ValueError) as exc:
        raise BudgetError("invalid_authorization") from exc
    if (not isinstance(data, dict) or not _text(data.get("authorization_id"))
            or not isinstance(data.get("max_credits"), str)
            or not _nonnegative(data.get("max_images"))
            or not _text(data.get("unit")) or not isinstance(data.get("evidence"), str)
            or ("max_video_attempts" in data and not _nonnegative(data["max_video_attempts"]))):
        raise BudgetError("invalid_authorization")
    try:
        _credit(data["max_credits"], stored=True)
    except BudgetError as exc:
        raise BudgetError("invalid_authorization") from exc
    return data


def _events(root):
    _, log = _paths(root)
    if not log.exists():
        return []
    try:
        lines = log.read_text(encoding="utf-8").splitlines()
        events = [json.loads(line) for line in lines]
    except (OSError, UnicodeError, ValueError) as exc:
        raise BudgetError("invalid_ledger") from exc
    if any(not isinstance(event, dict) for event in events):
        raise BudgetError("invalid_ledger")
    return events


def _replay(root, *, public=True):
    authorization = _authorization(root)
    attempts = {}
    for event in _events(root):
        kind = event.get("event")
        attempt_id = event.get("attempt_id")
        if not _text(attempt_id):
            raise BudgetError("invalid_ledger")
        if kind == "reserve":
            if (attempt_id in attempts or not _text(event.get("request_hash"))
                    or not isinstance(event.get("credits"), str)
                    or not _nonnegative(event.get("images"))
                    or not _nonnegative(event.get("video_units", 1))
                    or (event["images"] == 0 and event.get("video_units", 1) < 1)
                    or (event["images"] > 0 and "video_units" in event and event["video_units"] != 0)):
                raise BudgetError("invalid_ledger")
            credits = _credit(event["credits"], stored=True)
            attempts[attempt_id] = {
                "request_hash": event["request_hash"],
                "reserved_credits": credits,
                "reserved_images": event["images"],
                "video_units": event.get("video_units", 1) if event["images"] == 0 else 0,
                "actual_credits": None,
                "actual_images": None,
                "state": "reserved",
            }
        elif kind == "settle":
            if attempt_id not in attempts:
                raise BudgetError("invalid_ledger")
            actual = event.get("actual_credits")
            images = event.get("actual_images")
            if (actual is not None and not isinstance(actual, str)) or (images is not None and not _nonnegative(images)):
                raise BudgetError("invalid_ledger")
            if actual is not None:
                actual = _credit(actual, stored=True)
            attempt = attempts[attempt_id]
            if attempt["actual_credits"] is not None and actual is None:
                raise BudgetError("invalid_ledger")
            if attempt["actual_images"] is not None and images is None:
                raise BudgetError("invalid_ledger")
            attempt["actual_credits"] = actual
            attempt["actual_images"] = images
            attempt["state"] = "unknown" if actual is None else "settled"
        else:
            raise BudgetError("invalid_ledger")
    committed = {"credits": 0, "images": 0}
    reserved = {"credits": 0, "images": 0}
    for attempt in attempts.values():
        actual = attempt["actual_credits"]
        if actual is None:
            reserved["credits"] += attempt["reserved_credits"]
        else:
            committed["credits"] += actual
        if attempt["state"] == "reserved":
            reserved["images"] += attempt["reserved_images"]
        else:
            committed["images"] += max(attempt["reserved_images"], attempt["actual_images"] or 0)
    maximum = {"credits": _credit(authorization["max_credits"], stored=True), "images": authorization["max_images"]}
    remaining = {key: max(0, maximum[key] - committed[key] - reserved[key]) for key in maximum}
    exceeded = {key: max(0, committed[key] + reserved[key] - maximum[key]) for key in maximum}
    if public:
        for values in (maximum, committed, reserved, remaining, exceeded):
            values["credits"] = _present(values["credits"])
        for attempt in attempts.values():
            attempt["reserved_credits"] = _present(attempt["reserved_credits"])
            if attempt["actual_credits"] is not None:
                attempt["actual_credits"] = _present(attempt["actual_credits"])
    video_attempts = {}
    if "max_video_attempts" in authorization:
        used = sum(attempt["video_units"] for attempt in attempts.values())
        limit = authorization["max_video_attempts"]
        video_attempts = {"video_attempts": {"max": limit, "used": used,
                                               "remaining": max(0, limit - used)}}
    return {"authorization_id": authorization["authorization_id"], "unit": authorization["unit"],
            "max": maximum, "committed": committed, "reserved": reserved,
            "remaining": remaining, "exceeded": exceeded, "attempts": attempts,
            **video_attempts}


def _append(root, event):
    _, path = _paths(root)
    path.parent.mkdir(parents=True, exist_ok=True)
    record = {"occurred_at": now_iso(), **event}
    try:
        with path.open("a", encoding="utf-8") as out:
            out.write(json.dumps(record, ensure_ascii=False, allow_nan=False, separators=(",", ":")) + "\n")
            out.flush()
            os.fsync(out.fileno())
    except OSError as exc:
        raise BudgetError("write_failed") from exc


def status(root):
    """Read and validate the complete ledger without creating any directories."""
    return _replay(root)


def initialize(root, authorization_id, max_credits, max_images, unit="platform_credits", evidence=""):
    if not _text(authorization_id) or not _text(unit) or not isinstance(evidence, str):
        raise BudgetError("invalid_input")
    credit_limit = _credit(max_credits)
    if not _nonnegative(max_images):
        raise BudgetError("invalid_input")
    auth, log = _paths(root)
    proposed = {"authorization_id": authorization_id, "max_credits": _format_credit(credit_limit),
                "max_images": max_images, "unit": unit, "evidence": evidence}
    try:
        with project_lock(Path(root)):
            if auth.exists():
                existing = _authorization(root)
                if (existing["authorization_id"] != authorization_id
                        or _credit(existing["max_credits"], stored=True) != credit_limit
                        or existing["max_images"] != max_images
                        or existing["unit"] != unit or existing["evidence"] != evidence):
                    raise BudgetError("authorization_conflict")
                return _replay(root)
            if log.exists():
                raise BudgetError("invalid_ledger")
            try:
                with auth.open("x", encoding="utf-8") as out:
                    json.dump(proposed, out, ensure_ascii=False, separators=(",", ":"))
                    out.flush()
                    os.fsync(out.fileno())
            except OSError as exc:
                raise BudgetError("write_failed") from exc
            return _replay(root)
    except ProjectBusy as exc:
        raise BudgetError("busy") from exc


def _reserve(root, attempt_id, request_hash, credits, images, *, once, video_units=1):
    if not _text(attempt_id) or not _text(request_hash):
        raise BudgetError("invalid_input")
    credit_amount = _credit(credits)
    if (not _nonnegative(images) or not _nonnegative(video_units)
            or (images == 0 and video_units < 1) or (images > 0 and video_units != 1)):
        raise BudgetError("invalid_input")
    try:
        with project_lock(Path(root)):
            current = _replay(root, public=False)
            if images == 0 and video_units > 1 and "video_attempts" not in current:
                raise BudgetError("video_attempt_limit_required")
            previous = current["attempts"].get(attempt_id)
            if previous:
                if once:
                    raise BudgetError("attempt_already_reserved")
                if (previous["request_hash"], previous["reserved_credits"], previous["reserved_images"], previous["video_units"]) == (request_hash, credit_amount, images, video_units if images == 0 else 0):
                    return _replay(root)
                raise BudgetError("attempt_conflict")
            if (images == 0 and "video_attempts" in current
                    and current["video_attempts"]["remaining"] < video_units):
                raise BudgetError("video_attempt_limit_exceeded")
            if (any(current["exceeded"].values()) or credit_amount > current["remaining"]["credits"]
                    or images > current["remaining"]["images"]):
                raise BudgetError("budget_exceeded")
            _append(root, {"event": "reserve", "attempt_id": attempt_id,
                           "request_hash": request_hash, "credits": _format_credit(credit_amount), "images": images,
                           **({"video_units": video_units} if images == 0 and video_units != 1 else {})})
            return _replay(root)
    except ProjectBusy as exc:
        raise BudgetError("busy") from exc


def reserve(root, attempt_id, request_hash, credits, images):
    """Idempotently reserve one attempt; identical retries return current status."""
    return _reserve(root, attempt_id, request_hash, credits, images, once=False)


def reserve_once(root, attempt_id, request_hash, credits, images, *, video_units=1):
    """Atomically reserve a fresh attempt, rejecting any previously seen ID."""
    return _reserve(root, attempt_id, request_hash, credits, images, once=True, video_units=video_units)


def settle(root, attempt_id, actual_credits, actual_images=None):
    if not _text(attempt_id) or (actual_images is not None and not _nonnegative(actual_images)):
        raise BudgetError("invalid_input")
    actual_amount = None if actual_credits is None else _credit(actual_credits)
    try:
        with project_lock(Path(root)):
            current = _replay(root, public=False)
            previous = current["attempts"].get(attempt_id)
            if previous is None:
                raise BudgetError("unknown_attempt")
            if previous["actual_credits"] is not None and actual_credits is None:
                raise BudgetError("settlement_conflict")
            if actual_images is None and previous["actual_images"] is not None:
                actual_images = previous["actual_images"]
            if (previous["state"] != "reserved" and previous["actual_credits"] == actual_amount
                    and previous["actual_images"] == actual_images):
                return _replay(root)
            _append(root, {"event": "settle", "attempt_id": attempt_id,
                           "actual_credits": None if actual_amount is None else _format_credit(actual_amount), "actual_images": actual_images})
            return _replay(root)
    except ProjectBusy as exc:
        raise BudgetError("busy") from exc
