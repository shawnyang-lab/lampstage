#!/usr/bin/env python3
"""Create the allowlisted, reproducible WorkBuddy local video trial release."""

import argparse
import hashlib
import json
import re
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

HERE = Path(__file__).resolve().parent
NAME = "lampstage-local-video-trial"
VERSION = "0.1.7"
SOURCE = HERE / NAME
OUTPUT = HERE.parent / ".codex-tmp" / "workbuddy-local-trial-20261018" / "packages"
FILES = (
    ".codebuddy-plugin/plugin.json", ".mcp.json", "README.md",
    "THIRD_PARTY_NOTICES.md", "首次安装.cmd",
    "agents/lampstage-local-video-trial.md", "avatars/expert.png",
    "skills/local-video-production/SKILL.md",
    "skills/local-video-production/references/records.md",
    "scripts/api-tools.mjs", "scripts/install-trial.mjs",
    "scripts/local-mcp.mjs", "scripts/local-tools.mjs",
    "scripts/trial-runtime.mjs",
)
MAX_FILE = 10 * 1024 * 1024
MAX_TOTAL = 50 * 1024 * 1024
TOKEN_LITERAL = re.compile(
    r"\blmp_live_[A-Za-z0-9_-]{16,}\b|\bsk-[A-Za-z0-9_-]{8,}\b|"
    r"\bBearer[ \t]+(?!\$\{|\$[A-Za-z_]|\[redacted\]|<)[A-Za-z0-9._~+/-]{8,}",
    re.I,
)
ASSIGNED_CREDENTIAL = re.compile(
    r"\b(?:LAMPSTAGE_API_KEY|api[_-]?key|password|secret|token|key)[\"'`]?\s*[:=]\s*['\"`]([^'\"`]{4,})['\"`]",
    re.I,
)


class Rejected(ValueError):
    pass


def require(condition, reason):
    if not condition:
        raise Rejected(reason)


def unique_pairs(pairs):
    result = {}
    for key, value in pairs:
        require(key not in result, "duplicate JSON key")
        result[key] = value
    return result


def json_bytes(data):
    return json.loads(data.decode("utf-8"), object_pairs_hook=unique_pairs)


def check_registration(blobs):
    plugin = json_bytes(blobs[".codebuddy-plugin/plugin.json"])
    mcp = json_bytes(blobs[".mcp.json"])
    require(plugin.get("name") == NAME and plugin.get("version") == VERSION, "plugin identity/version mismatch")
    require(plugin.get("dependencies", {}).get("mcpServers") == "./.mcp.json", "MCP registration mismatch")
    require(plugin.get("avatar") == "avatars/expert.png", "avatar registration mismatch")
    require(plugin.get("agents") == ["./agents/lampstage-local-video-trial.md"], "agent registration mismatch")
    require(plugin.get("skills") == ["./skills/local-video-production"], "skill registration mismatch")
    require(isinstance(mcp, dict) and set(mcp.get("mcpServers", {})) == {"lampstage-trial"}, "MCP server mismatch")
    server = mcp["mcpServers"]["lampstage-trial"]
    require(server.get("type") == "stdio" and server.get("command") == "node", "MCP command mismatch")
    require(server.get("args") == ["./scripts/local-mcp.mjs"], "MCP args must be relative")
    require(server.get("runtime") == {"type": "node", "version": "22"}, "Node 22 runtime mismatch")
    require(server.get("env") == {"LAMPSTAGE_API_BASE_URL": "https://lampstage.com/api/v1",
                                  "LAMPSTAGE_API_KEY": "${LAMPSTAGE_API_KEY}"}, "MCP env must contain only the fixed base URL and key placeholder")
    for path, data in blobs.items():
        if path.endswith((".md", ".json", ".mjs", ".cmd")):
            text = data.decode("utf-8")
            require(not re.search(r"(?:C:[/\\]Users[/\\]|/Users/|/home/|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----)", text, re.I), f"local path or private key in {path}")
            require(not TOKEN_LITERAL.search(text), f"credential literal pattern in {path}")
            if path == ".mcp.json":
                continue  # Its env is checked structurally; tokenSchema.key is a field name.
            for found in ASSIGNED_CREDENTIAL.finditer(text):
                value = found.group(1)
                require(value == "${LAMPSTAGE_API_KEY}" or value.startswith("${") or value in ("[redacted]", "<redacted>"),
                        f"credential assignment literal in {path}")


def source_blobs(source=SOURCE):
    source = Path(source)
    require(source.is_dir() and source.name == NAME and not source.is_symlink(), "invalid source")
    blobs = {}
    for relative in FILES:
        path = source / relative
        require(not any(parent.is_symlink() for parent in (path, *path.parents) if parent != source.parent), f"linked source: {relative}")
        require(path.is_file() and not path.is_symlink(), f"missing or linked source: {relative}")
        require(path.stat().st_size <= MAX_FILE, f"oversize source: {relative}")
        blobs[relative] = path.read_bytes()
    require(sum(map(len, blobs.values())) <= MAX_TOTAL, "source total size exceeded")
    check_registration(blobs)
    return blobs


def build(source=SOURCE, output=OUTPUT):
    blobs = source_blobs(source)
    output = Path(output)
    output.mkdir(parents=True, exist_ok=True)
    stem = f"{NAME}-{VERSION}"
    archive = output / f"{stem}.zip"
    manifest = output / f"{stem}.manifest.json"
    if archive.exists() or manifest.exists():
        raise FileExistsError("trial release already exists; choose a new empty output directory")
    entries = []
    try:
        with ZipFile(archive, "x", compression=ZIP_DEFLATED, compresslevel=9, strict_timestamps=True) as bundle:
            for relative, data in sorted(blobs.items()):
                name = f"{NAME}/{relative}"
                info = ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
                info.create_system = 3
                info.external_attr = 0o100644 << 16
                info.compress_type = ZIP_DEFLATED
                bundle.writestr(info, data, compress_type=ZIP_DEFLATED, compresslevel=9)
                entries.append({"path": name, "bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()})
        spec = {"name": NAME, "version": VERSION, "archive": archive.name,
                "sha256": hashlib.sha256(archive.read_bytes()).hexdigest(),
                "entry_count": len(entries), "entries": entries}
        with manifest.open("x", encoding="utf-8", newline="\n") as stream:
            stream.write(json.dumps(spec, ensure_ascii=False, indent=2) + "\n")
    except Exception:
        if not manifest.exists():
            archive.unlink(missing_ok=True)
        raise
    return archive, manifest


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=SOURCE)
    parser.add_argument("--output", type=Path, default=OUTPUT)
    args = parser.parse_args()
    archive, manifest = build(args.source, args.output)
    print(f"created {archive}")
    print(f"manifest {manifest}")
