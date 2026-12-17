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
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile


HERE = Path(__file__).resolve().parent
SOURCE = HERE / "lampstage-creative-expert"
RELEASES = HERE / "releases"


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
          version: str | None = None, flat: bool = False) -> tuple[Path, Path, int]:
    source_root = Path(source_root).resolve()
    output_dir = Path(output_dir).resolve()
    name, source_version = read_manifest(source_root)
    version = source_version if version is None else version
    if version != source_version:
        raise ValueError("requested version does not match plugin.json")
    _check_header_versions(source_root, version)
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
    args = parser.parse_args()
    archive, manifest, count = build(source_root=args.source, output_dir=args.out_dir,
                                     version=args.version, flat=args.flat)
    digest = sha256_file(archive).upper()
    print(f"created {archive} ({count} files)")
    print(f"sha256 {digest}")
    print(f"manifest {manifest}")
