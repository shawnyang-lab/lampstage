"""双开口衣物的逐帧合成。所有取样位置及动作路径只从当前镜头的轨迹数据读取。"""
import cv2 as cv
import numpy as np
from scipy.ndimage import gaussian_filter1d


def check(condition):
    if not condition:
        raise ValueError("invalid_or_untrackable_geometry")


def region(image, x, y, w, h):
    check(0 <= x < x+w <= image.shape[1] and 0 <= y < y+h <= image.shape[0])
    return image[y:y+h, x:x+w]


def mix(bg, fg, alpha):
    mask = np.clip(alpha, 0., 1.)[:, :, None]
    bg[:] = np.clip(bg * (1.-mask) + fg * mask + .5, 0, 255).astype(np.uint8)


def openings(f, i, track):
    gate = cv.inRange(f, (0, 0, 0), tuple(track["threshold_bgr"]))
    left, top, right, bottom, lo, hi = track["mask"]
    check(3 <= left < lo < hi < right <= f.shape[1]-3 and 3 <= top < bottom <= f.shape[0]-3)
    gate[:top] = gate[bottom:] = 0
    gate[:, :left] = gate[:, right:] = gate[:, lo:hi] = 0
    for start, end, x, y, x1, y1 in track["exclude"]:
        if start <= i <= end:
            gate[y:y1, x:x1] = 0
    _, labels, stats, _ = cv.connectedComponentsWithStats(gate)
    groups = [[], []]
    small_x, small_y = track["small_gap_window"]
    for j, (u, v, w, h, area) in enumerate(stats):
        small = i >= track["small_gap_from"] and u < small_x and v > small_y
        if j and v+h >= track["min_bottom"] and (h > 44 and h > w*1.2 or small) and area > 28:
            groups[int(u >= hi)].append(tuple(map(int, (j, u, v, w, h, area))))
    check(all(groups))
    gaps = [max(group, key=lambda row: row[-1]) for group in groups]
    check(gaps[1][-1] > track["min_right_area"])
    return labels, gaps, stats


def lining(f, i, side, gap, labels, height, sample, fabric, pull):
    j, x, y, w, h, area = gap
    roi = region(f, x-3, y-3, w+6, h+6)
    raw = (region(labels, x-3, y-3, w+6, h+6) == j).astype(np.uint8)
    distance = cv.distanceTransform(raw, cv.DIST_L2, 5)
    yy, xx = np.indices(distance.shape, dtype=np.float32)
    full = raw[3:h+3] > 0
    xl = gaussian_filter1d(full.argmax(axis=1).astype(float), 3)
    xr = gaussian_filter1d((full.shape[1]-1-full[:, ::-1].argmax(axis=1)).astype(float), 3)
    idx = np.clip(yy[:, 0].astype(int)-3, 0, h-1)
    mid = ((xl+xr)/2)[idx, None]
    bend = (xx-mid).astype("float32")
    check(height > 0)
    ynorm = np.clip((yy-3.)/height, 0, 1.07)
    tx = fabric[1+side] + bend*.88 + np.sin(ynorm*8.2+side)*4
    ty = fabric[3] + ynorm*fabric[4] + (1 if side else -1)*bend*.23
    cloth = cv.remap(sample, tx.astype("float32"), ty.astype("float32"), cv.INTER_LINEAR,
                     borderMode=cv.BORDER_REFLECT).astype("float32")
    light = 0.39+0.58*(1.-np.exp(-distance/3.25))
    light *= 1.-.32*np.exp(-np.maximum(yy-3., 0.)/20.)
    light *= 1.-.19*np.exp(-np.maximum(h+2.-yy, 0.)/14.)
    light *= 1.-.035*(1.+np.sin(ynorm*18.+bend*.083+side*.72))
    light *= 1.-.021*np.sin(ynorm*39+side*1.8)
    if i <= 3:
        light *= np.interp(i, [0, 1, 2, 3], [.67, .83, .94, 1.])
    lit = cloth*light[:, :, None]+np.exp(-distance/7.)[:, :, None]*np.array([0., -6., 21.])
    alpha = cv.GaussianBlur(raw.astype("float32"), (5, 5), .77)
    if not side and pull:
        yy0 = h+2-pull[2]
        alpha *= np.clip((yy0+10.-yy)/7., 0, 1)
        lit *= (1.-.24*np.exp(-np.maximum(yy0-yy, 0)/9.))[:, :, None]
    mix(roi, lit, alpha)


def slider(f, i, frames, track, pull):
    x, y, h, top = pull
    index, x0, y0, w, height = track["slider_sample"]
    src = region(frames[index], x0, y0, w, height).copy()
    p = np.array(track["slider_outline"], np.int32)-[x0, y0]
    mask = np.zeros(src.shape[:2], dtype="float32")
    cv.fillPoly(mask, [p.astype("int32")], 1.)
    mask = cv.GaussianBlur(mask, (5, 5), .70)
    anchors = np.float32(track["slider_anchors"])-[float(x0), float(y0)]
    sc = np.interp(i, *zip(*track["scale"]))
    target = np.float32([[top, y-h], [x-1, y+4], [top+7*sc, y-h+2.5]])
    xx, yy = x-44, y-56
    aff = cv.getAffineTransform(anchors.astype("float32"), target-np.array([xx, yy], dtype="float32"))
    alpha = cv.warpAffine(mask, aff, (88, 73), flags=cv.INTER_LINEAR)
    rgb = cv.warpAffine(src, aff, (88, 73), flags=cv.INTER_CUBIC, borderMode=cv.BORDER_REPLICATE)
    roi = region(f, xx, yy, 88, 73)
    if track.get("preserve_lining"):
        # 已有正确内搭时，仅在指尖后方补拉头。白内搭不遮挡五金，手指仍应在最前。
        b, g, r = cv.split(roi.astype("float32"))
        skin = np.clip((r-b-13.)/24., 0, 1)*np.clip((g-70.)/46., 0, 1)
        fg = cv.GaussianBlur(skin, (3, 3), .68)
    else:
        fg = cv.GaussianBlur(np.minimum(1, np.maximum(0, (roi[:, :, 1].astype(float)-65)/57)), (3, 3), .68)
    alpha *= 1-fg
    shadow = cv.GaussianBlur(np.roll(alpha, (2, 2), (0, 1)), (11, 11), 2.1)
    roi[:] = (roi*(1-.46*shadow[:, :, None])).astype("uint8")
    if i <= track["motion_blur_until"]:
        rgb = cv.GaussianBlur(rgb, (3, 5), .57, 1.15)
    mix(roi, rgb, alpha)


def emblem(f, frames, sample, position):
    x, y, hh, lim, col, sigma = position
    index, xx, yy, w, h = sample
    rgb = region(frames[index], xx, yy, w, h).copy()
    roi = region(f, x, y, w, hh)
    matte = cv.inRange(rgb, (86, 98, 143), (255, 255, 255))
    contours, _ = cv.findContours(matte, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE)
    check(contours)
    mask = np.zeros(rgb.shape[:2], "float32")
    cv.drawContours(mask, [max(contours, key=cv.contourArea)], -1, 1., -1)
    mask *= np.clip((np.indices(mask.shape)[0]-lim)/6., 0., 1.)
    mask = cv.resize(mask, (w, hh))
    rgb = cv.resize(rgb, (w, hh), interpolation=cv.INTER_CUBIC)
    component = cv.GaussianBlur(mask, (7, 13), 1.4, sigmaY=sigma)
    rgb = cv.GaussianBlur(rgb, (5, 11), 1.1, sigmaY=2.2)
    mix(roi, rgb*col, component)


def render(candidate, track, length):
    cv.setNumThreads(3)
    times = track["frames"]
    check(all(type(i) is int and 0 <= i < length for i in times) and sorted(times) == times)
    preserve = track.get("preserve_lining", False)
    check(type(preserve) is bool)
    samples = {track["slider_sample"][0]}
    if not preserve:
        samples.add(track["fabric"][0])
    if track.get("emblem"):
        samples.add(track["emblem_sample"][0])
    check(all(type(i) is int and 0 <= i < length for i in samples))
    check(len(track.get("fragments", [])) <= 256 and len(track.get("exclude", [])) <= 256)
    check(np.prod(track["canvas"]) <= 4096*2160)
    # 仅缓存取样帧和当前帧，轨迹不携带图片或远程地址。
    frames = {}
    cap = cv.VideoCapture(str(candidate))
    try:
        for i in range(max(samples)+1):
            ok, frame = cap.read()
            check(ok)
            if i in samples:
                frames[i] = frame
    finally:
        cap.release()
    pos = dict(enumerate(track["pull"], track["pull_from"]))
    marks = {i: row for i, *row in track.get("emblem", [])}
    cap = cv.VideoCapture(str(candidate))
    try:
        current = -1
        for i in times:
            while current < i:
                ok, raw = cap.read()
                check(ok and raw.shape[1::-1] == tuple(track["canvas"]))
                current += 1
            f = raw.copy()
            if i in marks:
                emblem(f, frames, track["emblem_sample"], marks[i])
            if preserve:
                if i >= track["pull_from"]:
                    slider(f, i, frames, track, pos[i])
            elif i >= track["first_open"]:
                labels, gaps, stats = openings(f, i, track)
                pull = pos[i] if i >= track["pull_from"] else None
                fabric = track["fabric"]
                def fill(side, gap, height):
                    lining(f, i-track["first_open"], side, gap, labels, height,
                           frames[fabric[0]], fabric, pull)
                for side, gap in enumerate(gaps):
                    fill(side, gap, track["height_override"].get(str(i), gaps[1][4]))
                for when, side, x0, y0, x1, y1, min_area in track["fragments"]:
                    if when != i:
                        continue
                    for j, (x, y, w, h, area) in enumerate(stats):
                        if j and x0 < x < x1 and y0 < y < y1 and area > min_area:
                            fill(side, [j, x, y, w, h, area], h+4)
                if pull:
                    slider(f, i, frames, track, pull)
            yield f
    finally:
        cap.release()
