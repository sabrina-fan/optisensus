"""将实测相机轨迹应用到替换素材，或对比解码后而非压缩后的音轨。"""
import json
import math
import os
from pathlib import Path
import subprocess
import sys
import cv2
import numpy as np

cv2.setNumThreads(2)
cv2.ocl.setUseOpenCL(False)
HIDDEN = subprocess.CREATE_NO_WINDOW if os.name=="nt" else 0
FFMPEG=["ffmpeg","-hide_banner","-nostdin","-loglevel","error","-y","-threads","2"]


def read(path):
    return json.loads(Path(path).read_text("utf8"))


def pcm(path):
    raw=subprocess.check_output(FFMPEG+["-i",path,"-vn","-f","f32le","-ar","12000","-ac","1","-"],creationflags=HIDDEN)
    return np.frombuffer(raw,dtype="<f4")


def compare(path):
    a,b=pcm(path),pcm("movie.mp4")
    n=min(a.size,b.size)
    a,b=a[:n],b[:n]
    similarity=float(np.dot(a,b)/max(1e-7,np.linalg.norm(a)*np.linalg.norm(b)))
    result={"correlation":round(min(1.,max(-1.,similarity)),4)}
    Path("audio-match.json").write_text(json.dumps(result),"utf8")


def motion_check():
    """对解码后的成片逐镜重测帧间差分，避免只核对工程里的计划帧数。"""
    data=read("project/remake-map.json")
    cap=cv2.VideoCapture("movie.mp4")
    previous=None
    actual=[]
    for _ in range(data["frames"]):
        ok,frame=cap.read()
        if not ok:
            raise ValueError("incomplete render")
        small=cv2.resize(frame,(144,108),interpolation=cv2.INTER_AREA)
        actual.append(0. if previous is None else float(np.mean(cv2.absdiff(small,previous))))
        previous=small
    cap.release()
    results=[]
    for i,shot in enumerate(data["shots"]):
        left=max(1,round(shot["frames"]/2)+1) if i else 1
        right=round(data["shots"][i+1]["frames"]/2)+1 if i+1<len(data["shots"]) else 0
        ref=np.asarray(shot.get("activity",[]),dtype=float)
        out=np.asarray(actual[shot["start"]:shot["end"]])
        end=len(ref)-right
        if len(ref)!=len(out) or end-left<4:
            continue
        # 去掉跨镜转场，比较镜头内部的运动节奏和幅度。
        a,b=[np.maximum(q[left:end]-.04,0) for q in [ref,out]]
        sa,sb=np.sum(a),np.sum(b)
        still=max(sa,sb)/len(a)<.08
        amplitude=float(min(sa,sb)/max(sa,sb,1e-8))
        shape=float(np.sum(np.sqrt(a/max(sa,1e-8)*b/max(sb,1e-8))))
        entry={"shot":i+1,"activity":round(1. if still else shape*np.sqrt(amplitude),3),"quiet":bool(still)}
        if not still and min(a.max(),b.max())>.2 and min(a.max()/max(.01,a.mean()),b.max()/max(.01,b.mean()))>2.:
            entry["peakOffset"]=int(np.argmax(b)-np.argmax(a))
        results.append(entry)
    Path("motion-check.json").write_text(json.dumps(results),"utf8")


def transform(index):
    data=read("transform.json")
    frames=data["frames"]
    keys=np.asarray(data["keys"])
    path=np.stack([np.interp(np.arange(frames),keys[:,0],keys[:,k]) for k in range(1,5)],axis=1)
    src=cv2.VideoCapture(f"visual-{index}.mp4") if data["clip"] else None
    img=cv2.imread(f"visual-{index}.jpg") if not src else None
    width,height=data["width"],data["height"]
    # 在一次镜头中使用相同的安全裁切，避免推拉时突然出现黑边。
    path[:,0:2]-=(path[:,0:2].min(axis=0)+path[:,0:2].max(axis=0))/2
    zoom=1.
    for x,y,z,angle in path:
        rad=math.radians(angle)
        ratio=max(width/height,height/width)
        zoom=max(zoom,(abs(math.cos(rad))+ratio*abs(math.sin(rad))+2*max(abs(x),abs(y)))/z)
    zoom=min(1.85,zoom)
    writer=subprocess.Popen(FFMPEG+["-f","rawvideo","-pix_fmt","bgr24","-s",f"{width}x{height}",
        "-r","30","-i","-","-an","-threads","2","-preset","veryfast","-crf","16","-pix_fmt","yuv420p",
        "-c:v","libx264","-movflags","+faststart",f"project/assets/motion-{index}.mp4"],
        stdin=subprocess.PIPE,creationflags=HIDDEN)
    try:
        for x,y,z,angle in path:
            if src:
                ok,img=src.read()
                if not ok:
                    raise ValueError("short input clip")
            mat=cv2.getRotationMatrix2D((width*.5,height*.5),-angle,z*zoom)
            mat[:,2]+=[x*width,y*height]
            warped=cv2.warpAffine(img,mat,(width,height),flags=cv2.INTER_LINEAR,borderMode=cv2.BORDER_REFLECT_101)
            writer.stdin.write(warped.tobytes())
    finally:
        if src:
            src.release()
        writer.stdin.close()
        if writer.wait()!=0:
            raise RuntimeError("encoding failed")


if __name__=="__main__":
    if sys.argv[1]=="compare":
        compare(sys.argv[2])
    elif sys.argv[1]=="motion":
        motion_check()
    elif sys.argv[1]=="transform":
        transform(int(sys.argv[2]))
