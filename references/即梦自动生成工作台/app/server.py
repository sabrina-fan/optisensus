import sys,os
from pathlib import Path
from studio_release import fingerprint
BOOT_RELEASE=fingerprint()
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'runtime'/'browser-packages'))
from core import *
from browser_worker import worker
from credit_estimate import estimate_credits,pricing_observations
import asset_library
import task_store
import appearance
from task_restart import RestartManager,recover_interrupted
restart_manager=RestartManager(worker)
import secrets,mimetypes,urllib.parse,shutil
import tour
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
TOKEN=secrets.token_urlsafe(32)
HOST='127.0.0.1';PORT=int(os.environ.get('JIMENG_AUTO_PORT','18766'))
ACTIVE={'running','reviewing','assembling','transcribing','calibrating'}
TASK_UPLOADS=set()
ACTIVE_POSTS=0
RESTARTING=False
def editable(t):
 if t['status'] in ACTIVE:raise ValueError('任务正在执行，请先停止')
 if t.get('restart_request',{}).get('status') in ('stopping','copying'):raise ValueError('正在停止并准备重新生成，请等待完成')
def safe_file(tid,name):
 p=(task_dir(tid)/name).resolve()
 if not p.is_relative_to(task_dir(tid).resolve()) or not p.is_file():raise ValueError('文件不存在')
 return p
@asset_library.synchronized
def use_library(t,libid):
 meta=asset_library.read(DATA,libid)
 if not asset_library.ready(DATA,meta):raise ValueError('该素材还缺少人物视频或音色音频')
 if t['spent'] or any(s.get('file') for s in t['segments']):raise ValueError('已有生成结果，请先点击“在当前任务重新制作”，再更换人物')
 for role,name in meta['assets'].items():
  src=asset_library.safe_file(DATA,libid,name);dest=('人物参考' if role=='person' else '音色参考')+src.suffix.lower()
  shutil.copy2(src,task_dir(t['id'])/dest);t['assets'][role]=dest
 t['library_id']=libid;t['library_name']=meta['name'];t['asset_revision']=secrets.token_hex(8);t.pop('pace_profile',None)
 if meta.get('pace_profile'):t['pace_profile']=meta['pace_profile']
 if not t['segments'] and t['script'].strip():plan_task(t)
 t.pop('preflight',None)
 save_task(t);return t

def start_assembly(tid):
 update_task(tid,status='assembling')
 def work():
  try:assemble(tid)
  except Exception as e:update_task(tid,status='attention');log(tid,str(e))
 threading.Thread(target=work,daemon=True).start()

def finish_remake_import_or_review(task):
 index=task.get('remake_index')
 if index is None or not task['segments'][index].get('file'):return
 if all(s.get('file') for s in task['segments']):
  start_assembly(task['id'])
 else:
  task.pop('remake_index',None);task['status']='draft';save_task(task)

class Handler(BaseHTTPRequestHandler):
 def log_message(self,*args):pass
 def json(self,obj,status=200):
  if isinstance(obj,dict) and 'id' in obj and 'segments' in obj:
   import unified_save
   obj=obj|{'editor_revision':unified_save.revision(obj)}
   import tour_pacing,tour_continuity,tour_ending,tour_performance
   from tour_shot_route import frozen
   obj=obj|{'credit_estimate':estimate_credits(obj,observations=pricing_observations(obj,DATA)),'shot_summary':tour_pacing.summary(obj) if tour.enabled(obj) else None,'segments':[
    s|{'editable_prompt':prompt_for(obj,s)} if frozen(s) else s|{'prompt':prompt_for(obj,s)}
    for s in obj['segments']]}
   if tour.enabled(obj):
    obj['segments']=[
     s if frozen(s) else s|{'ending_plan':tour_ending.plan(obj,s),'motion_beats':tour_continuity.beats(obj,s),
      'cut_view_plan':tour_continuity.cut_views(obj,s),'performance_plan':tour_performance.plan(s),
      'tour':s['tour']|{'action':tour_ending.action(obj,s),'shots':tour.shot_rows(obj,s,None)}}
     for s in obj['segments']]
  b=json.dumps(obj,ensure_ascii=False).encode();self.send_response(status);self.send_header('Content-Type','application/json; charset=utf-8');self.send_header('Cache-Control','no-store');self.send_header('Content-Length',str(len(b)));self.end_headers();self.wfile.write(b)
 def guard(self):
  if self.headers.get('Host') not in (f'{HOST}:{PORT}',f'localhost:{PORT}'):raise ValueError('只允许本机访问')
 def do_GET(self):
  try:
   self.guard();url=urllib.parse.urlparse(self.path);q=urllib.parse.parse_qs(url.query)
   if url.path=='/api/version':self.json({'release':BOOT_RELEASE,'app_root':str(ROOT)});return
   if url.path=='/api/state':
    tasks=[]
    for p in (DATA/'tasks').glob('*/task.json'):
     try:
      t=read_json(p);tasks.append({k:t.get(k) for k in ('id','name','status','created','updated','spent','budget','output','production_mode')})
     except Exception:pass
    library=[]
    for p in (DATA/'library').glob('*/template.json'):
     try:
      item=json.loads(p.read_text('utf8'));item['ready']=asset_library.ready(DATA,item);library.append(item)
     except Exception:pass
    self.json({'settings':settings(),'tasks':sorted(tasks,key=lambda t:t.get('updated',''),reverse=True),'task_trash':task_store.trash_items(DATA),'library':library,'library_trash':asset_library.trash_items(DATA),'browser':worker.state,'busy':worker.busy,'data_dir':str(DATA),'styles':json.loads((ROOT/'app/style_assets/catalog.json').read_text('utf8'))});return
   if url.path=='/api/task':self.json(get_task(q['id'][0]));return
   if url.path=='/api/editor-draft':
    import editor_draft
    self.json({'draft':editor_draft.read(q['id'][0])});return
   if url.path=='/api/tour-catalog':self.json(tour.catalog(get_task(q['id'][0]) if q.get('id') else None));return
   if url.path in ('/task-sidebar.js','/transcription-ui.js','/appearance-ui.js','/restart-ui.js','/tour-ui.js','/tour-look-ui.js','/editor-draft.js','/unified-save.js'):
    content=(ROOT/'app'/url.path.lstrip('/')).read_bytes();self.send_response(200);self.send_header('Content-Type','text/javascript; charset=utf-8');self.send_header('Cache-Control','no-store');self.send_header('Content-Length',str(len(content)));self.end_headers();self.wfile.write(content);return
   if url.path.startswith(('/media/','/library-media/','/assets/styles/')):
    parts=url.path.split('/',3)
    if url.path.startswith('/library-media/'):p=asset_library.safe_file(DATA,parts[2],urllib.parse.unquote(parts[3]))
    elif url.path.startswith('/assets/styles/'):
     name=urllib.parse.unquote(parts[3])
     if not re.fullmatch(r'[a-z0-9_-]+\.svg',name):raise ValueError('样式图地址无效')
     p=ROOT/'app/style_assets'/name
     if not p.is_file():raise ValueError('样式图不存在')
    else:p=safe_file(parts[2],urllib.parse.unquote(parts[3]))
    size=p.stat().st_size
    start=0;end=size-1;partial=False
    r=self.headers.get('Range','')
    if r:
     m=re.fullmatch(r'bytes=(\d+)-(\d*)',r)
     if not m:self.send_error(416);return
     start=int(m[1]);end=min(int(m[2]) if m[2] else end,end);partial=True
     if start>end:self.send_error(416);return
    self.send_response(206 if partial else 200);self.send_header('Cache-Control','no-store');self.send_header('Content-Type',mimetypes.guess_type(p.name)[0] or 'application/octet-stream');self.send_header('Accept-Ranges','bytes');self.send_header('Content-Length',str(end-start+1))
    if partial:self.send_header('Content-Range',f'bytes {start}-{end}/{size}')
    self.end_headers()
    with p.open('rb') as f:
     f.seek(start);remaining=end-start+1
     while remaining:
      b=f.read(min(1024*1024,remaining))
      if not b:break
      self.wfile.write(b);remaining-=len(b)
    return
   if url.path=='/':
    b=(ROOT/'app'/'index.html').read_text('utf8').replace('__TOKEN__',TOKEN).encode('utf8');self.send_response(200);self.send_header('Content-Type','text/html; charset=utf-8');self.send_header('Content-Length',str(len(b)));self.send_header('Cache-Control','no-store');self.end_headers();self.wfile.write(b);return
   self.send_error(404)
  except (BrokenPipeError,ConnectionResetError):pass
  except Exception as e:
   self.close_connection=True
   try:self.json({'error':str(e)},400)
   except (ConnectionError,OSError):pass
 def do_POST(self):
  global ACTIVE_POSTS,RESTARTING
  upload_tid=None
  registered=False
  try:
   self.guard()
   if self.headers.get('X-Studio-Token')!=TOKEN:raise ValueError('请刷新本地页面后重试')
   url=urllib.parse.urlparse(self.path);q=urllib.parse.parse_qs(url.query);length=int(self.headers.get('Content-Length','0'))
   with LOCK:
    if RESTARTING:raise ValueError('工作台正在加载新版，请稍后刷新')
    if url.path=='/api/reload-backend':
     if ACTIVE_POSTS or worker.busy or worker.current_action or worker.restart_pending_tid or TASK_UPLOADS:
      raise ValueError('工作台正在执行任务，请完成后再打开快捷方式加载新版')
     if any(read_json(path).get('status') in ACTIVE for path in (DATA/'tasks').glob('*/task.json')):
      raise ValueError('工作台有正在处理的任务，请完成后再加载新版')
     RESTARTING=True
    else:
     ACTIVE_POSTS+=1
     registered=True
   if url.path=='/api/reload-backend':
    try:self.json({'ok':True})
    finally:threading.Thread(target=self.server.shutdown,daemon=True).start()
    return
   if url.path=='/api/library/upload':
    if not 0<length<=2*1024**3:raise ValueError('请选择小于2GB的素材')
    with asset_library.LOCK:
     libid=q['library'][0];role=q['role'][0];meta=asset_library.read(DATA,libid)
     video={'.mp4','.mov','.webm','.mkv'};ext=Path(q['name'][0]).suffix.lower()
     if role not in ('person','voice') or ext not in (video if role=='person' else video|{'.mp3','.wav','.m4a','.aac','.ogg','.flac'}):raise ValueError('不支持的素材格式')
     name=('人物参考' if role=='person' else '音色参考')+ext;p=asset_library.folder(DATA,libid)/name;tmp=p.with_suffix(p.suffix+'.upload')
     with tmp.open('wb') as f:
      remaining=length
      while remaining:
       chunk=self.rfile.read(min(1024*1024,remaining))
       if not chunk:raise ValueError('素材上传中断')
       f.write(chunk);remaining-=len(chunk)
     os.replace(tmp,p);meta['assets'][role]=name;meta['asset_revision']=secrets.token_hex(8)
     if role=='voice':meta.pop('pace_profile',None)
     asset_library.write(DATA,meta);meta['ready']=asset_library.ready(DATA,meta);self.json(meta);return
   if url.path in ('/api/upload','/api/upload-check'):
    if url.path=='/api/upload' and not 0<length<=2*1024**3:raise ValueError('请选择小于2GB的文件')
    tid=q['id'][0];role=q['role'][0];t=get_task(tid);editable(t)
    ext=Path(q['name'][0]).suffix.lower();video={'.mp4','.mov','.webm','.mkv'};audio=video|{'.mp3','.wav','.m4a','.aac','.ogg','.flac'}
    if role not in ('person','voice','benchmark','segment','scene_image','wardrobe_image','product_reference','location_reference'):raise ValueError('素材类型无效')
    if role!='segment' and (t['spent'] or any(s.get('file') for s in t['segments'])):raise ValueError('已生成任务不能替换参考素材，请先点击“在当前任务重新制作”')
    if ext not in ({'.png','.jpg','.jpeg','.webp'} if role in ('scene_image','wardrobe_image') else video|{'.png','.jpg','.jpeg','.webp'} if role in ('product_reference','location_reference') else audio if role=='voice' else video):raise ValueError('不支持该文件格式')
    index=int(q.get('index',['0'])[0]);folder=task_dir(tid)
    if url.path=='/api/upload-check':
     if role=='segment' and not 0<=index<len(t['segments']):raise ValueError('片段编号无效')
     self.json({'ok':True});return
    with LOCK:
     if tid in TASK_UPLOADS:raise ValueError('本任务正在上传文件，请稍候')
     get_task(tid);TASK_UPLOADS.add(tid);upload_tid=tid
    if role=='segment':
     if not 0<=index<len(t['segments']):raise ValueError('片段编号无效')
     name=f'第{index+1:02d}段{ext}'
    else:name={'person':'人物参考','voice':'音色参考','benchmark':'对标视频','scene_image':'场景选款图','wardrobe_image':'服装选款图','product_reference':'产品参考','location_reference':'场地参考'}[role]+ext
    p=folder/name;tmp=p.with_suffix(p.suffix+'.'+secrets.token_hex(8)+'.upload')
    try:
     with tmp.open('wb') as f:
      remaining=length
      while remaining:
       b=self.rfile.read(min(1024*1024,remaining))
       if not b:raise ValueError('上传中断，请重新选择文件上传')
       f.write(b);remaining-=len(b)
    except Exception:
     tmp.unlink(missing_ok=True);raise
    if role=='segment':
     try:run_media(['-i',tmp,'-f','null','-'])
     except Exception:tmp.unlink(missing_ok=True);raise ValueError('导入的视频无法正常解码，请确认包含人声')
    os.replace(tmp,p);t['asset_revision']=secrets.token_hex(8)
    if role=='segment':
     t['segments'][index].pop('speech_check',None);t['segments'][index].update(file=name,status='complete')
    else:
     if t['spent']:raise ValueError('已生成任务不能替换参考素材，请先点击“在当前任务重新制作”')
     t['assets'][role]=name
     t.pop('preflight',None)
     if role in ('product_reference','location_reference'):
      original=q['name'][0].replace('\\','/').rsplit('/',1)[-1]
      t.setdefault('asset_metadata',{})[role]={'original_name':original,'format':ext.lstrip('.').upper(),'size_bytes':length}
     if role=='benchmark':
      t.pop('benchmark_duration',None)
      t.pop('transcribe_stage',None)
      t.pop('transcription',None)
      t.pop('transcribe_progress',None)
      original=q['name'][0].replace('\\','/').rsplit('/',1)[-1]
      t.setdefault('asset_metadata',{})['benchmark']={'original_name':original,'format':ext.lstrip('.').upper(),'size_bytes':length}
    save_task(t)
    if role=='segment' and t.get('remake_index')==index:
     finish_remake_import_or_review(t);t=get_task(tid)
    if role=='voice':
     update_task(tid,status='calibrating');threading.Thread(target=calibrate_pace,args=(tid,),daemon=True).start();t=get_task(tid)
    self.json(t);return
   if length>2*1024*1024:raise ValueError('请求过大')
   b=json.loads(self.rfile.read(length) or '{}');tid=b.get('id')
   if url.path=='/api/editor-draft':
    import editor_draft
    get_task(tid)
    self.json({'draft':editor_draft.save(tid,b.get('draft'))});return
   if url.path=='/api/task/delete':
    if b.get('confirmed') is not True:raise ValueError('请先确认要删除的任务')
    if worker.busy or not worker.q.empty():raise ValueError('后台正在执行，请等待任务暂停后再删除')
    with LOCK:
     if tid in TASK_UPLOADS:raise ValueError('本任务正在上传文件，请完成后再删除')
     removed=task_store.trash(DATA,tid)
    self.json({'ok':True,'removed':removed});return
   if url.path=='/api/task/restore':
    self.json(task_store.restore(DATA,tid));return
   if url.path=='/api/library/delete':
    if b.get('confirmed') is not True:raise ValueError('请先确认要删除的素材名称')
    with asset_library.LOCK:
     libid=b['library'];removed=asset_library.trash(DATA,libid)
     try:
      cfg=settings()
      if cfg.get('default_library_id')==libid:
       cfg['default_library_id']=None;write_json(DATA/'settings.json',cfg)
     except Exception:
      asset_library.restore(DATA,libid);raise
    self.json({'ok':True,'removed':removed});return
   if url.path=='/api/library/restore':
    self.json(asset_library.restore(DATA,b['library']));return
   if url.path=='/api/library/create':self.json(asset_library.create(DATA,b.get('name')));return
   if url.path=='/api/library/rename':
    with asset_library.LOCK:
     meta=asset_library.read(DATA,b['library']);name=str(b.get('name','')).strip()
     if not name:raise ValueError('请输入素材名称')
     meta['name']=name[:80];asset_library.write(DATA,meta);self.json(meta);return
   if url.path=='/api/library/default':
    with asset_library.LOCK:
     libid=b.get('library')
     if libid and not asset_library.ready(DATA,asset_library.read(DATA,libid)):raise ValueError('请先上传完整人物与音色')
     cfg=settings();cfg['default_library_id']=libid;write_json(DATA/'settings.json',cfg);self.json({'ok':True});return
   if url.path=='/api/create':
    task=create_task(b);default=settings().get('default_library_id')
    if default:
     try:task=use_library(task,default)
     except ValueError:pass
    self.json(task);return
   if url.path=='/api/browser':worker.enqueue('open');self.json({'ok':True});return
   if url.path=='/api/connect':worker.enqueue('connect');self.json({'ok':True});return
   if url.path=='/api/check-browser':worker.enqueue('check');self.json({'ok':True});return
   if url.path=='/api/settings':
    c=settings();newurl=str(b.get('url',c['url']));u=urllib.parse.urlparse(newurl)
    if u.scheme!='https' or u.hostname!='jimeng.jianying.com':raise ValueError('即梦地址必须是官方HTTPS网址')
    c['url']=newurl;c['voice_model']=b.get('voice_model',c['voice_model'])
    if c['voice_model'] not in ('tiny','base','small','medium'):raise ValueError('不支持该语音模型')
    write_json(DATA/'settings.json',c);self.json(c);return
   t=get_task(tid)
   if url.path=='/api/task/restart':
    self.json(restart_manager.request(tid,b,lambda:tid in TASK_UPLOADS));return
   if t.get('restart_request',{}).get('status') in ('stopping','copying') and url.path not in ('/api/stop','/api/open-folder','/api/open-finished-folder'):raise ValueError('正在停止并准备重新生成，请等待完成')
   if url.path in ('/api/style','/api/style/copy'):
    editable(t)
    if worker.busy or not worker.q.empty() or tid in TASK_UPLOADS:raise ValueError('请等待上传或后台任务结束后再应用服装场景')
    with LOCK:
     t=get_task(tid);editable(t)
     import unified_save
     self.json(appearance.copy_task(t,b) if url.path.endswith('/copy') else unified_save.save(t,b))
    return
   if url.path=='/api/punctuation-preview':
    editable(t)
    if appearance.locked(t):raise ValueError('已有生成记录，请先在当前任务重新制作，再修改文案')
    import copy
    from transcript_punctuation import restore
    text=str(b.get('script',t['script']))
    if not text.strip() or len(text)>50000:raise ValueError('请先填写文案，最多50000字')
    report=copy.deepcopy(t.get('transcription',{}))
    if report.get('text')!=text:
     report={'text':text,'segments':[{'text':text,'start':0,'end':0,'reasons':[]}],'note':''}
    report=restore(report,t['speed'])
    self.json({'text':report['text'],'changed':report['text']!=text,'note':report.get('punctuation_warning') or report.get('note',''),'changes':report.get('punctuation_changes',[])});return
   if url.path in ('/api/save-all','/api/save','/api/segments'):
    import unified_save
    with LOCK:
     t=get_task(tid);editable(t)
     if worker.busy or worker.current_action or not worker.q.empty() or tid in TASK_UPLOADS:raise ValueError('请等待上传或后台任务结束后再保存')
     t=unified_save.save(t,b)
   elif url.path=='/api/tour-plan':
    import unified_save
    with LOCK:
     t=get_task(tid);editable(t)
     if worker.busy or not worker.q.empty() or tid in TASK_UPLOADS:raise ValueError('请等待上传或后台任务结束')
     t=unified_save.save(t,{'tour_plan':b.get('plan')})
   elif url.path=='/api/tour-optimize-pending':
    editable(t)
    if worker.busy or tid in TASK_UPLOADS:raise ValueError('请等待上传或后台任务结束')
    import tour_shot_route
    updated=tour_shot_route.optimize_pending(t)
    backup=task_dir(tid)/('镜头优化前备份-'+time.strftime('%Y%m%d-%H%M%S')+'-'+secrets.token_hex(3)+'.json')
    backup.write_text(json.dumps(t,ensure_ascii=False,indent=2),encoding='utf8')
    save_task(updated);t=updated;log(tid,'已优化未生成镜头：整句后切到实际不同区域，逐镜动作自然发展；已提交片段、原成片与已用积分保留，没有提交生成。')
   elif url.path=='/api/tour-reference/remove':
    editable(t)
    if worker.busy or tid in TASK_UPLOADS or appearance.locked(t):raise ValueError('任务已生成或正在执行，请先准备新一轮')
    role=b.get('role')
    if role not in ('product_reference','location_reference'):raise ValueError('参考类型无效')
    t['assets'].pop(role,None);t.get('asset_metadata',{}).pop(role,None);t.pop('preflight',None);t['asset_revision']=secrets.token_hex(8);save_task(t)
   elif url.path=='/api/segment/remake':
    from segment_remake import begin
    with LOCK:
     current=get_task(tid);editable(current)
     begin(current,b,worker,tid in TASK_UPLOADS)
   elif url.path=='/api/budget':
    editable(t);budget=int(b['budget'])
    if budget<max(1,int(t['spent'])):raise ValueError('预算不能低于已预留积分，且必须大于0')
    t['budget']=budget;save_task(t)
   elif url.path=='/api/calibrate':
    editable(t)
    if t['spent'] or any(s.get('file') for s in t['segments']):raise ValueError('已有生成记录，不能重新规划语速')
    if not t['assets'].get('voice'):raise ValueError('请先上传音色参考音频')
    update_task(tid,status='calibrating');threading.Thread(target=calibrate_pace,args=(tid,True),daemon=True).start()
   elif url.path=='/api/review-confirm':
    editable(t);index=int(b['index'])
    if not 0<=index<len(t['segments']) or not t['segments'][index].get('file'):raise ValueError('本段没有可试听的视频')
    if b.get('confirmed') is not True:raise ValueError('请先试听确认')
    check=t['segments'][index].setdefault('speech_check',{})
    check.update(status='confirmed',manual_confirmed_at=time.strftime('%Y-%m-%d %H:%M:%S'))
    t['segments'][index]['status']='complete'
    if t['status']=='review' and not any(s.get('status')=='review' for s in t['segments']):t['status']='draft'
    save_task(t)
    if t.get('remake_index') is not None:finish_remake_import_or_review(t)
   elif url.path=='/api/template/save':
    editable(t);meta=asset_library.store_task(DATA,t,task_dir(tid),b.get('name') or t['name'])
    t['library_id']=meta['id'];t['library_name']=meta['name'];save_task(t)
   elif url.path=='/api/template/use':
    editable(t);t=use_library(t,b['template'])
   elif url.path=='/api/transcribe':
    editable(t)
    if t['spent'] or any(s.get('file') for s in t['segments']):raise ValueError('已有生成记录，请先点击“在当前任务重新制作”，再提取文案')
    if not t['assets'].get('benchmark'):raise ValueError('请先上传对标视频')
    from transcription import options
    model_name,keywords=options(b.get('transcribe_model',t.get('transcribe_model','medium')),b.get('transcribe_keywords',t.get('transcribe_keywords','')))
    from transcription_progress import initial_progress
    update_task(tid,status='transcribing',transcribe_model=model_name,transcribe_keywords=keywords,transcribe_stage='正在准备文案识别',transcribe_progress=initial_progress())
    threading.Thread(target=transcribe,args=(tid,),daemon=True).start()
   elif url.path in ('/api/run','/api/resume'):
    editable(t)
    if t['status']=='abandoned':raise ValueError('本次已放弃，请打开重新生成任务，从第一段开始')
    if not b.get('authorized') or not b.get('watermark'):raise ValueError('请勾选生成与水印设置确认')
    if not t['segments'] or not all(t['assets'].get(x) for x in ('person','voice')):raise ValueError('请先准备文案分段、人物视频和音色音频')
    if any(s['status'] in ('submitted','submitting','uncertain') for s in t['segments']):raise ValueError('请先核对已提交片段并导入结果，避免重复扣费')
    if url.path=='/api/resume':
     pending=t['segments'][t['remake_index']] if t.get('remake_index') is not None else next((s for s in t['segments'] if not s.get('file')),None)
     if pending is None:raise ValueError('全部片段已有视频，请点击“合成已有片段”')
     if any(s.get('speech_check',{}).get('status')=='review' or s.get('status')=='review' for s in t['segments'] if s.get('file')):raise ValueError('已有片段需要试听，请先确认本段完整，再继续')
     for s in t['segments']:
      if s.get('file'):safe_file(tid,s['file'])
    update_task(tid,generation_authorized=True,watermark_confirmed=True);worker.enqueue('run',tid)
    if url.path=='/api/resume':log(tid,f'已请求继续：从第{pending["index"]}段开始，保留已下载片段和积分记录。')
   elif url.path=='/api/preflight':
    editable(t)
    if not b.get('authorized'):raise ValueError('检查会把本任务素材上传即梦，请先勾选允许上传')
    update_task(tid,generation_authorized=True);worker.enqueue('preflight',tid)
   elif url.path=='/api/recover':
    editable(t)
    if not any(s.get('status') in ('submitted','submitting','uncertain') and not s.get('file') for s in t['segments']):raise ValueError('没有需要取回的已提交片段')
    worker.enqueue('recover',tid)
   elif url.path=='/api/stop':worker.cancel.set()
   elif url.path=='/api/assemble':
    editable(t)
    if not t['segments'] or any(not s.get('file') for s in t['segments']):raise ValueError('请先导入或生成全部片段')
    start_assembly(tid)
   elif url.path=='/api/open-folder':os.startfile(str(task_dir(tid)))
   elif url.path=='/api/open-finished-folder':
    FINISHED.mkdir(parents=True,exist_ok=True);os.startfile(str(FINISHED))
   else:self.send_error(404);return
   self.json(get_task(tid))
  except Exception as e:
   self.close_connection=True
   try:self.json({'error':str(e)},400)
   except (ConnectionError,OSError):pass
  finally:
   with LOCK:
    if upload_tid is not None:TASK_UPLOADS.discard(upload_tid)
    if registered:ACTIVE_POSTS-=1

def main():
 for p in (DATA/'tasks').glob('*/task.json'):
  try:
   t=json.loads(p.read_text('utf8'))
   if t['status'] in ACTIVE:t['status']='attention';t.setdefault('events',[]).append({'time':time.strftime('%H:%M:%S'),'text':'应用重启，任务已暂停。请核对即梦中是否已有生成结果。'});save_task(t)
  except Exception:pass
 recover_interrupted()
 (DATA/'logs'/'server.pid').write_text(str(os.getpid()))
 with ThreadingHTTPServer((HOST,PORT),Handler) as server:server.serve_forever()
if __name__=='__main__':main()
