"""Validate current-project technical audio evidence without historical allowlists."""
from __future__ import annotations

import vrd_records as rec


AUDIO_RESULTS = frozenset({"audio_present_unverified", "source_copy_technical_verified"})
AUDIO_REQUIREMENTS = frozenset({"audio_not_required", "source_copy"})


def _has_audio_stream(media):
    streams = media.get("streams", []) if isinstance(media, dict) else []
    return any(isinstance(stream, dict) and stream.get("codec_type") == "audio" for stream in streams)


def _report_audio_fact(report):
    if not isinstance(report, dict):
        return False
    if _has_audio_stream(report):
        return True
    nested = report.get("media")
    if isinstance(nested, dict) and _has_audio_stream(nested):
        return True
    if isinstance(nested, list):
        return any(isinstance(item, dict) and (
            item.get("audio_present") is True or item.get("audio_result") in AUDIO_RESULTS
        ) for item in nested)
    return report.get("audio_present") is True


def valid(project, plan, media=None):
    """Validate a project-owned technical audio declaration and its evidence bytes."""
    import source_bindings as sb

    try:
        review = plan.get("source_review")
        config = rec.read_json_object(sb.local(project, "project.json"))
        if (not isinstance(review, dict)
                or review.get("audio_requirement") not in AUDIO_REQUIREMENTS
                or review.get("audio_result") not in AUDIO_RESULTS
                or config.get("execution_profile") != "lampstage_expert"
                or config.get("project_id") != plan.get("project_id")
                or config.get("revision_id") != plan.get("revision_id")):
            return False

        binding = review.get("audio_scope")
        if (not isinstance(binding, dict)
                or binding.get("kind") not in ("technical_report", "observation")
                or binding not in review.get("evidence", [])):
            return False

        report = rec.strict_json_loads(sb.bound_bytes(project, binding))
        for key in ("project_id", "revision_id"):
            if key in report and report.get(key) != plan.get(key):
                return False
        if not _report_audio_fact(report):
            return False

        source = plan.get("source")
        if not isinstance(source, dict):
            return False
        source_path = sb.bound_file(project, source)
        if rec.sha256_file(source_path) != source.get("sha256"):
            return False
        if media is not None and not _has_audio_stream(media):
            return False
        return True
    except (OSError, ValueError, KeyError, TypeError):
        return False
