"""Offline command-line entrypoint for the production engine."""
from __future__ import annotations

import argparse
import json
from pathlib import Path

from scripts.media.delivery import promote_candidate
from scripts.media.local_media import inspect_media
from scripts.media.local_edit import plan_from_dict
from scripts.planning.pilot_gate import validate_plan
from scripts.planning.pilot_preflight import build_dry_run_record, preflight_pilot
from scripts.project.init_project import init_project
from scripts.project.recovery import discover_next_step
from scripts.providers.registry import route
from scripts.integration.workbuddy import assess_workbuddy_integration


def _json_input(value: str) -> dict:
    raw = value.lstrip()
    if raw.startswith(("{", "[")):
        return json.loads(value)
    path = Path(value)
    return json.loads(path.read_text(encoding="utf-8"))


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)

    init = sub.add_parser("init", help="create a local project")
    init.add_argument("root")
    init.add_argument("--project-id", default="project-01")
    init.add_argument("--name")
    init.add_argument("--mode", default="brief-to-video")

    route_cmd = sub.add_parser("route", help="route one request using the offline registry")
    route_cmd.add_argument("request", help="JSON object or JSON file")

    pilot = sub.add_parser("pilot", help="validate a production plan without submitting")
    pilot.add_argument("plan", help="JSON plan file")

    pilot_preflight = sub.add_parser("pilot-preflight", help="check one highest-risk Pilot without submitting")
    pilot_preflight.add_argument("plan", help="JSON Pilot preflight plan")
    pilot_preflight.add_argument("--dry-run-outcome", choices=("queued", "running", "completed", "failed", "rejected"))

    inspect = sub.add_parser("inspect", help="inspect local media")
    inspect.add_argument("path")

    qa = sub.add_parser("qa", help="run layered local QA")
    qa.add_argument("path")

    recover = sub.add_parser("recover", help="find the next local recovery action")
    recover.add_argument("root")

    promote = sub.add_parser("promote", help="promote an accepted candidate manifest")
    promote.add_argument("candidate")
    promote.add_argument("result")
    promote.add_argument("--media-root")

    local_edit = sub.add_parser("local-edit-plan", help="print a local edit plan without changing parent artifacts")
    local_edit.add_argument("plan", help="JSON object or JSON file using the local edit input contract")

    workbuddy = sub.add_parser("workbuddy-check", help="check WorkBuddy host readiness without secrets or network")
    workbuddy.add_argument("root")
    workbuddy.add_argument("--skill-root", help="directory containing the WorkBuddy SKILL.md")
    workbuddy.add_argument("--mode", default="offline", choices=("offline", "dry-run", "live"))
    workbuddy.add_argument("--connector-state", help="JSON object or JSON file containing non-secret readiness flags")
    workbuddy.add_argument("--require-ffprobe", action="store_true")
    workbuddy.add_argument("--manifest", help="WorkBuddy manifest JSON path")
    workbuddy.add_argument("--require-manifest", action="store_true")

    args = parser.parse_args(argv)
    if args.command == "init":
        print(init_project(args.root, args.project_id, args.name, args.mode))
    elif args.command == "route":
        print(json.dumps(route(_json_input(args.request)).__dict__, default=lambda value: value.to_dict() if hasattr(value, "to_dict") else str(value), indent=2))
    elif args.command == "pilot":
        print(json.dumps(validate_plan(_json_input(args.plan)).to_dict(), indent=2))
    elif args.command == "pilot-preflight":
        report = preflight_pilot(_json_input(args.plan))
        payload = {"preflight": report.to_dict()}
        if args.dry_run_outcome:
            payload["dryRunRecord"] = build_dry_run_record(report, outcome=args.dry_run_outcome)
        print(json.dumps(payload, indent=2, ensure_ascii=False))
    elif args.command == "inspect":
        print(json.dumps(inspect_media(args.path).to_dict(), indent=2))
    elif args.command == "qa":
        from scripts.review.qa import run_qa
        print(json.dumps(run_qa(args.path).to_dict(), indent=2))
    elif args.command == "recover":
        print(json.dumps(discover_next_step(args.root), indent=2))
    elif args.command == "promote":
        print(promote_candidate(args.candidate, args.result, media_root=args.media_root))
    elif args.command == "local-edit-plan":
        print(json.dumps(plan_from_dict(_json_input(args.plan)).to_dict(), indent=2, ensure_ascii=False))
    elif args.command == "workbuddy-check":
        connector_state = _json_input(args.connector_state) if args.connector_state else None
        report = assess_workbuddy_integration(
            args.root,
            skill_root=args.skill_root,
            execution_mode=args.mode,
            connector_state=connector_state,
            require_ffprobe=args.require_ffprobe,
            manifest_path=args.manifest,
            require_manifest=args.require_manifest,
        )
        print(json.dumps(report.to_dict(), indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
