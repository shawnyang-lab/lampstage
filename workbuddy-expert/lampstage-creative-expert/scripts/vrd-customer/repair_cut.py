"""对齐局部修片与母片。只替换相同帧率、尺寸和帧数的画面，保留母片原声。"""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import tempfile
import subprocess

from finish_clip import inspect, audio_hash, local_file, require, digest


def _verify_clock(path, frames, rate):
    data=subprocess.check_output(['ffprobe','-v','error','-protocol_whitelist','file','-f','mov',
        '-select_streams','v:0','-show_entries','frame=best_effort_timestamp_time','-of','json',
        str(path)], timeout=120)
    rows=json.loads(data)['frames']
    require(len(rows)==frames and all(abs(float(row['best_effort_timestamp_time'])*float(rate)-k)<.02
            for k,row in enumerate(rows)), 'irregular_frame_times')


def _decode(path):
    return ['-protocol_whitelist','file','-f','mov','-i',str(path)]


def motion_review(path):
    """以低分辨率差异辅助定位冻结和突变。局部手指及织物仍须逐帧看。"""
    import numpy as np
    raw=subprocess.check_output(['ffmpeg','-v','error','-nostdin','-xerror',*_decode(path),
        '-map','0:v:0','-an','-vf','scale=54:96:flags=area,format=gray','-fps_mode','passthrough',
        '-f','rawvideo','pipe:1'],timeout=180)
    v=np.frombuffer(raw,np.uint8).reshape(-1,96,54)
    diff=np.abs(np.diff(v.astype(np.int16),axis=0)).mean(axis=(1,2))
    cuts=[]; still=[]; first=0
    for j,d in enumerate(diff,1):
        if d>=22:
            cuts.append(j)
        if d>=.45:
            if j-first>=5:
                still.append([first,j])
            first=j
    if len(v)-first>=5:
        still.append([first,len(v)])
    return dict(frames=len(v),inspect_changes=cuts,inspect_holds=still)


def replace_shots(base, edits, out):
    """区间左闭右开。禁止覆盖、隐式拉伸、重叠或从修补片带入新音轨。"""
    base=local_file(base,('.mp4','.mov'))
    out=Path(out).absolute()
    require(out.parent.is_dir() and out.suffix.lower()=='.mp4' and not os.path.lexists(out),
            'fresh_local_output_required')
    total,fps,size,audio=inspect(base)
    _verify_clock(base,total,fps)
    require(len(audio)<=1 and (not audio or audio[0]['codec_name']=='aac'), 'aac_or_silent_required')
    require(1<=len(edits)<=32,'patch_count')
    inputs=_decode(base)
    cursor=0; filters=[]; parts=[]; changed=[]; sources={base:digest(base)}
    def window(index,start,end):
        tag='v'+str(len(parts))
        filters.append(f'[{index}:v:0]trim=start_frame={start}:end_frame={end},'
                       f'settb=AVTB,setpts=N/(({fps})*TB),setsar=1,format=yuv420p[{tag}]')
        parts.append(f'[{tag}]')
    for k,(start,end,file) in enumerate(edits,1):
        require(type(start) is int and type(end) is int and cursor<=start<end<=total,'edit_window')
        patch=local_file(file,('.mp4','.mov'))
        require(patch!=base,'base_as_patch')
        require(inspect(patch)[:3]==(end-start,fps,size),'patch_time_or_size')
        _verify_clock(patch,end-start,fps)
        sources[patch]=digest(patch)
        inputs.extend(_decode(patch))
        if start>cursor:
            window(0,cursor,start)
        window(k,0,end-start)
        cursor=end
        changed.append([start,end])
    if cursor<total:
        window(0,cursor,total)
    filters.append(''.join(parts)+f'concat=n={len(parts)}:v=1:a=0,settb=AVTB,setpts=N/(({fps})*TB)[out]')
    with tempfile.TemporaryDirectory(dir=out.parent) as d:
        result=Path(d)/'review.mp4'
        subprocess.run(['ffmpeg','-v','error','-xerror','-nostdin','-n',*inputs,
            '-filter_complex',';'.join(filters),'-map','[out]','-map','0:a:0?','-c:a','copy',
            '-r',str(fps),'-fps_mode','cfr','-c:v','libx264','-preset','medium','-crf','14',
            '-threads','5','-movflags','+faststart',str(result)],check=True,timeout=600)
        length,rate,canvas,sound=inspect(result)
        require((length,rate,canvas)==(total,fps,size),'output_time_or_size')
        _verify_clock(result,length,rate)
        require(len(sound)==len(audio) and (not sound or audio_hash(result)==audio_hash(base)),
                'sound_changed')
        review=motion_review(result)
        require(review['frames']==length,'missing_decoded_frames')
        require(all(digest(p)==h for p,h in sources.items()),'input_changed')
        os.link(result,out)
    return dict(**review,changed=changed,original_audio=bool(audio),sha256=digest(out),visual_review_required=True)


if __name__=='__main__':
    p=argparse.ArgumentParser(description='将等长修片回剪到母片，输出待审副本。')
    p.add_argument('--base',required=True)
    p.add_argument('--patch',nargs=3,action='append',required=True,metavar=('START','END','VIDEO'))
    p.add_argument('--out',required=True)
    args=p.parse_args()
    print(json.dumps(replace_shots(args.base,[(int(x),int(y),z) for x,y,z in args.patch],args.out)))
