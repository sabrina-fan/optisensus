"""A separate head-motion video keeps identity without source outfit/arm poses."""
import hashlib,json,math,os,uuid
from pathlib import Path

VERSION='head-motion-v2-min-pixels'
MIN_VIDEO_PIXELS=409600

def sha(path):
 with Path(path).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()

def crop_bounds(boxes,size):
 """One fixed crop preserves real movement; no tracking/recentering effect."""
 width,height=size
 if len(boxes)<3:raise ValueError('人物参考正脸不足，无法可靠提取头部动态参考；原视频未改动')
 left=min(x-.23*w for x,y,w,h in boxes);right=max(x+1.23*w for x,y,w,h in boxes)
 top=min(y-.48*h for x,y,w,h in boxes);bottom=max(y+1.09*h for x,y,w,h in boxes)
 x=max(0,int(left)//2*2);y=max(0,int(top)//2*2)
 w=min(width-x,math.ceil(right-x));h=min(height-y,math.ceil(bottom-y));w=w//2*2;h=h//2*2
 if w<64 or h<64 or w>width*.78 or h>height*.65:
  raise ValueError('人物参考头部移动范围过大，无法在保留面貌的同时分离原服装；未上传或提交生成')
 return (x,y,w,h)

def output_size(width,height):
 # The reference uploader rejects a decoded frame below 409600 pixels.
 # Keep the fixed crop and its aspect ratio; enlarge only the derived video.
 scale=max(720/width,640/height)
 result=tuple(math.ceil(v*scale/2)*2 for v in (width,height))
 if result[0]*result[1]<MIN_VIDEO_PIXELS:raise ValueError('人物动态参考输出尺寸不符合上传要求')
 return result


def face_classifier():
 import cv2
 # OpenCV's native file loader does not support all Chinese Windows paths.
 xml=Path(cv2.data.haarcascades,'haarcascade_frontalface_default.xml').read_text('utf8')
 storage=cv2.FileStorage(xml,cv2.FILE_STORAGE_READ|cv2.FILE_STORAGE_MEMORY)
 classifier=cv2.CascadeClassifier();classifier.read(storage.getFirstTopLevelNode())
 storage.release()
 return classifier


def read_frame(source,ffmpeg,seconds,classifier=None):
 import cv2,numpy as np
 from core import media_process
 if classifier is None:classifier=face_classifier()
 r=media_process([ffmpeg,'-nostdin','-hide_banner','-loglevel','error','-ss',str(seconds),'-i',str(source),'-frames:v','1','-f','image2pipe','-vcodec','png','pipe:1'],timeout=30)
 if r.returncode:raise ValueError('参考视频无法解码')
 if not r.stdout:return None,[]
 frame=cv2.imdecode(np.frombuffer(r.stdout,np.uint8),cv2.IMREAD_COLOR)
 if frame is None:return None,[]
 height,width=frame.shape[:2];scale=min(1,640/width)
 gray=cv2.cvtColor(cv2.resize(frame,(round(width*scale),round(height*scale))),cv2.COLOR_BGR2GRAY)
 faces=sorted(classifier.detectMultiScale(gray,1.1,5,minSize=(48,48)),key=lambda b:int(b[2])*int(b[3]),reverse=True)
 return frame,[tuple(float(v)/scale for v in face) for face in faces]


def face_samples(source,ffmpeg,seconds):
 classifier=face_classifier()
 boxes=[];size=None
 for fraction in (.08,.25,.45,.65,.85):
  frame,faces=read_frame(source,ffmpeg,seconds*fraction,classifier)
  if frame is None:continue
  height,width=frame.shape[:2];size=(width,height)
  if not faces:continue
  if len(faces)>1 and faces[1][2]*faces[1][3]>faces[0][2]*faces[0][3]*.60:
   raise ValueError('人物参考中有多张相近大小的人脸，无法确认主人物；请使用单人人物参考，原视频已保留')
  boxes.append(faces[0])
 if size is None:raise ValueError('人物参考没有可读取画面，未上传或提交生成')
 return boxes,size


def prepare(source,ffmpeg):
 from core import media_duration,run_media,write_json
 source=Path(source).resolve();source_hash=sha(source)
 base=source.parent/'reference-cache';base.mkdir(exist_ok=True)
 prefix=VERSION+'-'+source_hash[:20]
 for folder in sorted(base.glob(prefix+'*'),key=lambda p:p.stat().st_mtime,reverse=True):
  meta=folder/'来源与裁切.json';video=folder/'人物参考.mp4'
  try:
   data=json.loads(meta.read_text('utf8'))
   if data['source_sha256']==source_hash and data['version']==VERSION and sha(video)==data['video_sha256']:return video
  except (OSError,ValueError,KeyError):pass
 seconds=min(10,media_duration(source))
 if seconds<2:raise ValueError('人物参考视频不足2秒，无法保留自然表情动态')
 boxes,size=face_samples(source,ffmpeg,seconds);bounds=crop_bounds(boxes,size)
 folder=base/(prefix+'-'+uuid.uuid4().hex[:8]);folder.mkdir()
 temp=folder/'人物参考-处理中.mp4';video=folder/'人物参考.mp4'
 x,y,w,h=bounds;ow,oh=output_size(w,h)
 run_media(['-i',source,'-t',str(seconds),'-vf',f'crop={w}:{h}:{x}:{y},scale={ow}:{oh}:flags=lanczos,setsar=1','-an','-c:v','libx264','-preset','fast','-crf','18','-pix_fmt','yuv420p','-movflags','+faststart',temp])
 run_media(['-i',temp,'-f','null','-'])
 os.replace(temp,video)
 write_json(folder/'来源与裁切.json',{'version':VERSION,'source':str(source),'source_sha256':source_hash,'video_sha256':sha(video),'source_size':size,'crop':bounds,'output_size':[ow,oh],'minimum_pixels':MIN_VIDEO_PIXELS,'seconds':seconds,'audio':False,'original_preserved':True})
 return video
