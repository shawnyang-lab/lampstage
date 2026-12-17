"""穿袖近景的手部观察。用可见证据核对二维投影，不从单帧反推关节角度。"""
from __future__ import annotations

VIEWS = {'palm':'掌心朝向镜头','partial_palm':'侧向镜头，露出一部分掌心',
         'back':'手背朝向镜头','side':'手侧朝向镜头'}
SUPPORT = {'wrist':'从腕下轻托','forearm':'从前臂下方轻托','hand':'轻托小手','none':'保持原片的自主动作'}
GRIP = {'relaxed':'手指自然放松','curled':'手指向内轻蜷','open':'手指自然张开'}
TURNS = {'steady':'保持原有朝向','to_palm':'前臂带动小手逐渐转到掌面可见',
         'to_back':'前臂带动小手逐渐转到手背可见'}
DIGITS = ('clear','natural_overlap')
THUMB = ('head','feet','hidden')


def required(seg,rule):
    return rule['kind']=='insert' and seg.get('replication_style')=='full_restyle'


def face(value):
    return 'palm' if value=='partial_palm' else value


def plan_error(seg,rule,box,point):
    if 'hand_pose' not in rule:
        return 'hand_pose_required' if required(seg,rule) else None
    pose = rule['hand_pose']
    if not isinstance(pose,dict) or rule['kind']!='insert':
        return 'hand_pose_required'
    # 原片看不清就回看相邻帧。只比较可见的一面，掌心的可见面积允许变化。
    if pose.get('source_view') not in tuple(VIEWS) or pose.get('source_thumb') not in THUMB:
        return 'hand_source_unclear'
    if pose.get('view') not in tuple(VIEWS) or pose.get('thumb') not in THUMB:
        return 'hand_view_unverified'
    if face(pose['view'])!=face(pose['source_view']):
        return 'hand_view_mismatch'
    if pose['source_thumb']!='hidden' and pose['thumb']!=pose['source_thumb']:
        return 'hand_thumb_mismatch'
    if pose.get('fingers') not in tuple(GRIP) or pose.get('digits') not in DIGITS:
        return 'hand_shape_unverified'
    if pose.get('fold') not in ('draped','visible_seam'):
        return 'hand_fold_unverified'
    if (pose.get('turn') not in tuple(TURNS) or pose['turn']=='to_'+face(pose['view'])):
        return 'hand_turn_unverified'
    elbow,wrist,hand = pose.get('elbow'),pose.get('wrist'),rule['keyframes']['start_state']['hand']
    if not all(point(p,box) for p in (elbow,wrist,hand)):
        return 'hand_landmarks_required'
    # 只拦截两轴同时折返或测点重叠。混合投影交给独立观察，不用百分比估算角度。
    projection = [(w-e)*(h-w) for e,w,h in zip(elbow,wrist,hand)]
    if (pose.get('wrist_continuous') is not True or wrist==hand or wrist==elbow
            or max(projection)<=0 and min(projection)<0):
        return 'hand_wrist_direction'
    support,contact = pose.get('support'),pose.get('contact')
    if support not in tuple(SUPPORT) or (support=='none' and contact is not None):
        return 'hand_support_mismatch'
    if support!='none':
        if not point(contact,box):
            return 'hand_support_mismatch'
        # 掌心上的托点不能同时被说成托腕。仅在两个轴的距离没有歧义时拦截。
        def closer(other,target):
            delta=[abs(c-o)-abs(c-t) for c,o,t in zip(contact,other,target)]
            return max(delta)<=0 and min(delta)<0
        if (support=='wrist' and (closer(hand,wrist) or closer(elbow,wrist))
                or support=='hand' and closer(wrist,hand) or support=='forearm' and closer(hand,wrist)):
            return 'hand_support_mismatch'
    return None


def phrase(pose):
    fold = '肩边布料自然叠合' if pose['fold']=='draped' else '肩边接缝清晰'
    return '，'.join((VIEWS[pose['view']],GRIP[pose['fingers']],SUPPORT[pose['support']],
                     '手腕顺接前臂',TURNS[pose['turn']],fold))


def verified(pose,check):
    note=check.get('hand_review')
    return (isinstance(note,dict) and note.get('wrist_continuous') is True
            and all(note.get(k)==pose[k] for k in ('source_view','view','thumb','support','digits'))
            and isinstance(note.get('observed'),str) and len(note['observed'].strip())>=6)


def motion_error(pose,spans):
    """核对独立观察区间，拒绝缺证据、突然翻面或把衣下的手记作可见。"""
    current=face(pose['view'])
    order=['palm','side','back']
    if pose['turn']=='to_palm':
        order.reverse()
    for i,span in enumerate(spans):
        stage,view=span['stage'],span.get('hand_view')
        if stage in ('inside','tips'):
            if view not in (None,'hidden'):
                return 'hand_hidden_conflict'
            continue
        if span['visibility']=='occluded':
            if view not in (None,'hidden'):
                return 'hand_hidden_conflict'
            continue
        if (view not in tuple(VIEWS) or span.get('wrist_continuous') is not True
                or span.get('digits') not in DIGITS):
            return 'hand_motion_unverified'
        new=face(view)
        if current!=new:
            if i==0 or pose['turn']=='steady' or order.index(new)!=order.index(current)+1:
                return 'hand_turn_mismatch'
            current=new
    if pose['turn']!='steady' and current!=order[-1]:
        return 'hand_turn_unverified'
    return None
