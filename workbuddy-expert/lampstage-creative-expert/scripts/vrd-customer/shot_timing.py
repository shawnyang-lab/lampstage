"""镜头时长推荐与导引校验共用的纯函数；不读取文件或触发生成。"""
from __future__ import annotations

import math

MAX_SHORT_SHOT_RETIME = 2.5
SHORT_SHOT_MODES = frozenset({"slow_motion", "tail_hold", "native_1x"})


def _number(value):
    return type(value) in (int, float) and math.isfinite(value)


def valid_motion_counts(spec, duration):
    """短镜按源帧分配导引帧数。只允许重复，不允许删帧、插值或超出局部慢放上限。"""
    if 'motion_frame_counts' not in spec:
        return True
    counts, fps = spec['motion_frame_counts'], spec.get('fps')
    window = spec.get('source_window_s')
    if (not isinstance(counts, list) or not counts or type(fps) is not int or not 1 <= fps <= 120
            or not isinstance(window, list) or len(window) != 2 or not all(map(_number, window))
            or spec.get('short_shot_mode') != 'slow_motion' or duration != 3
            or len(counts) > fps * duration or not all(type(c) is int and c > 0 for c in counts)):
        return False
    seconds = window[1] - window[0]
    return (1.2 <= seconds < 3 and sum(counts) == duration * fps and max(counts) > 1
            and max(counts) * len(counts) <= MAX_SHORT_SHOT_RETIME * seconds * fps + 0.0002)


def motion_frame_filter(counts, fps):
    """附一帧哨兵，保证末帧也准确占用指定数量的时间格。"""
    offsets = ''.join(f'+{n-1}*gte(N,{i+1})' for i, n in enumerate(counts) if n > 1)
    return (f"tpad=stop_mode=clone:stop=1,settb=1/{fps},setpts='N{offsets}',fps={fps},"
            f"trim=end_frame={sum(counts)},setpts=PTS-STARTPTS,format=yuv420p")


def valid_guide_retime(source_len, output, rate=None, *, mode=None):
    if not _number(source_len) or not _number(output) or source_len <= 0 or output <= 0:
        return False
    if mode is not None and mode not in SHORT_SHOT_MODES:
        return False
    if rate is not None and (not _number(rate) or rate <= 0):
        return False
    if mode == "tail_hold":
        return (output == 3 and 0.5 - 1e-9 <= source_len < 3
                and (rate is None or (1 - 1e-9 <= rate <= MAX_SHORT_SHOT_RETIME + 1e-9
                                     and source_len * rate <= output + 1e-6)))
    ratio = output / source_len if rate is None else rate
    if rate is not None and abs(source_len * rate - output) > 1e-6:
        return False
    if output == 3 and 1.2 - 1e-9 <= source_len < 3:
        return 1 - 1e-9 <= ratio <= MAX_SHORT_SHOT_RETIME + 1e-9
    return source_len >= 3 and 0.85 - 1e-9 <= ratio <= 1.15 + 1e-9


def recommend_timing(source_len, *, is_flash=False):
    if not _number(source_len) or source_len <= 0:
        raise ValueError("invalid_shot_duration")
    if is_flash or source_len < 0.5 - 1e-9:
        mode, rate, output = "skip_flash", None, None
    elif source_len < 1.2 - 1e-9:
        mode, rate, output = "tail_hold", 1.0, 3
    elif source_len < 3:
        mode, rate, output = "slow_motion", 3.0 / source_len, 3
    else:
        output = max(3, int(math.floor(source_len + 0.5)))
        rate = output / source_len
        mode = "native_1x"
    active = source_len * rate if rate is not None else None
    return {
        "recommended_short_shot_mode": mode,
        "recommended_guide_retime": rate,
        "recommended_request_duration_s": output,
        "recommended_active_duration_s": active,
        "recommended_pad_hold_s": max(0.0, output - active) if output is not None else None,
    }


def exposure_schedule(source: int, target: int, avoid: tuple[int, int] | None = None,
             recover: tuple[int, int] | None = None) -> list[int]:
    """Return display counts. Both intervals are inclusive source-frame indices."""
    if type(source) is not int or type(target) is not int or not 1 <= source <= target <= 100_000:
        raise ValueError("Expected 1 <= source <= target <= 100000")
    # Map boundaries rather than individual frames. Ties round up.
    edges = [(2 * i * target + source) // (2 * source) for i in range(source + 1)]
    counts = [b - a for a, b in zip(edges, edges[1:])]
    if avoid is None and recover is None:
        return counts
    if avoid is None or recover is None:
        raise ValueError("Supply both --avoid and --recover")
    if any(not isinstance(span, (list, tuple)) or len(span) != 2
           or any(type(i) is not int for i in span) for span in (avoid, recover)):
        raise ValueError("Expected integer frame pairs")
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
