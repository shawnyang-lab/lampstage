#!/usr/bin/env python3
"""Build a WorkBuddy Expert archive without dropping hidden connector files.

The WorkBuddy helper currently treats root dotfiles as disposable. This
packager uses an explicit file list, validates the connector before creating
the archive, and keeps a top-level directory matching plugin.json.name.
"""

from __future__ import annotations

import hashlib
import json
import re
import argparse
import subprocess
import unicodedata
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile


HERE = Path(__file__).resolve().parent
SOURCE = HERE / "lampstage-creative-expert"
RELEASES = HERE / "releases"
BASELINE = {"objective": "跨品类电商带货视频复刻", "benchmark": "Hypit"}
CONTRACT = "skills/video-generation/references/director-contract.json"


def research_direction(source: Path, version: str) -> dict | None:
    """从固定位置读取本版试验目标。旧包保持原有校验口径。"""
    if version.startswith(("0.", "1.")) or version in {
            "2.0.0-alpha.1", "2.0.0-alpha.2", "2.0.0-alpha.3"}:
        return None
    data = json.loads((source / CONTRACT).read_text("utf-8"))
    research = data.get("research")
    if (not isinstance(research, dict) or set(research) != {*BASELINE, "stage"}
            or any(research.get(k) != v for k, v in BASELINE.items())):
        raise ValueError("research_baseline_changed")
    stage = research["stage"]
    if (not isinstance(stage, dict) or stage.get("version") != version
            or data.get("expertVersion") != version):
        raise ValueError("research_stage_stale")
    if (set(stage) != {"version", "capability", "gap", "question", "test", "next", "scope", "comparison"}
            or stage["capability"] not in ("analysis", "adaptation", "direction", "generation",
                                          "editing", "evaluation", "reuse")
            or stage["scope"] not in ("method", "case", "transfer_review")
            or stage["comparison"] not in ("not_run", "public_workflow", "matched_outputs")
            or any(not isinstance(stage[k], str) or not stage[k].strip()
                   for k in ("gap", "question", "test", "next"))):
        raise ValueError("research_stage_incomplete")
    for entry in ("agents/lampstage-creative-expert.md", "skills/video-generation/SKILL.md"):
        if "director-contract.json" not in (source / entry).read_text("utf-8"):
            raise ValueError("research_entry_missing")
    return research


def video_frame_count(path: Path) -> int:
    """按解码帧数核实整片覆盖，拒绝拿一张截图或空文件当成片。"""
    result = subprocess.run(
        ["ffprobe", "-v", "error", "-protocol_whitelist", "file,pipe",
         "-select_streams", "v:0", "-count_frames", "-show_entries", "stream=nb_read_frames",
         "-of", "csv=p=0", str(path.resolve(strict=True))],
        capture_output=True, timeout=180)
    count = result.stdout.strip()
    if result.returncode or result.stderr or not count.isdigit() or int(count) < 2:
        raise ValueError("decodable_video_required")
    return int(count)


def transfer_check(cases, comparison_output=None) -> dict:
    """检查可比较的整片证据。品类和盲测归属由试验者声明，不能自动判定达标。"""
    categories, assets, issues = set(), set(), set()
    holdout = False
    for category, group, reference, candidate, review in cases:
        category = unicodedata.normalize("NFKC", category).strip().casefold()
        if not category or group not in ("development", "holdout"):
            raise ValueError("invalid_case_label")
        holdout |= group == "holdout"
        categories.add(category)
        report = json.loads((Path(review) / "director.json").read_text("utf-8"))
        hashes = {"source": sha256_file(Path(reference)), "candidate": sha256_file(Path(candidate))}
        if (report.get("schema") != "lampstage-director-pass@1"
                or report.get("source_hashes") != hashes):
            raise ValueError("review_media_mismatch")
        if hashes["source"] == hashes["candidate"] or assets.intersection(hashes.values()):
            issues.add("reused_footage")
        assets.update(hashes.values())
        rows, times = report.get("shots"), report.get("times")
        if (not isinstance(rows, list) or not rows or not isinstance(times, list) or len(times) < 2
                or not all(type(t) in (int, float) for t in times)
                or not all(a < b for a, b in zip(times, times[1:]))):
            raise ValueError("missing_full_film")
        cursor = 0
        for row in rows:
            end = row.get("end_frame")
            if row.get("start_frame") != cursor or type(end) is not int or end <= cursor:
                raise ValueError("incomplete_timeline")
            note = row.get("observation")
            if (not isinstance(note, dict) or note.get("route") != "keep"
                    or not all(isinstance(note.get(k), str) and note[k].strip() for k in ("intent", "seen"))
                    or not isinstance(note.get("frames"), list) or not note["frames"]
                    or any(type(i) is not int or not cursor <= i < end for i in note["frames"])):
                issues.add("open_shot_reviews")
            cursor = end
        if (cursor != len(times)-1 or video_frame_count(Path(reference)) != cursor
                or video_frame_count(Path(candidate)) != cursor):
            raise ValueError("incomplete_timeline")
    if comparison_output is not None:
        comparison = Path(comparison_output)
        if not assets or not comparison.stat().st_size or sha256_file(comparison) in assets:
            raise ValueError("independent_comparison_output_required")
        video_frame_count(comparison)
    if len(categories) < 2:
        issues.add("need_different_categories")
    if not holdout:
        issues.add("need_unseen_product")
    return {"eligible_for_review": not issues, "issues": sorted(issues),
            "category_count": len(categories), "acceptance": "unverified",
            "benchmark_parity": "unverified"}


def read_manifest(source_root: Path) -> tuple[str, str]:
    manifest_path = source_root / ".codebuddy-plugin" / "plugin.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    name = manifest.get("name")
    version = manifest.get("version")
    if not isinstance(name, str) or not name:
        raise SystemExit("plugin.json.name is required")
    if not isinstance(version, str) or not version:
        raise SystemExit("plugin.json.version is required")
    if source_root.name != name:
        raise SystemExit(f"source directory {source_root.name!r} must match plugin name {name!r}")
    return name, version


def source_files(source_root: Path) -> list[Path]:
    for path in source_root.rglob("*"):
        if ".git" in path.parts:
            continue
        if (path.is_dir() and path.name == "__pycache__") or (
            path.is_file() and path.suffix in (".pyc", ".pyo")
        ):
            raise ValueError("bytecode_cache_in_source")
    files = sorted(
        path
        for path in source_root.rglob("*")
        if path.is_file() and ".git" not in path.parts
    )
    relative = {path.relative_to(source_root).as_posix() for path in files}
    required = {".mcp.json", ".codebuddy-plugin/plugin.json"}
    missing = sorted(required - relative)
    if missing:
        raise SystemExit(f"required package files are missing: {', '.join(missing)}")
    return files


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def build_manifest(name: str, version: str, archive: Path, files: list[Path], source_root: Path) -> dict:
    return {
        "version": version,
        "archive": archive.name,
        "sha256": sha256_file(archive),
        "entry_count": len(files),
        "entries": [
            {
                "path": f"{name}/{path.relative_to(source_root).as_posix()}",
                "bytes": path.stat().st_size,
                "sha256": sha256_file(path),
            }
            for path in files
        ],
    }


def validate_manifest_archive(manifest: dict, archive: Path) -> None:
    actual = sha256_file(archive)
    if manifest.get("archive") != archive.name or manifest.get("sha256") != actual:
        raise ValueError("manifest/archive fingerprint mismatch")
    entries = manifest.get("entries")
    if manifest.get("entry_count") != len(entries) or len({entry.get("path") for entry in entries}) != len(entries):
        raise ValueError("manifest entry count mismatch")


def _check_header_versions(source_root: Path, version: str) -> None:
    """Reject packaging when optional README/director-contract headers carry a stale version."""
    readme = source_root / "README.md"
    if readme.is_file():
        head = readme.read_text(encoding="utf-8").splitlines()[:10]
        for line in head:
            if "版本：" in line:
                match = re.search(r"版本：\s*`?([^`\s·]+)`?", line)
                if match and match.group(1) != version:
                    raise ValueError("readme_version_mismatch")
    contract = source_root / "skills/video-generation/references/director-contract.json"
    if contract.is_file():
        data = json.loads(contract.read_text(encoding="utf-8"))
        expert_version = data.get("expertVersion")
        if expert_version is not None and expert_version != version:
            raise ValueError("contract_version_mismatch")


def build(*, source_root: Path = SOURCE, output_dir: Path = RELEASES,
          version: str | None = None, flat: bool = False, cases=(),
          comparison_output=None) -> tuple[Path, Path, int]:
    source_root = Path(source_root).resolve()
    output_dir = Path(output_dir).resolve()
    name, source_version = read_manifest(source_root)
    version = source_version if version is None else version
    if version != source_version:
        raise ValueError("requested version does not match plugin.json")
    _check_header_versions(source_root, version)
    direction = research_direction(source_root, version)
    if direction:
        stage = direction["stage"]
        if stage["comparison"] == "matched_outputs" and comparison_output is None:
            raise ValueError("independent_comparison_output_required")
        if cases or comparison_output is not None or stage["scope"] == "transfer_review":
            evidence = transfer_check(cases, comparison_output)
            if stage["scope"] == "transfer_review" and not evidence["eligible_for_review"]:
                raise ValueError("insufficient_transfer_evidence: " + ", ".join(evidence["issues"]))
    files = source_files(source_root)
    output_dir.mkdir(parents=True, exist_ok=True)
    suffix = "-flat.zip" if flat else ".zip"
    archive = output_dir / f"{name}-{version}{suffix}"
    if archive.exists():
        raise FileExistsError(archive)
    with ZipFile(archive, "w", compression=ZIP_DEFLATED) as bundle:
        for path in files:
            relative = path.relative_to(source_root).as_posix()
            bundle.write(path, relative if flat else f"{name}/{relative}")

    manifest_path = output_dir / f"{name}-{version}.manifest.json"
    if manifest_path.exists():
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    else:
        manifest = build_manifest(name, version, archive, files, source_root)
    if direction:
        manifest["research"] = direction
    if flat:
        manifest["flat_archive"] = archive.name
        manifest["flat_sha256"] = sha256_file(archive)
    else:
        manifest["archive"] = archive.name
        manifest["sha256"] = sha256_file(archive)
        manifest["entry_count"] = len(files)
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    validate_manifest_archive(manifest, archive if not flat else output_dir / manifest["archive"])
    digest = sha256_file(archive)
    if not flat:
        (output_dir / f"{name}-{version}.sha256").write_text(
            f"{digest.upper()}  {archive.name}\n", encoding="utf-8"
        )
    return archive, manifest_path, len(files)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=SOURCE)
    parser.add_argument("--out-dir", type=Path, default=RELEASES)
    parser.add_argument("--version")
    parser.add_argument("--flat", action="store_true")
    parser.add_argument("--direction", action="store_true", help="只读本版目标、验证方法与下一步")
    parser.add_argument("--comparison-output", type=Path, help="与首组案例同题的独立基准成片，仅本地核对")
    parser.add_argument("--case", action="append", nargs=5, default=[],
                        metavar=("CATEGORY", "GROUP", "REFERENCE", "CANDIDATE", "REVIEW_DIR"),
                        help="整片对照，可重复。GROUP 填 development 或 holdout")
    args = parser.parse_args()
    if args.direction:
        direction = research_direction(args.source, read_manifest(args.source)[1])
        result = transfer_check(args.case, args.comparison_output) if args.case or args.comparison_output else None
        print(json.dumps({"research": direction, "transfer": result}, ensure_ascii=False, indent=2))
        raise SystemExit(1 if result and not result["eligible_for_review"] else 0)
    archive, manifest, count = build(source_root=args.source, output_dir=args.out_dir,
                                     version=args.version, flat=args.flat, cases=args.case,
                                     comparison_output=args.comparison_output)
    digest = sha256_file(archive).upper()
    print(f"created {archive} ({count} files)")
    print(f"sha256 {digest}")
    print(f"manifest {manifest}")
