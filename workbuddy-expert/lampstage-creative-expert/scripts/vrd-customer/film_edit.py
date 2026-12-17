"""多镜预剪。只处理本地已有素材，输出待审视频与可继续编辑的镜头记录。"""
from __future__ import annotations

import argparse
from fractions import Fraction
import json
from math import ceil
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import wave

import vrd_records as rec


def require(ok, message):
    if not ok:
        raise ValueError(message)


def file_at(root, name, suffix):
    require(isinstance(name, str) and name.endswith(suffix) and ':' not in name and
            not Path(name).is_absolute() and '..' not in Path(name).parts, 'invalid_media_path')
    path = (root / name).resolve(strict=True)
    require(path.is_relative_to(root) and path.is_file(), 'media_outside_project')
    return path


def load(path):
    body = rec.strict_json_loads(path.read_text(encoding='utf-8-sig'))
    require(isinstance(body, dict), 'invalid_document')
    return body


def probe(path):
    data = subprocess.check_output(['ffprobe', '-v', 'error', '-protocol_whitelist', 'file,pipe',
        '-show_entries', 'stream=codec_type,width,height,avg_frame_rate,r_frame_rate,nb_frames,start_time,duration:stream_side_data=rotation',
        '-of', 'json', str(path)])
    streams = json.loads(data)['streams']
    videos = [s for s in streams if s['codec_type']=='video']
    audios = [s for s in streams if s['codec_type']=='audio']
    require(len(videos)==1 and len(audios)<=1, 'ambiguous_tracks')
    v = videos[0]
    rate = Fraction(v['avg_frame_rate'])
    count = int(v['nb_frames'])
    require(rate==Fraction(v['r_frame_rate']) and 1<=rate<=120 and count>0 and
            abs(float(v['duration'])-count/float(rate))<0.001 and
            all(abs(float(t.get('start_time',0)))<0.001 for t in videos+audios) and
            not any(s.get('rotation') for s in v.get('side_data_list',[])), 'prepare_cfr_zero_origin_first')
    require(all(0<v[k]<=4096 and v[k]%2==0 for k in ('width','height')), 'invalid_geometry')
    times = subprocess.check_output(['ffprobe','-v','error','-protocol_whitelist','file,pipe','-select_streams','v:0',
        '-show_entries','frame=best_effort_timestamp_time','-of','json',str(path)])
    pts = json.loads(times)['frames']
    require(len(pts)==count and all(abs(float(t['best_effort_timestamp_time'])-i/float(rate))<0.0005
            for i,t in enumerate(pts)), 'irregular_timestamps')
    return (v['width'],v['height'],str(rate)), count, float(audios[0]['duration']) if audios else None


def command(args):
    subprocess.run(['ffmpeg','-nostdin','-v','error','-xerror','-n',*map(str,args)],check=True)


def speech_window(root, row, rate, offset):
    """按整句录音的实际样本数编排。源镜头只允许缩短到仍看得到证明动作的位置。"""
    line = row['speech']
    require(isinstance(line, dict) and set(line)=={'file','sha256','text','lead_frames','tail_frames'}
            and isinstance(line['text'], str) and line['text'].strip()
            and line['text'].isprintable() and '-->' not in line['text']
            and all(type(line[k]) is int and line[k]>=0 for k in ('lead_frames','tail_frames')),
            'invalid_speech')
    path = file_at(root, line['file'], '.wav')
    require(rec.sha256_file(path)==line['sha256'], 'speech_mismatch')
    try:
        with wave.open(str(path), 'rb') as stream:
            count, hz = stream.getnframes(), stream.getframerate()
            require(stream.getsampwidth()==2 and stream.getnchannels() in (1,2)
                    and count>0 and 8000<=hz<=192000, 'expected_pcm16_speech')
            stream.setpos(count-1)
            require(len(stream.readframes(1))==2*stream.getnchannels(), 'truncated_speech')
    except (wave.Error, EOFError) as exc:
        raise ValueError('invalid_speech_audio') from exc
    duration = Fraction(count, hz)
    start, limit = row['frames']
    stop = start + line['lead_frames'] + ceil(duration*rate) + line['tail_frames']
    require(stop<=limit, 'picture_too_short')
    proof = row['proof_frame']
    require(type(proof) is int and start<=proof<stop, 'proof_would_be_cut')
    cue = (offset+line['lead_frames'])/rate
    times = [round(t*1000) for t in (cue, cue+duration)]
    require(times[0]<times[1], 'speech_too_short')
    return {'source_frames':[start,stop], 'proof_output_frame':offset+proof-start,
            'speech_ms':times}


def write_captions(folder, shots):
    def timestamp(ms):
        seconds, millis = divmod(ms, 1000)
        minutes, seconds = divmod(seconds, 60)
        hours, minutes = divmod(minutes, 60)
        return f'{hours:02}:{minutes:02}:{seconds:02},{millis:03}'
    blocks = []
    for i, shot in enumerate(shots, 1):
        a, b = map(timestamp, shot['speech_ms'])
        blocks.append(f"{i}\n{a} --> {b}\n{shot['direction']['speech']['text']}\n")
    (folder/'speech.srt').write_text('\n'.join(blocks), encoding='utf-8')


def render_cut(source, out, row, rate, audio, *, voice=None):
    start, stop = row['frames']
    vf = f"trim=start_frame={start}:end_frame={stop},setpts=PTS-STARTPTS,setsar=1,format=yuv420p"
    args = ['-protocol_whitelist','file,pipe','-i',source]
    if voice is not None:
        args += ['-protocol_whitelist','file,pipe','-i',voice]
    args += ['-map','0:v:0','-vf',vf,'-c:v','ffv1','-threads','3']
    if voice is not None:
        lead = round(row['speech']['lead_frames']*48000/rate)
        length = round((stop-start)*48000/rate)
        af = (f"aresample=48000,aformat=channel_layouts=stereo,adelay={lead}S:all=1,"
              f"apad=whole_len={length},atrim=end_sample={length},asetpts=PTS-STARTPTS")
        args += ['-map','1:a:0','-af',af,'-c:a','pcm_s16le']
    elif audio:
        length = round((stop-start)*48000/rate)
        first = round(start*48000/rate)
        af = f"aresample=48000,aformat=channel_layouts=stereo,atrim=start_sample={first}:end_sample={first+length},asetpts=PTS-STARTPTS"
        args += ['-map','0:a:0','-af',af,'-c:a','pcm_s16le']
    command([*args,'-map_metadata','-1',out])


def join(files, out, rate, audio, total, shots):
    args, pins = [], []
    for i, path in enumerate(files):
        args.extend(['-protocol_whitelist','file,pipe','-i',path])
        pins.append(f'[{i}:v]')
    graph = ''.join(pins)+f'concat=n={len(files)}:v=1:a=0[vc];[vc]setpts=N/({rate}*TB)[v]'
    # 图像与音频分开拼，避免容器毫秒取整在段尾补静音。仅非连续素材做 4 ms 防爆音淡变。
    if audio:
        samples = round(total*48000/rate)
        def continuous(i):
            a,b = shots[i-1]['direction'],shots[i]['direction']
            return 'speech' not in a and a['sha256']==b['sha256'] and a['frames'][1]==b['frames'][0]
        for i,record in enumerate(shots):
            start,end = record['output_frames']
            span = round((end-start)*48000/rate)
            ramp = min(192,span//3)
            chain = f';[{i}:a]asetpts=N/SR/TB'
            if i and not continuous(i):
                chain += f',afade=t=in:ss=0:ns={ramp}'
            if i+1<len(shots) and not continuous(i+1):
                chain += f',afade=t=out:ss={span-ramp}:ns={ramp}'
            graph += chain+f'[s{i}]'
        graph += ';'+''.join(f'[s{i}]' for i in range(len(files)))
        graph += f'concat=n={len(files)}:v=0:a=1,asetpts=N/SR/TB,apad=whole_len={samples},atrim=end_sample={samples}[ac]'
    args += ['-filter_complex',graph,'-map','[v]','-r',str(rate),'-c:v','libx264','-preset','veryfast',
             '-crf','15','-pix_fmt','yuv420p','-threads','4']
    if audio:
        args += ['-map','[ac]','-c:a','aac','-b:a','192k']
    command([*args,'-metadata','title=Editing preview - pending review','-movflags','+faststart',out])
    shape, actual, sound = probe(out)
    require(actual==total and (sound is not None)==audio and Fraction(shape[2])==rate
            and (not audio or abs(sound-total/float(rate))<0.025), 'output_duration_or_audio_mismatch')


def previous_file(previous, root):
    if previous is None:
        return {}, [], None
    require(previous.is_dir() and previous.resolve().is_relative_to(root), 'parent_outside_project')
    data = load(file_at(previous,'timeline.edit','.edit'))
    require(data.get('format')=='lampstage-cut@1' and data.get('state')=='preview', 'invalid_parent')
    rows = data['shots']
    require(len(rows)==len({s['id'] for s in rows}), 'ambiguous_parent')
    return {s['id']:s for s in rows}, [s['id'] for s in rows], data['intent']


def layout(path, previous=None, *, media_root=None):
    root = Path(media_root).resolve(strict=True) if media_root is not None else path.parent.resolve()
    require(root.is_dir(), 'invalid_media_root')
    data = load(path)
    spoken = data.get('format')=='lampstage-film@2' and data.get('audio')=='speech'
    require(set(data)=={'format','intent','audio','shots'}
            and isinstance(data['shots'],list) and 1<=len(data['shots'])<=60
            and isinstance(data['intent'],str) and data['intent'].strip()
            and (spoken or (data['format']=='lampstage-film@1' and data['audio'] in ('source','silent'))),
            'invalid_brief')
    audio = data['audio']=='source'
    history, old_order, old_intent = previous_file(previous,path.parent.resolve())
    entries, sources, shape, used, cursor = [], {}, None, set(), 0
    changed, check, order = set(), set(), []
    version = subprocess.check_output(['ffmpeg','-version']).splitlines()[0].decode('utf-8',errors='replace')
    fields = {'id','role','file','sha256','frames','before','after','links'}
    if spoken:
        fields.update(('speech','proof_frame'))
    moved = []
    for row in data['shots']:
        require(isinstance(row,dict) and set(row)==fields, 'shot_fields')
        sid = row['id']
        require(isinstance(sid,str) and re.fullmatch('[A-Za-z][A-Za-z0-9_-]{0,47}',sid)
                and sid.lower() not in used, 'bad_shot_id')
        require(all(isinstance(row[k],str) and row[k].strip() for k in ('role','before','after')), 'missing_direction')
        links = row['links']
        require(isinstance(links,list) and all(x in order for x in links)
                and len(links)==len(set(links)), 'invalid_link')
        used.add(sid.lower())
        order.append(sid)
        src = file_at(root,row['file'],'.mp4')
        if src not in sources:
            sources[src] = (rec.sha256_file(src),*probe(src))
        digest, dims, count, duration = sources[src]
        shape = shape or dims
        require(dims==shape and digest==row['sha256'], 'source_mismatch')
        rate = Fraction(shape[2])
        require(isinstance(row['frames'],list) and len(row['frames'])==2 and
                all(type(n) is int for n in row['frames']), 'frame_numbers')
        i,j = row['frames']
        require(0<=i<j<=count, 'outside_source')
        require(not audio or (duration is not None and duration+0.00003>=j/float(rate)), 'source_audio_short')
        timing = {}
        if spoken:
            timing = speech_window(path.parent.resolve(), row, rate, cursor)
            i,j = timing['source_frames']
            line = row['speech']
            key = rec.canonical_hash(['spoken-cut-v1',version,digest,i,j,list(shape),
                                      line['sha256'],line['lead_frames']])
        else:
            key = rec.canonical_hash(['local-cut-v1',version,digest,i,j,list(shape),audio])
        parent = history.get(sid)
        if parent and parent['output_frames'][0]!=cursor:
            moved.append(sid)
        cached = None
        if parent and parent['key']==key:
            cached = file_at(previous,parent['clip'],'.mkv')
            require(rec.sha256_file(cached)==parent['clip_sha256'], 'cache_changed')
            if parent['direction']!=row:
                check.add(sid)
        else:
            changed.add(sid)
        entries.append((row,src,cached,{'id':sid,'key':key,'direction':row, **timing,
            'clip':f'part-{len(order):03d}.mkv','output_frames':[cursor,cursor+j-i],
            'operation':'reuse' if cached else 'prepare'}))
        cursor += j-i
    def neighbors(ids,k):
        if k not in ids:
            return (None,None)
        pos=ids.index(k)
        return (ids[pos-1] if pos else None, ids[pos+1] if pos+1<len(ids) else None)
    for row,_,_,_ in entries:
        k=row['id']
        if neighbors(order,k)!=neighbors(old_order,k) or any(p in changed for p in neighbors(order,k)):
            check.add(k)
        if (set(row['links']) & (changed|check)) or (history and old_intent!=data['intent']):
            check.add(k)
    check -= changed
    result = {'format':'lampstage-cut@1','state':'preview','generation_authorized':False,
        'intent':data['intent'],'audio':data['audio'],'fps':str(rate),'frames':cursor,
        'prepare':[k for k in order if k in changed],'reuse':[k for k in order if k not in changed],
        'review_joins':[k for k in order if k in check],
        'removed':[k for k in old_order if k not in order], 'full_review_required':True,
        'shots':[part for _,_,_,part in entries]}
    if spoken:
        result['moved'] = moved
    return result, entries


def execute(path, output=None, previous=None, *, media_root=None):
    path = Path(path).resolve(strict=True)
    root = Path(media_root).resolve(strict=True) if media_root is not None else path.parent
    if previous:
        previous = Path(previous).resolve(strict=True)
    result, entries = layout(path,previous,media_root=root)
    if output is None:
        return result
    output = Path(output).absolute()
    require(output.parent.resolve()==path.parent and not output.exists(), 'new_sibling_directory_required')
    rate, audio = Fraction(result['fps']), result['audio']!='silent'
    spoken = result['audio']=='speech'
    with tempfile.TemporaryDirectory(dir=path.parent,prefix='.edit-') as tmp:
        stage = Path(tmp)/'draft'
        stage.mkdir()
        parts = []
        for row,src,cached,part in entries:
            dest = stage/part['clip']
            if cached:
                shutil.copyfile(cached,dest)
                require(rec.sha256_file(cached)==rec.sha256_file(dest),'copy_mismatch')
            else:
                if spoken:
                    voice = file_at(path.parent, row['speech']['file'], '.wav')
                    render_cut(src,dest,{**row,'frames':part['source_frames']},rate,audio,voice=voice)
                else:
                    render_cut(src,dest,row,rate,audio)
            part['clip_sha256'] = rec.sha256_file(dest)
            parts.append(dest)
        movie = stage/'preview.mp4'
        join(parts,movie,rate,audio,result['frames'],result['shots'])
        for src,expected in {(src,row['sha256']) for row,src,_,_ in entries}:
            require(rec.sha256_file(src)==expected, 'source_changed_during_edit')
        if spoken:
            for row,_,_,_ in entries:
                voice = row['speech']
                require(rec.sha256_file(file_at(path.parent,voice['file'],'.wav'))==voice['sha256'],
                        'speech_changed_during_edit')
            write_captions(stage, result['shots'])
        result['video_sha256'] = rec.sha256_file(movie)
        (stage/'timeline.edit').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
        require(not output.exists(),'destination_exists')
        stage.rename(output)
    return result


if __name__=='__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('film', type=Path)
    parser.add_argument('--media-root',type=Path,help='只读视频根目录，分句 WAV 仍从工程目录取材')
    parser.add_argument('--reuse',type=Path,help='上一版预剪目录，显式选择后复核素材与中间件')
    parser.add_argument('--out',type=Path,help='工程内的新目录，省略时只列计划')
    args = parser.parse_args()
    try:
        info = execute(args.film,args.out,args.reuse,media_root=args.media_root)
        print(json.dumps({k:v for k,v in info.items() if k!='shots'},ensure_ascii=False))
    except (OSError, ValueError, KeyError, TypeError, ZeroDivisionError, subprocess.SubprocessError) as exc:
        parser.error(str(exc))
