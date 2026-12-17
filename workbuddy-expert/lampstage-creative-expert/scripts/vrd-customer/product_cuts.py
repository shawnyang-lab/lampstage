"""使用真实目标视频迁移参考片的分镜节奏和裁切。可选同帧调色，不能据此证明商品功能。"""
from __future__ import annotations
import argparse
from fractions import Fraction
import json
import os
from pathlib import Path
import subprocess
import tempfile

import vrd_records as rec


def windows(shots, frames, available):
    """按源时长等比例分配目标素材，区间左闭右开。等比例裁切保留目标片宽高比。"""
    if not shots or frames < 1 or available < 1:
        raise ValueError('empty_media')
    result=[]
    cursor=0
    for start, stop, x, y, w, h in shots:
        if (any(type(i) is not int for i in (start,stop,x,y,w,h)) or start!=cursor
                or not start<stop<=frames or min(x,y)<0 or not 0<w==h<=100
                or x+w>100 or y+h>100):
            raise ValueError('shot_or_crop_invalid')
        lo,hi=round(start*available/frames),round(stop*available/frames)
        if hi<=lo:
            raise ValueError('target_too_short')
        result.append((lo,hi))
        cursor=stop
    if cursor!=frames:
        raise ValueError('incomplete_shot_coverage')
    return result


def _media(path):
    meta=rec.probe(path)
    stream=next(s for s in meta['streams'] if s['codec_type']=='video')
    rate=Fraction(stream['avg_frame_rate'])
    count=int(stream['nb_frames'])
    if not 1<=rate<=120 or count<1 or abs(float(stream['duration'])-count/float(rate))>0.01:
        raise ValueError('constant_frame_rate_required')
    return count,rate,int(stream['width']),int(stream['height'])


def transfer(reference, target, shots, output, *, warm_window=None, keep_audio=False):
    """在本地生成审阅片。使用全新输出文件，保留两份输入和原帧序。"""
    reference,target,output=map(Path,(reference,target,output))
    if output.exists():
        raise FileExistsError(output)
    if (not reference.is_file() or not target.is_file() or reference.samefile(target)
            or output.suffix.lower()!='.mp4'):
        raise ValueError('distinct_media_required')
    frames,rate,_,_=_media(reference)
    available,_,width,height=_media(target)
    timeline=windows(shots,frames,available)
    if width%2 or height%2 or max(width,height)>4096:
        raise ValueError('target_dimensions_invalid')
    if warm_window:
        begin,end=warm_window
        if not (type(begin) is int and type(end) is int and 0<=begin<end<frames):
            raise ValueError('invalid_grade_range')
    filters=[]
    for i,((start,stop,x,y,w,h),(lo,hi)) in enumerate(zip(shots,timeline)):
        length=stop-start
        filters.append(f'[0:v]trim=start_frame={lo}:end_frame={hi},'
            f'crop=iw*{w}/100:ih*{h}/100:iw*{x}/100:ih*{y}/100:exact=1,'
            f'scale={width}:{height}:flags=lanczos,setsar=1,'
            f'settb=AVTB,setpts=N*{length}/({hi-lo}*({rate})*TB),'
            f'tpad=stop_mode=clone:stop_duration=2,fps={rate}:round=near,'
            f'trim=end_frame={length},setpts=N/(({rate})*TB)[s{i}]')
    streams=''.join(f'[s{i}]' for i in range(len(shots)))
    filters.append(f'{streams}concat=n={len(shots)}:v=1:a=0,settb=AVTB,setpts=N/(({rate})*TB)[base]')
    out='base'
    if warm_window:
        # 只对同一帧混合两种色调，保留实拍物体和动作。不能用调色替代真实开关状态。
        ramp=f'clip((N-1-{begin})/{end-begin},0,1)'
        filters.extend(['[base]split=2[day][night]',
            '[day]eq=brightness=0.047:saturation=0.75:gamma=1.09,colorbalance=rm=-0.022:bm=0.035[d]',
            '[night]eq=brightness=-0.032:contrast=1.04:gamma=0.87,colorbalance=rm=0.046:bm=-0.035[n]',
            f"[d][n]blend=all_expr='A+(B-A)*({ramp})':shortest=1[graded]"])
        out='graded'
    output.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(dir=output.parent) as temp:
        staged=Path(temp)/'cut.mp4'
        args=['ffmpeg','-nostdin','-v','error','-xerror','-i',str(target)]
        if keep_audio:
            args+=['-i',str(reference)]
        args+=['-filter_complex',';'.join(filters),'-map',f'[{out}]','-fps_mode','cfr',
               '-r',str(rate),'-c:v','libx264','-preset','fast','-crf','16','-pix_fmt','yuv420p','-threads','4']
        if keep_audio:
            args+=['-map','1:a:0','-c:a','copy']
        else:
            args+=['-an']
        subprocess.run([*args,'-movflags','+faststart',str(staged)],check=True,timeout=600)
        if _media(staged)!=(frames,rate,width,height):
            raise ValueError('output_timebase_mismatch')
        subprocess.run(['ffmpeg','-v','error','-xerror','-nostdin','-i',str(staged),'-f','null','-'],check=True,timeout=600)
        os.link(staged,output)
    return dict(frames=frames,cuts=[shot[0] for shot in shots[1:]],rate=str(rate),
                target_frames=timeline,grade=warm_window,audio='reference' if keep_audio else 'silent',
                action_verified=False,sha256=rec.sha256_file(output))


if __name__=='__main__':
    parser=argparse.ArgumentParser(description='按参考片切点重新剪辑已拍的目标商品视频，只在本地生成待审片。')
    parser.add_argument('--reference',required=True,type=Path)
    parser.add_argument('--target',required=True,type=Path)
    parser.add_argument('--output',required=True,type=Path)
    parser.add_argument('--shot',required=True,action='append',nargs=6,type=int,metavar=('IN','OUT','X','Y','W','H'))
    parser.add_argument('--warm-window',nargs=2,type=int)
    parser.add_argument('--keep-audio',action='store_true')
    args=parser.parse_args()
    print(json.dumps(transfer(args.reference,args.target,args.shot,args.output,
                              warm_window=args.warm_window,keep_audio=args.keep_audio)))
