#!/usr/bin/env python3
"""Technical QA + review evidence for a generated segment or assembled candidate (local only).

  python qa_media.py --project P --video final/candidate_v1.mp4 [--every 4] [--reference inputs/reference.mp4]

Produces in evidence/qa_<parentdir>_<name>/ (refuses to overwrite without --overwrite-evidence):
  report.json              ffprobe summary, full-decode result, frame count, PTS regularity,
                           near-duplicate frame runs, audio packet hash vs reference (if given)
  grid_every<N>.jpg        labelled frame grid (every N frames) for action review
  join_<k>.jpg             +/-5 frames around each join (read from <video>.manifest.json if present)
  head_tail.jpg            first and last 12 frames (prefix/suffix leakage check)
Appends one technical QA event to records/qa.jsonl. Visual/action/playback verdicts are NOT made
here: they stay 'unverified' until a reviewer fills edit/action-matrix.json.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import review_contract
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import vrd_records as rec  # noqa: E402

def _label() -> str:
    font = ""
    if sys.platform == "win32":
        for cand in (r"C:\Windows\Fonts\arial.ttf", r"C:\Windows\Fonts\msyh.ttc", r"C:\Windows\Fonts\segoeui.ttf"):
            if Path(cand).is_file():
                font = "fontfile='" + cand.replace("\\", "/").replace(":", "\\:") + "':"
                break
    return f"drawtext={font}text='f%{{n}}':x=4:y=4:fontsize=16:fontcolor=yellow:box=1:boxcolor=black@0.6"


def _passthrough() -> list[str]:
    out = subprocess.run(["ffmpeg", "-hide_banner", "-h", "full"], capture_output=True, text=True,
                         encoding="utf-8", errors="replace").stdout
    return ["-fps_mode", "passthrough"] if "-fps_mode" in out else ["-vsync", "0"]


LABEL = _label()
PASSTHROUGH = _passthrough()


# ffmpeg >= 8 refuses to open the mjpeg encoder on limited-range (color_range=tv) frames:
# "Non full-range YUV is non-standard". Most camera/model output is tagged tv, so force a
# full-range pixel format for the JPEG evidence instead of relying on the source tagging.
JPEG_FORMAT = ",format=yuvj420p"


def grid(video: Path, out: Path, select: str, cols: int, count: int, width: int = 160) -> None:
    """Tile `count` selected frames (labelled with their source frame number) into one image."""
    rows = max(1, -(-count // cols))
    cmd = ["ffmpeg", "-v", "error", "-y", "-i", str(video), "-vf",
           f"{LABEL},select='{select}',scale={width}:-1,tile={cols}x{rows}:padding=2{JPEG_FORMAT}",
           "-frames:v", "1", *PASSTHROUGH, str(out)]
    proc = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")
    if proc.returncode != 0:   # e.g. no font available: fall back to unlabelled grid
        cmd[cmd.index("-vf") + 1] = f"select='{select}',scale={width}:-1,tile={cols}x{rows}:padding=2{JPEG_FORMAT}"
        subprocess.run(cmd, check=True, capture_output=True)


def frame_times(video: Path) -> list[float]:
    out = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
                          "frame=best_effort_timestamp_time", "-of", "json", str(video)],
                         capture_output=True, text=True, check=True, encoding="utf-8", errors="replace").stdout
    frames = json.loads(out).get("frames", [])
    return [float(f["best_effort_timestamp_time"]) for f in frames if f.get("best_effort_timestamp_time") not in (None, "N/A")]


def duplicate_runs(video: Path) -> list[list[int]]:
    """Runs of >=3 consecutive near-identical frames (mpdecimate)."""
    out = subprocess.run(["ffmpeg", "-v", "debug", "-i", str(video), "-vf", "mpdecimate=hi=64*4:lo=64*2:frac=0.5",
                          "-an", "-f", "null", "-"], capture_output=True, text=True, encoding="utf-8",
                         errors="replace").stderr
    drops, n = [], 0
    for line in out.splitlines():
        if "mpdecimate" in line and (" keep " in line or " drop " in line):
            if " drop " in line:
                drops.append(n)
            n += 1
    runs, cur = [], []
    for d in drops:
        if cur and d == cur[-1] + 1:
            cur.append(d)
        else:
            if len(cur) >= 2:
                runs.append([cur[0] - 1, cur[-1]])
            cur = [d]
    if len(cur) >= 2:
        runs.append([cur[0] - 1, cur[-1]])
    return runs


def audio_packets(video: Path) -> list[str]:
    """Per-packet payload SHA-256 of the first audio stream (empty if none)."""
    proc = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "a:0", "-show_entries", "packet=data_hash",
                           "-show_data_hash", "sha256", "-of", "csv=p=0", str(video)], capture_output=True, text=True,
                          encoding="utf-8", errors="replace")
    return [line.strip().rstrip(",") for line in proc.stdout.splitlines() if line.strip()]


def audio_packet_hash(video: Path) -> str | None:
    packets = audio_packets(video)
    return hashlib.sha256("\n".join(packets).encode()).hexdigest() if packets else None


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--project", required=True)
    ap.add_argument("--video", required=True)
    ap.add_argument("--every", type=int, default=4)
    ap.add_argument("--reference", help="reference video for audio packet comparison")
    ap.add_argument("--overwrite-evidence", action="store_true")
    args = ap.parse_args()

    project = Path(args.project)
    video = project / args.video
    rel_parent = video.parent.relative_to(project).as_posix().replace("/", "_") if video.is_relative_to(project) else "ext"
    out_dir = project / "evidence" / f"qa_{rel_parent}_{video.stem}"
    if out_dir.exists() and any(out_dir.iterdir()) and not args.overwrite_evidence:
        raise SystemExit(f"{out_dir} already has evidence; pass --overwrite-evidence to replace it")
    out_dir.mkdir(parents=True, exist_ok=True)

    input_sha = rec.sha256_file(video)
    media = rec.probe(video)
    decode = subprocess.run(["ffmpeg", "-v", "error", "-i", str(video), "-f", "null", "-"], capture_output=True, text=True,
                            encoding="utf-8", errors="replace")
    times = frame_times(video)
    deltas = [b - a for a, b in zip(times, times[1:])]
    median = sorted(deltas)[len(deltas) // 2] if deltas else 0
    irregular = [{"after_frame": i, "delta_s": round(d, 6)} for i, d in enumerate(deltas)
                 if median and abs(d - median) > 0.25 * median][:20]
    report = {
        "video": rec.relpath(project, video), "sha256": input_sha, "media": media,
        "full_decode": "pass" if decode.returncode == 0 and not decode.stderr.strip() else "fail",
        "decode_errors": decode.stderr.strip()[:500] or None,
        "frames_decoded": len(times), "pts_irregular_deltas": irregular,
        "near_duplicate_runs": duplicate_runs(video),
        "has_audio": rec.has_audio(media), "audio_packet_sha256": audio_packet_hash(video),
    }
    if args.reference:
        cand, ref = audio_packets(video), audio_packets(project / args.reference)
        same_prefix = 0
        for a, b in zip(cand, ref):
            if a != b:
                break
            same_prefix += 1
        report["audio_packets"] = {"candidate": len(cand), "reference": len(ref), "identical_leading": same_prefix}
        if cand and same_prefix == len(cand) == len(ref):
            report["audio_verdict"] = "packet_copy_full"
        elif cand and same_prefix == len(cand):
            report["audio_verdict"] = "packet_copy_trimmed (candidate is a leading subset of the original)"
        elif cand and same_prefix == len(ref):
            report["audio_verdict"] = "packet_copy_full_plus_extra"
        else:
            report["audio_verdict"] = "not_packet_copy (re-encoded, retimed, or different source)"

    n = len(times)
    grid(video, out_dir / f"grid_every{args.every}.jpg", f"not(mod(n\\,{args.every}))", 8, -(-n // args.every))
    grid(video, out_dir / "head_tail.jpg", f"lt(n\\,12)+gte(n\\,{max(n - 12, 0)})", 12, min(24, n), 120)
    joins = []
    manifest = Path(str(video) + ".manifest.json")
    if manifest.is_file():
        mapping = json.loads(manifest.read_text(encoding="utf-8")).get("mapping", [])
        for k, m in enumerate(mapping[1:], 1):
            j = m["output_frames"][0]
            path = out_dir / f"join_{k}_{mapping[k-1]['segment']}-{m['segment']}_f{j}.jpg"
            grid(video, path, f"between(n\\,{max(j - 5, 0)}\\,{j + 4})", 10, 10, 140)
            joins.append({"join": k, "output_frame": j, "sheet": rec.relpath(project, path)})
    report["joins"] = joins
    report["evidence"] = sorted(rec.relpath(project, p) for p in out_dir.glob("*.jpg"))
    if rec.sha256_file(video) != input_sha:
        report['full_decode'] = 'fail'
        report['decode_errors'] = 'input_changed_during_qa'
    (out_dir / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")

    technical = "pass" if report["full_decode"] == "pass" and not irregular and len(times) > 0 else "fail"
    rec.append(project, "qa", {"event_id": f"qa-tech-{video.stem}", "asset_sha256": report["sha256"],
                               "scope": "technical", "method": "qa_media.py: ffprobe + full decode + PTS + mpdecimate",
                               "schema": review_contract.CONTRACT, "file": rec.relpath(project, video),
                               "result": technical, "evidence": [review_contract.evidence_item(
                                   project, rec.relpath(project, out_dir / "report.json"), "technical_report")],
                               "limitations": "technical only; visual/action/playback need a reviewer",
                               "reviewer": {"id": "qa_media.py", "kind": "tool",
                                            "method": "ffprobe + full decode + PTS + mpdecimate"}})
    print(json.dumps({k: report[k] for k in ("video", "full_decode", "frames_decoded", "near_duplicate_runs",
                                             "has_audio", "joins", "evidence")}, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
