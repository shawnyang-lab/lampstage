#!/usr/bin/env python3
"""Import 后离线核对：lampstage-creative-expert 0.12.2-vrd-dev.1

只读脚本。不联网、不写宿主配置、不读密钥值。
用法（导入完成后在项目根执行）：
    python validation/verify_vrd_host_import.py
退出码 0 = 全部通过；1 = 存在不合规项（明细见输出）。
"""

from __future__ import annotations

import hashlib
import json
import os
import sys
from pathlib import Path

EXPECTED_NAME = "lampstage-creative-expert"
EXPECTED_VERSION = "0.12.2-vrd-dev.1"
EXPECTED_AVATAR = "avatars/lampstage-customer-mark.png"
REQUIRED_REFERENCES = [
    "director-contract.md",
    "director-contract.json",
    "component-records.md",
    "local-edit-plans.md",
    "pilot-preflight.md",
    "workbuddy-readiness.md",
]

PROJECT_ROOT = Path(__file__).resolve().parents[1]
BUILD_DIR = (
    PROJECT_ROOT
    / "integration"
    / "stage-director-0.2.6-20261031"
    / "builds"
    / "lampstage-creative-expert-0.12.2-vrd-dev.1-775212cdfa2a2f8d"
)
FILES_SHA = BUILD_DIR / "FILES.sha256.json"
CACHE_ROOT = Path(
    os.environ.get("USERPROFILE") or os.path.expanduser("~")
) / ".workbuddy" / "plugins" / "cache" / "my-experts" / EXPECTED_NAME / EXPECTED_VERSION

# 可选参数：指定要核对的目录（用于对解压后的候选包做绿灯自检）
if len(sys.argv) > 1:
    CACHE_ROOT = Path(sys.argv[1]).resolve()


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def main() -> int:
    results: list[tuple[str, bool, str]] = []

    def check(label: str, ok: bool, detail: str = "") -> None:
        results.append((label, ok, detail))

    check("安装目录存在", CACHE_ROOT.is_dir(), str(CACHE_ROOT))
    if not CACHE_ROOT.is_dir():
        report(results)
        return 1

    plugin_json = CACHE_ROOT / ".codebuddy-plugin" / "plugin.json"
    check("plugin.json 存在", plugin_json.is_file(), str(plugin_json))
    if plugin_json.is_file():
        meta = json.loads(plugin_json.read_text(encoding="utf-8"))
        check("专家名一致", meta.get("name") == EXPECTED_NAME, str(meta.get("name")))
        check("版本一致", meta.get("version") == EXPECTED_VERSION, str(meta.get("version")))
        check("头像声明一致", meta.get("avatar") == EXPECTED_AVATAR, str(meta.get("avatar")))

    for rel in (EXPECTED_AVATAR, "avatars/lampstage-customer-mark.svg"):
        p = CACHE_ROOT / rel
        check(f"头像文件可读 {rel}", p.is_file() and p.stat().st_size > 0, f"{p.stat().st_size} bytes" if p.is_file() else "missing")

    ref_dir = CACHE_ROOT / "skills" / "video-generation" / "references"
    for name in REQUIRED_REFERENCES:
        p = ref_dir / name
        ok = p.is_file() and p.stat().st_size > 0
        if ok and name.endswith(".json"):
            try:
                json.loads(p.read_text(encoding="utf-8"))
            except json.JSONDecodeError as exc:
                ok = False
                check(f"新增参考可解析 {name}", ok, f"JSON 解析失败: {exc}")
                continue
        check(f"新增参考可加载 {name}", ok, f"{p.stat().st_size} bytes" if p.is_file() else "missing")

    if FILES_SHA.is_file():
        expected = {f["path"]: f["sha256"] for f in json.loads(FILES_SHA.read_text(encoding="utf-8"))["files"]}
        installed_root = CACHE_ROOT
        mismatched: list[str] = []
        missing: list[str] = []
        for rel, want in expected.items():
            local = installed_root / Path(rel).relative_to(EXPECTED_NAME)
            if not local.is_file():
                missing.append(rel)
                continue
            if sha256(local) != want:
                mismatched.append(rel)
        check("安装文件与 FILES.sha256.json 逐项一致", not mismatched and not missing, f"mismatched={mismatched[:5]} missing={missing[:5]}")
    else:
        check("FILES.sha256.json 可用于比对", False, str(FILES_SHA))

    mcp_json = CACHE_ROOT / ".mcp.json"
    if mcp_json.is_file():
        servers = sorted(json.loads(mcp_json.read_text(encoding="utf-8")).get("mcpServers", {}))
        check("连接器声明三项齐备", servers == ["lampstage", "lampstage-customer-video", "lampstage-local-upload"], ",".join(servers))

    return report(results)


def report(results: list[tuple[str, bool, str]]) -> int:
    width = max(len(r[0]) for r in results)
    for label, ok, detail in results:
        print(f"{'PASS' if ok else 'FAIL'}  {label.ljust(width)}  {detail}")
    failed = [r for r in results if not r[1]]
    print(f"\n{len(results) - len(failed)}/{len(results)} 通过")
    if failed:
        print("\n不合规项：")
        for label, _, detail in failed:
            print(f"  - {label}: {detail}")
        return 1
    print("\n离线导入核对通过。注意：这不证明 Provider 在线、凭据已配置或真实视频可生成。")
    return 0


if __name__ == "__main__":
    sys.exit(main())
