#!/usr/bin/env python3
"""Crop a square image to 9:16 and check an explicit subject safety box."""
from __future__ import annotations

import argparse
import json
import subprocess
from pathlib import Path


def center_crop(width: int, height: int, target_width: int = 9, target_height: int = 16):
    if min(width, height, target_width, target_height) <= 0:
        raise ValueError("invalid_dimensions")
    crop_width = min(width, int(height * target_width / target_height))
    crop_height = min(height, int(width * target_height / target_width))
    left = (width - crop_width) // 2
    top = (height - crop_height) // 2
    return left, top, crop_width, crop_height


def subject_in_safe_band(subject_box, crop, safe_width_ratio: float = 0.92) -> bool:
    """Verify `subject_box` fits inside the centered safe band of `crop`.

    Default `0.92` applies to the already-cropped 9:16 width (~56.25% of a 1:1
    source image), yielding ~51.75% of original square width with ~4% edge margin.
    """
    if not 0 < safe_width_ratio <= 1:
        raise ValueError("invalid_safe_width_ratio")
    x0, y0, x1, y1 = subject_box
    left, top, width, height = crop
    safe_width = width * safe_width_ratio
    safe_left = left + (width - safe_width) / 2
    safe_right = safe_left + safe_width
    return (left <= x0 <= x1 <= left + width
            and top <= y0 <= y1 <= top + height
            and x0 >= safe_left and x1 <= safe_right)


def _probe_dimensions(path: Path) -> tuple[int, int]:
    result = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "v:0",
         "-show_entries", "stream=width,height", "-of", "csv=p=0", str(path)],
        check=True, capture_output=True, text=True,
    )
    width, height = (int(item) for item in result.stdout.strip().split(",", 1))
    return width, height


def crop_image(source: Path, destination: Path, subject_box=None, safe_width_ratio: float = 0.92):
    if not source.is_file() or destination.exists():
        raise ValueError("invalid_input_or_existing_output")
    width, height = _probe_dimensions(source)
    crop = center_crop(width, height)
    if subject_box is None:
        safety = "subject_bounds_unverified"
    elif not subject_in_safe_band(subject_box, crop, safe_width_ratio):
        raise ValueError("subject_outside_safe_band")
    else:
        safety = "subject_safe_band_verified"
    left, top, crop_width, crop_height = crop
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-i", str(source),
         "-vf", f"crop={crop_width}:{crop_height}:{left}:{top}",
         "-frames:v", "1", str(destination)],
        check=True, capture_output=True,
    )
    return {
        "ok": True,
        "input": str(source),
        "output": str(destination),
        "crop": {"left": left, "top": top, "width": crop_width, "height": crop_height},
        "safety": safety,
    }


def _box(value: str):
    try:
        result = tuple(int(item) for item in value.split(","))
    except ValueError as exc:
        raise argparse.ArgumentTypeError("subject box must be x0,y0,x1,y1") from exc
    if len(result) != 4:
        raise argparse.ArgumentTypeError("subject box must be x0,y0,x1,y1")
    return result


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--subject-box", type=_box)
    parser.add_argument("--safe-width-ratio", type=float, default=0.92)
    args = parser.parse_args()
    try:
        result = crop_image(Path(args.input), Path(args.output), args.subject_box, args.safe_width_ratio)
    except (OSError, ValueError, subprocess.SubprocessError) as exc:
        print(json.dumps({"ok": False, "error": str(exc) or "crop_failed"}, ensure_ascii=False))
        return 2
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
