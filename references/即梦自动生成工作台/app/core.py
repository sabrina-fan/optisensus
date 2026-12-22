from __future__ import annotations
import json,math,os,re,subprocess,threading,time,uuid,shutil,hashlib
from pathlib import Path
from shooting import mode as shooting_mode,camera_prompt,anchor_prompt,scene_context,performance_prompt,realism_prompt,clean_output_prompt,environment_prompt
ROOT=Path(__file__).resolve().parents[1]
DATA=ROOT/'data'
FINISHED=ROOT/'成片'
for name in ('tasks','library','models','browser','downloads','logs'):(DATA/name).mkdir(parents=True,exist_ok=True)
for key,value in {'TEMP':ROOT/'tmp','TMP':ROOT/'tmp','HF_HOME':DATA/'models','HF_XET_CACHE':DATA/'models'/'xet','HUGGINGFACE_HUB_CACHE':DATA/'models'/'hub','XDG_CACHE_HOME':ROOT/'cache','PLAYWRIGHT_BROWSERS_PATH':ROOT/'runtime'/'browsers'}.items():
 os.environ[key]=str(value);Path(value).mkdir(parents=True,exist_ok=True)
LOCK=threading.RLock()
DEFAULTS={'url':'https://jimeng.jianying.com/ai-tool/home?type=video','model':'即梦 Seedance 2.5 (样片模式)','voice_model':'small','wardrobe':'米白色西装外套，浅色内搭，简洁首饰','scene':'生活化米色会客室，人物坐在米色双人沙发的一端，背后自然放置奶油色与陶土色靠垫，侧边木边几有圆罩台灯，远侧一盆大叶绿植，墙上一幅抽象画。空间关系：人物实际坐在沙发座垫上，边几在身体侧后方，保留膝前空间，不凭空增加办公桌。天气与光线：白天窗边柔和自然光，暖灯仅弱补光，靠垫和座垫有真实接触阴影。自然变化：靠垫随身体小幅调整产生正常受压褶皱，不自行滑动，盆栽静止。现场声音：安静会客室的轻微底噪。人物与场景处在同一个真实空间，家具、地面和建筑尺度正常，物件有重量与接触阴影；陈设自然、有少量生活细节，不按摄影棚样板间刻意对称堆满，不为了展示全部陈设扩大取景。无可读文字、字幕、角标、品牌标志、插画或画中画；无BGM、配乐或后期音效，只有人物口播及低于人声的现场自然底声。同一条视频保留同一地点、布局与天气；人物在同一座位或拍摄区域内可以自然挪身、略微前倾、换重心或短暂侧看后回视，不固定一个姿态。','speed':6.3,'segment_seconds':30,'budget':600}
def write_json(path,obj):
 with LOCK:
  path=Path(path);tmp=path.with_name(path.name+'.'+uuid.uuid4().hex+'.tmp')
  try:
   tmp.write_text(json.dumps(obj,ensure_ascii=False,indent=2),encoding='utf8')
   # Windows can temporarily deny replacement while a reader or scanner has
   # the destination open. Keep the old complete file until replacement works.
   for attempt in range(16):
    try:os.replace(tmp,path);break
    except PermissionError:
     if attempt==15:raise
     time.sleep(.1)
  finally:
   try:tmp.unlink(missing_ok=True)
   except OSError:pass

def read_json(path):
 with LOCK:return json.loads(Path(path).read_text('utf8'))
def settings():
 p=DATA/'settings.json';return DEFAULTS|(read_json(p) if p.exists() else {})
def task_dir(tid):
 if not re.fullmatch(r'[a-f0-9]{12}',tid):raise ValueError('无效任务编号')
 p=DATA/'tasks'/tid
 if not p.is_dir():raise ValueError('任务不存在')
 return p
def get_task(tid):return read_json(task_dir(tid)/'task.json')
def save_task(t):
 t['updated']=time.strftime('%Y-%m-%d %H:%M:%S');write_json(task_dir(t['id'])/'task.json',t)
def update_task(tid,**values):
 with LOCK:
  t=get_task(tid);t.update(values);save_task(t);return t
def log(tid,msg):
 with LOCK:
  t=get_task(tid);t.setdefault('events',[]).append({'time':time.strftime('%H:%M:%S'),'text':msg});save_task(t)
from balanced_segments import weighted_count,split_script

def media_duration(path):
 r=media_process([ffmpeg(),'-hide_banner','-i',str(path)],timeout=30)
 match=re.search(r'Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)',r.stderr.decode('utf8','replace'))
 if not match:raise ValueError('无法读取对标视频时长，请重新上传视频或选择按正常语速估算')
 return int(match[1])*3600+int(match[2])*60+float(match[3])

def plan_task(t):
 source=t.get('duration_source','auto')
 if source not in ('auto','text','benchmark'):raise ValueError('时长来源无效')
 expected=t.get('expected_seconds')
 total=None;label='按文案与正常语速估算'
 if expected not in (None,'',0):
  total=float(expected);label='按指定总时长'
 elif source=='benchmark' or (source=='auto' and t.get('assets',{}).get('benchmark')):
  if not t.get('assets',{}).get('benchmark'):raise ValueError('请先上传对标视频，或选择按文案语速估算')
  total=t.get('benchmark_duration')
  if not total:total=media_duration(task_dir(t['id'])/t['assets']['benchmark']);t['benchmark_duration']=total
  label='按对标视频时长'
 preferred=float(t['speed'])
 if not math.isfinite(preferred) or not 2<=preferred<=9:raise ValueError('语速须为2—9字/秒')
 natural=weighted_count(t['script'])/preferred
 requested=total
 if total is not None:
  total=float(total)
  if not math.isfinite(total) or not 0<total<=6000:raise ValueError('预计总时长须大于0且不超过6000秒')
  total=max(natural/1.12,min(total,natural/.88))
  if abs(total-float(requested))>.5:label+='，已按自然语速调整'
 # A small adjustment near a 30-second boundary can avoid an entire extra
 # paid clip while keeping delivery within the comfortable pace range.
 candidate=math.floor((total if total is not None else natural)/30)*30
 planned=total if total is not None else natural
 if candidate>=30 and 0<planned-candidate<=min(2,planned*.03) and .88*preferred<=weighted_count(t['script'])/candidate<=1.12*preferred:
  total=candidate
  if '调整' not in label:label+='，已按自然语速微调'
 t['segment_seconds']=30
 previous=t.get('segments',[])
 segments=split_script(t['script'],30,t['speed'],total)
 import tour
 segments=tour.refine_segments(t,segments)
 if any(s.get('ending_compaction') for s in segments):label+='，末句已合并，语速小幅优化'
 if tour.enabled(t) and tour.config(t)['route']=='auto':label+='，明确换景处优先分段'
 t.pop('planning_error',None)
 t['timing']={'source':label+'，完整句子优先','total_seconds':sum(s['duration'] for s in segments),'segments':len(segments),'speech_rate':round(weighted_count(t['script'])/sum(s['duration'] for s in segments),2)}
 t['plan_version']=5
 t['segments']=segments
 tour.decorate(t)
 carry_prompt_edits(previous,segments)
 for s in segments:s['prompt']=prompt_for(t,s)
 return segments

def carry_prompt_edits(previous, segments):
 # An automatic split may change the number or boundaries of segments.
 # Only transfer an override to an identifiable segment.
 if len(previous)==len(segments):
  pairs=zip(previous,segments)
 else:
  from collections import Counter
  old_counts=Counter(s['text'] for s in previous)
  new_counts=Counter(s['text'] for s in segments)
  by_text={s['text']:s for s in previous if old_counts[s['text']]==new_counts[s['text']]==1}
  pairs=((by_text[s['text']],s) for s in segments if s['text'] in by_text)
 for old,new in pairs:
  if old.get('prompt_override'):new['prompt_override']=old['prompt_override']

def prompt_for(t,s):
 return s.get('prompt_override') or automatic_prompt(t,s)

def automatic_prompt(t,s):
 import tour
 if tour.enabled(t):return tour.prompt(t,s)
 scene=scene_context(t).get('description',t['scene'])
 visual=(f'人物参考视频只用于人物身份、五官、发型、年龄、神态、动作与表情。不要沿用参考视频原有的服装、背景、家具或灯光；这些元素必须按本任务重新设置。目标服装：{t["wardrobe"]}。目标场景：{scene}。先完成目标换装与换景，再在新服装和新场景中口播。目标场景的家具、陈设与自然景物按真实用途、尺度和空间关系摆放，背景有适度生活细节，不简化成空白墙或过度虚化；机位中自然可见的元素保持可辨认，不为展示清单把所有物件堆到人物两侧或搬到镜头前。人物与家具、地面和背景有正确接触、遮挡和景深，装饰不遮脸，不添加描述之外的杂物。参考画面与文字描述冲突时，服装和场景以这里的目标描述为准。' if s['index']==1 else '')
 if s['index']>1:visual=anchor_prompt(t)
 else:visual+='服装与场景必须呈现真实拍摄质感，不把参考图当平面背景贴图。按目标场景指定的坐姿或站姿口播。若为外景，不自动加办公桌、书架或室内布景；选取相对安静的固定位置，避开贴身路人和车辆穿行，不添加可读招牌。'
 from tour_life import emphasis
 from tour_sound import voice
 camera=camera_prompt(t,continuation=s['index']>1)+performance_prompt(t)+environment_prompt(t,continuation=s['index']>1)+emphasis(t,s)+voice()
 rate=weighted_count(s['text'])/s['duration']
 pacing=f'本段口播节奏约{rate:.2f}字/秒，均匀自然地在{s["duration"]}秒内说完本段台词；不抢读、不拖慢、不增删台词。连续自然地说话，逗号处只作短促换气，句号处自然短停；不要每句话都停顿一两秒，不用拖长字音或无声等待填满时长。开头及时开口，末句必须完整说完，末字收音后才结束画面，禁止未说完就截断。各段保持接近的语速，自然衔接。音色参考不决定台词或语速。'
 ending='结尾自然收声，闭嘴短暂停留。' if s['index']==len(t['segments']) else '本段最后一句必须完整念完并自然收声，再结束画面；下一整句留到下一段开头，不跨段截断一句话，不抢读下一段台词，不用长停顿凑满30秒。'
 if s['index']<len(t['segments']):
  ending+='末句说话过程中逐渐收小手势，完整说完时顺势收稳动作，最后约0.3秒不启动新手势、不快速转头，手部稳定在自然位置、呼吸正常，避免尾帧处手指仍在快速移动；不额外添加台词或长静默。'
  if s['index']>1:ending+='只在末句自然收声时，在不突变、不强行摆拍的前提下，自然回到第一段尾帧的头部、肩线与双手附近位置，为统一画面基准的后续段留出衔接；这不是整段维持参考姿态，不要提前靠回椅背等待，不循环摆姿势。'
 result=f'生成{s["duration"]}秒9:16竖屏真人纯口播，这是长视频第{s["index"]}段。{visual}{camera}{realism_prompt(t)}音色参考只参考音色、口音和说话习惯，不复述音频内容，不使用对标视频的音色。下列台词逐字完整说出，不增删、不跳句，人物嘴型与发音同步。{clean_output_prompt(t)}{pacing}台词：“{s["text"]}”{ending}'
 from prompt_budget import compact
 return compact(result,protected=(s['text'],t.get('wardrobe',''),scene,t.get('scene','')))

def create_task(b):
 c=settings();tid=uuid.uuid4().hex[:12];(DATA/'tasks'/tid).mkdir()
 t={'id':tid,'name':str(b.get('name') or '新的口播视频')[:80],'created':time.strftime('%Y-%m-%d %H:%M:%S'),'status':'draft','script':b.get('script',''),'wardrobe':b.get('wardrobe') or c['wardrobe'],'scene':b.get('scene') or c['scene'],'speed':float(b.get('speed',c['speed'])),'segment_seconds':int(b.get('segment_seconds',c['segment_seconds'])),'budget':int(b.get('budget',c['budget'])),'assets':{},'segments':[],'spent':0,'events':[],'watermark_confirmed':False,'generation_authorized':False,'output':None}
 if t['budget']<1:raise ValueError('积分上限必须大于0')
 t.update(duration_source=b.get('duration_source','auto'),expected_seconds=b.get('expected_seconds'),segment_seconds=30)
 t['shooting_mode']=shooting_mode(b.get('shooting_mode'))
 import tour
 t.update(tour.values({},b))
 if t['script'].strip():plan_task(t)
 save_task(t);return t
def ffmpeg():
 import imageio_ffmpeg
 return imageio_ffmpeg.get_ffmpeg_exe()

def calibrate_pace(tid,apply_speed=False):
 try:
  t=get_task(tid)
  from speech_review import measure_reference_pace
  profile=measure_reference_pace(task_dir(tid)/t['assets']['voice'],ffmpeg(),settings()['voice_model'],DATA/'models')
  t=get_task(tid);t['pace_profile']=profile;t['status']='draft'
  if apply_speed:
   t['speed']=profile['speed']
   if t['script'].strip():plan_task(t)
  save_task(t)
  log(tid,f'参考音频测得约{profile["speed"]}字/秒；当前口播按{t["speed"]}字/秒规划。音频内容不作为台词。')
 except Exception as e:
  update_task(tid,status='draft');log(tid,'参考语速未校准，继续使用当前语速：'+str(e))
def media_process(command,timeout):
 # FFmpeg must not inherit a transient launcher's console on Windows.
 flags=(subprocess.CREATE_NO_WINDOW|subprocess.CREATE_NEW_PROCESS_GROUP) if os.name=='nt' else 0
 for attempt in range(2):
  r=subprocess.run(command,stdin=subprocess.DEVNULL,capture_output=True,timeout=timeout,creationflags=flags)
  if r.returncode&0xffffffff!=0xC000013A or attempt:return r

def run_media(args):
 r=media_process([ffmpeg(),'-nostdin','-hide_banner','-y','-v','error',*map(str,args)],timeout=1800)
 if r.returncode:
  detail=r.stderr.decode('utf8','replace').strip()[-1500:] or '未返回错误文字'
  if r.returncode&0xffffffff==0xC000013A:detail='本地处理进程被系统或控制台中断，隔离重试后仍未完成；已有分段已保留，可只合成已有片段。'+detail
  raise RuntimeError(f'本地视频处理失败，退出码{r.returncode}（0x{r.returncode&0xffffffff:08X}）：{detail}')
def extract_tail(tid):
 t=get_task(tid);p=task_dir(tid);source=p/t['segments'][0]['file'];size=media_size(source)
 if size[0]<720 or size[1]<1280:raise ValueError(f'第一段实际为{size[0]}×{size[1]}，达不到720P尾帧要求。请导入720P首段，或点“在当前任务重新制作”从720P首段开始；不会自动重做已付费视频')
 dst=p/'第一段尾帧.png'
 meta=p/'第一段尾帧来源.json'
 signature=hashlib.sha256(source.read_bytes()).hexdigest()
 def valid_png(path):
  import struct
  try:
   head=path.read_bytes()[:24]
   return head[:8]==b'\x89PNG\r\n\x1a\n' and head[12:16]==b'IHDR' and struct.unpack('>II',head[16:24])==size
  except (OSError,struct.error):return False
 if meta.exists() and valid_png(dst):
  try:
   cached=read_json(meta)
   if cached.get('source_sha256')==signature and cached.get('image_sha256')==hashlib.sha256(dst.read_bytes()).hexdigest():return dst
  except (OSError,ValueError):pass
 # Reverse only the final second to select the actual final decoded frame.
 # No scale filter or screenshot: PNG keeps the source frame dimensions.
 tmp=p/('尾帧处理中-'+uuid.uuid4().hex+'.png')
 try:
  for attempt in range(2):
   try:
    run_media(['-threads','1','-filter_threads','1','-sseof','-1','-i',source,'-vf','reverse','-frames:v','1','-threads','1',tmp])
    if not valid_png(tmp):raise RuntimeError('尾帧图片校验失败，未获得与首段尺寸相同的PNG图片')
    break
   except RuntimeError as error:
    if attempt:raise RuntimeError('首段尾帧提取失败，未上传或提交生成：'+str(error)) from error
  os.replace(tmp,dst)
  write_json(meta,{'source_sha256':signature,'image_sha256':hashlib.sha256(dst.read_bytes()).hexdigest(),'width':size[0],'height':size[1]})
 finally:tmp.unlink(missing_ok=True)
 return dst

def media_size(path):
 r=media_process([ffmpeg(),'-hide_banner','-i',str(path)],timeout=30)
 text=r.stderr.decode('utf8','replace')
 match=re.search(r'Video:[^\r\n]*?\b(\d{2,5})x(\d{2,5})\b',text)
 if not match:raise ValueError('无法读取视频画面尺寸，请检查视频文件')
 return tuple(map(int,match.groups()))
def review_segment(tid,index):
 t=get_task(tid);s=t['segments'][index]
 if s.get('speech_check',{}).get('status') in ('passed','confirmed'):return
 if not s.get('file'):raise ValueError('本段还没有视频')
 previous_status=t['status'];update_task(tid,status='reviewing')
 log(tid,f'正在本地检查第{index+1}段台词完整性与停顿，不会重新提交生成。')
 try:
  from speech_review import review_file
  import re
  # Honor the recorded timing of old clips; new prompts start with speech.
  activity=re.search(r'【先动作后讲话】开头0—([34])秒',s.get('prompt',''))
  extra={'opening_activity_seconds':int(activity[1])} if activity else {}
  check=review_file(task_dir(tid)/s['file'],s['text'],ffmpeg(),settings()['voice_model'],DATA/'models',**extra)
 except Exception as e:
  check={'status':'review','reasons':['本地口播检查未完成，请试听确认：'+str(e)]}
 # Advisory only. Prosody differs between lines and does not identify a speaker.
 if check.get('median_pitch_hz') and t.get('assets',{}).get('voice'):
  try:
   from speech_review import voiced_pitch,pitch_notice
   import numpy as np
   first=t['segments'][0].get('speech_check',{})
   reference=first.get('reference_pitch_hz')
   if not reference:
    pcm=media_process([ffmpeg(),'-v','error','-i',str(task_dir(tid)/t['assets']['voice']),'-t','36','-vn','-ac','1','-ar','16000','-f','f32le','-'],timeout=60)
    if pcm.returncode==0:reference=voiced_pitch(np.frombuffer(pcm.stdout,dtype='<f4'),16000)
   check['reference_pitch_hz']=reference
   check['voice_notice']=pitch_notice(check['median_pitch_hz'],reference,first.get('median_pitch_hz') if index else None)
   if check['voice_notice']:log(tid,'第'+str(index+1)+'段：'+check['voice_notice'])
  except (OSError, ValueError, subprocess.TimeoutExpired):
   check['voice_notice']='本次未能测量参考音区，可播放片段与音色参考对比。'
 t=get_task(tid);t['segments'][index]['speech_check']=check
 t['segments'][index]['status']='complete' if check['status']=='passed' else 'review'
 t['status']=previous_status if check['status']=='passed' else 'review'
 write_json(task_dir(tid)/f'第{index+1:02d}段口播检查.json',check);save_task(t)
 if check['status']!='passed':raise RuntimeError(f'第{index+1}段需要试听：'+'；'.join(check['reasons'])+'。原视频已保留，确认完整后可点击“已试听，确认本段完整”，否则请手动重新生成或导入修正视频')
 log(tid,f'第{index+1}段通过本地口播初筛，仍建议试听检查口型与音色。')

def export_finished(tid):
 t=get_task(tid)
 if not t.get('output'):raise ValueError('本任务还没有合并好的完整视频')
 folder=task_dir(tid).resolve();source=(folder/t['output']).resolve()
 if not source.is_relative_to(folder) or not source.is_file():raise ValueError('完整视频文件不存在')
 completed_at=time.localtime()
 dated_folder=FINISHED/(time.strftime('%m-%d',completed_at)+'-AI-陈')
 dated_folder.mkdir(parents=True,exist_ok=True)
 name=re.sub(r'[<>:"/\\|?*\x00-\x1f]','_',str(t.get('name') or '口播视频'))[:60].strip(' .') or '口播视频'
 stamp=time.strftime('%Y%m%d-%H%M%S',completed_at);destination=dated_folder/f'{name}_{tid}_{stamp}.mp4'
 # Exclusive creation preserves any existing exported video, even when two
 # exports occur within the same second. Keep task sources for later resume.
 while True:
  try:stream=destination.open('xb');break
  except FileExistsError:destination=dated_folder/f'{name}_{tid}_{stamp}_{uuid.uuid4().hex[:8]}.mp4'
 try:
  with source.open('rb') as src,stream:shutil.copyfileobj(src,stream)
  with source.open('rb') as src,destination.open('rb') as dst:
   if hashlib.file_digest(src,'sha256').digest()!=hashlib.file_digest(dst,'sha256').digest():raise RuntimeError('成片复制校验失败，任务目录中的原视频保留')
 except Exception:
  destination.unlink(missing_ok=True);raise
 update_task(tid,finished_file=str(destination))
 log(tid,'完整视频已保存到成片文件夹：'+str(destination))
 return destination

def assembly_source(folder,segment):
 from jimeng_brand import prepare_download,region_scores
 source=folder/segment['file']
 scores=region_scores(ffmpeg(),source)
 if scores.max()<=.27:return source
 # Older downloads and imported clips may still carry the original brand.
 target=folder/(source.stem+'-合成用去标志-'+uuid.uuid4().hex[:8]+'.mp4')
 prepare_download(ffmpeg(),source,target)
 return target

def assemble(tid):
 t=get_task(tid)
 if not t['segments'] or any(not s.get('file') for s in t['segments']):raise ValueError('所有分段都有视频后才能合成')
 for i in range(len(t['segments'])):review_segment(tid,i)
 t=get_task(tid)
 folder=task_dir(tid);args=[]
 update_task(tid,status='assembling');log(tid,'正在本地合成已有分段，不提交即梦、不消耗积分。分段原文件保持完整。')
 for s in t['segments']:args+=['-i',assembly_source(folder,s)]
 width,height=(720,1280) if media_size(folder/t['segments'][0]['file'])[0]>=720 else (480,854)
 n=len(t['segments']);f=';'.join(f'[{i}:v]scale={width}:{height}:force_original_aspect_ratio=decrease:flags=lanczos,pad={width}:{height}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=24,setpts=PTS-STARTPTS[v{i}];[{i}:a]aresample=44100,asetpts=PTS-STARTPTS[a{i}]' for i in range(n))
 f+=';'+''.join(f'[v{i}][a{i}]' for i in range(n))+f'concat=n={n}:v=1:a=1[v][a]';out=folder/'完整口播视频.mp4'
 temporary=folder/('成片处理中-'+uuid.uuid4().hex+'.mp4')
 try:
  run_media(['-filter_complex_threads','2',*args,'-filter_complex',f,'-map','[v]','-map','[a]','-c:v','libx264','-threads','2','-preset','fast','-crf','18','-c:a','aac','-b:a','192k','-movflags','+faststart',temporary])
  log(tid,'分段合成完成，正在完整解码检查成片；检查通过后保存到日期文件夹。')
  run_media(['-i',temporary,'-f','null','-'])
  from jimeng_brand import region_scores
  if region_scores(ffmpeg(),temporary).max()>.27:raise ValueError('合成后右下角标志抽检未通过，已暂停导出')
  if out.exists():out=folder/('完整口播视频-'+uuid.uuid4().hex[:8]+'.mp4')
  os.replace(temporary,out)
 finally:temporary.unlink(missing_ok=True)
 update_task(tid,output=out.name)
 export_finished(tid)
 with LOCK:
  final=get_task(tid);final.pop('remake_index',None);final['status']='complete';save_task(final)
 log(tid,'全部分段已合成，完整解码检查通过。请播放检查台词、音色、口型和接缝。')
def transcribe(tid):
 tracker=None
 try:
  t=get_task(tid);p=task_dir(tid)/t['assets']['benchmark']
  if t['spent'] or any(s.get('file') for s in t['segments']):raise ValueError('已有生成记录，请先点击“在当前任务重新制作”，再提取文案')
  from transcription import recognize
  from transcription_progress import ProgressTracker
  def publish_progress(record):
   values={'transcribe_stage':record['message'],'transcribe_progress':record}
   if record['stage']=='complete':values['status']='draft'
   elif record['stage']=='failed':values['status']='attention'
   update_task(tid,**values)
  tracker=ProgressTracker(publish_progress,t.get('transcribe_progress') if t.get('transcribe_progress',{}).get('stage')=='queued' else None)
  model_name=t.get('transcribe_model','medium');keywords=t.get('transcribe_keywords','')
  update_task(tid,status='transcribing')
  tracker.update('extracting','正在提取视频音轨')
  log(tid,'正在用FFmpeg提取音轨，绕过不兼容的视频解码接口。')
  import numpy as np
  result=media_process([ffmpeg(),'-v','error','-i',str(p),'-vn','-ac','1','-ar','16000','-f','f32le','-'],timeout=600)
  if result.returncode:raise RuntimeError('无法读取视频音轨：'+result.stderr.decode('utf8','replace')[-500:])
  audio=np.frombuffer(result.stdout,dtype=np.float32).copy()
  if len(audio)==0:raise RuntimeError('视频中没有可识别的音轨')
  report=recognize(audio,DATA/'models',model_name,keywords,tracker.update)
  from transcript_punctuation import restore
  tracker.update('saving','人声识别完成，正在用本地中文断句模型整理标点；不会改写字词',processed_seconds=report['duration'],total_seconds=report['duration'],percent=99)
  report=restore(report,t['speed'],resegment=True)
  tracker.update('saving','文字识别完成，正在备份文案、整理校对信息并保存',processed_seconds=report['duration'],total_seconds=report['duration'],percent=99)
  t=get_task(tid);previous=t.get('script','');backup=None
  if previous.strip():
   backup='重新识别前文案_'+time.strftime('%Y%m%d-%H%M%S')+'_'+uuid.uuid4().hex[:6]+'.txt'
   (task_dir(tid)/backup).write_text(previous,encoding='utf8')
  report['previous_script_backup']=backup
  t.update(script=report['text'],benchmark_duration=report['duration'],status='transcribing',transcription=report,
           transcribe_stage=f'文案提取完成，已填入下方；{report["review_count"]}句建议回听。请校对后再生成。')
  try:plan_task(t)
  except ValueError as error:
   # Recognition succeeded even if missing punctuation makes a whole
   # sentence too long. Preserve the transcript and let the user fix it.
   t['segments']=[];t.pop('timing',None);t['planning_error']=str(error)
   t['transcribe_stage']+=' 分段待调整：'+str(error)
  write_json(task_dir(tid)/'文案识别校对.json',report)
  (task_dir(tid)/'提取文案.txt').write_text(report['text'],encoding='utf8')
  save_task(t)
  log(tid,'提取完成，已使用'+model_name+'模型；原始识别与回听时间点已保存。'+('重识别前文案已单独备份。' if backup else '')+'请重点校对人名、同音词和数字。')
  tracker.update('complete',t['transcribe_stage'],processed_seconds=report['duration'],total_seconds=report['duration'],percent=100)
 except Exception as e:
  if tracker:tracker.update('failed',f'提取失败：{e}')
  update_task(tid,status='attention',transcribe_stage=f'提取失败：{e}')
  log(tid,f'提取未完成：{e}')
