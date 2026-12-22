"""Pick unique, pre-screened local clips for a book; never use arbitrary reference videos."""
from collections import Counter
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from functools import lru_cache
from statistics import median
import random
import re
import subprocess
import threading

import engine

# Portable editions discover only clips intentionally placed in this library.
import hashlib
import os
import stat
import json
LIBRARY=Path(__file__).resolve().parents[1]/'自动选镜素材'
LIBRARIES={'local':LIBRARY}
CATEGORIES={
    '开场':('hook',), '猫咪':('cat','pet','hook'), '狗狗':('dog','pet','hook'),
    '封面':('cover','bookface','booktitle'), '翻书':('flip',), '内页':('page',),
    '手机':('phone',), '键盘':('keys',), '拍摄':('camera',), '生活':('life',),
    '猫抓板':('scratch','play'), '饮水':('drink',), '玩具':('play',), '猫粮':('catfood',),
    '狗粮':('dogfood',), '宠物窝':('bed',), '冰垫':('cool',), '牵引绳':('harness','walk'),
    '扣带':('buckle','harness'), '打包':('packing','shipping'), '快递':('conveyor','shipping')}
_SKIP=stat.FILE_ATTRIBUTE_HIDDEN|stat.FILE_ATTRIBUTE_SYSTEM|stat.FILE_ATTRIBUTE_REPARSE_POINT

def _plain(path):
    try:return not (path.lstat().st_file_attributes & _SKIP) and not path.name.startswith(('.', '~', '$'))
    except OSError:return False

def local_files(bid=None,cancel=lambda:False):
    if not _plain(LIBRARY):return
    bases=[LIBRARY]
    by_book=LIBRARY/'按书分组'
    if _plain(by_book):
        if bid:bases.append(by_book/bid)
        else:
            try:bases.extend(p for p in by_book.iterdir() if re.fullmatch('[0-9a-f]{16}',p.name))
            except OSError:pass
    for base in bases:
        if not _plain(base):continue
        for label,tags in CATEGORIES.items():
            directory=base/label
            if not _plain(directory):continue
            for root,dirs,files in os.walk(directory,followlinks=False):
                if cancel():return
                dirs[:]=sorted(d for d in dirs if _plain(Path(root)/d))
                for filename in sorted(files):
                    if cancel():return
                    if not filename.lower().endswith('.mp4'):continue
                    src=Path(root)/filename
                    if not _plain(src):continue
                    try:
                        info=src.stat()
                        if not stat.S_ISREG(info.st_mode) or not 0<info.st_size<=300000000:continue
                        if not src.resolve().is_relative_to(LIBRARY):continue
                    except OSError:continue
                    yield src,info,label+' '+src.stem[:120],tags

@lru_cache(maxsize=8192)
def _probe_local(ffprobe,src,stamp,size):
    try:
        args=[ffprobe,'-v','error','-protocol_whitelist','file,pipe','-select_streams','v:0','-show_entries',
              'stream=width,height,duration:format=duration','-of','json',str(src)]
        info=json.loads(subprocess.run(args,capture_output=True,check=True,timeout=8,stdin=subprocess.DEVNULL,
                        creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0)).stdout)
        v=info['streams'][0];duration=float(v.get('duration') or info['format']['duration'])
        if not (duration>=.5 and v['width']>=300 and v['height']>=300):return None
        # File copies in different categories should not become separate shots.
        with src.open('rb') as handle:
            sample=handle.read(65536)
            if size>65536:
                handle.seek(max(0,size-65536));sample+=handle.read(65536)
        take=hashlib.sha256(size.to_bytes(8,'little')+sample).hexdigest()[:24]
        return min(duration,15.),take
    except (ValueError,KeyError,TypeError,IndexError,OSError,subprocess.SubprocessError):return None

def _local_candidates(conf,bid,cancel,progress):
    queue=[];result=[]
    for src,info,label,tags in local_files(bid,cancel):
        queue.append((src,info.st_mtime_ns,info.st_size,label,tags))
        if len(queue)>=30000:break
    if not queue:return []
    def probe(row):
        if cancel():return None
        src,stamp,size,label,tags=row
        valid=_probe_local(conf['ffprobe'],src,stamp,size)
        if not valid:return None
        length,take=valid
        rel=src.relative_to(LIBRARY).as_posix()
        return (dict(key=take,library='local',file=rel,label=label,tags=list(tags),start=0.,length=length,lead=.05),src)
    with ThreadPoolExecutor(max_workers=3) as pool:
        for i in range(0,len(queue),32):
            if cancel():raise ValueError('已停止自动出片。')
            result.extend(x for x in pool.map(probe,queue[i:i+32]) if x)
            if len(queue)>32:progress('读取自动选镜素材',done=min(len(queue),i+32),total=len(queue),unit='条')
    return result

LOCK=threading.Lock()
# Jobs share the Studio process. Never persist footage from cancelled exports.
_pending={}  # job folder -> (book id, batch id, ordered (take, source path, intro) triples)


def _reserve(folder,bid,batch,takes,scenes,rate,items,sources=()):
    # Keep the timeline order even when a bad clip is replaced on a retry.
    # Called only under LOCK: cancelled jobs never enter the persistent history.
    rows=[(i,takes[c['key']],src) for i,src,c,*_ in items]
    rows.extend((s['scene'],takes[s['key']],Path(s['source'])) for s in sources)
    rows.sort(key=lambda r:r[0])
    _pending[folder]=(bid,batch,[(take,src,scenes[i]['from']<5*rate) for i,take,src in rows])


def _history(folder,bid):
    return folder.parent/'.book-studio'/bid/'footage-history.json'


def _recent(folder,bid):
    try:
        history=engine.read(_history(folder,bid))
        if isinstance(history,list):return [r for r in history if isinstance(r,dict) and isinstance(r.get('keys'),list)]
    except (OSError,ValueError):pass
    return []


def commit(folder,sources):
    with LOCK:
        pending=_pending.pop(folder,None)
        if not sources:return
        bid=sources[0]['bookId']
        if not re.fullmatch('[0-9a-f]{16}',bid):raise ValueError('无效的图书编号')
        rows=[r for r in _recent(folder,bid) if r.get('job')!=folder.name]
        keys=[s['key'] for s in sources]
        batch=pending[1] if pending else ''
        intro=[key for key,shot in zip(keys,pending[2]) if shot[2]] if pending else keys[:3]
        rows.append({'job':folder.name,'keys':keys,'batch':batch,'intro':intro})
        engine.write(_history(folder,bid),rows[-64:])


def release(folder):
    with LOCK:_pending.pop(folder,None)


def _choices(s):
    k=s['kind']; t=s.get('speechText') or s['text']
    if k in ('page','focus','proof'):return []
    if k=='end':return ['cover']
    # Physical subjects take precedence over the generic illustration backdrop.
    # A leash is a context shot for a harness, never a demonstration of a shoelace.
    if k=='book' and s.get('cta')=='store':return ['cover','flip']
    if k in ('book','hook') and re.search('AI宠物经济|书名|这本书叫',t,re.I):return ['booktitle','bookface','cover']
    if k=='book' and re.search('两种卖法|两种卖货模式',t):return ['bookface','cover']
    if re.search('猫抓板|抓沙发|磨爪|挠沙发',t):return ['scratch']
    if k=='hook' and s.get('subject')=='dog' and re.search('鞋带|胸背带|胸围|软尺',t):return ['walk','harness']
    if re.search('胸背带|牵引绳|狗绳',t) and not re.search('尺码表|尺码图|量一圈|用软尺|用鞋带',t):return ['buckle','harness']
    if re.search('贴面?单|打包发货|一件代发|找厂家.{0,4}代发|厂家.{0,3}代发',t):return ['packing','shipping']
    if re.search('快递|传送带|物流|厂家.{0,4}(?:寄|发货)|寄给顾客',t) and not re.search('查询|查物流|单号|填入|运费|费用',t):return ['conveyor','shipping']
    if k=='hook' and s.get('subject')=='dog':return ['dog']
    if s.get('explain'):
        if s['explain'][2] in ('dog','ruler','lace'):return ['page','life','phone']
        return ['keys','camera','page','phone'] if re.search('镜头|拍|原图|场景|动作|构图|口播',str(s['explain'])) else ['page','phone','keys','life']
    if not t:return ['phone','hook','pet']
    if re.search('除味喷雾|喷头|瓶身|胸背带|量胸围|尺码表|软尺|鞋带|直尺|一件代发|平台费用|选品广场|运费',t):return []
    if re.search('小狗|狗狗|幼犬|两只狗',t) and not re.search('狗粮|猫|饮水|狗窝|玩具|拍摄',t):return ['dog']
    if re.search('小猫|猫咪|猫趴',t) and not re.search('猫粮|狗|饮水|猫窝|玩具|拍摄',t):return ['cat']
    if k=='hook':return ['cover','flip'] if re.search('这本书|一本书|翻开',t) else ['hook','play','pet']
    if k=='book':
        if re.search('翻|厚|彩色|图片|图文|印刷|两百|200|多页',t):return ['flip','page']
        if re.search('是一本|书名|带回|左下角|一本书|这本书叫|AI宠物经济',t):return ['cover']
        return ['page','flip','cover'] if re.search('照着|教|操作|详细|看书|步骤|内容|示例|流程|书里',t) else ['flip','cover','page']
    if re.search('书给卖|卖的是书|一本书|书卖出去',t):return ['cover','flip']
    if re.search('猫粮|喂猫',t):return ['catfood','pet']
    if re.search('狗粮|喂狗',t):return ['dogfood','pet']
    if re.search('饮水|喝水|水壶|出水',t):return ['drink','play']
    if re.search('冰垫|凉垫|怕热',t):return ['cool','bed']
    if re.search('猫窝|狗窝|睡觉',t):return ['bed','pet']
    if re.search('玩具|猫抓|陪玩',t):return ['play','pet']
    if re.search('拍法|同样一个|演示|商品特写',t):return ['drink','play','camera']
    if re.search('拍摄|取景|拍视频|剪辑|镜头',t):return ['camera','keys','phone']
    if k=='ai':return ['keys','phone','page']
    if k in ('phone','review') or re.search('手机|发视频|下单|点击|发布|后台',t):return ['phone','keys','page']
    if re.search('猫猫狗狗|小猫|小狗|狗狗|猫咪',t):return ['hook','pet','play']
    if re.search('普通人|上班|下班|年底|空闲|背景|生活|空余|在家|时间',t):return ['life','phone','pet']
    if re.search('操作|步骤|详细|图解|图文|提示词|划线|文字|理论|易懂|免费|工具',t):return ['page','flip']
    if re.search('不懂|不知道|琢磨|难|简单|问题|怎么回事',t):return ['hook','pet']
    if re.search('选品|商品|东西|产品|卖什么',t):return ['play','drink','cool','catfood','dogfood']
    return ['pet','hook','play','bed','drink','cool','catfood','dogfood','camera']


@lru_cache(maxsize=384)
def _motion(ffmpeg,src,stamp,size,begin,length):
    """Native source cadence and changes, shared by jobs; no frames kept after analysis."""
    from PIL import Image, ImageChops
    # Only look inside a curated range. Keep timestamps before any fps conversion:
    # a frame copied by an fps filter is impossible to distinguish from a still.
    w,h=54,96
    args=[ffmpeg,'-hide_banner','-nostdin','-nostats','-v','info','-xerror',
          '-ss',str(begin),'-t',str(min(length,15.0)),'-protocol_whitelist','file,pipe','-threads','1','-i',src,
          '-map','0:v:0','-an','-filter_threads','1','-vf',
          f'scale={w}:{h}:flags=area,format=gray,showinfo=checksum=0',
          '-fps_mode','passthrough','-frames:v','960','-f','rawvideo','-']
    result=subprocess.run(args,capture_output=True,check=True,timeout=20,stdin=subprocess.DEVNULL,
                          creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    stride=w*h;count=len(result.stdout)//stride
    times=[begin+float(t) for t in re.findall(rb'\bpts_time:\s*([-+.0-9eE]+)',result.stderr)[:count]]
    if count<2 or len(times)!=count:raise ValueError('源片缺少可用时间戳')
    delta=[y-x for x,y in zip(times,times[1:])];dt=median(delta)
    if dt<=0:raise ValueError('源片帧序异常')
    native=[Image.frombytes('L',(w,h),result.stdout[k:k+stride]) for k in range(0,len(result.stdout),stride)]
    changes=[]
    for a,b in zip(native,native[1:]):
        hist=ImageChops.difference(a,b).histogram()
        changes.append(sum(i*n for i,n in enumerate(hist))/stride)
    return times,dt,changes


def _window(conf,src,clip,frames,rate,start):
    stat=src.stat()
    times,dt,changes=_motion(conf['ffmpeg'],src,stat.st_mtime_ns,stat.st_size,clip['start'],clip['length'])
    # 60 -> 30: every second real frame. 24/25/29.97 -> 30: use a slightly
    # longer take, then conform it to 30. The editorial duration stays exact.
    step=max(1,round(1/(dt*rate)))
    if not .79<=dt*rate*step<=1.27:raise ValueError('源帧率不适合当前镜头')
    span=(frames-1)*step
    best=None
    for i in range(len(times)-span):
        j=i+span
        if times[j]>=clip['start']+clip['length'] or times[j]-times[i]>(span+1)*dt*1.12:continue
        if any(t<=0 or t>2.12*dt for t in (b-a for a,b in zip(times[i:j],times[i+1:j+1]))):continue
        motion=changes[i:j]
        if not motion:return times[i],step
        typical=median(motion)
        # A step-cut is a large isolated change, unlike a hand flipping a page.
        if max(motion)>max(23.0,3.8*typical):continue
        if step>1:motion=[max(motion[k:k+step]) for k in range(0,len(motion),step)]
        still=max(.135,min(.55,typical*.10));weak=0;run=0;longest=0
        for value in motion:
            if value<still:weak+=1;run+=1;longest=max(longest,run)
            else:run=0
        if weak>len(motion)*.045 or longest>1 or typical<.34:continue
        cost=abs(times[i]-start)*.35+weak*.85+sum(v<.42 for v in motion)/len(motion)*2
        if best is None or cost<best[0]:best=(cost,times[i])
    if best is None:raise ValueError('源片连续动作不足或存在切镜')
    return best[1],step


def _cut(conf,src,dest,frames,rate,start,log,cancel,*,step=None,framing=None):
    cadence=(f"select='not(mod(n,{step}))'," if step and step>1 else '')
    # Reset the per-frame duration too: VFR packets can retain a double duration after setpts.
    cadence+=f'settb=1/{rate},setpts=N,fps={rate}' if step else f'fps={rate}'
    # Catalog framing is relative to the vertical take, not the display window.
    # Crop once in source pixels rather than magnifying a transcoded preview.
    crop=''
    if (isinstance(framing,list) and len(framing)==3 and all(type(v) in (int,float) for v in framing)
            and .63<=framing[0]<=1 and all(0<=v<=1 for v in framing[1:])):
        ratio,x,y=framing
        crop=f',crop=trunc(iw*{ratio}/2)*2:trunc(ih*{ratio}/2)*2:(iw-ow)*{x}:(ih-oh)*{y}'
    vf=cadence+crop+',scale=1080:1920:force_original_aspect_ratio=increase:flags=lanczos,crop=1080:1920,setsar=1'
    seek=max(0,start-.0005) if step else start
    engine.run([conf['ffmpeg'],'-nostdin','-v','error','-xerror','-y','-ss',f'{seek:.6f}',
        '-protocol_whitelist','file,pipe','-threads','2','-i',src,'-map','0:v:0','-an','-map_metadata','-1','-filter_threads','1','-vf',vf,
        '-frames:v',str(frames),'-r',str(rate),'-fps_mode','cfr','-threads','3','-c:v','libx264',
        '-bf','0','-g',str(round(rate)),'-preset','veryfast','-pix_fmt','yuv420p','-crf','15',
        '-video_track_timescale','90000','-movflags','+faststart',dest],log,timeout=75,cancel=cancel)
    stream=engine.media_info(conf,dest)['streams'][0]
    if int(stream.get('nb_frames',0))!=frames:raise ValueError('源片实际时长不足')
    if abs(float(stream.get('start_time',0)))>.0001 or abs(float(stream['duration'])-frames/rate)>.001:
        raise ValueError('裁切帧时间不连续')


def prepare(conf,folder,job,data,scenes,public,progress,cancel):
    bid=job['bookId']
    if not re.fullmatch('[0-9a-f]{16}',bid):return []
    candidates=_local_candidates(conf,bid,cancel,progress)
    if not candidates:return []
    catalog=[c for c,_ in candidates]
    if cancel():raise ValueError('已停止自动出片。')
    rate=data['fps'];batch=job.get('batchId') or ''
    # A source can be filed under multiple categories. A second take with the same
    # camera angle is different, but keep it away from the previous shot of that setup.
    takes={c['key']:c.get('sameTake',c['key']) for c in catalog}
    # Reserve the plan atomically, never network probes, cuts or callbacks.
    with LOCK:
        _pending.pop(folder,None)
        items=_select(folder,bid,job['id'],scenes,rate,candidates,takes,batch=batch)
        if not items:return []
        _reserve(folder,bid,batch,takes,scenes,rate,items)
    try:
        # If a selected source has a jump or too few genuine frames, retry
        # the affected slots only. Never reuse a source reserved for another shot.
        sources=[];used=set();tries=0
        while items:
            tries+=1
            made=_cut_all(conf,folder,bid,rate,scenes,public,progress,cancel,items)
            sources.extend(made);completed={r['scene'] for r in made}
            missing={i for i,*_ in items if i not in completed}
            if not missing or tries>=3:break
            for _,src,c,*_ in items:used.update((src,takes[c['key']]))
            remaining=[(c,src) for c,src in candidates if src not in used and takes[c['key']] not in used]
            with LOCK:
                items=_select(folder,bid,job['id'],scenes,rate,remaining,takes,only=missing,batch=batch)
                _reserve(folder,bid,batch,takes,scenes,rate,items,sources)
        sources.sort(key=lambda r:r['scene'])
        if cancel():raise ValueError('已停止自动出片。')
        with LOCK:
            if sources:_reserve(folder,bid,batch,takes,scenes,rate,(),sources)
            else:_pending.pop(folder,None)
        return sources
    except BaseException:
        release(folder)
        raise


def _select(folder,bid,job_id,scenes,rate,candidates,takes,*,only=None,batch=''):
    rng=random.Random(job_id);items=[];seen=set();counts=Counter()
    # The first shot, other intro shots, and the body are separate pools.
    # A rare close-up later in a film should not exhaust the opening choices.
    history=[r for r in _recent(folder,bid) if r.get('job')!=folder.name]
    recent={};used_batch=Counter();busy=Counter();first=Counter();openers=Counter()
    for age,row in enumerate(reversed(history)):
        same=bool(batch and row.get('batch')==batch)
        keys=row['keys']
        if same:used_batch.update(takes.get(k,k) for k in keys)
        if keys and (same or age<5):
            first[takes.get(keys[0],keys[0])]+=1
            openers.update(takes.get(k,k) for k in row.get('intro',keys[:3]))
        if age<16:
            for key in keys:recent.setdefault(takes.get(key,key),age)
    for other,(book,other_batch,shots) in _pending.items():
        if other==folder or book!=bid or other.parent!=folder.parent:continue
        for pos,(take,src,intro) in enumerate(shots):
            busy.update((take,src))
            if batch and other_batch==batch:used_batch[take]+=1
            if not pos:first.update((take,src))
            if intro:openers.update((take,src))
    used_takes=set();last_look={};last_tag={}
    for index,s in enumerate(scenes):
        if only is not None and index not in only:continue
        choices=_choices(s);frames=s['to']-s['from'];duration=frames/rate
        if not choices:continue
        match_words=re.findall('下班|年底|步骤|选品|工具|封面|厚度|目录|书名|橱窗|开通|翻页|讲解|图解|配图|示例|全彩|AI|第一句|商品|操作|猫|狗',s.get('speechText') or s['text'])
        # Generic pet shots are a fallback when a specific item is named.
        product=choices[0] in ('catfood','dogfood','cool','bed') or choices in (['drink','play'],['play','pet'])
        exact=choices[0] in ('walk','buckle','packing','conveyor','bookface','booktitle')
        def scored():
            for clip,src in candidates:
                key=clip['key'];room=clip['length']-duration
                take=takes[key]
                if src in seen or take in used_takes or room<0:continue
                label=clip['label']
                if choices[0] in ('scratch','dog','cat'):
                    if choices[0] not in clip['tags']:continue
                    tag=choices[0]
                else:tag=next((tag for tag in choices if tag in clip['tags']),None)
                if tag is None:continue
                penalty=0 if len(choices)>5 else choices.index(tag)*3
                if take in recent:penalty+=10-.55*recent[take]
                mismatch=(product or exact) and tag!=choices[0]
                lead=max(first[take],first[src]) if not items and (not only or index==0) else 0
                opening=max(openers[take],openers[src]) if s['from']<rate*5 else 0
                penalty+=12*max(busy[take],busy[src])+7*used_batch[take]
                look=clip.get('framing')
                if look in last_look:
                    seconds=(s['from']-last_look[look])/rate
                    penalty+=max(0,15-seconds)*1.4
                if tag in ('page','flip','cover') and index-last_tag.get(tag,-3)==1:
                    penalty+=4 if len(choices)>1 else 0
                penalty+=counts[tag]*.45
                penalty-=sum(1 if len(word)==1 else 2 for word in set(match_words) if word in clip['label'])
                yield (mismatch,lead,opening,penalty+rng.random()),tag,clip,src,room
        best=min(scored(),key=lambda x:x[0],default=None)
        if not best:continue
        _,tag,clip,src,room=best;seen.add(src);counts[tag]+=1
        used_takes.add(takes[clip['key']]);last_tag[tag]=index
        if clip.get('framing'):last_look[clip['framing']]=s['to']
        jitter=0 if tag in ('walk','buckle') else rng.random()*.24
        start=round(clip['start']+min(room,clip['lead']+jitter),3)
        if tag in ('bookface','booktitle'):tag='cover'
        if tag in ('dog','cat','scratch'):tag=clip['tags'][0]
        items.append((index,src,clip,frames,start,tag))
    return items


def _cut_all(conf,folder,bid,rate,scenes,public,progress,cancel,items):
    shots=public/'shots';shots.mkdir(exist_ok=True)
    def run(item):
        if cancel():raise ValueError('已停止自动出片。')
        index,src,clip,frames,start,tag=item;dst=shots/f'{index:04d}.mp4'
        try:
            start,step=_window(conf,src,clip,frames,rate,start)
            if cancel():raise ValueError('已停止自动出片。')
            _cut(conf,src,dst,frames,rate,start,folder/'book-footage.log',cancel,step=step,framing=clip.get('focusCrop'))
        except (ValueError,OSError,subprocess.SubprocessError,IndexError,KeyError):
            if cancel():raise ValueError('已停止自动出片。')
            dst.unlink(missing_ok=True);return None
        rel=dst.relative_to(public).as_posix();scenes[index]['video']=rel
        return dict(bookId=bid,key=clip['key'],scene=index,source=str(src),start=round(start,6),frames=frames,cadence=step,
                    file=rel,category=tag,label=clip['label'])
    sources=[]
    with ThreadPoolExecutor(max_workers=3) as pool:
        jobs=[pool.submit(run,item) for item in items]
        for completed,future in enumerate(as_completed(jobs),1):
            src=future.result()
            if src:sources.append(src)
            progress('检查连续动作并裁切高清实拍',done=completed,total=len(items),unit='段')
    return sorted(sources,key=lambda x:x['scene'])
