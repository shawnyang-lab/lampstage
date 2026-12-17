"""按参考镜头对齐候选，保留原声。仅输出独立待审副本，绝不提交或改账。"""
import argparse
import hashlib
import json
import os
from fractions import Fraction
from pathlib import Path
import shutil
import subprocess
import tempfile


def require(ok, code):
    if not ok:
        raise ValueError(code)


def local_file(path, suffixes):
    require(path and not str(path).startswith(("//", "\\\\")) and "://" not in str(path), "local_input_required")
    p = Path(path).resolve(strict=True)
    require(p.suffix.lower() in suffixes and p.is_file() and p.stat().st_size, "invalid_local_file")
    return p


def digest(p):
    h = hashlib.sha256()
    with p.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            h.update(block)
    return h.hexdigest()


def run(cmd):
    return subprocess.check_output(cmd, stdin=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=180)


def inspect(p):
    raw = run(["ffprobe", "-v", "error", "-protocol_whitelist", "file", "-f", "mov",
               "-count_frames", "-show_entries",
               "stream=codec_type,codec_name,width,height,nb_read_frames,avg_frame_rate,r_frame_rate,duration:stream_side_data=rotation",
               "-of", "json", str(p)])
    streams = json.loads(raw)["streams"]
    videos = [s for s in streams if s["codec_type"] == "video"]
    audios = [s for s in streams if s["codec_type"] == "audio"]
    require(len(videos) == 1, "one_video_stream_required")
    v = videos[0]
    require(not any(s.get("rotation", 0) for s in v.get("side_data_list", [])), "normalize_rotation_first")
    count, fps = int(v["nb_read_frames"]), Fraction(v["avg_frame_rate"])
    require(1 <= count <= 3600 and 1 <= fps <= 120 and count / fps <= 60.1, "unsupported_shot_length")
    require(abs(fps - Fraction(v["r_frame_rate"])) < 0.01, "constant_fps_required")
    size = (v["width"], v["height"])
    require(all(0 < value <= 4096 and value % 2 == 0 for value in size), "unsupported_canvas")
    return count, fps, size, audios


def audio_hash(p):
    return run(["ffmpeg", "-nostdin", "-v", "error", "-xerror", "-protocol_whitelist", "file", "-f", "mov",
                "-i", str(p), "-map", "0:a:0", "-c:a", "copy", "-f", "hash", "-hash", "sha256", "-"]).strip()


def availability():
    found = {tool: bool(shutil.which(tool)) for tool in ("ffmpeg", "ffprobe")}
    if found["ffmpeg"]:
        found["libx264"] = b"libx264" in run(["ffmpeg", "-v", "error", "-encoders"])
    try:
        import cv2, numpy
        found["reframe"] = True
    except (ImportError, OSError):
        found["reframe"] = False
    try:
        import cv2, numpy, scipy.ndimage
        found["dual_zip"] = True
    except (ImportError, OSError):
        found["dual_zip"] = False
    return found


def reframe_plan(values, protected, size, count):
    """在单个镜头内平滑推近。画框必须包含指定的可见动作区域。"""
    require(isinstance(values,(tuple,list)) and len(values)==8 and all(type(i) is int for i in values),
            "invalid_reframe")
    start,end,x0,y0,w0,x1,y1,w1 = values
    require(0 <= start < end <= count and end-start >= 2, "invalid_frame_window")
    require(protected and len(protected)==4 and all(type(i) is int for i in protected), "protected_area_required")
    px,py,pw,ph = protected
    W,H = size
    require(px>=0 and py>=0 and pw>=2 and ph>=2, "invalid_protected_area")
    crops = {}
    for k in range(start,end):
        t = (k-start)/(end-start-1)
        t = t*t*(3-2*t)
        x,y,w = (round(a+(b-a)*t) for a,b in ((x0,x1),(y0,y1),(w0,w1)))
        h = round(w*H/W)
        require(0 <= x < x+w <= W and 0 <= y < y+h <= H, "reframe_outside_canvas")
        require(x <= px and y <= py and px+pw <= x+w and py+ph <= y+h, "action_cropped")
        crops[k]=(x,y,w,h)
    return crops


def render_reframe(cand, crops, count, size):
    import cv2 as cv
    import numpy as np
    width,height = size
    stride = width*height*3
    cmd = ["ffmpeg","-nostdin","-v","error","-xerror","-protocol_whitelist","file","-f","mov",
           "-i",str(cand),"-map","0:v:0","-an","-vsync","0","-pix_fmt","bgr24","-f","rawvideo","-"]
    with subprocess.Popen(cmd,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL) as proc:
        try:
            for k in range(count):
                buf = proc.stdout.read(stride)
                require(len(buf)==stride,"reframe_decode_short")
                frame = np.frombuffer(buf,np.uint8).reshape(height,width,3)
                if k in crops:
                    x,y,w,h = crops[k]
                    frame = cv.resize(frame[y:y+h,x:x+w],size,interpolation=cv.INTER_LANCZOS4)
                yield frame
            require(not proc.stdout.read(1) and proc.wait(timeout=60)==0,"reframe_decode_error")
        finally:
            if proc.poll() is None:
                proc.kill()


def process(args, deps):
    ref = local_file(args.reference, (".mp4", ".mov"))
    cand = local_file(args.candidate, (".mp4", ".mov"))
    require(args.out and not args.out.startswith(("//", "\\\\")), "local_output_required")
    out = Path(args.out).absolute()
    require(out.suffix.lower() == ".mp4" and out.parent.is_dir(), "existing_folder_mp4_required")
    require(not os.path.lexists(out), "output_exists")
    count, fps, size, audio = inspect(ref)
    length, _, canvas, _ = inspect(cand)
    require(len(audio) <= 1 and (not audio or audio[0]["codec_name"] == "aac"), "one_aac_or_silent_reference_required")
    if audio:
        require(abs(float(audio[0]["duration"]) - float(count / fps)) < 0.1, "trim_reference_audio_first")
    require(size[0] * canvas[1] == size[1] * canvas[0], "aspect_ratio_mismatch")
    prefix = ["ffmpeg", "-v", "error", "-nostdin", "-n", "-xerror"]
    media = ["-protocol_whitelist", "file", "-f", "mov", "-i"]
    track = None
    crops = None
    if getattr(args, "reframe", None):
        require(not args.track and deps.get("reframe"),"reframe_requires_numpy_opencv")
        require(ref==cand and count==length and canvas==size,"reframe_same_clip_required")
        crops = reframe_plan(args.reframe,args.protect,size,count)
    elif getattr(args,"protect",None):
        raise ValueError("reframe_required")
    if args.track:
        file = local_file(args.track, (".json",))
        require(file.stat().st_size <= 512000, "track_too_large")
        track = json.loads(file.read_text("utf-8-sig"))
        require(isinstance(track, dict) and track.get("schema") == "dual-zip-track@1", "unsupported_track")
        require(track["candidate_sha256"] == digest(cand) and track["reference_sha256"] == digest(ref),
                "track_input_mismatch")
        require(list(canvas) == track["canvas"] and canvas == size and len(track["frames"]) == count,
                "track_geometry_mismatch")
        require(deps["dual_zip"], "missing_numpy_opencv_scipy")
        from dual_zip import render
    if track or crops:
        source = ["-f", "rawvideo", "-pix_fmt", "bgr24", "-s:v", "%dx%d" % canvas, "-r", str(fps), "-i", "pipe:0"]
        vf = "scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p"
    else:
        source = media + [str(cand)]
        # 让首帧与末帧都落在参考的时间轴上，视频不足一帧时补齐尾帧。
        require(length > 1 and count > 1, "motion_required")
        vf = (f"settb=AVTB,setpts=N*{count-1}*{fps.denominator}/({length-1}*{fps.numerator}*TB),"
              f"fps={fps}:round=near,tpad=stop_mode=clone:stop_duration=1,trim=end_frame={count},"
              f"scale={size[0]}:{size[1]}:flags=lanczos:out_color_matrix=bt709,setsar=1,format=yuv420p")
    with tempfile.TemporaryDirectory(dir=out.parent) as td:
        tmp = Path(td) / "render.mp4"
        cmd = prefix + source + media + [str(ref), "-map", "0:v:0", "-map", "1:a:0?", "-c:a", "copy",
              "-filter:v", vf, "-c:v", "libx264", "-crf", "15", "-preset", "medium", "-threads", "5",
              "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-movflags", "+faststart"]
        if track and track.get("title"):
            cmd += ["-metadata", "title=" + str(track["title"])[:120]]
        else:
            cmd += ["-map_metadata", "-1"]
        cmd.append(str(tmp))
        if track or crops:
            frames = render_reframe(cand,crops,count,size) if crops else render(cand,track,length)
            with subprocess.Popen(cmd, stdin=subprocess.PIPE, stderr=subprocess.DEVNULL) as enc:
                try:
                    for frame in frames:
                        enc.stdin.write(frame.tobytes())
                    enc.stdin.close()
                    require(enc.wait(timeout=180) == 0, "encode_failed")
                finally:
                    if enc.poll() is None:
                        enc.kill()
        else:
            run(cmd)
        n, rate, result_size, sound = inspect(tmp)
        require((count, fps, size) == (n, rate, result_size), "frame_check_failed")
        require(len(sound) == len(audio) and (not sound or audio_hash(ref) == audio_hash(tmp)), "audio_check_failed")
        run(["ffmpeg", "-nostdin", "-v", "error", "-xerror", "-i", str(tmp), "-f", "null", "-"])
        checksum = digest(tmp)
        # 只在校验结束后独占创建结果，保留全部旧版本。
        with tmp.open("rb") as src, out.open("xb") as dest:
            shutil.copyfileobj(src, dest)
    return {"mode": "reframe" if crops else "dual_zip" if track else "retime", "frames": n, "fps": str(rate),
            "size": result_size, "audio": "bitstream_equal" if sound else "silent",
            "sha256": checksum, "status": "pending_local_review"}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    for key in ("reference", "candidate", "track", "out"):
        parser.add_argument("--" + key)
    parser.add_argument("--reframe",type=int,nargs=8,metavar=("START","END","X0","Y0","W0","X1","Y1","W1"),
                        help="Reframe just [START,END), input pixels, same file as reference and candidate")
    parser.add_argument("--protect",type=int,nargs=4,metavar=("X","Y","W","H"))
    args = parser.parse_args()
    result = {"network": False, "paid_service": False, "acceptance": "unverified"}
    try:
        deps = availability()
        if args.check:
            result["available"] = deps
        require(all(deps.get(k) for k in ("ffmpeg", "ffprobe", "libx264")), "missing_media_tools")
        if not args.check:
            result.update(process(args, deps))
    except Exception as exc:
        msg = str(exc) if isinstance(exc, ValueError) else ""
        result["error"] = msg if msg.isidentifier() and msg.isascii() and len(msg) < 55 else "invalid_media_or_track"
    print(json.dumps(result, ensure_ascii=True))
    return int("error" in result)


if __name__ == "__main__":
    raise SystemExit(main())
