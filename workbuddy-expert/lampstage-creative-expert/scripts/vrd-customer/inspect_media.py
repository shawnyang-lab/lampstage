#!/usr/bin/env python3
"""Inspect a local short video or still image without changing the source.

Requires ffmpeg and ffprobe on PATH. Pillow is optional for a contact sheet.
All times in the report are actual decoded video presentation timestamps (PTS).
"""

import argparse
import hashlib
import json
import re
import subprocess
import sys
from bisect import bisect_left
from decimal import Decimal, InvalidOperation
from pathlib import Path
import shutil
import tempfile


IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp", ".bmp", ".gif", ".tif", ".tiff", ".avif"}


def positive_decimal(value):
    try:
        number = Decimal(value)
    except InvalidOperation as exc:
        raise argparse.ArgumentTypeError("expected a positive number") from exc
    if not number.is_finite() or number <= 0:
        raise argparse.ArgumentTypeError("expected a positive number")
    return number


def nonnegative_decimal(value):
    try:
        number = Decimal(value)
    except InvalidOperation as exc:
        raise argparse.ArgumentTypeError("expected a nonnegative number") from exc
    if not number.is_finite() or number < 0:
        raise argparse.ArgumentTypeError("expected a nonnegative number")
    return number


def run(args):
    return subprocess.run(args, capture_output=True, text=True, errors="replace", check=False)


def probe(path, frames=False):
    args = ["ffprobe", "-v", "error", "-of", "json"]
    if frames:
        args += ["-select_streams", "v:0", "-show_frames", "-show_entries", "frame=best_effort_timestamp_time"]
    else:
        # Whitelist fields before serialization. ffprobe's Windows JSON may
        # otherwise include a local filename with broken native-codepage escapes.
        args += ["-show_format", "-show_streams", "-show_entries",
                 "stream=codec_type,codec_name,width,height,sample_aspect_ratio,avg_frame_rate,r_frame_rate,duration,sample_rate,channels:format=duration"]
    result = run(args + [str(path)])
    if result.returncode != 0:
        raise InspectionError("ffprobe could not read the media")
    try:
        return json.loads(result.stdout)
    except json.JSONDecodeError as exc:
        raise InspectionError("ffprobe returned invalid data") from exc


class InspectionError(Exception):
    pass


def decimal_or_none(value):
    try:
        number = Decimal(str(value))
        return number if number.is_finite() else None
    except (InvalidOperation, TypeError):
        return None


def seconds(value):
    return format(value, "f") if value is not None else None


def sha256(path):
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def safe_metadata(raw):
    streams = raw.get("streams", [])
    videos = [stream for stream in streams if stream.get("codec_type") == "video"]
    if not videos:
        raise InspectionError("no video or image stream found")
    video = videos[0]
    audio = [stream for stream in streams if stream.get("codec_type") == "audio"]
    duration = decimal_or_none(video.get("duration")) or decimal_or_none(raw.get("format", {}).get("duration"))
    return {
        "video": {
            "codec": video.get("codec_name"),
            "encoded_width": video.get("width"),
            "encoded_height": video.get("height"),
            "sample_aspect_ratio": video.get("sample_aspect_ratio"),
            "average_frame_rate": video.get("avg_frame_rate"),
            "nominal_frame_rate": video.get("r_frame_rate"),
            "duration_seconds": seconds(duration),
        },
        "audio_tracks": [
            {"codec": stream.get("codec_name"), "sample_rate": stream.get("sample_rate"),
             "channels": stream.get("channels"), "duration_seconds": stream.get("duration")}
            for stream in audio
        ],
        "container_duration_seconds": raw.get("format", {}).get("duration"),
    }


def frame_pts(path):
    frames = probe(path, frames=True).get("frames", [])
    times = []
    for frame in frames:
        pts = decimal_or_none(frame.get("best_effort_timestamp_time"))
        if pts is None:
            raise InspectionError("a decoded frame has no presentation timestamp")
        times.append(pts)
    if not times:
        raise InspectionError("no decoded video frames found")
    if times != sorted(times):
        raise InspectionError("decoded frames have nonmonotonic presentation timestamps")
    return times


def select_frames(times, start, end, every, maximum, still):
    if still:
        return [(0, times[0], Decimal(0))]
    stop = end if end is not None else times[-1]
    if stop < start:
        raise InspectionError("end precedes start or the last frame")
    count = int((stop - start) // every) + 1
    if count > maximum:
        raise InspectionError(f"sampling requests {count} time points, exceeding --max-frames {maximum}")
    selected = []
    seen = set()
    for slot in range(count):
        target = start + every * slot
        index = bisect_left(times, target)
        if index < len(times) and (end is None or times[index] <= end) and index not in seen:
            selected.append((index, times[index], target))
            seen.add(index)
    if not selected:
        raise InspectionError("no decoded frames fall in the requested time range")
    return selected


def extract_frame(source, index, destination):
    # Select by decoded frame number; -vsync 0 keeps the original frame without interpolation.
    result = run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-nostdin", "-i", str(source),
                  "-map", "0:v:0", "-vf", f"select=eq(n\\,{index})", "-vsync", "0",
                  "-frames:v", "1", "-y", str(destination)])
    if result.returncode != 0 or not destination.is_file():
        raise InspectionError(f"frame extraction failed at decoded frame {index}")


def extract_frames_batch(source, items, out, batch_size=60):
    """Extract selected decoded frames in batches via a single-pass select filter per batch."""
    ordered = sorted(items, key=lambda item: item[1])
    for offset in range(0, len(ordered), batch_size):
        chunk = ordered[offset:offset + batch_size]
        if len(chunk) == 1:
            number, index = chunk[0]
            extract_frame(source, index, out / f"frame_{number:04d}.png")
            continue
        expr = "+".join(f"eq(n\\,{index})" for _, index in chunk)
        with tempfile.TemporaryDirectory() as tmp_dir:
            tmp_root = Path(tmp_dir)
            pattern = tmp_root / "batch_%04d.png"
            result = run([
                "ffmpeg", "-hide_banner", "-loglevel", "error", "-nostdin", "-i", str(source),
                "-map", "0:v:0", "-vf", f"select='{expr}'", "-vsync", "0",
                "-start_number", "1", "-y", str(pattern),
            ])
            produced = [tmp_root / f"batch_{pos:04d}.png" for pos in range(1, len(chunk) + 1)]
            extra = tmp_root / f"batch_{len(chunk) + 1:04d}.png"
            batch_ok = (
                result.returncode == 0
                and not extra.exists()
                and all(p.is_file() and p.stat().st_size > 0 for p in produced)
            )
            if batch_ok:
                for (number, _), src_png in zip(chunk, produced):
                    shutil.move(str(src_png), str(out / f"frame_{number:04d}.png"))
                continue
        for number, index in chunk:
            extract_frame(source, index, out / f"frame_{number:04d}.png")


def contact_sheet(entries, out):
    try:
        from PIL import Image, ImageDraw
    except ImportError:
        return False
    cell_w, picture_h, label_h, cols = 240, 170, 28, 4
    rows = (len(entries) + cols - 1) // cols
    sheet = Image.new("RGB", (cols * cell_w, rows * (picture_h + label_h)), "white")
    draw = ImageDraw.Draw(sheet)
    for n, entry in enumerate(entries):
        with Image.open(out / entry["file"]) as original:
            picture = original.convert("RGB")
            picture.thumbnail((cell_w, picture_h))
            x = (n % cols) * cell_w + (cell_w - picture.width) // 2
            y = (n // cols) * (picture_h + label_h) + (picture_h - picture.height) // 2
            sheet.paste(picture, (x, y))
        # Label sits in a separate strip, outside the media image pixels.
        draw.text(((n % cols) * cell_w + 5, (n // cols) * (picture_h + label_h) + picture_h + 4),
                  f"F{entry['decoded_frame_index']} PTS {entry['pts_seconds']} s", fill="black")
    sheet.save(out / "contact_sheet.jpg", quality=90)
    return True


def inspect(args, out):
    source = Path(args.input)
    if re.match(r"^[A-Za-z][A-Za-z0-9+.-]*://", args.input):
        raise InspectionError("remote URLs are not accepted")
    if not source.is_file():
        raise InspectionError("input must be an existing local file")
    if args.end is not None and args.end < args.start:
        raise InspectionError("--end must be at or after --start")
    raw = probe(source)
    metadata = safe_metadata(raw)
    report = {"status": "failed", "sha256": sha256(source), "size_bytes": source.stat().st_size,
              "metadata": metadata, "decode_check": "pending", "frames": [],
              "review_status": {"technical": "pending", "visual": "pending", "audio": "pending"}}
    # Decode every video and audio stream from beginning to end, with errors fatal.
    check = run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-xerror", "-nostdin", "-i", str(source),
                 "-map", "0:v", "-map", "0:a?", "-f", "null", "-"])
    if check.returncode != 0:
        report["decode_check"] = "failed: full video/audio decode returned a nonzero exit code"
        report["review_status"]["technical"] = "failed"
        return report
    report["decode_check"] = "passed: full all-video and all-audio stream decode"
    still = source.suffix.lower() in IMAGE_EXTENSIONS
    try:
        times = frame_pts(source)
        if getattr(args, 'frames', None):
            try:
                indices = [int(part) for part in args.frames.split(',')]
            except ValueError as exc:
                raise InspectionError('invalid frame list') from exc
            if (indices != sorted(set(indices)) or indices[0] < 0 or indices[-1] >= len(times)
                    or len(indices) > args.max_frames):
                raise InspectionError('frames must increase within the decoded video and sample limit')
            selected = [(i, times[i], times[i]) for i in indices]
        else:
            selected = select_frames(times, args.start, args.end, args.every, args.max_frames, still)
        report["available_evidence"] = "frames"
        report["playback_verified"] = report["audio_heard"] = False
        extract_frames_batch(
            source,
            [(number, index) for number, (index, _, _) in enumerate(selected, 1)],
            out,
        )
        for number, (index, pts, target) in enumerate(selected, 1):
            filename = f"frame_{number:04d}.png"
            report["frames"].append({"file": filename, "decoded_frame_index": index,
                                     "pts_seconds": seconds(pts), "sample_target_seconds": seconds(target)})
        report["contact_sheet"] = "contact_sheet.jpg" if contact_sheet(report["frames"], out) else None
        report["frame_count_decoded"] = len(times)
        report["status"] = "complete"
        report["review_status"]["technical"] = "passed"
    except InspectionError as exc:
        report["error"] = str(exc)
        report["review_status"]["technical"] = "failed"
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--input", required=True, help="existing local video or image file")
    parser.add_argument("--out", required=True, help="new output directory; existing paths are refused")
    parser.add_argument("--frames", help="comma-separated zero-based source frame numbers")
    parser.add_argument("--every", type=positive_decimal, default=Decimal(1), help="sample interval in seconds (default: 1)")
    parser.add_argument("--start", type=nonnegative_decimal, default=Decimal(0), help="first sample target in seconds (default: 0)")
    parser.add_argument("--end", type=nonnegative_decimal, help="last sample target in seconds (default: last frame PTS)")
    parser.add_argument("--max-frames", type=int, default=120, help="maximum requested sample times (default: 120)")
    args = parser.parse_args()
    if args.max_frames < 1:
        parser.error("--max-frames must be positive")
    out = Path(args.out)
    try:
        out.mkdir(parents=True, exist_ok=False)
    except FileExistsError:
        print(json.dumps({"status": "failed", "error": "output path already exists"}), file=sys.stdout)
        return 2
    except OSError:
        print(json.dumps({"status": "failed", "error": "cannot create output directory"}), file=sys.stdout)
        return 2
    try:
        report = inspect(args, out)
    except (InspectionError, OSError, FileNotFoundError) as exc:
        message = str(exc) if isinstance(exc, InspectionError) else "required tool or media file could not be read"
        report = {"status": "failed", "error": message, "decode_check": "not completed",
                  "review_status": {"technical": "failed", "visual": "pending", "audio": "pending"}}
    (out / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    summary = {"status": report["status"], "report": str(out / "report.json"),
               "technical": report["review_status"]["technical"], "frames": len(report.get("frames", []))}
    if report["status"] != "complete":
        summary["error"] = report.get("error", report.get("decode_check"))
    print(json.dumps(summary, ensure_ascii=False))
    return 0 if report["status"] == "complete" else 1


if __name__ == "__main__":
    sys.exit(main())
