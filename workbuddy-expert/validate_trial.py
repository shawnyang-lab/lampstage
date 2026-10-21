#!/usr/bin/env python3
"""Verify a trial archive against its release manifest and exact source bytes."""

import argparse
import hashlib
import json
import stat
import sys
from pathlib import Path, PurePosixPath
from zipfile import ZipFile, BadZipFile

sys.path.insert(0, str(Path(__file__).resolve().parent))
from package_trial import FILES, MAX_FILE, MAX_TOTAL, NAME, SOURCE, VERSION, Rejected, check_registration, require, source_blobs, unique_pairs

MAX_ARCHIVE = 50 * 1024 * 1024


def safe_member(name):
    if not isinstance(name, str) or "\\" in name or ":" in name or any(ord(c) < 32 for c in name):
        return False
    parts = PurePosixPath(name).parts
    return (len(parts) >= 2 and parts[0] == NAME and name == "/".join(parts)
            and all(part not in ("", ".", "..") for part in parts))


def validate(archive, manifest, source=SOURCE):
    archive, manifest = Path(archive), Path(manifest)
    require(archive.is_file() and not archive.is_symlink() and archive.stat().st_size <= MAX_ARCHIVE, "invalid archive")
    require(manifest.is_file() and not manifest.is_symlink() and manifest.stat().st_size <= 1024 * 1024, "invalid manifest")
    try:
        spec = json.loads(manifest.read_text(encoding="utf-8"), object_pairs_hook=unique_pairs)
    except (UnicodeError, json.JSONDecodeError) as error:
        raise Rejected("invalid manifest JSON") from error
    require(isinstance(spec, dict) and spec.get("name") == NAME and spec.get("version") == VERSION, "release identity/version mismatch")
    require(spec.get("archive") == archive.name, "release archive mismatch")
    actual_sha = hashlib.sha256(archive.read_bytes()).hexdigest()
    require(spec.get("sha256") == actual_sha, "archive SHA256 mismatch")
    blobs = source_blobs(source)
    expected_names = {f"{NAME}/{relative}" for relative in FILES}
    entries = spec.get("entries")
    require(isinstance(entries, list) and spec.get("entry_count") == len(FILES) and len(entries) == len(FILES), "entry count mismatch")
    by_name = {}
    for entry in entries:
        require(isinstance(entry, dict) and safe_member(entry.get("path")), "unsafe release entry")
        name = entry["path"]
        require(name not in by_name and name in expected_names, "unexpected or duplicate release entry")
        require(type(entry.get("bytes")) is int and 0 <= entry["bytes"] <= MAX_FILE, "invalid release size")
        require(isinstance(entry.get("sha256"), str) and len(entry["sha256"]) == 64, "invalid release hash")
        by_name[name] = entry
    require(set(by_name) == expected_names, "missing release entry")
    require(sum(entry["bytes"] for entry in entries) <= MAX_TOTAL, "release total size exceeded")
    try:
        with ZipFile(archive) as bundle:
            members = bundle.infolist()
            require(len(members) == len(FILES), "archive member count mismatch")
            seen = set()
            total_size = 0
            for member in members:
                name = member.filename
                require(safe_member(name) and name in expected_names and name not in seen, "unsafe or duplicate archive member")
                require(not member.is_dir() and not member.flag_bits & 1, "directory or encrypted member")
                mode = member.external_attr >> 16
                require(not stat.S_ISLNK(mode) and (not stat.S_IFMT(mode) or stat.S_ISREG(mode)), "non-file archive member")
                require(member.file_size <= MAX_FILE and member.file_size == by_name[name]["bytes"], "archive member size mismatch")
                total_size += member.file_size
                require(total_size <= MAX_TOTAL, "archive total size exceeded")
                require(member.file_size <= max(1, member.compress_size) * 1000, "archive compression ratio exceeded")
                with bundle.open(member) as stream:
                    data = stream.read(MAX_FILE + 1)
                require(len(data) == member.file_size, "archive member truncated")
                require(hashlib.sha256(data).hexdigest() == by_name[name]["sha256"], "entry SHA256 mismatch")
                require(data == blobs[name.removeprefix(f"{NAME}/")], "source bytes mismatch")
                seen.add(name)
            require(seen == expected_names, "archive entries missing")
    except BadZipFile as error:
        raise Rejected("invalid ZIP") from error
    check_registration(blobs)
    return True


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--archive", type=Path, required=True)
    parser.add_argument("--manifest", type=Path, required=True)
    parser.add_argument("--source", type=Path, default=SOURCE)
    args = parser.parse_args()
    try:
        validate(args.archive, args.manifest, args.source)
    except (Rejected, OSError) as error:
        print(f"failed: {error}", file=sys.stderr)
        raise SystemExit(1)
    print("verified: archive, release manifest, and source bytes match")
