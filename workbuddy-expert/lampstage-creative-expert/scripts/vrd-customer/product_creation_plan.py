"""Validate supplied Stage A creation assets and compile a review-bound draft.

This checks structure, hashes, model-scoped fact IDs and explicit review declarations.
It cannot establish whether free prose is truthful, who authored a file, whether a
reviewer actually inspected it, or whether media will render correctly. No assets,
reviews, prompts, facts, API usage or production approval are generated here.

Limits: JSON/evidence <= 4 MiB each, <= 256 facts/concepts/shots/items,
<= 1024 references per list, text <= 8192 chars, <= 256 distinct bound files.
"""

from __future__ import annotations

from copy import deepcopy
import hashlib
import math
import re
from datetime import datetime
from pathlib import Path, PurePosixPath

from vrd_records import safe_absolute_path, strict_json_loads


ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$")
SHA = re.compile(r"^[0-9a-f]{64}$")
MAX_BYTES = 4 * 1024 * 1024
MAX_ITEMS = 256
MAX_REFS = 1024
EPS = 1e-6
KINDS = {"observation", "authoring_record", "selection_record", "product_document"}
CHECKS = {
    "product_brief": {"facts", "evidence", "model_scope"},
    "concepts": {"creative_hypotheses", "fact_usage", "selection"},
    "script": {"factual_claims", "action_coverage", "voiceover", "subtitles", "cta", "audio"},
}


class _Invalid(Exception):
    def __init__(self, code, location):
        self.code, self.location = code, location


class _Context:
    def __init__(self, project):
        try:
            self.root = safe_absolute_path(Path(project))
            if not self.root.is_dir():
                raise ValueError()
        except (ValueError, TypeError, OSError):
            raise _Invalid("invalid_project", "project")
        self.reads = {}

    def read(self, binding, loc, evidence=False):
        keys = {"file", "sha256", "kind"} if evidence else {"file", "sha256"}
        _shape(binding, keys, loc)
        name = binding["file"]
        _path_name(name, loc + ".file")
        _sha(binding["sha256"], loc + ".sha256")
        if evidence and binding["kind"] not in KINDS:
            raise _Invalid("invalid_kind", loc + ".kind")
        try:
            path = safe_absolute_path(self.root / PurePosixPath(name))
            if not path.is_relative_to(self.root) or not path.is_file():
                raise ValueError()
            size = path.stat().st_size
            if size < 1 or size > MAX_BYTES:
                raise ValueError()
            data = path.read_bytes()
            if len(data) != size:
                raise ValueError()
        except (ValueError, OSError):
            raise _Invalid("invalid_asset", loc + ".file")
        digest = hashlib.sha256(data).hexdigest()
        if digest != binding["sha256"]:
            raise _Invalid("hash_mismatch", loc + ".sha256")
        prior = self.reads.get(name)
        if prior is not None and prior != digest:
            raise _Invalid("concurrent_mutation", loc)
        if len(self.reads) >= 256 and prior is None:
            raise _Invalid("asset_limit", loc)
        self.reads[name] = digest
        return data

    def evidence(self, entries, loc, nonempty=True):
        _list(entries, loc, min_count=1 if nonempty else 0)
        for i, entry in enumerate(entries):
            self.read(entry, f"{loc}[{i}]", evidence=True)

    def recheck(self):
        for name, digest in self.reads.items():
            try:
                path = safe_absolute_path(self.root / PurePosixPath(name))
                if not path.is_relative_to(self.root) or not path.is_file():
                    raise ValueError()
                data = path.read_bytes()
                if not data or len(data) > MAX_BYTES:
                    raise ValueError()
            except (ValueError, OSError):
                raise _Invalid("concurrent_mutation", "assets")
            if hashlib.sha256(data).hexdigest() != digest:
                raise _Invalid("concurrent_mutation", "assets")


def _shape(value, required, loc, optional=frozenset()):
    if not isinstance(value, dict) or not required <= value.keys() or value.keys() - (required | optional):
        raise _Invalid("invalid_shape", loc)


def _id(value, loc):
    if not isinstance(value, str) or not ID.fullmatch(value):
        raise _Invalid("invalid_id", loc)


def _sha(value, loc):
    if not isinstance(value, str) or not SHA.fullmatch(value):
        raise _Invalid("invalid_sha256", loc)


def _text(value, loc, limit=8192):
    if not isinstance(value, str) or not value.strip() or len(value) > limit:
        raise _Invalid("invalid_text", loc)


def _path_name(value, loc):
    if not isinstance(value, str) or len(value) > 1024 or "\x00" in value or "\\" in value or ":" in value:
        raise _Invalid("invalid_path", loc)
    path = PurePosixPath(value)
    if value.startswith("/") or value.startswith("//") or not path.parts or any(x in ("", ".", "..") for x in value.split("/")) or str(path) != value:
        raise _Invalid("invalid_path", loc)


def _list(value, loc, min_count=0, max_count=MAX_ITEMS):
    if not isinstance(value, list) or not min_count <= len(value) <= max_count:
        raise _Invalid("invalid_list", loc)


def _ids(value, loc, min_count=0):
    _list(value, loc, min_count, MAX_REFS)
    for i, item in enumerate(value):
        _id(item, f"{loc}[{i}]")
    if len(set(value)) != len(value):
        raise _Invalid("duplicate_id", loc)


def _version(value, loc):
    if type(value) is not int or value < 1:
        raise _Invalid("invalid_version", loc)


def _number(value, loc, zero=False):
    if type(value) not in (int, float):
        raise _Invalid("invalid_number", loc)
    try:
        finite = math.isfinite(float(value))
    except OverflowError:
        finite = False
    if not finite or (value < 0 if zero else value <= 0):
        raise _Invalid("invalid_number", loc)


def _window(value, loc, start_zero=False):
    _list(value, loc, 2, 2)
    _number(value[0], loc + "[0]", zero=True)
    _number(value[1], loc + "[1]")
    if value[1] <= value[0] or (start_zero and abs(value[0]) > EPS):
        raise _Invalid("invalid_window", loc)


def _timestamp(value, loc):
    try:
        if not isinstance(value, str) or len(value) > 64 or datetime.fromisoformat(value).utcoffset() is None:
            raise ValueError()
    except ValueError:
        raise _Invalid("invalid_timestamp", loc)


def _actor(value, loc):
    _shape(value, {"id", "kind", "method"}, loc)
    _text(value["id"], loc + ".id", 256)
    _text(value["method"], loc + ".method", 2048)
    if value["kind"] not in ("human", "agent"):
        raise _Invalid("invalid_actor", loc + ".kind")


def _authorship(ctx, value, loc, inputs):
    _shape(value, {"origin", "actor", "host", "created_at", "inputs", "evidence"}, loc)
    if value["origin"] not in ("human_authored", "host_authored", "synthetic_fixture"):
        raise _Invalid("invalid_origin", loc + ".origin")
    _actor(value["actor"], loc + ".actor")
    if value["origin"] == "human_authored" and value["actor"]["kind"] != "human":
        raise _Invalid("invalid_origin", loc)
    if value["origin"] == "host_authored" and value["actor"]["kind"] != "agent":
        raise _Invalid("invalid_origin", loc)
    _text(value["host"], loc + ".host", 2048)
    _timestamp(value["created_at"], loc + ".created_at")
    if value["inputs"] != inputs or not isinstance(value["inputs"], dict):
        raise _Invalid("stale_authorship", loc + ".inputs")
    ctx.evidence(value["evidence"], loc + ".evidence")


def _fact_refs(value, loc, allowed):
    _ids(value, loc)
    if not set(value) <= allowed:
        raise _Invalid("unverified_fact", loc)


def _brief(ctx, obj):
    _shape(obj, {"schema", "version", "product_id", "model_id", "facts", "constraints"}, "product_brief")
    if obj["schema"] != "vrd-product-brief@1":
        raise _Invalid("invalid_schema", "product_brief.schema")
    _version(obj["version"], "product_brief.version")
    _id(obj["product_id"], "product_brief.product_id")
    _id(obj["model_id"], "product_brief.model_id")
    _list(obj["constraints"], "product_brief.constraints")
    for i, value in enumerate(obj["constraints"]):
        _text(value, f"product_brief.constraints[{i}]")
    _list(obj["facts"], "product_brief.facts", 1)
    seen, allowed = set(), set()
    for i, fact in enumerate(obj["facts"]):
        loc = f"product_brief.facts[{i}]"
        _shape(fact, {"fact_id", "status", "text", "model_ids", "source", "evidence"}, loc,
               {"confirmed_by", "confirmed_at"})
        _id(fact["fact_id"], loc + ".fact_id")
        if fact["fact_id"] in seen:
            raise _Invalid("duplicate_id", loc)
        seen.add(fact["fact_id"])
        if fact["status"] not in ("verified", "uncertain", "prohibited"):
            raise _Invalid("invalid_status", loc + ".status")
        _text(fact["text"], loc + ".text")
        _text(fact["source"], loc + ".source")
        _ids(fact["model_ids"], loc + ".model_ids", 1)
        ctx.evidence(fact["evidence"], loc + ".evidence", fact["status"] == "verified")
        if fact["status"] == "verified" and not {"confirmed_by", "confirmed_at"} <= fact.keys():
            raise _Invalid("missing_confirmation", loc)
        if "confirmed_by" in fact:
            _actor(fact["confirmed_by"], loc + ".confirmed_by")
        if "confirmed_at" in fact:
            _timestamp(fact["confirmed_at"], loc + ".confirmed_at")
        if fact["status"] == "verified" and obj["model_id"] in fact["model_ids"]:
            allowed.add(fact["fact_id"])
    if not allowed:
        raise _Invalid("no_verified_model_facts", "product_brief.facts")
    return allowed


def _concepts(ctx, obj, brief_binding, allowed):
    _shape(obj, {"schema", "version", "product_brief", "concepts", "selected_concept_id", "selection", "authorship"}, "concepts")
    if obj["schema"] != "vrd-concepts@1" or obj["product_brief"] != brief_binding:
        raise _Invalid("stale_binding", "concepts.product_brief")
    _version(obj["version"], "concepts.version")
    _list(obj["concepts"], "concepts.concepts", 1)
    seen = set()
    for i, concept in enumerate(obj["concepts"]):
        loc = f"concepts.concepts[{i}]"
        _shape(concept, {"concept_id", "audience", "hook", "value_demo", "feasibility", "fact_ids"}, loc)
        _id(concept["concept_id"], loc + ".concept_id")
        if concept["concept_id"] in seen:
            raise _Invalid("duplicate_id", loc)
        seen.add(concept["concept_id"])
        for key in ("audience", "hook"):
            _shape(concept[key], {"kind", "text"}, loc + "." + key)
            if concept[key]["kind"] != "hypothesis":
                raise _Invalid("invalid_hypothesis", loc + "." + key)
            _text(concept[key]["text"], loc + "." + key + ".text")
        for key in ("value_demo", "feasibility"):
            _text(concept[key], loc + "." + key)
        _fact_refs(concept["fact_ids"], loc + ".fact_ids", allowed)
    selected = obj["selected_concept_id"]
    if selected is not None and selected not in seen:
        raise _Invalid("invalid_selection", "concepts.selected_concept_id")
    selection = obj["selection"]
    if selection is not None:
        _shape(selection, {"concept_id", "mode", "selected_by", "selected_at", "evidence", "delegation"}, "concepts.selection")
        if selected is None or selection["concept_id"] != selected:
            raise _Invalid("invalid_selection", "concepts.selection.concept_id")
        _actor(selection["selected_by"], "concepts.selection.selected_by")
        _timestamp(selection["selected_at"], "concepts.selection.selected_at")
        ctx.evidence(selection["evidence"], "concepts.selection.evidence")
        if selection["mode"] == "user":
            if selection["selected_by"]["kind"] != "human" or selection["delegation"] is not None:
                raise _Invalid("invalid_selection", "concepts.selection")
        elif selection["mode"] == "delegated":
            grant = selection["delegation"]
            _shape(grant, {"scope", "product_brief_sha256", "concept_ids", "granted_by", "granted_at", "evidence"}, "concepts.selection.delegation")
            _ids(grant["concept_ids"], "concepts.selection.delegation.concept_ids", 1)
            _actor(grant["granted_by"], "concepts.selection.delegation.granted_by")
            _timestamp(grant["granted_at"], "concepts.selection.delegation.granted_at")
            ctx.evidence(grant["evidence"], "concepts.selection.delegation.evidence")
            if (grant["scope"] != "select_concept" or grant["product_brief_sha256"] != brief_binding["sha256"]
                    or grant["granted_by"]["kind"] != "human" or selected not in grant["concept_ids"]
                    or not set(grant["concept_ids"]) <= seen):
                raise _Invalid("invalid_delegation", "concepts.selection.delegation")
        else:
            raise _Invalid("invalid_selection", "concepts.selection.mode")
    _authorship(ctx, obj["authorship"], "concepts.authorship", {"product_brief": brief_binding["sha256"]})
    return selected is not None and selection is not None


def _content(ctx, obj, key, shots, allowed):
    value = obj[key]
    _shape(value, {"mode", "reason", "items"}, "script." + key)
    if value["mode"] not in ("none", "present"):
        raise _Invalid("invalid_content_mode", "script." + key)
    _list(value["items"], "script." + key + ".items", 0 if value["mode"] == "none" else 1)
    if value["mode"] == "none":
        _text(value["reason"], "script." + key + ".reason")
        if value["items"]:
            raise _Invalid("invalid_content_mode", "script." + key)
    elif value["reason"] is not None:
        raise _Invalid("invalid_content_mode", "script." + key + ".reason")
    seen, by_shot = set(), {s: [] for s in shots}
    for i, item in enumerate(value["items"]):
        loc = f"script.{key}.items[{i}]"
        _shape(item, {"id", "text", "fact_ids", "shot_id", "window_s"}, loc)
        _id(item["id"], loc + ".id")
        if item["id"] in seen:
            raise _Invalid("duplicate_id", loc)
        seen.add(item["id"])
        _text(item["text"], loc + ".text")
        _fact_refs(item["fact_ids"], loc + ".fact_ids", allowed)
        if item["shot_id"] not in shots:
            raise _Invalid("unknown_shot", loc + ".shot_id")
        shot = shots[item["shot_id"]]
        if not set(item["fact_ids"]) <= set(shot["fact_ids"]):
            raise _Invalid("unmapped_fact", loc + ".fact_ids")
        _window(item["window_s"], loc + ".window_s")
        if item["window_s"][0] < shot["script_window_s"][0] - EPS or item["window_s"][1] > shot["script_window_s"][1] + EPS:
            raise _Invalid("invalid_window", loc + ".window_s")
        by_shot[item["shot_id"]].append(item["id"])
    field = {"voiceover": "voiceover_ids", "subtitles": "subtitle_ids", "cta": "cta_ids"}[key]
    for shot_id, shot in shots.items():
        if shot[field] != by_shot[shot_id]:
            raise _Invalid("content_mapping", "script.shots." + shot_id + "." + field)


def _script(ctx, obj, brief_binding, concepts_binding, selected, allowed):
    required = {"schema", "version", "product_brief", "concepts", "selected_concept_id", "total_duration_s",
                "shot_order", "shots", "required_actions", "selling_points", "voiceover", "subtitles", "cta", "audio", "authorship"}
    _shape(obj, required, "script")
    if obj["schema"] != "vrd-original-script@1" or obj["product_brief"] != brief_binding or obj["concepts"] != concepts_binding:
        raise _Invalid("stale_binding", "script")
    _version(obj["version"], "script.version")
    if obj["selected_concept_id"] != selected:
        raise _Invalid("invalid_selection", "script.selected_concept_id")
    _number(obj["total_duration_s"], "script.total_duration_s")
    _ids(obj["shot_order"], "script.shot_order", 1)
    _list(obj["shots"], "script.shots", 1)
    shots = {}
    for i, shot in enumerate(obj["shots"]):
        loc = f"script.shots[{i}]"
        _shape(shot, {"shot_id", "script_window_s", "target_duration_s", "before_state", "action", "after_state",
                      "character", "scene", "camera", "product_locks", "fact_ids", "prompt", "required_action_ids",
                      "selling_point_ids", "voiceover_ids", "subtitle_ids", "cta_ids"}, loc)
        _id(shot["shot_id"], loc + ".shot_id")
        if shot["shot_id"] in shots:
            raise _Invalid("duplicate_id", loc)
        shots[shot["shot_id"]] = shot
        _window(shot["script_window_s"], loc + ".script_window_s")
        _number(shot["target_duration_s"], loc + ".target_duration_s")
        if abs(shot["script_window_s"][1] - shot["script_window_s"][0] - shot["target_duration_s"]) > EPS:
            raise _Invalid("duration_mismatch", loc)
        for field in ("before_state", "action", "after_state", "character", "scene", "camera"):
            _text(shot[field], loc + "." + field)
        _list(shot["product_locks"], loc + ".product_locks", 1)
        for j, lock in enumerate(shot["product_locks"]):
            _text(lock, f"{loc}.product_locks[{j}]")
        _fact_refs(shot["fact_ids"], loc + ".fact_ids", allowed)
        _shape(shot["prompt"], {"text", "fact_ids"}, loc + ".prompt")
        _text(shot["prompt"]["text"], loc + ".prompt.text")
        _fact_refs(shot["prompt"]["fact_ids"], loc + ".prompt.fact_ids", allowed)
        if not set(shot["prompt"]["fact_ids"]) <= set(shot["fact_ids"]):
            raise _Invalid("unmapped_fact", loc + ".prompt.fact_ids")
        for field in ("required_action_ids", "selling_point_ids", "voiceover_ids", "subtitle_ids", "cta_ids"):
            _ids(shot[field], loc + "." + field)
    if obj["shot_order"] != list(shots):
        raise _Invalid("shot_order_mismatch", "script.shot_order")
    cursor = 0
    for ident in obj["shot_order"]:
        window = shots[ident]["script_window_s"]
        if abs(window[0] - cursor) > EPS:
            raise _Invalid("noncontiguous_shots", "script.shots." + ident)
        cursor = window[1]
    if abs(cursor - obj["total_duration_s"]) > EPS:
        raise _Invalid("duration_mismatch", "script.total_duration_s")
    for key, id_key, shot_key, minimum in (("required_actions", "action_id", "required_action_ids", 1),
                                           ("selling_points", "selling_point_id", "selling_point_ids", 0)):
        _list(obj[key], "script." + key, minimum)
        seen, by_shot = set(), {s: [] for s in shots}
        for i, item in enumerate(obj[key]):
            loc = f"script.{key}[{i}]"
            _shape(item, {id_key, "description" if key == "required_actions" else "text", "fact_ids", "shot_ids"}, loc)
            _id(item[id_key], loc + "." + id_key)
            if item[id_key] in seen:
                raise _Invalid("duplicate_id", loc)
            seen.add(item[id_key])
            _text(item["description" if key == "required_actions" else "text"], loc)
            _fact_refs(item["fact_ids"], loc + ".fact_ids", allowed)
            if key == "selling_points" and not item["fact_ids"]:
                raise _Invalid("unanchored_selling_point", loc + ".fact_ids")
            _ids(item["shot_ids"], loc + ".shot_ids", 1)
            for shot_id in item["shot_ids"]:
                if shot_id not in shots:
                    raise _Invalid("unknown_shot", loc + ".shot_ids")
                if not set(item["fact_ids"]) <= set(shots[shot_id]["fact_ids"]):
                    raise _Invalid("unmapped_fact", loc + ".fact_ids")
                by_shot[shot_id].append(item[id_key])
        for shot_id, shot in shots.items():
            if set(shot[shot_key]) != set(by_shot[shot_id]):
                raise _Invalid("coverage_mismatch", "script.shots." + shot_id + "." + shot_key)
    for key in ("voiceover", "subtitles", "cta"):
        _content(ctx, obj, key, shots, allowed)
    audio = obj["audio"]
    if not isinstance(audio, dict) or "mode" not in audio:
        raise _Invalid("invalid_audio", "script.audio")
    if audio["mode"] == "none":
        _shape(audio, {"mode", "reason"}, "script.audio")
        _text(audio["reason"], "script.audio.reason")
        if obj["voiceover"]["mode"] != "none":
            raise _Invalid("invalid_audio", "script.audio")
    elif audio["mode"] == "required":
        _shape(audio, {"mode", "source", "asset", "source_window_s", "timeline_window_s"}, "script.audio")
        _window(audio["timeline_window_s"], "script.audio.timeline_window_s", True)
        if abs(audio["timeline_window_s"][1] - obj["total_duration_s"]) > EPS:
            raise _Invalid("invalid_audio", "script.audio.timeline_window_s")
        if audio["source"] == "candidate":
            if audio["asset"] is not None or audio["source_window_s"] is not None:
                raise _Invalid("invalid_audio", "script.audio")
        elif audio["source"] == "local_asset":
            ctx.read(audio["asset"], "script.audio.asset")
            _window(audio["source_window_s"], "script.audio.source_window_s")
            if abs(audio["source_window_s"][1] - audio["source_window_s"][0] - obj["total_duration_s"]) > EPS:
                raise _Invalid("invalid_audio", "script.audio.source_window_s")
        else:
            raise _Invalid("invalid_audio", "script.audio.source")
    else:
        raise _Invalid("invalid_audio", "script.audio.mode")
    _authorship(ctx, obj["authorship"], "script.authorship",
                {"product_brief": brief_binding["sha256"], "concepts": concepts_binding["sha256"]})


def _reviews(ctx, reviews, bindings):
    _list(reviews, "reviews", 0, 3)
    seen, needs_review = set(), False
    for i, review in enumerate(reviews):
        loc = f"reviews[{i}]"
        _shape(review, {"schema", "asset_kind", "asset_sha256", "result", "reviewer", "reviewed_at", "evidence", "checks"}, loc)
        if review["schema"] != "vrd-creation-review@1":
            raise _Invalid("invalid_schema", loc + ".schema")
        kind = review["asset_kind"]
        if kind not in CHECKS or kind in seen:
            raise _Invalid("invalid_review_kind", loc + ".asset_kind")
        seen.add(kind)
        _sha(review["asset_sha256"], loc + ".asset_sha256")
        if review["asset_sha256"] != bindings[kind]["sha256"]:
            needs_review = True
        _text(review["result"], loc + ".result", 128)
        if review["result"] != "pass":
            needs_review = True
        _actor(review["reviewer"], loc + ".reviewer")
        _timestamp(review["reviewed_at"], loc + ".reviewed_at")
        ctx.evidence(review["evidence"], loc + ".evidence")
        _list(review["checks"], loc + ".checks", len(CHECKS[kind]), len(CHECKS[kind]))
        if any(not isinstance(c, str) for c in review["checks"]) or set(review["checks"]) != CHECKS[kind] or len(set(review["checks"])) != len(review["checks"]):
            raise _Invalid("invalid_review_checks", loc + ".checks")
    return needs_review or seen != set(CHECKS)


def _result(status, errors=(), draft=None):
    return {"ok": status == "draft_ready", "status": status, "errors": list(errors), "draft": draft,
            "generation_authorized": False, "production_eligible": False, "model_api_calls": "unknown",
            "semantic_review": "reviewer_declarations_only"}


def build_creation_draft(project, product_brief, concepts, script, reviews):
    """Return a read-only, review-bound draft or fixed diagnostic codes/locations."""
    try:
        product_brief, concepts, script, reviews = deepcopy((product_brief, concepts, script, reviews))
        ctx = _Context(project)
        bindings = {"product_brief": product_brief, "concepts": concepts, "script": script}
        docs = {}
        for kind, binding in bindings.items():
            raw = ctx.read(binding, kind)
            try:
                docs[kind] = strict_json_loads(raw)
            except ValueError:
                raise _Invalid("invalid_json", kind)
        allowed = _brief(ctx, docs["product_brief"])
        selected = _concepts(ctx, docs["concepts"], product_brief, allowed)
        _script(ctx, docs["script"], product_brief, concepts, docs["concepts"]["selected_concept_id"], allowed)
        needs_review = _reviews(ctx, reviews, bindings) or not selected
        ctx.recheck()
        if needs_review:
            return _result("needs_review", [{"code": "review_or_selection_pending", "location": "reviews"}])
        brief, cdoc, sdoc = docs["product_brief"], docs["concepts"], docs["script"]
        segments = []
        for shot in sdoc["shots"]:
            segments.append({"segment_id": shot["shot_id"], "script_window_s": shot["script_window_s"],
                             "target_duration_s": shot["target_duration_s"], "before_state": shot["before_state"],
                             "action": shot["action"], "after_state": shot["after_state"],
                             "character": shot["character"], "scene": shot["scene"], "camera": shot["camera"],
                             "product_locks": shot["product_locks"], "fact_ids": shot["fact_ids"],
                             "prompt": shot["prompt"], "required_action_ids": shot["required_action_ids"],
                             "selling_point_ids": shot["selling_point_ids"], "voiceover_ids": shot["voiceover_ids"],
                             "subtitle_ids": shot["subtitle_ids"], "cta_ids": shot["cta_ids"]})
        draft = {"schema": "vrd-creation-draft@1", "origin": "original_script",
                 "target_plan_schema": "vrd-production-plan@2", "assets": {
                     kind: {**bindings[kind], "version": docs[kind]["version"]} for kind in bindings},
                 "selected_concept_id": cdoc["selected_concept_id"], "selection": cdoc["selection"],
                 "model_id": brief["model_id"],
                 "verified_fact_ids": sorted(allowed), "required_actions": sdoc["required_actions"],
                 "selling_points": sdoc["selling_points"], "segments": segments,
                 "delivery_order": sdoc["shot_order"], "omitted_segments": [],
                 "voiceover": sdoc["voiceover"], "subtitles": sdoc["subtitles"], "cta": sdoc["cta"],
                 "audio_policy": sdoc["audio"], "authorship": {"concepts": cdoc["authorship"], "script": sdoc["authorship"]},
                 "review_bindings": [{"asset_kind": r["asset_kind"], "asset_sha256": r["asset_sha256"],
                                      "reviewer": r["reviewer"], "reviewed_at": r["reviewed_at"],
                                      "evidence": r["evidence"], "checks": r["checks"]} for r in reviews],
                 "semantic_review": "reviewer_declarations_only",
                 "pending_integration": ["image_assets_and_reviews", "request_segmentation_and_limits",
                                         "candidate_qa", "edl_and_audio_qa", "audio_media_verification"]}
        return _result("draft_ready", draft=draft)
    except _Invalid as exc:
        return _result("invalid", [{"code": exc.code, "location": exc.location}])
    except (TypeError, ValueError, KeyError, OSError, RecursionError, OverflowError):
        # Malformed nested input must never surface parser/path details to callers.
        return _result("invalid", [{"code": "invalid_shape", "location": "input"}])
