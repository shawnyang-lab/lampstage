"""穿袖和露手的空间与时间约束。审片员提供测点，几何验证不替代图像语义。"""
from __future__ import annotations

import math
import re

import vrd_records as rec
import hand_pose
import sleeve_bridge


def infer(seg, prompt=''):
    action = ' '.join(str(seg.get(k,'')) for k in ('action','source_fact','before_state','after_state'))
    guard = seg.get('wear_guard')
    if isinstance(guard,dict):
        # 仅作外观约束的静止部件不决定本镜动作。
        for key in ('contact_rule','periphery_rule'):
            if isinstance(guard.get(key),str):
                prompt = (prompt or '').replace(guard[key],'')
    text = (action+' '+(prompt or '')).casefold()
    if not re.search(r'袖|\bsleeves?\b|\bcuffs?\b',text):
        return None
    if re.search(r'穿袖|套袖|上套|套到肩|套住手臂|(?:小手|手臂|胳膊|手腕|手指).{0,10}送[向入进]|送[向入进].{0,8}袖|(?:手|臂|胳膊).{0,8}(?:伸入|穿入|套进|伸进|从肩部内侧袖窿进入)|提到肩|袖.{0,12}往肩|沿手臂.{0,6}套|穿进袖|'
                 r'(?:arm|hand).{0,16}(?:into|through) .{0,12}sleeve',text):
        return 'insert'
    if re.search(r'牵出|引出|手掌露出|手掌伸出|露出手掌|袖口.{0,10}(?:退|滑)|指尖.{0,12}露|'
                 r'(?:hand|fingers?).{0,15}(?:emerge|out of|through)|cuff.{0,12}(?:back|reveal)',text):
        return 'reveal'
    return None


def path(seg):
    guard = seg.get('wear_guard')
    return guard.get('sleeve') if isinstance(guard,dict) else None


def instruction(rule):
    side = {'left':'左','right':'右'}[rule['side']]
    end = {'inside':'小手留在袖管内，袖身完整包住手臂',
           'tips':'腕端只露指尖','out':'手掌从腕端露出，袖口停在手腕'}[rule['after']]
    if rule.get('take') in ('compact','free_end'):
        hand=rule['hand_pose']
        view=hand_pose.VIEWS[hand['view']]
        turn=hand_pose.TURNS[hand['turn']]
        fingers=hand_pose.GRIP[hand['fingers']]
        return (f'起初{view}，{fingers}，{turn}。手沿同一条袖管向{side}伸，'
                f'衣边越过手腕时前臂仍露出一段，远端腕口暂空。最后肩缝贴合，{end}')
    if rule['kind']=='insert':
        motion = '弯曲的手臂从肩部内侧袖窿进入，沿同一条袖管伸展，肩缝贴合，唯一的袖口保持在远离肩膀的腕端'
    else:
        motion = '托住同一只小手，袖口沿手腕滑退，指尖和手掌依次露出'
    if 'hand_pose' in rule:
        motion = hand_pose.phrase(rule['hand_pose'])+'，衣袖从肩侧顺着小手滑过手腕和前臂，手臂沿同一条袖管伸展，唯一的袖口在腕端'
    prefix = sleeve_bridge.instruction()+'。' if 'bridge' in rule else ''
    return f'{prefix}画面{side}侧的手臂，{motion}，最后{end}'


def point(p, box):
    if not isinstance(p,list) or len(p)!=2 or not all(type(n) is int for n in p):
        return False
    x,y,w,h = box
    return x <= p[0] <= x+w and y <= p[1] <= y+h


def pose_error(pose, rule, stage, box):
    """只计目标侧。肩部坐标为袖窿，手部坐标为拳心或露出的指尖。"""
    if not isinstance(pose,dict) or pose.get('stage')!=stage:
        return 'sleeve_stage_mismatch'
    if pose.get('side')!=rule['side']:
        return 'sleeve_side_changed'
    if any(type(pose.get(k)) is not int or pose[k]!=1 for k in ('arms','cuffs')):
        return 'sleeve_count_mismatch'
    cuff,hand = pose.get('cuff'),pose.get('hand')
    if not point(cuff,box):
        return 'sleeve_cuff_outside_contact'
    if rule['kind']=='insert':
        shoulder = pose.get('shoulder')
        if not point(shoulder,box) or pose.get('entry')!='armhole':
            return 'sleeve_armhole_required'
        if pose.get('continuous') is not True:
            return 'sleeve_connection_unverified'
        length = math.dist(shoulder,cuff)
        direction = 1 if rule['side']=='right' else -1
        if length < 12 or (cuff[0]-shoulder[0])*direction < -4:
            return 'sleeve_axis_invalid'
    if stage=='inside':
        return None if 'hand' in pose and hand is None else 'sleeve_occlusion_conflict'
    if not point(hand,box):
        return 'sleeve_hand_outside_contact'
    dist = math.dist(hand,cuff)
    if stage=='ready' and (math.dist(hand,shoulder) >= dist or dist < .45*length):
        return 'sleeve_wrong_entry'
    if stage in ('tips','out') and (dist > (17 if stage=='tips' else 32)
            or rule['kind']=='insert' and math.dist(hand,shoulder) <= dist):
        return 'sleeve_exit_mismatch'
    return None


def plan_error(seg, prompt=None):
    import review_contract as rc
    guard = seg.get('wear_guard')
    rule = path(seg)
    detected = infer(seg,prompt)
    if not isinstance(guard,dict) or 'sleeve' not in guard:
        return 'sleeve_path_required' if detected else None
    if not isinstance(rule,dict):
        return 'sleeve_path_required'
    kind = rule.get('kind')
    ids = seg.get('required_action_ids')
    if (kind not in ('insert','reveal') or detected and detected!=kind
            or rule.get('side') not in ('left','right') or not isinstance(ids,list)
            or not isinstance(rule.get('action_id'),str) or ids.count(rule['action_id'])!=1):
        return 'sleeve_action_mismatch'
    if (kind=='insert' and (rule.get('before')!='ready' or rule.get('after') not in ('inside','tips','out'))
            or kind=='reveal' and (rule.get('before') not in ('inside','tips') or rule.get('after')!='out')):
        return 'sleeve_stage_mismatch'
    if ('take' in rule and (rule['take'] not in ('compact','free_end') or 'bridge' not in rule
            or kind!='insert' or seg.get('replication_style')!='full_restyle')):
        return 'sleeve_keyframes_required'
    if (rule.get('take')=='free_end') != ('end_target' in seg):
        return 'sleeve_keyframes_required'
    refs = sleeve_bridge.review_refs(seg)
    poses = rule.get('keyframes')
    if not isinstance(refs,list) or not isinstance(poses,dict):
        return 'sleeve_keyframes_required'
    endpoints = [r for r in refs if isinstance(r,dict) and r.get('role') in ('start_state','end_state')]
    roles = [r['role'] for r in endpoints]
    if (roles not in (['start_state'],['start_state','end_state']) or set(roles)!=poses.keys()
            or kind=='insert' and seg.get('replication_style')=='full_restyle' and len(roles)!=2):
        return 'sleeve_keyframes_required'
    if len(roles)==2 and endpoints[0].get('sha256')==endpoints[1].get('sha256'):
        return 'sleeve_duplicate_keyframe'
    box = guard.get('contact_xywh')
    if not rc.valid_structure_regions({'contact':box}):
        return 'wear_framing_required'
    for ref in endpoints:
        role = ref['role']
        pose = poses[role]
        if (not isinstance(pose,dict) or not rc.HASH.fullmatch(str(ref.get('sha256','')))
                or pose.get('sha256')!=ref['sha256']):
            return 'sleeve_stale_keyframe'
        error = pose_error(pose,rule,rule['before' if role=='start_state' else 'after'],box)
        if error:
            return error
    error = hand_pose.plan_error(seg,rule,box,point) or sleeve_bridge.plan_error(seg,rule,box,point)
    if error:
        return error
    if prompt is not None and instruction(rule) not in prompt:
        return 'sleeve_instruction_required'
    return None


def phases_for(rule):
    stages = (['ready','entering','inside','tips','out'] if rule['kind']=='insert'
              else ['inside','tips','emerging','out'])
    return stages[stages.index(rule['before']):stages.index(rule['after'])+1]


def advice(seg, prompt):
    """缺少路径时也给出下一步，绝不代填审片结论。"""
    rule = path(seg)
    kind = infer(seg,prompt) or (rule.get('kind') if isinstance(rule,dict) else None)
    if kind not in ('insert','reveal'):
        return None
    insert = kind=='insert'
    info = dict(kind=kind, end_required=insert and seg.get('replication_style')=='full_restyle',
                start_options=['ready'] if insert else ['inside','tips'],
                end_options=['inside','tips','out'] if insert else ['out'],
                check='先看袖窿和远端袖口是否分开，再核对下一镜的起态' if insert else '从上镜末态接起，只沿腕部退出',
                hand_pose_required=insert and seg.get('replication_style')=='full_restyle',
                error=plan_error(seg,prompt))
    if info['hand_pose_required']:
        info['hand_check']='先比较原片近邻帧，确认掌面、拇指、肘腕连线和托点。指形存疑先复看。'
    if isinstance(rule,dict) and not plan_error(seg):
        if 'bridge' in rule:
            info['middle'] = dict(slot=3,role='product_detail',source_frame=rule['bridge']['source_frame'],
                                  timing_locked=False,end_locked=rule.get('take')!='free_end',approval_arg='--include-middle',check='部分前臂仍在袖外，手已进袖，腕口仍空')
        info.update(instruction=instruction(rule), stages=phases_for(rule),
                    path_sha256=rec.canonical_hash(rule), roles=list(rule['keyframes']))
    return info


def join_error(prev, nxt):
    a,b = path(prev),path(nxt)
    if (isinstance(a,dict) and isinstance(b,dict) and a.get('kind')=='insert' and b.get('kind')=='reveal'
            and (a.get('side')!=b.get('side') or a.get('after')!=b.get('before'))):
        return 'sleeve_join_mismatch'
    return None


def independent(rule, check):
    if not isinstance(check,dict) or check.get('path_sha256')!=rec.canonical_hash(rule):
        return False
    notes = check.get('sleeve_frames')
    if not isinstance(notes,dict) or notes.keys()!=rule['keyframes'].keys():
        return False
    for role,pose in rule['keyframes'].items():
        note = notes[role]
        if (not isinstance(note,dict) or note.get('sha256')!=pose['sha256']
                or note.get('stage')!=pose['stage'] or note.get('geometry_matches') is not True
                or not isinstance(note.get('observed'),str) or len(note['observed'].strip())<6):
            return False
    if 'bridge' in rule and not sleeve_bridge.reviewed(rule['bridge'],check.get('middle_review')):
        return False
    return 'hand_pose' not in rule or hand_pose.verified(rule['hand_pose'],check)


def marks(seg,role):
    """仅给审核用副本加框，黄、青、紫对应肩、腕端、小手。"""
    rule = path(seg)
    if rule and role=='product_detail' and 'bridge' in rule:
        pose = {**rule['bridge'],'shoulder':rule['bridge']['edge']}
    elif not rule or role not in rule['keyframes']:
        return ''
    else:
        pose = rule['keyframes'][role]
    filters = []
    points = [('shoulder','0xFFBE3C'),('cuff','0x25E6D1'),('hand','0xCB9AFF')]
    if role=='start_state' and 'hand_pose' in rule:
        pose = {**rule['hand_pose'],**pose}
        points.extend([('elbow','0x74FF60'),('wrist','0x74FF60'),('contact','0xF5F5F5')])
    for key,color in points:
        pt = pose.get(key)
        if point(pt,[0,0,100,100]):
            x,y = pt
            filters.append(f'drawbox=x=iw*{max(0,min(94,x-3))}/100:y=ih*{max(2,min(98,y))}/100-iw*0.03:w=iw*0.06:h=iw*0.06:t=3:c={color}')
    return ','.join(filters)+',' if filters else ''


def timeline_error(rule, spans, window, steps):
    """独立审片覆盖整个镜头，按四个实际帧核对阶段、遮挡及方向。"""
    if not isinstance(spans,list) or not spans or not isinstance(steps,list) or len(steps)!=4:
        return 'sleeve_timeline_required'
    if not all(type(v) is int for v in steps) or not window[0] <= steps[0]<steps[1]<steps[2]<steps[3]<window[1]:
        return 'sleeve_steps_invalid'
    phases = phases_for(rule)
    cursor = window[0]
    current = -1
    at = []
    for span in spans:
        if not isinstance(span,dict):
            return 'sleeve_timeline_required'
        bounds = span.get('frames')
        if (not isinstance(bounds,list) or len(bounds)!=2 or any(type(t) is not int for t in bounds)
                or bounds[0]!=cursor or not cursor<bounds[1]<=window[1]):
            return 'sleeve_frames_gap'
        if (span.get('side')!=rule['side'] or any(type(span.get(k)) is not int or span[k]!=1
                for k in ('arms','cuffs')) or span.get('connected') is not True):
            return 'sleeve_continuity_unverified'
        stage = span.get('stage')
        if stage not in phases or phases.index(stage) not in (current,current+1):
            return 'sleeve_motion_order'
        if (not isinstance(span.get('observed'),str) or len(span['observed'].strip())<6
                or span.get('visibility') not in ('visible','occluded')
                or span['visibility']=='occluded' and stage not in ('inside','entering')):
            return 'sleeve_visibility_unverified'
        current = phases.index(stage)
        for k in steps:
            if cursor <= k < bounds[1]:
                at.append((stage,span['visibility']))
        cursor = bounds[1]
    if cursor!=window[1] or len(at)!=4:
        return 'sleeve_frames_gap'
    if rule['kind']=='insert' and not any(s['stage']=='entering' and s['visibility']=='visible' for s in spans):
        return 'sleeve_entry_unseen'
    if (at[0][0]!=phases[0] or at[-1]!=(phases[-1],'visible')
            or at[1][0] not in phases[:2] or at[2][0] in (phases[0],phases[-1])):
        return 'sleeve_step_mismatch'
    if 'bridge' in rule:
        error=sleeve_bridge.timing_error(spans,steps[2])
        if error:
            return error
    if 'hand_pose' in rule:
        return hand_pose.motion_error(rule['hand_pose'],spans)
    return None


def check_projects(first, second):
    """独立工程仅对比边界动作，既不读取订单也不写入审核。"""
    import source_bindings as sb
    pair = []
    for project,index,kind in ((first,-1,'insert'),(second,0,'reveal')):
        try:
            plan = rec.read_json_object(sb.local(project,'edit/production-plan.json'))
            seg = plan['segments'][index]
            if plan.get('plan_origin')!={'kind':'reference_analysis'}:
                return 'sleeve_reference_only'
            rule = path(seg)
            if not isinstance(rule,dict) or rule.get('kind')!=kind:
                return 'sleeve_path_required'
            import wear_review
            error = wear_review.plan_error(seg,sb.prompt_text(project,seg))
            if error:
                return error
            for ref in sleeve_bridge.review_refs(seg):
                if ref.get('role') in ('start_state','end_state'):
                    sb.bound_file(project,ref)
            pair.append(seg)
        except (KeyError,IndexError,AttributeError,ValueError,TypeError,OSError):
            return 'sleeve_binding_unverified'
    return join_error(*pair)


if __name__=='__main__':
    import argparse
    import json
    from pathlib import Path
    parser = argparse.ArgumentParser(description='只读核对两个工程的穿袖末态和露手起态')
    parser.add_argument('--project',required=True,type=Path)
    parser.add_argument('--next-project',required=True,type=Path)
    args = parser.parse_args()
    error = check_projects(args.project.resolve(),args.next_project.resolve())
    print(json.dumps(dict(join_matches=not error,error=error,generation_authorized=False)))
    raise SystemExit(2 if error else 0)
