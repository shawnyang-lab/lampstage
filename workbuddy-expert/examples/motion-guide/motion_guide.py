"""Build a silent, frame-indexed motion reference. Requires Python 3.10+."""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory


def schedule(source: int, target: int, avoid: tuple[int, int] | None = None,
             recover: tuple[int, int] | None = None) -> list[int]:
    """Return display counts. Both intervals are inclusive source-frame indices."""
    if not 1 <= source <= target <= 100_000:
        raise ValueError("Expected 1 <= source <= target <= 100000")
    # Map boundaries rather than individual frames. Ties round up.
    edges = [(2 * i * target + source) // (2 * source) for i in range(source + 1)]
    counts = [b - a for a, b in zip(edges, edges[1:])]
    if avoid is None and recover is None:
        return counts
    if avoid is None or recover is None:
        raise ValueError("Supply both --avoid and --recover")
    first, last = avoid
    start, end = recover
    if not 0 <= first <= last < start <= end < source:
        raise ValueError("Expected ordered, disjoint in-bounds windows")
    # Keep every unique frame. Only the repeated exposures may move.
    extra = sum(counts[i] - 1 for i in range(first, last + 1))
    slots = [i for i in range(start, end + 1) if counts[i] == 1]
    if len(slots) < extra:
        raise ValueError(f"Need {extra} single-exposure recovery slots, found {len(slots)}")
    for i in range(first, last + 1):
        counts[i] = 1
    for i in slots[:extra]:
        counts[i] += 1
    return counts


def probe(path: Path) -> tuple[int, int, int]:
    raw = subprocess.check_output([
        "ffprobe", "-v", "error", "-select_streams", "v:0", "-count_frames",
        "-show_entries", "stream=width,height,nb_read_frames", "-of", "json", str(path)
    ])
    streams = json.loads(raw)["streams"]
    if not streams or not streams[0].get("nb_read_frames"):
        raise ValueError("No decodable video")
    return tuple(int(streams[0][k]) for k in ("width", "height", "nb_read_frames"))


def render(src: Path, dst: Path, target: int, fps: int, mask_top: int,
           avoid=None, recover=None) -> list[int]:
    """Decode once after probing, then stream frames with bounded memory."""
    src, dst = src.resolve(), dst.resolve()
    if dst.exists() or dst.suffix.lower() != ".mp4":
        raise ValueError("Use a new .mp4 output path")
    if not 0 <= mask_top < 100 or not 1 <= fps <= 120:
        raise ValueError("Expected mask percentage 0..99 and fps 1..120")
    width, height, frames = probe(src)
    if width % 2 or height % 2:
        raise ValueError("Use even pixel dimensions for 4:2:0 video")
    counts = schedule(frames, target, avoid, recover)
    rows = height * mask_top // 100
    band = bytes([128]) * (rows * width * 3)
    size = width * height * 3
    ff = ["ffmpeg", "-v", "error", "-nostdin", "-xerror"]
    decode = ff + ["-noautorotate", "-i", str(src), "-map", "0:v:0", "-an",
                   "-fps_mode", "passthrough", "-pix_fmt", "rgb24", "-f", "rawvideo", "-"]
    with TemporaryDirectory(dir=dst.parent) as tmp:
        out = Path(tmp) / "guide.mp4"
        encode = ff + ["-f", "rawvideo", "-pixel_format", "rgb24",
                       "-video_size", f"{width}x{height}", "-framerate", str(fps),
                       "-i", "-", "-an", "-c:v", "libx264", "-crf", "16",
                       "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(out)]
        with subprocess.Popen(decode, stdout=subprocess.PIPE) as reader, \
                subprocess.Popen(encode, stdin=subprocess.PIPE) as writer:
            for repeat in counts:
                frame = reader.stdout.read(size)
                if len(frame) != size:
                    raise ValueError("Decoded frame count differs from probe")
                if band:
                    frame = band + frame[len(band):]
                for _ in range(repeat):
                    writer.stdin.write(frame)
            writer.stdin.close()
            if reader.stdout.read(1) or reader.wait() or writer.wait():
                raise ValueError("Video conversion failed")
        if probe(out) != (width, height, target):
            raise ValueError("Output dimensions or frame count changed")
        # Exclusive creation prevents overwriting a file that appeared during encoding.
        with out.open("rb") as data, dst.open("xb") as result:
            while chunk := data.read(1024 * 1024):
                result.write(chunk)
    return counts


def main() -> None:
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--input", type=Path, help="Local, upright video")
    cli.add_argument("--output", type=Path, help="New, silent MP4")
    cli.add_argument("--source", type=int, help="Plan only, without video or FFmpeg")
    cli.add_argument("--frames", type=int, required=True)
    cli.add_argument("--fps", type=int, default=24)
    cli.add_argument("--mask-top", type=int, default=0, help="Percentage painted neutral gray")
    cli.add_argument("--avoid", nargs=2, type=int, metavar=("FIRST", "LAST"))
    cli.add_argument("--recover", nargs=2, type=int, metavar=("FIRST", "LAST"))
    args = cli.parse_args()
    try:
        if args.source is not None:
            if args.input or args.output or args.mask_top or not 1 <= args.fps <= 120:
                cli.error("Plan mode takes frame counts, valid fps and optional windows")
            counts = schedule(args.source, args.frames, args.avoid, args.recover)
        elif args.input and args.output:
            counts = render(args.input, args.output, args.frames, args.fps,
                            args.mask_top, args.avoid, args.recover)
        else:
            cli.error("Supply --source or both --input and --output")
    except (ValueError, OSError, subprocess.CalledProcessError) as error:
        cli.exit(1, f"{error}\n")
    print(f"{len(counts)} source frames -> {sum(counts)} guide frames @ {args.fps} fps")
    if args.avoid:
        start, end = args.avoid
        baseline = schedule(len(counts), args.frames)
        before, after = (sum(x[start:end+1]) for x in (baseline, counts))
        print(f"Occlusion: {before} -> {after} frames ({before/args.fps:.3f} -> {after/args.fps:.3f} s)")
        changes = [f"{i}:{b-a:+d}" for i, (a, b) in enumerate(zip(baseline, counts)) if a != b]
        print("Exposure changes:", " ".join(changes))


if __name__ == "__main__":
    main()
