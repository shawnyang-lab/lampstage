#!/usr/bin/env python3
"""lampstage 连接预算核对（只读）。

对应 docs/opencode/2026-11-05/CONNECTION-BUDGET-POLICY.md 第六节。
不修改任何配置、不读取密钥正文、只输出指纹与判定。

用法：
    python scripts/check_connection_budget.py
退出码：0=PASS  1=FAIL  2=UNKNOWN
"""

from __future__ import annotations

import hashlib
import argparse
import json
import os
import subprocess
import sys
from pathlib import Path

ALLOWLIST = {
    "lampstage",
    "lampstage-local-upload",
    "lampstage-customer-video",
    "lampstage-drama",
}
TEMP_SUFFIX = "-d2test"
CUSTOMER_PROCESS_MARKERS = (
    "lampstage-customer-stdio",
    "lampstage_customer_mcp",
    "vrd-customer",
)
EXCLUDED_PROCESS_MARKERS = ("--local-upload-only", "lampstage-drama")
MCP_CONFIG = Path(
    os.environ.get("LAMPSTAGE_MCP_CONFIG")
    or (Path(os.environ.get("USERPROFILE", "~")).expanduser() / ".workbuddy" / "mcp.json")
)
DOCS = Path(__file__).resolve().parent.parent / "docs" / "opencode"


def fingerprint(secret: str) -> str:
    """稳定但不泄露的短指纹。Bearer 前缀归一，否则同一把 key 会被算成两组。"""
    value = str(secret or "").strip()
    if value.lower().startswith("bearer "):
        value = value[7:].strip()
    if not value:
        return "<none>"
    return hashlib.sha256(value.encode("utf-8")).hexdigest()[:10]


def load_entries():
    if not MCP_CONFIG.exists():
        return None, f"找不到 {MCP_CONFIG}"
    try:
        data = json.loads(MCP_CONFIG.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        return None, f"读取失败: {exc}"
    servers = data.get("mcpServers")
    if not isinstance(servers, dict):
        return None, "mcpServers 结构异常"
    out = []
    for name, cfg in servers.items():
        if not str(name).startswith("lampstage"):
            continue
        env = cfg.get("env") or {}
        key = env.get("LAMPSTAGE_API_KEY") or (cfg.get("headers") or {}).get("Authorization", "")
        endpoint = cfg.get("url") or (cfg.get("args") or [""])[0]
        out.append(
            {
                "name": name,
                "type": cfg.get("type"),
                "disabled": bool(cfg.get("disabled")),
                "key_fp": fingerprint(str(key)),
                "endpoint": str(endpoint),
            }
        )
    return out, None


def live_processes():
    """返回真正 customer bridge 的 node 进程数，不计本地上传和 drama。"""
    cmd = (
        "@(Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | "
        "Where-Object { "
        "($_.CommandLine -match '(?i)lampstage-customer-stdio|lampstage_customer_mcp|vrd-customer') "
        "-and ($_.CommandLine -notmatch '(?i)--local-upload-only|lampstage-drama') "
        "}).Count"
    )
    try:
        res = subprocess.run(
            ["powershell", "-NoProfile", "-NonInteractive", "-Command", cmd],
            capture_output=True,
            timeout=60,
        )
    except (OSError, subprocess.SubprocessError):
        return None
    if res.returncode != 0:
        return None
    # 只回传一个整数，避免命令行里的中文路径造成编码问题
    raw = (res.stdout or b"").decode("utf-8", errors="replace").strip()
    if not raw:
        return None
    try:
        value = int(raw.splitlines()[-1].strip())
    except ValueError:
        return None
    return value if value >= 0 else None


def registered_in_docs(name: str):
    if not DOCS.exists():
        return []
    hits = []
    for md in DOCS.rglob("*.md"):
        try:
            if name in md.read_text(encoding="utf-8", errors="replace"):
                hits.append(str(md.relative_to(DOCS.parent.parent)))
        except OSError:
            continue
    return hits


def is_customer_bridge_command(command: str) -> bool:
    """判断进程命令行是否属于客户 bridge。"""
    value = str(command or "").lower()
    if any(marker in value for marker in EXCLUDED_PROCESS_MARKERS):
        return False
    return any(marker in value for marker in CUSTOMER_PROCESS_MARKERS)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="只读核对 lampstage 连接预算")
    parser.add_argument(
        "--mode",
        choices=("acceptance", "development"),
        default="acceptance",
        help="验收模式保持 C3 硬门禁，开发模式将 C3 超标降为警告",
    )
    args = parser.parse_args(argv)

    entries, err = load_entries()
    if entries is None:
        print(f"C1..C4 UNKNOWN — {err}")
        return 2

    enabled = [e for e in entries if not e["disabled"]]
    temps = [e for e in enabled if e["name"].endswith(TEMP_SUFFIX)]
    permanent = [e for e in enabled if not e["name"].endswith(TEMP_SUFFIX)]
    problems = []
    unknowns = []
    warnings = []

    print("=== 启用中的 lampstage 条目 ===")
    for e in sorted(enabled, key=lambda x: x["name"]):
        tag = "temp" if e["name"].endswith(TEMP_SUFFIX) else "perm"
        print(f"  [{tag}] {e['name']:<38} {e['type']:<16} key={e['key_fp']}  {e['endpoint'][:72]}")
    disabled = [e for e in entries if e["disabled"]]
    for e in sorted(disabled, key=lambda x: x["name"]):
        print(f"  [off ] {e['name']:<38} {e['type']:<16} key={e['key_fp']}")

    # C1 白名单 + 临时槽位
    extra = [e["name"] for e in permanent if e["name"] not in ALLOWLIST]
    if extra:
        problems.append(f"C1 FAIL 白名单外条目: {', '.join(extra)}")
    if len(temps) > 1:
        problems.append(f"C1 FAIL 临时条目超过 1 条: {', '.join(e['name'] for e in temps)}")
    if not extra and len(temps) <= 1:
        print(f"C1 PASS  常驻 {len(permanent)}/4，临时 {len(temps)}/1")

    # C2 (key, endpoint) 去重
    groups = {}
    for e in enabled:
        groups.setdefault((e["key_fp"], e["endpoint"]), []).append(e["name"])
    dupes = {k: v for k, v in groups.items() if len(v) > 1}
    if dupes:
        for (fp, ep), names in dupes.items():
            problems.append(f"C2 FAIL 同 key/端点重复: {', '.join(names)} ({ep[:48]})")
    else:
        print(f"C2 PASS  {len(groups)} 组 (key, endpoint) 无重复")

    # C3 进程数在验收模式是硬门禁，开发模式只记录警告
    live = live_processes()
    stdio_enabled = [e for e in enabled if (e["type"] or "").lower() == "stdio"]
    if live is None:
        unknowns.append("C3 UNKNOWN 读不到进程清单")
    elif live > len(stdio_enabled):
        message = (
            f"C3 {'WARNING' if args.mode == 'development' else 'FAIL'} "
            f"存活进程 {live} > 启用的 stdio 条目 {len(stdio_enabled)}"
            "（可能有包内声明另起的实例）"
        )
        if args.mode == "development":
            warnings.append(message)
        else:
            problems.append(message)
    else:
        print(f"C3 PASS  存活进程 {live} <= 启用的 stdio 条目 {len(stdio_enabled)}")

    # C4 临时条目必须有书面生命周期
    for e in temps:
        hits = registered_in_docs(e["name"])
        if hits:
            print(f"C4 PASS  {e['name']} 已登记于 {hits[0]}")
        else:
            problems.append(f"C4 FAIL 临时条目未登记生命周期: {e['name']}")

    print()
    if problems:
        for p in problems:
            print(p)
    for warning in warnings:
        print(warning)
    for u in unknowns:
        print(u)
    if problems:
        print("RESULT: FAIL")
        return 1
    if unknowns:
        print("RESULT: UNKNOWN")
        return 2
    print("RESULT: PASS")
    return 0


if __name__ == "__main__":
    sys.exit(main())
