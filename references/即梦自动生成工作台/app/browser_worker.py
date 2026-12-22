import queue,re,threading,time,traceback,sys
from urllib.parse import urlparse,urlencode
from core import *
import jimeng_accounts
from credit_estimate import quote_signature,pricing_context
from generation_profile import generation_profile,selected_choice

class ReferencePreparationError(RuntimeError):
 pass

def verify_prompt_content(task,segment,actual):
 """Compare with the current rendered prompt, not stale editable action text.

 Reference tokens may surround the text and the rich editor adds whitespace.
 Every non-whitespace prompt character must still be present in order.
 """
 clean=lambda value:re.sub(r'\s+','',value)
 expected=clean(prompt_for(task,segment))
 if not expected or expected not in clean(actual):
  raise RuntimeError('即梦提示词与当前任务不一致或填写不完整，未提交生成；服装、场景、动作及台词须与本次提示词完整一致')
def video_editor_url(workspace=''):
 query={'type':'video'}
 if workspace:
  if not jimeng_accounts.WORKSPACE_PATTERN.fullmatch(workspace):raise RuntimeError('专用对话编号不正确')
  query['workspace']=workspace
 return 'https://jimeng.jianying.com/ai-tool/generate?'+urlencode(query)

def save_edge_download(download, pending, data):
 """Edge may finish a CDP download in its own directory. Match only its exact GUID."""
 try:
  download.save_as(str(pending))
  return
 except Exception as error:
  match = re.search(r"ENOENT:.*?copyfile '([^']+)'", str(error))
  if not match:
   raise
  source = Path(match[1])
  if not source.parent.name.startswith('playwright-artifacts-') or not re.fullmatch(r'[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}',source.name):
   raise
 import sqlite3
 from contextlib import closing
 history = data/'browser'/'Default'/'History'
 deadline = time.monotonic()+12
 while time.monotonic()<deadline:
  with closing(sqlite3.connect(history.as_uri()+'?mode=ro&immutable=1',uri=True)) as db:
   row = db.execute('SELECT target_path, received_bytes FROM downloads WHERE guid=? AND state=1',(source.name,)).fetchone()
  if row:
   target = Path(row[0])
   if target.is_file() and target.suffix.lower()=='.mp4' and target.stat().st_size==row[1] and row[1]>0:
    shutil.copyfile(target,pending)
    return
  time.sleep(.4)
 raise RuntimeError('浏览器下载已结束，但尚未找到与此次下载编号一致的完整文件；请继续等待并下载。')

def causes(error):
 seen=set()
 while error is not None and id(error) not in seen:
  seen.add(id(error));yield error
  error=error.__cause__

def browser_closed(error):
 markers=('target page, context or browser has been closed','browser has been disconnected',
          'browser closed','connection closed','target closed','page crashed','target crashed',
          'browser disconnected','connection disposed','browser has been closed','driver process exited')
 return any(type(e).__name__=='TargetClosedError' or any(m in str(e).lower() for m in markers) for e in causes(error))

def transient_preparation_error(error):
 if isinstance(error,ReferencePreparationError):return False
 if browser_closed(error):return True
 markers=('timeout','execution context was destroyed','frame was detached','net::err_connection_reset',
          'net::err_network_changed','net::err_timed_out','net::err_connection_closed','net::err_internet_disconnected',
          'econnrefused','econnreset','专用 Edge 启动超时','专用 Edge 启动时发生崩溃')
 return any(isinstance(e,(TimeoutError,ConnectionError)) or 'Timeout' in type(e).__name__ or
            any(m in str(e).lower() for m in markers) for e in causes(error))

def friendly_browser_error(error):
 text=str(error).strip()
 if isinstance(error,ReferencePreparationError):return text.split('Call log:',1)[0].strip()[:500]
 if not text:return f'操作未完成（{type(error).__name__}），已暂停；未收到具体错误信息，请查看浏览器错误记录'
 if 'strict mode violation' in text and 'data-content-generator-references' in text:return '即梦素材区出现重复控件，清理上一段网页引用时未能确定当前编辑区；本段尚未提交，请更新工作台后继续剩余片段，已完成的视频保留'
 if 'strict mode violation' in text and '下载' in text:return '即梦存在多个同名下载按钮，尚未取回本段成片；请继续等待并下载，已提交片段不会重新生成或扣费'
 if 'strict mode violation' in text and '生成' in text:return '即梦页面出现多个同名控件，生成按钮定位未通过检查，任务已暂停；请更新工作台后继续剩余片段'
 if browser_closed(error):return '专用 Edge 连接已中断。请确认专用窗口已连接；未提交的段落可点“继续剩余片段”，已提交的只点“继续等待并下载”'
 if 'filechooser' in text:return '即梦素材选择框未打开，素材尚未上传；未提交生成'
 if 'intercepts pointer events' in text:return '即梦页面控件被浮层遮挡，未提交生成。请关闭即梦弹窗后重试'
 if 'Timeout' in text or 'TimeoutError' in type(error).__name__:return '即梦页面加载或控件操作超时，任务已暂停。请确认已登录且视频创作页加载完成'
 return text.split('Call log:',1)[0].strip()[:500]

class BrowserWorker:
 def __init__(self):
  self.current_tid=None;self.current_action=None;self.restart_pending_tid=None
  self.q=queue.Queue();self.context=None;self.page=None;self.state='尚未打开';self.busy=False;self.cancel=threading.Event();self.thread=threading.Thread(target=self.loop,daemon=True);self.thread.start()
 def enqueue(self,action,tid=None):
  with LOCK:
   if self.restart_pending_tid:raise ValueError('正在停止并准备重新生成，请等待完成')
   if not self.thread.is_alive():raise ValueError('后台任务线程已停止，请重启工作台后核对已生成片段，避免重复扣费')
   if self.busy or self.current_action or not self.q.empty():raise ValueError('浏览器正在执行任务，请稍候')
   self.current_tid=tid;self.current_action=action;self.q.put((action,tid))
 def loop(self):
  while True:
   action,tid=self.q.get()
   with LOCK:
    self.busy=True
    if action in ('run','preflight','recover') and self.restart_pending_tid!=tid:self.cancel.clear()
   try:
    if action=='open':
     from edge_connection import open_login
     self.reset_browser()
     open_login(DATA)
     self.state='普通登录窗口已打开：请手动登录，成功后关闭这个专用窗口，再点击第二步连接。'
    else:
     if action in ('run','preflight','recover'):self.check_cancel(tid)
     if action not in ('run','preflight','recover'):self.ensure_browser()
     self.account_route=None
     if action=='run':self.generate(tid)
     elif action=='preflight':self.preflight(tid)
     elif action=='recover':self.recover(tid)
     elif action=='check':
      self.state='正在核对即梦账号和创作页面（不扣积分）'
      self.prepare_editor()
      jimeng_accounts.connection_status(self.page)
      self.configure_profile(0)
      if self.page.get_by_role('combobox').filter(has_text='全能参考').count()!=1:raise RuntimeError('视频页面已打开，请将参考方式切换为全能参考')
      self.submit_button(require_ready=False)
      self.state='生成页面检查通过。场景带看各段使用 Seedance 2.5 样片、9:16、480P；连续口播保留首段720P、后续480P。准备任务时自动应用相应设置。本次未上传素材、未提交生成，不扣积分。'
     elif action=='connect':
      self.state='正在加载即梦创作页（不提交生成）'
      from playwright.sync_api import TimeoutError as BrowserTimeout
      try:
       if urlparse(self.page.url).path.rstrip('/')!='/ai-tool/generate':
        self.page.goto(video_editor_url(),wait_until='domcontentloaded',timeout=45000)
       else:self.page.wait_for_load_state('domcontentloaded',timeout=45000)
      except BrowserTimeout as exc:
       raise RuntimeError('专用 Edge 已连接，但创作页加载超时，请检查网络后再点第二步。') from exc
      self.state='正在确认即梦账号（不提交生成）'
      self.state=jimeng_accounts.connection_status(self.page)
     else:self.state='已连接即梦。请确认账号已登录，再开始生成。'
   except Exception as e:
    self.handle_error(tid,e)
   finally:
    with LOCK:self.busy=False;self.current_tid=None;self.current_action=None;self.q.task_done()
 def handle_error(self,tid,error):
  message=friendly_browser_error(error);self.state=message
  try:
   if not tid or browser_closed(error):self.reset_browser()
   if not tid:return
   t=get_task(tid)
   if any(s.get('status') in ('submitted','submitting','uncertain') and not s.get('file') for s in t['segments']):
    message='已提交片段的等待或下载已暂停：'+message.replace('未提交生成。','').replace('未提交','')+'。请点“继续等待并下载”，不会重新生成或扣费'
    self.state=message
   if t['status'] not in ('complete','stopped','review'):update_task(tid,status='attention')
   log(tid,f'已暂停：{message}。不会自动重复扣费，请检查即梦和任务记录。')
  except Exception:
   # An error while saving an error must never kill the only worker thread.
   self.state=message+'；暂停记录保存失败，请重启工作台后核对已生成片段'
   traceback.print_exc(file=sys.stderr)
  if not tid:return
  for name,save in (
   ('最近一次浏览器错误.txt',lambda path:path.write_text(''.join(traceback.format_exception(type(error),error,error.__traceback__)),encoding='utf8')),
   ('暂停时页面.png',lambda path:self.page.screenshot(path=str(path),full_page=True)),
   ('提交前页面诊断.html',lambda path:path.write_text(self.page.content(),encoding='utf8'))):
   try:save(task_dir(tid)/name)
   except Exception:pass
 def show_browser(self):
  from window_focus import focus_title
  self.page.bring_to_front()
  marker='口播工作台即梦-'+str(os.getpid())
  old=self.page.title()
  try:
   self.page.evaluate('(title)=>document.title=title',marker)
   self.page.wait_for_timeout(250)
   focused=focus_title(marker)
  finally:
   try:self.page.evaluate('(title)=>document.title=title',old)
   except Exception:pass
  self.state='即梦窗口已置前，请在窗口中登录' if focused else '即梦已在独立Edge窗口打开，请点击任务栏的Edge窗口切换'
 def reset_browser(self):
  # CDP attaches to an existing Edge profile. Detach only our transport;
  # closing its default context can also close the user's live window.
  self.context=None;self.page=None;self.edge_browser=None
  runtime=getattr(self,'pw',None)
  self.pw=None
  if runtime:
   try:runtime.stop()
   except Exception:pass
 def ensure_browser(self):
  if self.context:
   try:
    browser=getattr(self,'edge_browser',None)
    if browser is not None and not browser.is_connected():raise RuntimeError('browser has been disconnected')
    pages=[p for p in self.context.pages if not p.is_closed() and urlparse(p.url).hostname=='jimeng.jianying.com']
    if pages:self.page=self.page if self.page in pages else pages[-1]
    else:
     self.page=self.context.new_page()
     self.page.goto(video_editor_url(),wait_until='domcontentloaded',timeout=60000)
    self.page.title();return
   except Exception:pass
   self.reset_browser()
  from playwright.sync_api import sync_playwright
  if getattr(self,'pw',None) is None:self.pw=sync_playwright().start()
  try:
   from edge_connection import launch
   self.edge_browser,self.context,self.page=launch(self.pw,DATA,lambda message:setattr(self,'state',message))
   self.page.set_default_timeout(12000)
   # Keep the official home/login page; user completes authentication manually.
  except Exception:
   self.reset_browser()
   raise
 def check_cancel(self,tid):
  if self.cancel.is_set():update_task(tid,status='stopped');raise RuntimeError('已停止；已提交任务仍可能计费，不会重新提交')
 def control(self,label):
  p=self.page
  for role in ('combobox','button'):
   c=p.get_by_role(role,name=label,exact=True)
   if c.count()==1 and c.is_visible():return c
  raise RuntimeError(f'没有找到{label}，请确认即梦视频创作页已加载完成')
 def prepare_editor(self):
  # Standalone checks have no outer task retry loop.
  if self.current_action in ('run','preflight'):return self._prepare_editor()
  for attempt in range(2):
   try:return self._prepare_editor()
   except Exception as error:
    if attempt or not browser_closed(error):raise
    self.state='即梦窗口连接中断，正在重新连接（不扣积分）……'
    self.reset_browser();self.ensure_browser()
 def _prepare_editor(self):
  p=self.page
  if self.current_action in ('run','preflight'):
   self.state='正在等待即梦账号面板并核对专用对话（不扣积分）'
   expected, workspace = self.account_route or (None, '')
   self.account_route=jimeng_accounts.route(p,expected,workspace)
   account, workspace = self.account_route
   if not workspace:
    for path in (DATA/'tasks').glob('*/task.json'):
     other=read_json(path)
     if any(s.get('jimeng_account')==account and not s.get('jimeng_workspace') and s.get('status') in ('submitting','submitted','uncertain') for s in other['segments']):
      raise RuntimeError('当前即梦账号还有首段生成记录未确认对话，请先在对应任务点“继续等待并下载”')
  try:p.get_by_role('combobox',name='创作类型',exact=True).wait_for(state='visible',timeout=4000)
  except Exception as error:
   if browser_closed(error):raise
   p.goto(video_editor_url(self.account_route[1] if self.account_route else ''),wait_until='domcontentloaded',timeout=60000)
   try:p.get_by_role('combobox',name='创作类型',exact=True).wait_for(state='visible',timeout=60000)
   except Exception as error:
    if browser_closed(error):raise
    raise RuntimeError('未能进入即梦视频创作页，请检查是否已登录或存在登录弹窗') from None
  if self.account_route:jimeng_accounts.verify(p,*self.account_route)
  self.choose_combo('创作类型','视频生成')
  p.get_by_role('textbox',name='提示词',exact=True).wait_for(state='visible',timeout=60000)
 def choose_combo(self,label,choice):
  # The editor can replace a selector during route hydration. Re-read its
  # selected value before retrying a harmless settings click; never wrap
  # uploads, generation submission or download polling in this retry.
  for attempt in range(2):
   try:return self._choose_combo(label,choice)
   except Exception as error:
    if browser_closed(error):raise
    is_timeout=isinstance(error,TimeoutError) or 'Timeout' in type(error).__name__ or 'Timeout' in str(error)
    if not is_timeout:raise
    try:
     if selected_choice(label,self.control(label).inner_text(),choice):return
    except Exception as changed:
     if browser_closed(changed):raise
    if attempt:raise RuntimeError(f'{label}设置尚未就绪，已暂停；未提交生成，请稍后继续') from error
    self.state=f'正在重新确认{label}：{choice}（未提交生成）'
    self.page.keyboard.press('Escape');self.page.wait_for_timeout(300)
 def _choose_combo(self,label,choice):
  p=self.page;c=self.control(label);deadline=time.monotonic()+15
  while not c.inner_text().strip():
   if time.monotonic()>=deadline:raise TimeoutError(f'{label}控件内容尚未加载')
   p.wait_for_timeout(200);c=self.control(label)
  if not selected_choice(label,c.inner_text(),choice):
   c.click(timeout=5000)
   # Opening the control itself may complete a pending mode change.
   if selected_choice(label,self.control(label).inner_text(),choice):
    p.keyboard.press('Escape');return
   o=p.get_by_role('option',name=choice,exact=True)
   if label=='模型' and o.count()!=1:
    o=p.get_by_role('region',name='模型',exact=True).get_by_role('button',name=re.compile(r'^'+re.escape(choice)+r'\s*·'))
   if o.count()==1:o.click(timeout=5000)
   else:
    texts=[item for item in p.get_by_text(choice,exact=True).all() if item.is_visible()]
    if len(texts)!=1:raise RuntimeError(f'{label}选项不明确，未更改')
    texts[0].click()
  deadline=time.monotonic()+8
  while not selected_choice(label,self.control(label).inner_text(),choice):
   if time.monotonic()>=deadline:raise TimeoutError(f'{label}切换结果尚未就绪')
   p.wait_for_timeout(200)
 def configure_profile(self,index,task=None):
  profile=generation_profile(index,task);p=self.page
  self.choose_combo('模型',profile['model']);p.keyboard.press('Escape')
  self.configure_size(profile)
  return profile
 def configure_size(self,profile):
  p=self.page;expected=re.compile(r'^\s*9:16\s*'+profile['resolution']+r'\s*$')
  if p.get_by_role('button',name=expected).count()!=1:
   size=p.get_by_role('button',name=re.compile(r'^\s*\d+:\d+\s*\d+(?:P|K)\s*$'))
   if size.count()!=1:raise RuntimeError('无法确定画幅设置控件，未提交')
   size.click()
   for value in (profile['aspect'],profile['resolution']):
    radio=p.get_by_role('radio',name=value,exact=True)
    if radio.count()!=1:raise RuntimeError(f'当前模型没有{value}选项，未提交；不会降级生成')
    if not radio.is_checked():radio.locator('xpath=ancestor::label[1]').click()
    if not radio.is_checked():raise RuntimeError(f'{value}设置未生效，未提交')
   p.keyboard.press('Escape')
  self.verify_profile(profile)
 def verify_profile(self,profile):
  if not selected_choice('模型',self.control('模型').inner_text(),profile['model']):raise RuntimeError('分段模型不匹配，未提交')
  expected=re.compile(r'^\s*9:16\s*'+profile['resolution']+r'\s*$')
  if self.page.get_by_role('button',name=expected).count()!=1:raise RuntimeError(f'9:16、{profile["resolution"]}设置未生效，未提交')
 def upload(self,paths):
  # Validation toasts can disappear before the @ picker is opened. Observe
  # this upload attempt only; never infer success merely from dispatching drop.
  self.page.evaluate("""()=>{
   window.__studioUploadObserver?.disconnect();
   window.__studioUploadErrors=[];
   const pattern=/上传失败|上传错误|文件过大|文件大小.{0,12}(超过|不得)|视频总像素|视频时长.{0,12}(不得|超过|不足)|不支持.{0,15}(格式|文件|视频|音频)|格式不支持|分辨率.{0,12}(不符合|低于|过低|超过)|网络.{0,8}(异常|错误)/;
   const record=node=>{const text=node.textContent?.trim();
    if(text&&text.length<=300&&pattern.test(text)){
     if(!window.__studioUploadErrors.includes(text))window.__studioUploadErrors.push(text);
     window.__studioUploadErrors=window.__studioUploadErrors.slice(-10);
    }};
   window.__studioUploadObserver=new MutationObserver(changes=>{
    for(const change of changes){if(change.type==='characterData')record(change.target);
     for(const node of change.addedNodes){record(node);if(node.querySelectorAll)for(const item of node.querySelectorAll('[role="alert"], [class*="message"], [class*="toast"]'))record(item);}
    }
   });
   window.__studioUploadObserver.observe(document.body,{childList:true,subtree:true,characterData:true});
  }""")
  p=self.page
  # Keep media file-backed: no whole-video Base64 copies in Python, Node or the renderer.
  editor=p.locator('[data-testid="dreamina.generator"][data-generator-type="video"]:visible')
  inputs=editor.locator('input[type=file][multiple]:not([disabled])')
  names=[str(path.resolve()) for path in paths]
  if inputs.count()==1:
   inputs.set_input_files(names,timeout=30000);return
  # Use a private file input for the existing drop surface, not unrelated hidden inputs.
  source=p.evaluate_handle("""()=>{
   const el=document.createElement('input');el.type='file';el.multiple=true;el.hidden=true;
   document.body.appendChild(el);return el;
  }""")
  transfer=None
  try:
   source.as_element().set_input_files(names,timeout=30000)
   transfer=source.evaluate_handle("""el=>{const data=new DataTransfer();
    for(const file of el.files)data.items.add(file);return data;}""")
   box=p.get_by_role('textbox',name='提示词',exact=True)
   for event in ('dragenter','dragover','drop'):
    box.dispatch_event(event,{'dataTransfer':transfer},timeout=8000)
  finally:
   try:
    source.evaluate('el=>el.remove()');source.dispose()
    if transfer is not None:transfer.dispose()
   except Exception:pass  # The original navigation/transport error must win.
 def check_upload_error(self,name):
  errors=self.page.evaluate('()=>window.__studioUploadErrors||[]')
  if isinstance(errors,list) and errors:
   message='；'.join(str(item) for item in errors)[-400:]
   raise ReferencePreparationError(f'{name}被即梦拒收：{message}；未提交生成')
 def open_reference_menu(self,box):
  # Locator.press can lose its target while the rich editor hydrates. Focus
  # the live editor, position its caret at the start and use page keyboard.
  state=box.evaluate("""editor=>{
   if (!editor.isContentEditable) return null;
   editor.focus({preventScroll:true});
   if (document.activeElement!==editor) return null;
   const selection=window.getSelection();
   const start=document.createRange();
   const block=editor.firstElementChild || editor;
   start.selectNodeContents(block);
   start.collapse(true);
   selection.removeAllRanges();
   selection.addRange(start);
   const node=block.firstChild;
   return {draft:node?.nodeType===Node.TEXT_NODE && node.nodeValue.startsWith('@')};
  }""",timeout=3000)
  if state is None:raise TimeoutError('即梦提示词编辑器尚未取得输入焦点')
  if state['draft']:
   self.page.keyboard.press('Delete')
  self.page.keyboard.press('@')

 def reference_option(self,name):
  p=self.page
  popup=p.get_by_role('listbox')
  filename=popup.get_by_text(name,exact=True)
  options=[item for item in popup.get_by_role('option').filter(has=p.get_by_text(name,exact=True)).all()
           if item.is_visible()]
  candidates=options or [item for item in filename.all() if item.is_visible()]
  if len(candidates)==1:return candidates[0]
  # Jimeng can leave two overlapping copies of the picker in the DOM.
  # Visibility alone accepts both. Resolve only a uniquely exposed target.
  exposed=[item for item in candidates if item.evaluate("""item=>{
   const area=item.getBoundingClientRect();
   const x=area.left+area.width/2, y=area.top+area.height/2;
   const hit=document.elementFromPoint(x,y);
   return !!hit && (hit===item || item.contains(hit));
  }""",timeout=1500)]
  return exposed[0] if len(exposed)==1 else None

 def reference(self,box,name):
  # Retry picker focus and option hydration on the existing attachment.
  # An upload rejected by Jimeng is terminal for this preparation attempt.
  p=self.page
  token=box.get_by_role('button',name=name,exact=True)
  deadline=time.monotonic()+90
  next_open=0;last_report=-1;started=time.monotonic();last_error=None
  self.state=f'正在引用{name}（未提交、不扣积分）'
  while time.monotonic()<deadline:
   self.check_upload_error(name)
   if getattr(self,'cancel',None) is not None and self.cancel.is_set():
    raise ReferencePreparationError('已停止素材引用，未提交生成')
   try:
    if token.count()==1:return
    option=self.reference_option(name)
    if option is not None:
     option.click(timeout=3000)
     token.wait_for(state='visible',timeout=3000)
     if token.count()==1:return
    elif time.monotonic()>=next_open:
     next_open=time.monotonic()+6
     p.keyboard.press('Escape')
     self.open_reference_menu(box)
   except Exception as error:
    if browser_closed(error) or not transient_preparation_error(error):raise
    last_error=error
    next_open=max(next_open,time.monotonic()+1)
   elapsed=int(time.monotonic()-started)
   if elapsed//5!=last_report:
    last_report=elapsed//5
    self.state=f'等待{name}素材处理并确认引用：{elapsed}/90秒（未提交、不扣积分）'
   p.wait_for_timeout(350)
  raise ReferencePreparationError(f'{name}的引用在90秒内未确认，请检查引用列表是否仍有多个可点击的同名素材；已保留生成进度，本段未提交') from last_error
 def submit_button(self,require_ready=True):
  # The creation-mode toggle is also named "生成". The official submit
  # marker identifies the paid action independently of visible button text.
  button=self.page.locator('button[data-testid="dreamina.generator.submit"]:visible')
  if button.count()>1:raise RuntimeError('即梦创作区出现多个提交按钮，未提交生成，请检查当前页面')
  try:button.wait_for(state='visible',timeout=15000)
  except Exception as error:raise RuntimeError('未找到即梦创作区的视频提交按钮，未提交生成，请确认页面已加载完成') from error
  if button.count()!=1:raise RuntimeError('即梦视频提交按钮不唯一，未提交生成')
  if not require_ready:return button
  started=time.monotonic();last_report=-1
  while True:
   if getattr(self,'cancel',None) is not None and self.cancel.is_set():raise ReferencePreparationError('已停止提交准备，未点击生成')
   self.check_upload_error('参考素材')
   if button.count()!=1:raise ReferencePreparationError('生成按钮在准备时发生变化，未提交生成')
   blocked=(not button.is_enabled() or button.get_attribute('aria-disabled')=='true' or button.get_attribute('aria-busy')=='true' or button.get_attribute('data-generator-submit-available')=='false')
   if not blocked:return button
   # A disabled submit may mean a permanent validation failure, not uploading.
   # Hover exposes the official explanation without enabling or clicking it.
   button.hover(timeout=3000)
   messages=self.page.get_by_role('tooltip').all_inner_texts()
   reasons=[v for v in messages if re.search(r'文字描述|字符|不支持|不足|请.{0,12}(上传|登录|选择|缩短)|素材.{0,15}(超过|无效)|总像素',v)]
   if reasons:raise ReferencePreparationError('即梦暂不允许提交：'+'；'.join(reasons)[:400]+'；未点击生成、未扣积分')
   elapsed=int(time.monotonic()-started)
   if elapsed>=60:raise ReferencePreparationError('素材处理或生成按钮尚未就绪：已等待60秒，仍未就绪；本段未提交、未扣积分，请检查即梦素材卡或按钮提示')
   if elapsed//5!=last_report:
    last_report=elapsed//5;self.state=f'等待素材处理和生成按钮就绪：{elapsed}/60秒（尚未提交、不扣积分）'
   self.page.wait_for_timeout(500)
  return button
 def quote(self,button):
  # The crossed-out list price is not the effective generation price.
  area=button.locator('../../..')
  data=area.evaluate("e=>{const prices=prefix=>Array.from(e.querySelectorAll('span')).filter(s=>Array.from(s.classList).some(c=>c.startsWith(prefix))&&s.getClientRects().length>0).map(s=>s.textContent.trim());return {text:e.textContent,current:prices('actual-credits-'),original:prices('original-credits-')}}")
  if len(data.get('text',''))>100:raise RuntimeError('报价范围不明确，未提交')
  current=data.get('current',[]);original=data.get('original',[])
  if len(current)!=1 or len(original)>1 or any(not re.fullmatch(r'\d+(?:\.\d+)?',x) for x in current+original):raise RuntimeError('当前有效积分报价不明确，未提交')
  cost=float(current[0]);list_cost=float(original[0]) if original else cost
  if not math.isfinite(cost) or cost<=0 or not math.isfinite(list_cost) or list_cost<cost:raise RuntimeError('积分报价异常，未提交')
  self.last_quote={'cost':math.ceil(cost),'list_cost':math.ceil(list_cost)}
  return math.ceil(cost)
 def retry_page(self,tid,index,operation,*,submitted=False):
  # The paid click is deliberately outside BOTH retry boundaries.
  for attempt in range(4):
   self.check_cancel(tid)
   segment=get_task(tid)['segments'][index]
   pending=segment.get('status') in ('submitting','submitted','uncertain')
   if segment.get('file') or pending!=submitted:
    raise ValueError('片段记录已变化，已停止自动恢复，请刷新核对进度')
   try:
    self.state='正在连接专用 Edge 并核对当前任务'
    self.ensure_browser();self.check_cancel(tid)
    if submitted:
     if attempt or self.current_action=='recover' or segment.get('jimeng_workspace') and jimeng_accounts._workspace_id(self.page.url)!=segment['jimeng_workspace']:
      jimeng_accounts.restore_submission(self.page,segment)
    elif attempt and self.account_route:
     # Pin the same account and workspace before touching editor contents.
     self.state='正在核对原账号与创作对话'
     self.account_route=jimeng_accounts.route(self.page,*self.account_route)
     self.page.goto(video_editor_url(self.account_route[1]),wait_until='domcontentloaded',timeout=45000)
    self.check_cancel(tid)
    return operation()
   except Exception as error:
    self.check_cancel(tid)
    if not transient_preparation_error(error) or get_task(tid)['segments'][index].get('file'):raise
    phase=self.state[:90]
    reason='浏览器或页面断开' if browser_closed(error) else '页面超时或网络中断'
    action='只查找已提交的结果' if submitted else '还未点击生成'
    log(tid,f'第{index+1}段：{phase}；{reason}（{type(error).__name__}），{action}。')
    if attempt==3:raise
    self.state=f'第{index+1}段正在重连（{attempt+1}/3，{action}，不新增扣费）'
    log(tid,self.state)
    self.reset_browser()
    self.cancel.wait(2**attempt)
 def prepare_segment(self,tid,index):
  return self.retry_page(tid,index,lambda:self._prepare_segment(tid,index))
 def _prepare_segment(self,tid,index):
  # Downloading opens a result preview. Every clip must restore the editor,
  # including clips after the first one in the same uninterrupted run.
  self.check_cancel(tid);self.prepare_editor();self.check_cancel(tid)
  t=get_task(tid);seg=t['segments'][index];p=self.page;folder=task_dir(tid)
  import tour,tour_ending
  if tour.enabled(t):tour_ending.validate(t)
  from prompt_budget import validate
  prompt_chars=validate(prompt_for(t,seg));log(tid,f'第{index+1}段提示词长度检查通过：{prompt_chars}/15000字符（未提交、不扣积分）')
  self.check_cancel(tid);self.choose_combo('创作类型','视频生成');profile=self.configure_profile(index,t)
  if p.get_by_role('combobox').filter(has_text='全能参考').count()!=1:raise RuntimeError('请在即梦选择全能参考后重试')
  p.keyboard.press('Escape')
  p.get_by_role('textbox',name='提示词',exact=True).fill('')
  removes=self.clear_references(tid)
  box=self.prepare_references(t,index,removes)
  actual_prompt=box.inner_text()
  verify_prompt_content(t,seg,actual_prompt)
  self.configure_size(profile)
  duration=p.get_by_role('button',name=re.compile(r'^\d+s$'))
  if duration.count()!=1:raise RuntimeError('无法确定时长控件')
  duration.click();spin=p.get_by_role('spinbutton');spin.fill(str(seg['duration']));spin.press('Tab');p.keyboard.press('Escape')
  if p.get_by_role('button',name=f'{seg["duration"]}s',exact=True).count()!=1:raise RuntimeError('时长设置未生效')
  if p.get_by_role('button',name=re.compile(r'^选择生成数量[:：]\s*1$')).count()!=1:raise RuntimeError('请将生成数量设为1后重试，避免多份扣费')
  self.state='正在核对账号、生成设置和积分报价'
  self.verify_profile(profile);generate=self.submit_button()
  cost=self.quote(generate)
  if self.current_action=='preflight':
   jimeng_accounts.verify(p,*self.account_route);return cost
  previous_records=list(dict.fromkeys(p.locator('[data-generated-record-key]').evaluate_all('(items)=>items.map(e=>e.getAttribute("data-generated-record-key")).filter(Boolean)')))
  jimeng_accounts.verify(p,*self.account_route)
  self.verify_profile(profile)
  if self.quote(generate)!=cost:raise RuntimeError('当前积分报价已变化，未提交生成，请核对后继续')
  return cost,generate,previous_records
 def clear_references(self,tid):
  p=self.page
  # The home/editor transition leaves a hidden generator with cloned cards
  # in the DOM. Operate only on the visible editor; never pick an arbitrary
  # first/last region or include the hidden copy's attachment controls.
  reference_area=p.locator('[data-testid="dreamina.generator"][data-generator-type="video"]:visible [data-content-generator-references="true"]:visible')
  if reference_area.count()>1:raise RuntimeError('即梦当前可见素材区不唯一，未清理素材、未上传或提交本段；请关闭多余创作面板后继续')
  removes=reference_area.get_by_role('button',name='移除 · 参考内容',exact=True)
  # Removing a video can also remove its attached audio. Never iterate a
  # stale initial count or click the last control after all cards are gone.
  for _ in range(50):
   self.check_cancel(tid)
   previous=removes.count()
   if previous==0:return removes
   # Expand the stacked reference cards before activating the real remove
   # control. Keyboard Enter on a collapsed card may leave its hover layer up.
   for attempt in range(3):
    self.check_cancel(tid)
    if removes.count()<previous:break
    reference_area.hover();p.wait_for_timeout(400)
    try:
     if attempt==0:removes.last.click(timeout=5000)
     else:
      # A hover preview can intercept a mouse click while the attachment
      # card rerenders. Focus the actual button and use its native Space key.
      p.keyboard.press('Escape');removes.last.focus();removes.last.press('Space')
    except Exception:
     # The click can delete its own target during a framework rerender.
     if removes.count()>=previous:raise
    deadline=time.monotonic()+3
    while removes.count()>=previous and time.monotonic()<deadline:p.wait_for_timeout(100)
   if removes.count()>=previous:raise RuntimeError('未能清空上一段参考素材，未上传或提交新段')
  if removes.count():raise RuntimeError('参考素材数量变化异常，未上传或提交新段')
  return removes
 def prepare_references(self,t,index,removes):
  tid=t['id'];folder=task_dir(tid);p=self.page
  import tour
  if tour.enabled(t):
   refs=[(name,folder/file) for name,file in tour.references(t)]
   import wardrobe_reference
   first=wardrobe_reference.source_segment(t,t['segments'][index])
   if first:
    source=(folder/first['file']).resolve()
    if not source.is_relative_to(folder.resolve()) or not source.is_file():
     raise ReferencePreparationError('找不到首段原片，无法提取服装参考，请核对任务目录')
    try:
     clothing=wardrobe_reference.prepare(source)
    except (OSError,ValueError,RuntimeError) as error:
     log(tid,f'首段服装图未能提取，本段按同款服装文字准备：{error}')
    else:
     refs.append((wardrobe_reference.NAME,clothing))
  else:
   refs=[('人物参考',folder/t['assets']['person'])]
   if index:refs.append(('第一段尾帧',extract_tail(tid)))
   refs.append(('音色参考',folder/t['assets']['voice']))
  for _,path in refs:
   if not path.resolve().is_relative_to(folder.resolve()) or not path.is_file():raise ReferencePreparationError('参考素材文件不存在或路径无效，未上传或提交：'+path.name)
  if tour.enabled(t):
   from portrait_reference import prepare
   self.state='正在本地提取人物面貌与表情参考，减少原服装及拍摄姿态干扰（不扣积分）'
   log(tid,self.state)
   try:refs=[(name,prepare(path,ffmpeg()) if name=='人物参考' else path) for name,path in refs]
   except Exception as error:raise ReferencePreparationError('人物动态参考准备未完成，未上传或提交生成：'+str(error)) from error
  self.state=f'第{index+1}段等待提示词编辑器就绪'
  box=p.get_by_role('textbox',name='提示词',exact=True)
  box.wait_for(state='visible',timeout=60000);box.fill(prompt_for(t,t['segments'][index]))
  # Audio can be an attachment with no remove action. The remove-button count
  # is not a material count. Resolve each real named @ token before proceeding.
  for step,(name,path) in enumerate(refs,1):
   self.check_cancel(tid)
   self.state=f'第{index+1}段素材 {step}/{len(refs)}：上传并确认{name}（不提交、不扣积分）';log(tid,self.state)
   try:
    self.upload([path]);self.check_cancel(tid);self.reference(box,name)
    if box.get_by_role('button',name=name,exact=True).count()!=1:raise RuntimeError('未形成唯一引用')
   except Exception as error:
    self.check_cancel(tid)
    if transient_preparation_error(error):raise
    raise ReferencePreparationError(f'第{index+1}段的{name}未完成上传或引用确认；已停止本次准备，不会整批反复上传或提交生成。具体原因：{str(error)[:450]}') from error
   log(tid,f'第{index+1}段素材 {step}/{len(refs)}：{name}已完成上传与引用确认（不扣积分）')
  for name,_ in refs:
   if box.get_by_role('button',name=name,exact=True).count()!=1:raise ReferencePreparationError(f'素材引用已变化：{name}，未提交；不会整批重传')
  return box
 def preflight(self,tid):
  t=get_task(tid)
  if not t.get('generation_authorized'):raise ValueError('请先勾选允许上传本任务素材到即梦')
  if not t['segments'] or not all(t['assets'].get(x) for x in ('person','voice')):raise ValueError('请先准备文案分段、人物视频和音色音频')
  if any(s['status'] in ('submitted','submitting','uncertain') for s in t['segments']):raise ValueError('请先核对已提交的片段，未改动即梦页面')
  index=next((i for i,s in enumerate(t['segments']) if not s.get('file')),None)
  if index is None:raise ValueError('所有片段已生成，无需检查上传')
  update_task(tid,status='running');cost=self.prepare_segment(tid,index)
  t=get_task(tid);t['status']='draft';t['preflight']={'index':index,'cost':cost,'list_cost':getattr(self,'last_quote',{}).get('list_cost',cost),'generation':generation_profile(index,t),'signature':quote_signature(t,index),'checked_at':time.strftime('%Y-%m-%d %H:%M:%S')};save_task(t)
  self.page.screenshot(path=str(task_dir(tid)/'提交前检查.png'),full_page=True)
  self.state=f'素材和报价检查通过：第{index+1}段当前有效报价{cost}积分（划线原价不计入预算）。未点击生成，不扣积分。'
  log(tid,self.state)
 def result_record(self,tid,index):
  t=get_task(tid);segment=t['segments'][index];p=self.page
  records=p.locator('[data-generated-record-key]')
  saved=segment.get('record_key');matches={}
  clean=lambda text:re.sub(r'\s+','',text)
  # Repeated scripts can have different costumes, scenes or reference frames.
  # Match the exact submitted prompt, never just a few words of the script.
  submitted_prompt=clean(segment.get('prompt') or '')
  previous=set(segment.get('records_before_submit',[]))
  # Snapshot identity and text atomically. nth(i) locators drift when the
  # generation feed inserts/removes cards during hydration or progress.
  snapshot=records.evaluate_all('(items)=>items.map(e=>({key:e.getAttribute("data-generated-record-key"),text:e.textContent||""}))')
  for item in snapshot:
   key=item['key']
   if not key:continue
   if saved:
    if key==saved:matches.setdefault(key,item)
   else:
    if key in previous or not submitted_prompt:continue
    content=clean(item['text'])
    if submitted_prompt in content:matches.setdefault(key,item)
  if len(matches)>1:raise RuntimeError('找到多条完整提示词相同的生成记录，无法确认本次结果，请手动核对并导入；不会重新提交')
  if not matches:return None
  key=next(iter(matches))
  record=p.locator('[data-generated-record-key='+json.dumps(key,ensure_ascii=False)+']').first
  if not record.count():return None
  if key!=saved:
   t=get_task(tid);t['segments'][index]['record_key']=key;save_task(t)
  return record

 def ready_result(self,tid,index):
  """Poll/open only the already-paid result; never prepare or submit."""
  p=self.page;record=self.result_record(tid,index)
  if record is None:return None
  if record.get_by_text('生成失败',exact=True).count():raise RuntimeError('即梦报告本段生成失败，请核对账号退款记录')
  videos=record.locator('video[data-ccfmp-feed-data-status="success"]:not([data-generate-handoff-ignore])')
  if videos.count()>1:raise RuntimeError('本段有多个成片结果，请人工选择并导入')
  if videos.count()!=1 or not videos.evaluate('(v)=>v.readyState>=1 && Number.isFinite(v.duration) && v.duration>0 && !v.className.includes("loading")'):return None
  # Check before opening the preview, which can hide the account sidebar.
  segment=get_task(tid)['segments'][index]
  if segment.get('jimeng_account') and segment.get('jimeng_workspace'):
   jimeng_accounts.verify(p,segment['jimeng_account'],segment['jimeng_workspace'])
  download=self.result_download_button(tid,index,record,wait=False)
  if download is None:
   card=record.locator('div[role="button"][aria-roledescription="draggable"]').filter(has=p.locator('video[data-ccfmp-feed-data-status="success"]:not([data-generate-handoff-ignore])'))
   if card.count()!=1:raise RuntimeError('成片已就绪，但预览入口不明确，请手动下载并导入；不会重新提交')
   p.keyboard.press('Escape');card.click()
  return record
 def result_download_button(self,tid,index,record,wait=True):
  """Only click the exposed preview for the exact submitted result video."""
  p=self.page;segment=get_task(tid)['segments'][index]
  source=record.locator('video[data-ccfmp-feed-data-status="success"]:not([data-generate-handoff-ignore])').evaluate('(v)=>v.currentSrc||v.src')
  prompt=segment.get('prompt','')
  if not source or not prompt:raise RuntimeError('本段成片或已提交提示词无法核对，未点击下载；不会重新提交')
  deadline=time.monotonic()+15
  while True:
   self.check_cancel(tid);matches=[]
   for button in p.get_by_role('button',name='下载',exact=True).all():
    if not button.is_visible() or not button.is_enabled():continue
    verified=button.evaluate('''(el,expected)=>{
     const scope=el.closest('[data-detail-container-appearance]')||el.closest('[role="dialog"]');
     if(!scope)return false;
     const clean=t=>t.replace(/\\s+/g,'');
     if(!clean(scope.textContent||'').includes(clean(expected.prompt)))return false;
     const identity=value=>{try{const u=new URL(value,location.href);return u.origin+u.pathname}catch{return value}};
     if(![...scope.querySelectorAll('video')].some(v=>identity(v.currentSrc||v.src)===identity(expected.source)))return false;
     // Multiple mounted modals can expose identically named buttons to the
     // accessibility tree. Only the button under the actual pointer is safe.
     const r=el.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
     if(x<0||y<0||x>=innerWidth||y>=innerHeight)return false;
     const hit=document.elementFromPoint(x,y);
     return !!hit&&(hit===el||el.contains(hit));
    }''',{'source':source,'prompt':prompt})
    if verified:matches.append(button)
   if len(matches)==1:return matches[0]
   if len(matches)>1:raise RuntimeError('本段出现多个可点击的成片下载入口，未任意选择；请关闭多余预览后继续等待并下载，不会重新生成')
   if not wait:return None
   if time.monotonic()>=deadline:raise RuntimeError('本段成片预览尚未成为可点击窗口，未点击其他视频的下载；请关闭遮挡弹窗后继续等待并下载，不会重新生成')
   p.wait_for_timeout(250)
 def wait_and_download(self,tid,index):
  deadline=time.monotonic()+2400
  return self.retry_page(tid,index,lambda:self._download_result(tid,index,deadline),submitted=True)
 def _download_result(self,tid,index,deadline):
  p=self.page;transient_errors=0
  segment=get_task(tid)['segments'][index]
  account=segment.get('jimeng_account')
  stable_workspace=segment.get('jimeng_workspace')
  binding_deadline=None
  if account and not stable_workspace and (self.current_action=='recover' or self.account_route is None or not jimeng_accounts._workspace_id(p.url) and not urlparse(p.url).path.startswith('/ai-tool/')):
   binding_deadline=time.monotonic()+45
  while time.monotonic()<deadline:
   self.check_cancel(tid)
   self.state=f'第{index+1}段已提交，正在等待即梦生成结果；不会重新提交或重复扣费'
   try:
    if account and not stable_workspace:
     matched=self.result_record(tid,index)
     if matched is not None:
      if binding_deadline is None:
       binding_deadline=time.monotonic()+20
      if jimeng_accounts._workspace_id(p.url):
       stable_workspace=jimeng_accounts.bind_result(p,account)
       t=get_task(tid);t['segments'][index]['jimeng_workspace']=stable_workspace;save_task(t)
       self.account_route=(account,stable_workspace)
      elif time.monotonic()>=binding_deadline:
       jimeng_accounts.bind_result(p,account)
     elif binding_deadline is not None and time.monotonic()>=binding_deadline:
      raise RuntimeError('当前页面没有找到首段生成记录。请在即梦侧栏打开本次生成对话，再继续等待并下载')
     if not stable_workspace:
      self.state='已提交首段，等待即梦生成记录和对话编号'
      self.cancel.wait(2);continue
    record=self.ready_result(tid,index)
   except Exception as error:
    if browser_closed(error) or not transient_preparation_error(error) or transient_errors>=6:raise
    transient_errors+=1
    self.state=f'第{index+1}段生成列表刷新中，正在重新定位已提交结果（{transient_errors}/6，不重新生成、不扣积分）'
    if transient_errors==1:log(tid,self.state)
    self.cancel.wait(3);continue
   transient_errors=0
   if record is not None:break
   self.cancel.wait(3)
  else:raise RuntimeError('等待超过40分钟，请稍后点击“继续等待并下载”；不会重新提交')
  self.state=f'第{index+1}段已完成，正在下载已有结果（不扣积分）'
  download=self.result_download_button(tid,index,record)
  from jimeng_brand import prepare_download
  folder=task_dir(tid)
  seg=get_task(tid)['segments'][index]
  identity=hashlib.sha256(seg['record_key'].encode()).hexdigest()[:24]
  raw=folder/f'第{index+1:02d}段-即梦下载原片-{identity}.mp4'
  target=folder/f'第{index+1:02d}段-去标志-{identity}.mp4'
  if not raw.is_file():
   with p.expect_download(timeout=120000) as event:download.click()
   pending=folder/(uuid.uuid4().hex+'.download')
   try:
    save_edge_download(event.value,pending,DATA)
    run_media(['-xerror','-i',pending,'-f','null','-'])
    os.replace(pending,raw)
   finally:pending.unlink(missing_ok=True)
  log(tid,f'第{index+1}段原片已保存，正在处理并抽检右下角即梦品牌标志。')
  report=prepare_download(ffmpeg(),raw,target)
  t=get_task(tid);t['segments'][index].update(status='complete',file=target.name,download_original=raw.name,brand_check=report);save_task(t)
  log(tid,f'第{index+1}段已下载并通过解码检查。已核对{report["samples"]}帧右下角品牌标志。')
  try:p.screenshot(path=str(folder/f'第{index+1:02d}段生成记录.png'),timeout=10000)
  except Exception:log(tid,'生成记录截图不可用，视频已保存，继续本地检查。')
  self.state=f'正在本地检查第{index+1}段口播；已有视频，不重复生成、不扣积分'
  review_segment(tid,index)
  # Dismiss the result preview in place. Going to the home page destroys the
  # account controls and reloads the bound conversation between paid segments.
  try:p.keyboard.press('Escape')
  except Exception:self.reset_browser()
 def recover(self,tid):
  t=get_task(tid)
  pending=[i for i,s in enumerate(t['segments']) if s.get('status') in ('submitted','submitting','uncertain') and not s.get('file')]
  if not pending:raise ValueError('没有需要继续等待或下载的已提交片段')
  update_task(tid,status='running');log(tid,'正在恢复已提交片段的等待与下载，不重新生成、不新增积分预留。')
  for index in pending:
   self.wait_and_download(tid,index)
  self.check_cancel(tid)
  t=get_task(tid)
  if all(s.get('file') for s in t['segments']):
   update_task(tid,status='assembling');assemble(tid);self.state='生成与合成已完成'
  elif not self.finish_partial_remake(tid):
   update_task(tid,status='draft');self.state='已取回提交过的片段，可继续剩余片段'
 def generate(self,tid):
  t=get_task(tid)
  if not t['generation_authorized'] or not t['watermark_confirmed']:raise ValueError('请先确认生成授权与官方去水印设置')
  if not t['segments']:raise ValueError('请先拆分文案')
  if not all(t['assets'].get(x) for x in ('person','voice')):raise ValueError('请导入人物视频与音色音频')
  if any(s['status'] in ('submitted','submitting','uncertain') for s in t['segments']):raise ValueError('有已提交但未确认下载的片段，请到即梦检查并手动导入，防止重复扣费')
  for s in t['segments']:
   if s.get('file') and not (task_dir(tid)/s['file']).is_file():raise ValueError(f'第{s["index"]}段已下载的视频文件找不到，请重新导入；不会自动重新生成')
  update_task(tid,status='running')
  from segment_remake import generation_indices
  for index in generation_indices(t):
   self.check_cancel(tid);t=get_task(tid);seg=t['segments'][index]
   if seg.get('file'):
    self.state=f'正在本地检查第{index+1}段口播；已有视频，不重复生成、不扣积分'
    review_segment(tid,index);continue
   folder=task_dir(tid);log(tid,f'准备第{index+1}段（{seg["duration"]}秒），检查模型、素材与积分报价。')
   cost,generate,previous_records=self.prepare_segment(tid,index)
   # Serialize a restart request against the final paid submission boundary.
   with LOCK:
    self.check_cancel(tid)
    t=get_task(tid)
    if t['segments'][index]!=seg:raise RuntimeError('本段任务在准备时已变化，请核对后继续')
    if t['spent']+cost>t['budget']:raise RuntimeError(f'本段当前报价{cost}积分，已预留{t["spent"]}，超过上限{t["budget"]}，未提交')
    t['segments'][index].update(status='submitting',jimeng_account=self.account_route[0],jimeng_workspace=self.account_route[1],cost=cost,list_cost=getattr(self,'last_quote',{}).get('list_cost',cost),generation=generation_profile(index,t),pricing_context=pricing_context(t,task_dir(tid)),prompt=prompt_for(t,seg),records_before_submit=previous_records,submitted_at=time.strftime('%Y-%m-%d %H:%M:%S'));t['spent']+=cost;save_task(t);log(tid,f'本段预留{cost}积分（按页面当前有效报价），累计{t["spent"]}/{t["budget"]}。')
    try:generate.click()
    except Exception:
     t=get_task(tid);t['segments'][index]['status']='uncertain';save_task(t);raise
    t=get_task(tid);t['segments'][index]['status']='submitted';save_task(t);log(tid,'已提交，等待即梦生成，不会重复点击。')
   self.wait_and_download(tid,index)
  self.check_cancel(tid)
  if not self.finish_partial_remake(tid):
   update_task(tid,status='assembling');assemble(tid);self.state='生成与合成已完成'
 def finish_partial_remake(self,tid):
  t=get_task(tid)
  if t.get('remake_index') is None or all(s.get('file') for s in t['segments']):return False
  with LOCK:
   t=get_task(tid);t.pop('remake_index',None);t['status']='draft';save_task(t)
  self.state='所选片段已重做。其余片段补齐后即可合成。';log(tid,self.state);return True
worker=BrowserWorker()
