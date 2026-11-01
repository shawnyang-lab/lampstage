"""Content hashing and immutable version metadata."""
from __future__ import annotations
from dataclasses import dataclass, asdict
from hashlib import sha256
from pathlib import Path
import json

@dataclass(frozen=True)
class ArtifactVersion:
    artifact_id: str
    version: int
    sha256: str
    source: str
    status: str = "candidate"
    def to_dict(self): return asdict(self)

def sha256_file(path: str | Path) -> str:
    digest = sha256();
    with Path(path).open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""): digest.update(chunk)
    return digest.hexdigest()

def write_version(path: str | Path, artifact_id: str, version: int, source: str, status: str = "candidate") -> ArtifactVersion:
    file = Path(path); record = ArtifactVersion(artifact_id, version, sha256_file(file), source, status)
    file.with_suffix(file.suffix + ".version.json").write_text(json.dumps(record.to_dict(), indent=2, sort_keys=True), encoding="utf-8")
    return record
