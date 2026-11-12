#!/usr/bin/env python3
"""只读核对 WorkBuddy/Lampstage 第一阶段基线。

脚本不启动 bridge、不调用 MCP、不读取凭据正文或账本正文。缺少原生宿主
回执时返回 UNKNOWN，并生成可转交 WorkBuddy 的最短只读指令。
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import subprocess
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any


ROOT = Path(__file__).resolve().parent.parent
CURRENT_PATH = ROOT / "docs" / "coordination" / "current.json"
EVIDENCE_GLOB = "workbuddy-expert/reports/*customer-workflow-host-follow-acceptance.json"
CUSTOMER_PATTERN = "lampstage-customer-stdio|lampstage_customer_mcp|vrd-customer"


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def load_json(path: Path) -> dict[str, Any]:
    return json.loads(path.read_text(encoding="utf-8"))


def decode_output(value: bytes) -> str:
    for encoding in ("utf-8", "gb18030", "cp936"):
        text = value.decode(encoding, errors="replace")
        if "�" not in text:
            return text
    return value.decode("utf-8", errors="replace")


def result(status: str, owner: str, detail: str, *, exit_code: int | None = None, **extra: Any) -> dict[str, Any]:
    item: dict[str, Any] = {"status": status, "owner": owner, "detail": detail}
    if exit_code is not None:
        item["exit_code"] = exit_code
    item.update(extra)
    return item


def compare_manifest(active_path: Path, manifest: dict[str, Any]) -> dict[str, Any]:
    expected: dict[str, str] = {}
    for entry in manifest.get("entries", []):
        path = entry.get("path")
        if not isinstance(path, str) or "/" not in path:
            return result("FAIL", "Codex专家代码负责人", "manifest entry path 结构异常")
        expected[path.split("/", 1)[1]] = str(entry.get("sha256", ""))

    if not active_path.is_dir():
        return result("FILE_MISSING", "WorkBuddy专家宿主", f"active_path 不存在: {active_path}")

    actual: dict[str, str] = {}
    for path in active_path.rglob("*"):
        if not path.is_file() or ".git" in path.parts or "__pycache__" in path.parts:
            continue
        actual[path.relative_to(active_path).as_posix()] = sha256_file(path)

    missing = sorted(set(expected) - set(actual))
    extra = sorted(set(actual) - set(expected))
    mismatched = sorted(path for path in set(expected) & set(actual) if expected[path] != actual[path])
    if missing or extra or mismatched:
        return result(
            "FAIL",
            "Codex专家代码负责人",
            "active 安装与 manifest 不一致",
            expected_file_count=len(expected),
            actual_file_count=len(actual),
            missing=missing[:20],
            extra=extra[:20],
            mismatched=mismatched[:20],
        )
    return result(
        "PASS",
        "Codex专家代码负责人",
        "active 安装与 manifest 逐文件匹配",
        expected_file_count=len(expected),
        actual_file_count=len(actual),
    )


def validate_package_fingerprints(
    manifest_path: Path,
    archive_path: Path,
    expected_manifest_sha: str,
    expected_archive_sha: str,
) -> dict[str, Any]:
    """核对 current.json、manifest 内容和 archive 文件的三方指纹。"""
    problems: list[str] = []
    actual_manifest_sha = sha256_file(manifest_path) if manifest_path.is_file() else None
    actual_archive_sha = sha256_file(archive_path) if archive_path.is_file() else None
    if actual_manifest_sha != expected_manifest_sha:
        problems.append("manifest 文件指纹与 current.current.package.manifest_sha256 不一致")
    if actual_archive_sha != expected_archive_sha:
        problems.append("archive 文件指纹与 current.current.package.archive_sha256 不一致")

    try:
        manifest = load_json(manifest_path)
    except (OSError, ValueError) as exc:
        return result("UNKNOWN", "Codex专家代码负责人", f"manifest 指纹校验读取失败: {exc}")
    if manifest.get("sha256") != actual_archive_sha:
        problems.append("manifest.sha256 与 archive 实际指纹不一致")
    if manifest.get("archive") != archive_path.name:
        problems.append("manifest.archive 与 archive 文件名不一致")

    if problems:
        return result(
            "FAIL",
            "Codex专家代码负责人",
            "manifest/archive 指纹不一致",
            problems=problems,
            expected_manifest_sha=expected_manifest_sha,
            actual_manifest_sha=actual_manifest_sha,
            expected_archive_sha=expected_archive_sha,
            actual_archive_sha=actual_archive_sha,
        )
    return result(
        "PASS",
        "Codex专家代码负责人",
        "manifest/archive 指纹一致",
        expected_manifest_sha=expected_manifest_sha,
        actual_manifest_sha=actual_manifest_sha,
        expected_archive_sha=expected_archive_sha,
        actual_archive_sha=actual_archive_sha,
    )


def classify_bridge_processes(rows: list[dict[str, Any]], active_path: Path) -> dict[str, Any]:
    customer_rows = []
    for row in rows:
        name = str(row.get("Name", row.get("name", "")))
        command = str(row.get("CommandLine", row.get("command_line", "")))
        if name.lower() not in {"node.exe", "node", "python.exe", "python"}:
            continue
        if "--local-upload-only" in command.lower() or "lampstage-drama" in command.lower():
            continue
        if any(token.lower() in command.lower() for token in ("lampstage-customer-stdio", "lampstage_customer_mcp", "vrd-customer")):
            customer_rows.append({"pid": row.get("ProcessId", row.get("pid")), "name": name, "command_line": command})

    if not customer_rows:
        return result(
            "UNKNOWN",
            "WorkBuddy专家宿主",
            "未观察到 customer bridge。宿主按需启动，磁盘基线不能替代真实握手。",
            process_count=0,
            processes=[],
        )

    active_text = str(active_path).lower().replace("/", "\\")
    wrong = [row for row in customer_rows if active_text not in row["command_line"].lower().replace("/", "\\")]
    if wrong:
        return result(
            "FAIL",
            "WorkBuddy专家宿主",
            "customer bridge 存在，但命令行未指向 current.current.package.active_path",
            process_count=len(customer_rows),
            processes=customer_rows,
            wrong_path_processes=wrong,
        )
    return result(
        "PASS",
        "WorkBuddy专家宿主",
        "customer bridge 单组且命令行指向 active_path",
        process_count=len(customer_rows),
        processes=customer_rows,
    )


def validate_host_evidence(
    evidence: dict[str, Any], *, now: datetime | None = None, max_age_hours: float = 24.0
) -> dict[str, Any]:
    connection = evidence.get("connection")
    budget = evidence.get("budget")
    call = evidence.get("call_record")
    if not isinstance(connection, dict) or not isinstance(budget, dict) or not isinstance(call, dict):
        return result("UNKNOWN", "WorkBuddy专家宿主", "缺少 authenticated/readiness/budget/call_record 脱敏投影")

    problems: list[str] = []
    checked_at = evidence.get("checked_at")
    checked_at_dt: datetime | None = None
    if not isinstance(checked_at, str):
        problems.append("checked_at 缺失")
    else:
        try:
            checked_at_dt = datetime.fromisoformat(checked_at.replace("Z", "+00:00"))
            if checked_at_dt.tzinfo is None:
                problems.append("checked_at 必须包含时区")
            else:
                checked_at_dt = checked_at_dt.astimezone(timezone.utc)
        except ValueError:
            problems.append("checked_at 不是有效 ISO-8601 时间")
    reference_now = (now or datetime.now(timezone.utc)).astimezone(timezone.utc)
    if checked_at_dt is not None:
        age = reference_now - checked_at_dt
        if age < timedelta(0):
            problems.append("checked_at 位于未来")
        elif age > timedelta(hours=max_age_hours):
            problems.append(f"checked_at 超过 {max_age_hours:g} 小时新鲜度窗口")
    if connection.get("authenticated") is not True:
        problems.append("authenticated != true")
    if connection.get("private_library") != "available":
        problems.append("private_library != available")
    if connection.get("reference_video") is not True or connection.get("original_images") is not True:
        problems.append("video readiness 不完整")
    for key in ("max_credits", "committed_credits", "remaining_credits"):
        if type(budget.get(key)) is not int or budget[key] < 0:
            problems.append(f"budget.{key} 缺失或非法")
    for key in ("video_attempts_used", "video_attempts_remaining"):
        if type(budget.get(key)) is not int or budget[key] < 0:
            problems.append(f"budget.{key} 缺失或非法")
    if not isinstance(call.get("request_id"), str) or call.get("remote_status") not in {"completed", "failed", "cancelled", "unknown", "running", "processing"}:
        problems.append("call_record 身份或状态缺失")
    if not isinstance(call.get("execution_next_action"), str):
        problems.append("call_record.execution_next_action 缺失")

    if problems:
        return result("FAIL", "WorkBuddy专家宿主", "宿主脱敏只读证据不满足基线", problems=problems)
    return result(
        "PASS",
        "WorkBuddy专家宿主",
        "authenticated/readiness/budget/call_record 脱敏只读证据通过",
        request_id=call["request_id"],
        remote_status=call["remote_status"],
        checked_at=checked_at_dt.isoformat().replace("+00:00", "Z"),
        max_age_hours=max_age_hours,
    )


def shortest_workbuddy_instruction(project: str | None = None, budget_root: str | None = None) -> str:
    project_text = project or "<当前项目绝对路径>"
    budget_text = budget_root or "<当前项目 budget_root 绝对路径>"
    return (
        "在 WorkBuddy 的 lampstage-customer-video 连接中，仅依次执行："
        "vrd_check_connection {}；"
        f"vrd_budget_status {{budget_root: {budget_text}}}；"
        f"vrd_call_record {{project: {project_text}, budget_root: {budget_text}, request_id: <当前原 request_id>}}。"
        "不要 prepare、submit、上传、下载、生成、重试或创建新连接。"
    )


def run_connection_budget(mode: str = "acceptance") -> dict[str, Any]:
    command = [sys.executable, str(Path(__file__).with_name("check_connection_budget.py")), "--mode", mode]
    try:
        completed = subprocess.run(
            command,
            cwd=ROOT,
            capture_output=True,
            timeout=90,
        )
    except (OSError, subprocess.SubprocessError) as exc:
        return result("UNKNOWN", "Codex统筹", f"连接预算脚本无法执行: {exc}", command=command)
    output = decode_output(completed.stdout or b"")[-12000:]
    status = "PASS" if completed.returncode == 0 else "FAIL" if completed.returncode == 1 else "UNKNOWN"
    if mode == "development" and "C3 WARNING" in output and status == "PASS":
        status = "WARNING"
    return result(status, "Codex统筹", "复用 scripts/check_connection_budget.py", command=command, exit_code=completed.returncode, output=output)


def read_process_rows() -> tuple[list[dict[str, Any]], dict[str, Any] | None]:
    command = (
        "Get-CimInstance Win32_Process | "
        "Where-Object { $_.Name -match '^(node|python)(\\.exe)?$' -and "
        "$_.CommandLine -match '(?i)lampstage-customer-stdio|lampstage_customer_mcp|vrd-customer|lampstage-http\\.mjs' } | "
        "Select-Object ProcessId,Name,CommandLine | ConvertTo-Json -Compress"
    )
    try:
        completed = subprocess.run(
            ["powershell", "-NoProfile", "-NonInteractive", "-Command", command],
            capture_output=True,
            timeout=60,
        )
    except (OSError, subprocess.SubprocessError) as exc:
        return [], {"status": "UNKNOWN", "detail": f"进程查询失败: {exc}", "command": command}
    if completed.returncode != 0:
        return [], {"status": "UNKNOWN", "detail": "进程查询退出非零", "command": command, "exit_code": completed.returncode}
    raw = decode_output(completed.stdout or b"").strip()
    if not raw:
        return [], None
    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError:
        return [], {"status": "UNKNOWN", "detail": "进程查询输出无法解析", "command": command}
    return (parsed if isinstance(parsed, list) else [parsed]), None


def find_evidence(root: Path, requested: str | None) -> Path | None:
    if requested:
        path = Path(requested)
        return path if path.is_file() else None
    candidates = sorted(root.glob(EVIDENCE_GLOB), key=lambda path: path.stat().st_mtime, reverse=True)
    return candidates[0] if candidates else None


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="只读核对 WorkBuddy/Lampstage F3 基线")
    parser.add_argument("--current", type=Path, default=CURRENT_PATH)
    parser.add_argument("--evidence", type=Path, default=None)
    parser.add_argument("--project", default=None)
    parser.add_argument("--budget-root", default=None)
    parser.add_argument("--max-evidence-age-hours", type=float, default=24.0)
    parser.add_argument("--mode", choices=("acceptance", "development"), default="acceptance")
    args = parser.parse_args(argv)

    checks: dict[str, dict[str, Any]] = {}
    search: dict[str, Any] = {"commands": [], "searched": []}
    try:
        current_doc = load_json(args.current)
    except FileNotFoundError:
        output = {"status": "FILE_MISSING", "checks": {}, "missing": [str(args.current)], "owner": "Codex统筹"}
        print(json.dumps(output, ensure_ascii=False, indent=2))
        return 2
    except (OSError, ValueError) as exc:
        output = {"status": "UNKNOWN", "checks": {}, "detail": f"current.json 无法读取: {exc}", "owner": "Codex统筹"}
        print(json.dumps(output, ensure_ascii=False, indent=2))
        return 2

    current = current_doc.get("current") if isinstance(current_doc.get("current"), dict) else {}
    package = current.get("package") if isinstance(current.get("package"), dict) else {}
    active_path = Path(str(package.get("active_path", "")))
    expected_manifest_sha = package.get("manifest_sha256")
    expected_archive_sha = package.get("archive_sha256")
    release_root = ROOT / "workbuddy-expert" / "releases"
    search["searched"].append(str(release_root))

    checks["connection_budget"] = run_connection_budget(args.mode)
    rows, process_error = read_process_rows()
    if process_error:
        checks["customer_bridge"] = result(process_error["status"], "WorkBuddy专家宿主", process_error["detail"], command=process_error.get("command"), exit_code=process_error.get("exit_code"))
    else:
        checks["customer_bridge"] = classify_bridge_processes(rows, active_path)
    checks["customer_bridge"]["excluded_projects"] = ["lampstage-drama", "短剧独立项目"]

    manifest_path = None
    archive_path = None
    if release_root.is_dir():
        for candidate in sorted(release_root.glob("*.manifest.json")):
            try:
                if sha256_file(candidate) == expected_manifest_sha:
                    manifest_path = candidate
                    break
            except OSError:
                continue
        for candidate in sorted(release_root.glob("*.zip")):
            try:
                if sha256_file(candidate) == expected_archive_sha:
                    archive_path = candidate
                    break
            except OSError:
                continue
    if manifest_path is None:
        checks["active_package"] = result("FILE_MISSING", "Codex专家代码负责人", "找不到与 current.current.package.manifest_sha256 匹配的 manifest", expected_manifest_sha=expected_manifest_sha)
    else:
        try:
            manifest = load_json(manifest_path)
            checks["active_package"] = compare_manifest(active_path, manifest)
            checks["active_package"]["manifest_path"] = str(manifest_path)
            checks["active_package"]["manifest_sha256"] = sha256_file(manifest_path)
            checks["active_package"]["archive_path"] = str(archive_path) if archive_path else None
            checks["active_package"]["archive_sha256"] = sha256_file(archive_path) if archive_path else None
            if archive_path is None:
                checks["active_package"]["status"] = "FILE_MISSING"
                checks["active_package"]["detail"] = "manifest 已找到，但找不到与 current.current.package.archive_sha256 匹配的 archive"
            else:
                fingerprint_check = validate_package_fingerprints(
                    manifest_path,
                    archive_path,
                    str(expected_manifest_sha),
                    str(expected_archive_sha),
                )
                if fingerprint_check["status"] != "PASS":
                    checks["active_package"] = fingerprint_check
                    checks["active_package"]["manifest_path"] = str(manifest_path)
                    checks["active_package"]["archive_path"] = str(archive_path)
        except (OSError, ValueError) as exc:
            checks["active_package"] = result("UNKNOWN", "Codex专家代码负责人", f"manifest 读取失败: {exc}")

    if args.mode == "development":
        checks["host_readonly_evidence"] = result("WARNING", "WorkBuddy专家宿主", "development 模式跳过宿主回执24小时有效性")
    else:
        evidence_path = find_evidence(ROOT, str(args.evidence) if args.evidence else None)
        if evidence_path is None:
            checks["host_readonly_evidence"] = result("UNKNOWN", "WorkBuddy专家宿主", "没有找到 authenticated/readiness/budget/call_record 脱敏只读回执", evidence_path=None)
        else:
            try:
                evidence = load_json(evidence_path)
                checks["host_readonly_evidence"] = validate_host_evidence(
                    evidence, max_age_hours=args.max_evidence_age_hours
                )
                checks["host_readonly_evidence"]["evidence_path"] = str(evidence_path)
            except (OSError, ValueError) as exc:
                checks["host_readonly_evidence"] = result("UNKNOWN", "WorkBuddy专家宿主", f"脱敏只读回执无法读取: {exc}", evidence_path=str(evidence_path))

    search["commands"].append(f"python scripts/check_connection_budget.py --mode {args.mode}")
    workbuddy_instruction = None
    if checks["customer_bridge"]["status"] in {"UNKNOWN", "FILE_MISSING"} or checks["host_readonly_evidence"]["status"] in {"UNKNOWN", "FILE_MISSING"}:
        workbuddy_instruction = shortest_workbuddy_instruction(args.project, args.budget_root)

    statuses = [check.get("status") for check in checks.values()]
    if "FAIL" in statuses:
        overall = "FAIL"
        exit_code = 1
    elif any(status in {"UNKNOWN", "FILE_MISSING"} for status in statuses):
        overall = "UNKNOWN"
        exit_code = 2
    else:
        overall = "PASS"
        exit_code = 0

    output = {
        "schema": "lampstage-baseline-check@1",
        "status": overall,
        "exit_code": exit_code,
        "workspace": str(ROOT),
        "mode": args.mode,
        "branch_expected": current.get("branch"),
        "checks": checks,
        "search": search,
        "workbuddy_instruction": workbuddy_instruction,
        "forbidden_actions_performed": [],
        "owners": {key: value.get("owner") for key, value in checks.items()},
    }
    print(json.dumps(output, ensure_ascii=False, indent=2))
    return exit_code


if __name__ == "__main__":
    raise SystemExit(main())
