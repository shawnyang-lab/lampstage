"""固定机位的穿袖过程参考与复核。第三图是商品穿着细节，不等于模型时间锁。"""
from __future__ import annotations

import subprocess

import vrd_records as rec


def bridge(seg):
    guard=seg.get('wear_guard')
    rule=guard.get('sleeve') if isinstance(guard,dict) else None
    return rule.get('bridge') if isinstance(rule,dict) else None


def review_refs(seg):
    """尾态可仅供本地审阅。远端永远只使用原 references。"""
    refs=seg.get('references')
    guard=seg.get('wear_guard')
    rule=guard.get('sleeve') if isinstance(guard,dict) else None
    if isinstance(rule,dict) and rule.get('take')=='free_end' and isinstance(refs,list):
        return [*refs,seg.get('end_target')]
    return refs


def middle(seg,ref):
    return bridge(seg) is not None and ref.get('role')=='product_detail'


def instruction():
    return ('机位、焦距与画幅固定，全程同一镜头，脸和整条袖身始终同框。'
            '动作从图1开始，连续经过图3的穿着状态，再到图4。'
            '衣边滑过手腕时，白色前臂仍有一段留在外面，掌指已经进入袖管，远端袖口暂时为空')


def plan_error(seg,rule,box,point):
    import review_contract as rc
    if 'bridge' not in rule:
        return None
    mid=rule['bridge']
    refs=review_refs(seg)
    if (not isinstance(mid,dict) or not isinstance(seg.get('part_states',{}),dict) or rule['kind']!='insert' or rule['after'] not in ('tips','out')
            or seg.get('replication_style')!='full_restyle' or not rc.valid_structure_regions(seg.get('structure_regions'))
            or [r.get('role') if isinstance(r,dict) else None for r in refs]!=['start_state','character','product_detail','end_state']
            or any(isinstance(s,dict) and 'opening' in s for s in (seg.get('part_states') or {}).values())):
        return 'bridge_slots_required'
    sha=mid.get('sha256')
    if (not isinstance(sha,str) or not rc.HASH.fullmatch(sha) or refs[2].get('sha256')!=sha
            or any(sha==refs[i].get('sha256') for i in (0,1,3))):
        return 'bridge_image_mismatch'
    if (type(mid.get('source_frame')) is not int or mid['source_frame']<0
            or not isinstance(seg.get('observed_frames'),list) or mid['source_frame'] not in seg['observed_frames']):
        return 'bridge_source_frame_required'
    if (mid.get('stage')!='inside' or mid.get('side')!=rule['side'] or mid.get('forearm_visible') is not True
            or mid.get('cuff_empty') is not True or mid.get('supported') is not True):
        return 'bridge_contact_required'
    stable=mid.get('fixed_box')
    if not rc.valid_structure_regions({'fixed':stable}) or min(stable[2:])<10:
        return 'bridge_fixed_area_required'
    x,y,w,h=stable
    l,t,bw,bh=box
    if x<l+bw and x+w>l and y<t+bh and y+h>t:
        return 'bridge_fixed_area_required'
    # 比较同一条袖子的近端衣边与远端腕口，左右镜像均可。仅用于近水平的固定镜头。
    before,after=(rule['keyframes'][r] for r in ('start_state','end_state'))
    cuff,edge=mid.get('cuff'),mid.get('edge')
    if not point(cuff,box) or not point(edge,box):
        return 'bridge_landmarks_required'
    sign=1 if rule['side']=='right' else -1
    start,stop=before['shoulder'][0],after['shoulder'][0]
    if not stop*sign < edge[0]*sign < start*sign < cuff[0]*sign:
        return 'bridge_span_unverified'
    if any(max(abs(cuff[k]-p['cuff'][k]) for k in (0,1))>8 for p in (before,after)):
        return 'bridge_camera_mismatch'
    return None


def event_error(seg,actions):
    mid=bridge(seg)
    if mid is None:
        return None
    try:
        aid=seg['wear_guard']['sleeve']['action_id']
        action,=[a for a in actions if a['id']==aid]
        start,contact,move,end=action['source_steps']
        f=mid['source_frame']
        if type(f) is int and start<contact<=f<=move<end:
            return None
    except (KeyError,TypeError,ValueError):
        pass
    return 'bridge_source_frame_required'


def reviewed(mid,note):
    return (isinstance(note,dict) and note.get('sha256')==mid['sha256']
            and type(note.get('source_frame')) is int and note['source_frame']==mid['source_frame']
            and all(note.get(k) is True for k in ('forearm_visible','cuff_empty','supported','same_view'))
            and isinstance(note.get('observed'),str) and len(note['observed'].strip())>=6)


def timing_error(spans,step):
    for span in spans:
        if span['frames'][0]<=step<span['frames'][1]:
            if (span['stage']=='inside' and span['visibility']=='visible'
                    and all(span.get(k) is True for k in ('forearm_visible','cuff_empty','supported','same_view'))):
                return None
            break
    return 'bridge_motion_missing'


def samples(path,box,window):
    # 只取固定小区，不用运动手臂作机位判据。以 RGB 均差检查持续的构图突变。
    lo,hi=window
    if not (type(lo) is int and type(hi) is int and 0<=lo<hi<=lo+3600):
        raise ValueError('invalid_wear_window')
    import review_contract as rc
    if not rc.valid_structure_regions({'fixed':box}):
        raise ValueError('bridge_fixed_area_required')
    x,y,w,h=box
    region=f'crop=iw*{w}/100:ih*{h}/100:iw*{x}/100:ih*{y}/100:exact=1'
    vf=f'trim=start_frame={lo}:end_frame={hi},{region},scale=24:24:flags=area,format=rgb24'
    data=subprocess.check_output(['ffmpeg','-nostdin','-v','error','-xerror','-noautorotate','-i',str(path),
                                  '-map','0:v:0','-an','-vf',vf,'-vsync','0','-f','rawvideo','-'],
                                 stderr=subprocess.PIPE,timeout=90)
    n=24*24*3
    if len(data)!=n*(hi-lo):
        raise ValueError('bridge_frame_count')
    return [data[i:i+n] for i in range(0,len(data),n)]


def distance(a,b):
    return sum(abs(x-y) for x,y in zip(a,b))/len(a)


def anchors(project,seg):
    import source_bindings as sb
    mid=bridge(seg)
    evidence=review_refs(seg)
    if not isinstance(mid,dict) or not isinstance(evidence,list) or len(evidence)!=4:
        raise ValueError('bridge_slots_required')
    refs=[evidence[i] for i in (0,2,3)]
    if not all(isinstance(r,dict) for r in refs):
        raise ValueError('bridge_slots_required')
    data=[samples(sb.bound_file(project,r),mid['fixed_box'],[0,1])[0] for r in refs]
    for r in refs:
        sb.bound_file(project,r)
    return data


def spread(images):
    return max(distance(a,b) for i,a in enumerate(images) for b in images[i+1:])


def classify(images,frames,offset):
    drift=spread(images)
    if drift>24:
        raise ValueError('bridge_camera_mismatch')
    limit=max(36,2*drift+12)
    gaps=[]
    steps=[]
    for i,f in enumerate(frames):
        at=offset+i
        if i and distance(frames[i-1],f)>=30:
            steps.append(at)
        if min(distance(r,f) for r in images)>limit:
            if gaps and gaps[-1][1]==at:
                gaps[-1][1]+=1
            else:
                gaps.append([at,at+1])
    gaps=[g for g in gaps if g[1]-g[0]>=3]
    breaks=[g for g in gaps if g[0] in steps and g[1] in steps]
    return dict(anchor_spread=round(drift,2),threshold=round(limit,2),jumps=steps,drift_windows=gaps,
                breaks=breaks,status='camera_break' if breaks else 'review_required' if gaps or steps else 'no_alert')


def audit(project,seg,video,window):
    mid=bridge(seg)
    result=classify(anchors(project,seg),samples(video,mid['fixed_box'],window),window[0])
    return dict(result,fixed_box=mid['fixed_box'],bridge_sha256=rec.canonical_hash(mid))


def verify_camera(project,seg,video,window,entry,note):
    result=audit(project,seg,video,window)
    if result['breaks'] or entry.get('camera')!=result:
        return False
    if result['status']=='review_required':
        review=note.get('camera_review')
        return (isinstance(review,dict) and review.get('continuous') is True
                and review.get('drift_windows')==result['drift_windows'] and review.get('jumps')==result['jumps']
                and isinstance(review.get('observed'),str) and len(review['observed'].strip())>=6)
    return True
