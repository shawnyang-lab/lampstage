"""跨设备恢复工具：只读取备份，仅向新目录写入，不操作生产或调用供应商。"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import subprocess
import zipfile


def read_json(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def digest(path: Path) -> str:
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def archive_path(backup: Path, relative: str) -> Path:
    # 备份收据由Windows产生，其他系统也按正斜线解析。
    parts = PurePosixPath(relative.replace("\\", "/")).parts
    if not parts or any(part in {"..", "."} or ":" in part for part in parts):
        raise ValueError("Unsafe backup path")
    target = backup.joinpath(*parts).resolve()
    if not target.is_relative_to(backup.resolve()):
        raise ValueError("Backup path escaped its root")
    return target


def records(backup: Path):
    report = read_json(backup / "audit/backup-verification.json")
    if report.get("unresolved_errors", report["errors"]) or report["changes"]:
        raise ValueError("Backup has unresolved errors or source changes")
    rows = report["results"]
    inventory = read_json(backup / "audit/inventory-summary.json")
    if not rows or sum(row["files"] for row in rows) != report["total_files"]:
        raise ValueError("Backup file count is incomplete")
    if any(row["files"] != row["verified_files"] for row in rows):
        raise ValueError("Not every archived file was verified")
    if len({row["archive"] for row in rows}) != len(rows):
        raise ValueError("Duplicate archive receipts")
    if {row["root_id"] for row in rows} != {row["root_id"] for row in inventory["roots"]}:
        raise ValueError("Missing snapshot root")
    accounted = report["total_files"] + len(report["excluded"]) + len(report.get("resolved_non_regular_entries", []))
    if accounted != inventory["total_files"]:
        raise ValueError("Backup inventory coverage does not reconcile")
    return report["results"]


def package_index(backup: Path):
    checksum = backup / "CHECKSUMS.json"
    if not checksum.is_file():
        raise ValueError("Final CHECKSUMS.json is required; package is incomplete")
    rows = read_json(checksum).get("files", [])
    index = {row["path"].replace("\\", "/"): row for row in rows}
    if not rows or len(index) != len(rows):
        raise ValueError("Empty or duplicate package checksum entries")
    required = {"audit/backup-verification.json", "audit/inventory-summary.json",
                "audit/workspace-restore-map.json", "audit/file-inventory.jsonl",
                "audit/reparse-targets.json", "audit/file-reparse-points.json",
                "audit/directory-topology.jsonl", "audit/all-git-workspaces.json"}
    # 先验证控制文件，再依赖其字段推导其余必需文件。
    for relative in required:
        verify_indexed(backup, index, relative)
    for row in records(backup):
        required.update(path.replace("\\", "/") for path in [row["archive"], row["manifest"]])
    for row in read_json(backup / "audit/workspace-restore-map.json"):
        required.update(path.replace("\\", "/") for path in [row["bundle"], row["staged_patch"], row["working_patch"]])
    if not required.issubset(index):
        raise ValueError("Package checksum list omits required recovery files")
    return index


def verify_indexed(backup: Path, index: dict, relative: str):
    row = index.get(relative.replace("\\", "/"))
    if row is None:
        raise ValueError("Required file missing from checksums: " + relative)
    path = archive_path(backup, relative)
    if not path.is_file() or path.stat().st_size != row["bytes"] or digest(path) != row["sha256"]:
        raise ValueError("Package checksum mismatch: " + relative)
    return path


def verify_archive(backup: Path, record: dict) -> Path:
    path = archive_path(backup, record["archive"])
    if digest(path) != record["archive_sha256"]:
        raise ValueError("Archive SHA-256 mismatch: " + path.name)
    return path


def new_destination(value: str, backup: Path) -> Path:
    path = Path(value).resolve()
    if path.is_relative_to(backup.resolve()) or backup.resolve().is_relative_to(path):
        raise ValueError("Restore destination overlaps the original backup")
    if path.exists():
        raise ValueError("Destination already exists; refusing to overwrite")
    path.parent.mkdir(parents=True, exist_ok=True)
    return path


def verify(backup: Path):
    index = package_index(backup)
    rows = records(backup)
    for relative in index:
        verify_indexed(backup, index, relative)
    print(json.dumps({"verified_archives": len(rows), "files": sum(row["files"] for row in rows),
                      "package_checksums_present": True}, ensure_ascii=False))


def snapshot(backup: Path, root_id: int, destination: str):
    package_index(backup)
    selected = [row for row in records(backup) if row["root_id"] == root_id]
    if not selected:
        raise ValueError("Unknown snapshot root")
    target = new_destination(destination, backup)
    paths = [(row, verify_archive(backup, row)) for row in selected]
    target.mkdir()
    restored = 0
    for row, path in paths:
        with zipfile.ZipFile(path) as archive:
            for item in archive.infolist():
                dest = archive_path(target, item.filename)
                if item.is_dir():
                    dest.mkdir(parents=True, exist_ok=True)
                    continue
                if dest.exists():
                    raise ValueError("Duplicate snapshot member; refusing overwrite")
                dest.parent.mkdir(parents=True, exist_ok=True)
                with archive.open(item) as source, dest.open("xb") as output:
                    while data := source.read(1024 * 1024):
                        output.write(data)
                restored += 1
    with (backup / "audit/directory-topology.jsonl").open(encoding="utf-8") as source:
        for line in source:
            row = json.loads(line)
            if row["root_id"] == root_id:
                archive_path(target, row["path"]).mkdir(parents=True, exist_ok=True)
    print(json.dumps({"root_id": root_id, "restored_files": restored,
                      "links_recreated": False, "destination": str(target)}, ensure_ascii=False))


def git(root: Path, *args: str, capture: bool = False):
    env = {**os.environ, "GIT_OPTIONAL_LOCKS": "0"}
    result = subprocess.run(["git", "-c", "core.quotePath=false", "-C", str(root), *args],
                            capture_output=True, env=env, check=False)
    if result.returncode:
        # 原始Git诊断可能含私有路径/内容；仅报告命令和退出码。
        raise RuntimeError(f"git {args[0]} failed with exit {result.returncode}")
    return result.stdout if capture else None


def workspace(backup: Path, index: int, destination: str):
    package = package_index(backup)
    maps = read_json(backup / "audit/workspace-restore-map.json")
    mapping = next(row for row in maps if row["workspace_id"] == index)
    target = new_destination(destination, backup)
    bundle = verify_indexed(backup, package, mapping["bundle"])
    # clone不会继承raw .git的旧worktree指针或旧hooks。
    git(target.parent, "clone", "--no-checkout", str(bundle), str(target))
    git(target, "switch", "--detach", mapping["head"])
    for key, options in [("staged_patch", ["--index"]), ("working_patch", [])]:
        patch = verify_indexed(backup, package, mapping[key])
        if patch.stat().st_size:
            git(target, "apply", "--binary", "--whitespace=nowarn", *options, str(patch))
    selected = [row for row in records(backup) if row["root_id"] == mapping["root_id"]]
    checked = {}
    for relative in mapping["untracked"]:
        member = "/".join(part for part in [mapping["snapshot_prefix"], relative] if part)
        candidate = next((row for row in selected if not row.get("group") or
                          member == row["group"] or member.startswith(row["group"] + "/")), None)
        if candidate is None:
            raise ValueError("Untracked member has no snapshot")
        path = checked.setdefault(candidate["archive"], None)
        if path is None:
            path = verify_archive(backup, candidate)
            checked[candidate["archive"]] = path
        dest = archive_path(target, relative)
        if dest.exists():
            raise ValueError("Untracked restore would overwrite existing file")
        dest.parent.mkdir(parents=True, exist_ok=True)
        with zipfile.ZipFile(path) as archive, archive.open(member) as source, dest.open("xb") as output:
            while data := source.read(1024 * 1024):
                output.write(data)
    status = git(target, "status", "--porcelain=v2", "-z", "--untracked-files=all", capture=True)
    matched = hashlib.sha256(status).hexdigest() == mapping["expected_status_sha256"]
    receipt = {"workspace_id": index, "head": mapping["head"], "status_matches_source": matched,
               "untracked_files_restored": len(mapping["untracked"]), "destination": str(target)}
    print(json.dumps(receipt, ensure_ascii=False))
    if not matched:
        raise ValueError("Restored status differs from the audited source; preserve and inspect")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=["verify", "snapshot", "workspace", "list"])
    parser.add_argument("--backup", required=True)
    parser.add_argument("--destination")
    parser.add_argument("--root-id", type=int)
    parser.add_argument("--workspace-id", type=int)
    args = parser.parse_args()
    backup = Path(args.backup).resolve()
    if args.command == "verify":
        verify(backup)
    elif args.command == "list":
        package_index(backup)
        print(json.dumps(read_json(backup / "audit/workspace-restore-map.json"), ensure_ascii=False, indent=2))
    elif args.command == "snapshot":
        if args.root_id is None or not args.destination:
            parser.error("snapshot needs --root-id and --destination")
        snapshot(backup, args.root_id, args.destination)
    else:
        if args.workspace_id is None or not args.destination:
            parser.error("workspace needs --workspace-id and --destination")
        workspace(backup, args.workspace_id, args.destination)


if __name__ == "__main__":
    main()
