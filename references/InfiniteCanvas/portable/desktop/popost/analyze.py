"""补充 Popost 的逐镜测量。所有时码都使用同一条 30 fps 参考时间线。"""
import json
import math
import re
from pathlib import Path

import cv2
import numpy as np

cv2.setNumThreads(2)
cv2.ocl.setUseOpenCL(False)


def read(file):
    return json.loads(Path(file).read_text("utf-8"))


def write(file, value):
    Path(file).write_text(json.dumps(value, ensure_ascii=False, allow_nan=False), "utf-8")


def keyframes(values, end):
    if not values:
        return []
    values = sorted(values, key=lambda row: row[0])
    # 保留拐点和节奏，长镜头在两关键帧间进行线性插值。
    stride = max(1, len(values) // 120)
    selected = values[:-1:stride] + [values[-1]]
    return [[max(0, min(end-1, int(t))), round(float(x),5), round(float(y),5),
             round(float(z),5), round(float(a),3)] for t,x,y,z,a in selected]


def additional_cuts(video, frames, official):
    # 在大块静态背景上，只有局部主体或文字溶解的切镜容易被全画幅差分漏掉。
    cap = cv2.VideoCapture(video)
    prev, diff, bright = None, [], []
    for i in range(frames):
        ok, image = cap.read()
        if not ok:
            break
        small = cv2.resize(image, (144, 108), interpolation=cv2.INTER_AREA)
        grey = cv2.cvtColor(small, cv2.COLOR_BGR2GRAY)
        bright.append(float(grey.mean()))
        if prev is None:
            diff.append(0.)
        else:
            delta = cv2.absdiff(prev, small)
            diff.append(float(np.mean(delta)))
        prev = small
    cap.release()
    levels = np.asarray(diff)
    cuts, flashes = [], []
    for i in range(5,len(diff)-5):
        base = max(.18,float(np.median(levels[max(i-17,0):i+18])))
        if diff[i] < max(3.,base*3.6) or np.argmax(levels[i-4:i+5]) != 4:
            continue
        if bright[i] > 213 and bright[i] - max(bright[i-4],bright[i+4]) > 72:
            flashes.append(i)
            continue
        left, right = i, i
        floor = max(1., base*1.65, diff[i]*.28)
        while left > i-8 and left > 0 and diff[left-1] > floor:
            left -= 1
        while right < min(i+8,len(diff)-1) and diff[right+1] > floor:
            right += 1
        width = right-left+1
        at = i if width<=2 else int(np.floor(np.average(np.arange(left,right+1), weights=levels[left:right+1]) - .5))
        if any(abs(at-b["frame"]) < 11 for b in official+cuts) or min(at,frames-at) < 10:
            continue
        if any(abs(at-flash)<9 for flash in flashes):
            continue
        # 单帧跳变须足够强；低对比度的叠化须有连续且可分辨的能量峰。
        if (width <= 2 and diff[i] > max(11,base*6)) or (
                3 <= width <= 14 and levels[left:right+1].sum() > 18 and
                diff[i] > 5*max(.3,float(np.median(levels[max(0,left-7):left]) if left else 1))):
            cuts.append({"frame":at,"start":left-1,"end":right+1,
                         "confidence":.74,"kind":"cut" if width<=2 else "dissolve"})
    return cuts, flashes, diff


def estimate(prev, grey):
    pts = cv2.goodFeaturesToTrack(prev, maxCorners=145, qualityLevel=.012, minDistance=7, blockSize=5)
    if pts is None or len(pts)<5:
        return None, None
    new, valid, err = cv2.calcOpticalFlowPyrLK(prev, grey, pts, None, winSize=(19,19), maxLevel=3)
    ok = (valid[:,0] != 0) & (err[:,0] < 18)
    p, q = pts[ok,0], new[ok,0]
    if len(p)<5:
        return None, None
    affine, mask = cv2.estimateAffinePartial2D(p,q,method=cv2.RANSAC,ransacReprojThreshold=1.7,maxIters=250)
    if affine is None or not np.isfinite(affine).all():
        return None, None
    h,w = grey.shape
    fit = mask[:,0] != 0
    delta = np.linalg.norm(q-p,axis=1)
    # 少数运动前景与大范围相机变换分开记录，不能把单个图标的移动当成整屏摇摄。
    if fit.sum()<6 or fit.mean()<.41 or not (.84<np.linalg.norm(affine[0,:2])<1.18):
        fit[:] = False
    if fit.any():
        extent = np.ptp(p[fit],axis=0)/[w,h]
        spread = cv2.contourArea(cv2.convexHull(p[fit])) / (w*h)
        if extent[0]*extent[1] < .25 or min(extent)<.36 or spread<.135:
            fit[:] = False
    moving = (~fit) & (delta>1.2) & (delta<max(h,w)*.21)
    local = None
    if moving.sum()>=3:
        offsets = (q-p)[moving]
        median = np.median(offsets,axis=0)
        mask = np.linalg.norm(offsets-median,axis=1)<max(2.,np.linalg.norm(median)*.45)
        if mask.sum()>=3:
            local = median/[w,h]
    if not fit.any():
        return None,local
    # 将小图相机变换换算成相对画幅的中心、缩放和顺时针角度。
    shift = affine@np.array([w/2,h/2,1]) - [w/2,h/2]
    if np.linalg.norm(shift)>max(h,w)*.18 or abs(affine[1,0])>.18:
        return None,local
    return [shift[0]/w,shift[1]/h,np.linalg.norm(affine[0,:2]),
            math.degrees(math.atan2(affine[1,0],affine[0,0]))],local


def track(cap, start, end, pad, tail, probe):
    cam = [[0,0.,0.,1.,0.]]
    obj = [[0,0.,0.,1.,0.]]
    previous = None
    n = 0
    thumb = None
    for frame in range(start,end):
        if not cap.grab():
            break
        if frame == probe:
            _,thumb=cap.retrieve()
        if frame < start+pad or frame >= end-tail or (frame-start-pad)%2:
            continue
        ok,image=cap.retrieve()
        if not ok:
            continue
        factor=360/max(image.shape[:2])
        grey=cv2.cvtColor(cv2.resize(image,None,fx=factor,fy=factor,interpolation=cv2.INTER_AREA),cv2.COLOR_BGR2GRAY)
        if previous is not None:
            step,local=estimate(previous,grey)
            _,x,y,z,a=cam[-1]
            if step is not None:
                dx,dy,scale,angle=step
                # 旋转围绕画幅中心累积，不能忽略之前平移的方向和长宽比。
                rad=math.radians(angle)
                aspect=grey.shape[1]/grey.shape[0]
                x,y=scale*(math.cos(rad)*x-math.sin(rad)*y/aspect)+dx,scale*(math.sin(rad)*x*aspect+math.cos(rad)*y)+dy
                z,a=z*scale,a+angle
                n+=1
            cam.append([frame-start,float(np.clip(x,-.65,.65)),float(np.clip(y,-.65,.65)),
                        float(np.clip(z,.5,2.5)),float(np.clip(a,-42,42))])
            _,x,y,_,_=obj[-1]
            if local is not None:
                x+=local[0]
                y+=local[1]
            obj.append([frame-start,float(np.clip(x,-.7,.7)),float(np.clip(y,-.7,.7)),1.,0.])
        previous=grey
    if thumb is None:
        raise ValueError("reference frame is missing")
    movement=np.asarray(cam)
    kind="固定"
    if n==0:
        kind="未确定"
    elif np.max(np.abs(movement[:,4]))>2.2:
        kind="旋转"
    elif np.max(np.abs(movement[:,3]-1))>.04:
        kind="推近" if (movement[:,3].max()-1)>(1-movement[:,3].min()) else "拉远"
    elif np.max(np.abs(movement[:,1:3]))>.019:
        axis=1+int(np.max(np.abs(movement[:,1]))<np.max(np.abs(movement[:,2])))
        kind=("右移" if cam[-1][1]>0 else "左移") if axis==1 else ("下移" if cam[-1][2]>0 else "上移")
    return thumb,kind,keyframes(cam,end-start),keyframes(obj,end-start)


def layer_curves(cap, start, end, pad, tail, boxes, thumb):
    """分离主标题、正文的位移和显隐，记录画面其他区域运动的快慢与停顿。"""
    length=end-start
    if length<3:
        return [],[]
    cap.set(cv2.CAP_PROP_POS_FRAMES,start)
    ratio=min(1.,384/max(thumb.shape[:2]))
    h,w=(max(2,round(d*ratio)) for d in thumb.shape[:2])

    def miniature(img):
        return cv2.cvtColor(cv2.resize(img,(w,h),interpolation=cv2.INTER_AREA),cv2.COLOR_BGR2GRAY)

    sample=miniature(thumb)
    graphic=np.zeros((h,w),np.uint8)
    graphic[round(h*.07):round(h*.92),:]=255
    words=[]
    for box in boxes[:2]:
        x,y,width,height=[round(v*d) for v,d in zip(box,[w,h,w,h])]
        x=max(0,x)
        y=max(0,y)
        piece=sample[y:y+height,x:x+width]
        if min(piece.shape)<5 or np.std(piece)<12:
            continue
        # 略微扩大文字区域，让滑入和错峰淡入也能被测量。
        margin=max(8,round(.08*min(w,h)))
        ax,ay=max(0,x-margin),max(0,y-margin)
        bx,by=min(w,x+width+margin),min(h,y+height+margin)
        graphic[ay:by,ax:bx]=0
        words.append((piece,ax,ay,bx,by,x,y,[]))

    prev=None
    motion=[]
    stride=max(1,round(length/360))
    for offset in range(length):
        if not cap.grab():
            break
        if offset<pad or offset>=length-tail or (offset-pad)%stride:
            continue
        ok,img=cap.retrieve()
        if not ok:
            continue
        grey=miniature(img)
        if prev is not None:
            delta=cv2.absdiff(prev,grey)
            # 避免编码噪点让静帧无故发生运动。
            motion.append([offset,cv2.mean(cv2.subtract(delta,3),mask=graphic)[0]])
        prev=grey
        for piece,ax,ay,bx,by,x,y,poses in words:
            patch=grey[ay:by,ax:bx]
            score,xy=cv2.minMaxLoc(cv2.matchTemplate(patch,piece,cv2.TM_CCOEFF_NORMED))[1::2]
            xx,yy=xy
            match=patch[yy:yy+piece.shape[0],xx:xx+piece.shape[1]]
            opacity=min(1.,float(np.std(match)/np.std(piece))) if score>.49 else 0.
            poses.append([offset,(ax+xx-x)/w,(ay+yy-y)/h,opacity])

    curves=[]
    for piece,ax,ay,bx,by,x,y,poses in words:
        arr=np.asarray(poses)
        if len(poses)<3 or (arr[:,3]>.65).mean()<.45:
            curves.append([])
            continue
        valid=arr[:,3]>.2
        # 匹配暂时消失时沿用前后轨迹，避免由噪点引起的闪烁和跳位。
        for k in [1,2]:
            arr[:,k]=np.interp(arr[:,0],arr[valid,0],arr[valid,k])
        arr[:,3]=np.where(arr[:,3]>.96,1.,arr[:,3])
        out=[]
        for j,(offset,dx,dy,alpha) in enumerate(arr):
            if j and j+1<len(arr) and np.max(abs(arr[j,1:]-arr[j-1,1:]))<.001 and np.max(abs(arr[j,1:]-arr[j+1,1:]))<.001:
                continue
            out.append([int(offset),round(float(dx),5),round(float(dy),5),round(float(alpha),3)])
        curves.append(out)
    if len(motion)<2:
        return curves,[]
    strength=np.asarray([p[1] for p in motion])
    if np.max(strength)<.075 or np.mean(strength)<.018:
        return curves,[]
    # 用实测变化的累计值重排图案内部的逐帧进度，保留静止、加速和减速。
    phase=np.cumsum(np.sqrt(np.maximum(strength-.01,0)))
    phase/=max(phase[-1],.00001)
    progress=[[min(pad,length-1),0.]]+[[f,round(float(q),5)] for (f,_),q in zip(motion,phase)]
    return curves,progress


def captions(ocr, image):
    if not ocr:
        return [],None,[]
    h,w=image.shape[:2]
    scale=min(1,840/max(h,w))
    small=cv2.resize(image,None,fx=scale,fy=scale,interpolation=cv2.INTER_AREA)
    try:
        detected,_=ocr(small,use_cls=False)
    except Exception:
        return [],None,[]
    rows=[]
    for corners,words,score in detected or []:
        xy=np.asarray(corners)/[small.shape[1],small.shape[0]]
        x,y=xy.min(axis=0)
        width,height=np.ptp(xy,axis=0)
        if score<.65 or height<.017 or y<.055 or y>.92 or re.fullmatch(r"\d{1,3}([ /]+\d{1,3})?",words):
            continue
        rows.append((float(y),words[:110],float(x),float(width),float(height)))
    if not rows:
        return [],None,[]
    y,_,x,w,h=max(rows,key=lambda r:r[4])
    ordered=sorted(rows)[:6]
    boxes=[[round(c,4) for c in (row[2],row[0],row[3],row[4])] for row in ordered]
    return [r[1] for r in ordered],[round(c,4) for c in [x,y,w,h]],boxes


def analyze():
    inp=read("input.json")
    raw=read("ref/measure.json")
    base=raw["source"]
    count=base["frames"]
    if any(t<1 or t>=count for t in inp.get("cuts") or []):
        raise ValueError("cut outside timeline")
    official=raw["boundaries"]
    extra,flashes,deltas=additional_cuts("source.mp4",count,official)
    cuts=sorted(official+extra,key=lambda b:b["frame"])
    if inp.get("cuts") is not None:
        by_time={b["frame"]:b for b in cuts}
        cuts=[by_time.get(t,{"frame":t,"kind":"cut","confidence":1}) for t in inp["cuts"]]
    if len(cuts)>=60:
        write("outline.json",{"error":"识别出超过 60 镜，请分段导入参考片"})
        return
    anchors=[{"frame":0,"kind":"cut","confidence":1},*cuts,{"frame":count,"kind":"cut"}]
    try:
        from rapidocr_onnxruntime import RapidOCR
        ocr=RapidOCR(intra_op_num_threads=2,inter_op_num_threads=1)
    except Exception:
        ocr=None
    cap=cv2.VideoCapture("source.mp4")
    layers=cv2.VideoCapture("source.mp4")
    shots=[]
    for i,b in enumerate(anchors[:-1]):
        following=anchors[i+1]
        start,end=b["frame"],following["frame"]
        probe=min(end-1,start+round((end-start)*.55))
        raw_shot=next((row for row in raw["shots"] if row["start"]<=probe<row["end"]),{})
        thumb,camera,keys,fg=track(cap,start,end,max(0,b.get("end",start)-start),
                                   max(0,end-following.get("start",end)),probe)
        for tr in raw.get("tracks",[]):
            if tr.get("of")=="transition" or not tr.get("samples"):
                continue
            samples=[s for s in tr["samples"] if start<=s["frame"]<end and "centre" in s]
            if len(samples)<3:
                continue
            ax,ay=samples[0]["centre"]
            size=max(.01,sum(samples[0]["size"]))
            fg=keyframes([[s["frame"]-start,s["centre"][0]-ax,s["centre"][1]-ay,
                           max(.6,min(1.7,sum(s["size"])/size)),0.] for s in samples],end-start)
            break
        events=[]
        for part in raw["shots"]:
            for e in part.get("events",[]):
                if start<=e["start"]<end and e["end"]>e["start"]:
                    events.append({**e,"start":e["start"]-start,"end":min(e["end"],end)-start})
        text,box,boxes=captions(ocr,thumb)
        words,progress=layer_curves(layers,start,end,max(0,b.get("end",start)-start),
                                    max(0,end-following.get("start",end)),boxes,thumb)
        name=f"thumb-{i}.jpg"
        factor=min(1.,360/max(thumb.shape[:2]))
        cv2.imwrite(name,cv2.resize(thumb,None,fx=factor,fy=factor,interpolation=cv2.INTER_AREA))
        kind=b["kind"]
        if kind not in ["cut","dissolve","fade","flash","wipe","slide","zoom","spin","blur","glitch","shake","whip"]:
            kind="dissolve"
        length=0 if kind=="cut" else max(1,min(90,b.get("end",start)-b.get("start",start)))
        direction=b.get("direction")
        shots.append(dict(start=start,end=end,transition=kind,frames=length,
            direction=direction if direction in ["left","right","up","down"] else "left",
            camera=camera,cameraKeys=keys,objectKeys=fg,events=events[:40],thumb=name,
            color=raw_shot.get("background") or "",palette=[p["hex"] for p in raw_shot.get("palette",[])],
            text=text,textBox=box,textKeys=words,phase=progress,activity=[round(d,3) for d in deltas[start:end]],flashes=[t-start for t in flashes if start<=t<end],
            confidence=b.get("confidence",0)))
    cap.release()
    layers.release()
    stats=read("ref/sound.json").get("measured") or {} if Path("ref/sound.json").exists() else {}
    tempo=stats.get("tempo") or {}
    wave=[]
    speech=[]
    vad=False
    if Path("mono.raw").exists():
        pcm=np.fromfile("mono.raw",dtype="<f4")
        if len(pcm):
            wave=[round(float(np.sqrt(np.mean(x*x))),4) for x in np.array_split(pcm,min(240,len(pcm)))]
            try:
                from faster_whisper.vad import get_speech_timestamps
                speech=[[round(r["start"]/16000,3),round(r["end"]/16000,3)]
                        for r in get_speech_timestamps(pcm,min_speech_duration_ms=160,min_silence_duration_ms=250,speech_pad_ms=60)]
                vad=True
            except Exception:
                pass
    sound=dict(hasAudio=bool(base.get("hasAudio")),silent=max(wave,default=0)<.0004,waveform=wave,
               onsets=[o["t"] for o in stats.get("onsets",[]) if o.get("strength",0)>=.38][:480],
               bpm=tempo.get("bpm",0),confidence=tempo.get("confidence",0),
               silences=stats.get("silences",[]),speech=speech,vad=vad)
    write("outline.json",dict(shots=shots,officialCuts=len(official),extraCuts=0 if inp.get("cuts") is not None else len(extra),
          ocr=bool(ocr),sound=sound,width=base["width"],height=base["height"],frames=count))


if __name__=="__main__":
    analyze()
