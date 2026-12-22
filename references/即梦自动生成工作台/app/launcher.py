import ctypes,hashlib,json,os,re,subprocess,sys,time,urllib.error,urllib.request
from ctypes import wintypes
from http.client import RemoteDisconnected
from window_focus import focus_title
from studio_release import fingerprint
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
for key,path in {'TEMP':ROOT/'tmp','TMP':ROOT/'tmp','HF_HOME':ROOT/'data'/'models','XDG_CACHE_HOME':ROOT/'cache'}.items():
 path.mkdir(parents=True,exist_ok=True);os.environ[key]=str(path)
url='http://127.0.0.1:'+os.environ.get('JIMENG_AUTO_PORT','18766')
local_http=urllib.request.build_opener(urllib.request.ProxyHandler({}))
TRANSIENT=(TimeoutError,ConnectionResetError,ConnectionAbortedError,RemoteDisconnected)
def loaded_release():
 try:
  # Windows may take about two seconds to report a closed loopback port.
  with local_http.open(url+'/api/version',timeout=4) as response:
   info=json.load(response)
   if info.get('app_root')!=str(ROOT.resolve()):raise RuntimeError('即梦自动生成工作台的本地端口被其他程序占用')
   return info['release']
 except urllib.error.HTTPError as error:
  raise RuntimeError('即梦自动生成工作台的本地端口被其他程序占用') from error
 except urllib.error.URLError as error:
  if isinstance(error.reason,ConnectionRefusedError) or getattr(error.reason,'winerror',None)==10061:
   return None
  if isinstance(error.reason,(ConnectionResetError,ConnectionAbortedError,RemoteDisconnected)):
   raise ConnectionResetError('本机工作台后台正在切换版本') from error
  if isinstance(error.reason,TimeoutError):
   raise TimeoutError('等待本机工作台后台响应超时，请稍等片刻后重新打开桌面快捷方式。') from error
  raise

def message(text):
 import ctypes
 ctypes.windll.user32.MessageBoxW(0,text,'即梦自动生成工作台',0x10)

def reload_backend(release):
 with local_http.open(url,timeout=4) as response:
  html=response.read().decode('utf8')
 token=re.search(r"\bTOKEN\s*=\s*'([^']+)'",html)
 if not token:raise RuntimeError('无法确认本地工作台身份')
 request=urllib.request.Request(url+'/api/reload-backend',data=b'{}',headers={'X-Studio-Token':token[1]})
 try:
  with local_http.open(request,timeout=4) as response:json.load(response)
 except urllib.error.HTTPError as error:
  raise RuntimeError(json.load(error).get('error','后台暂时无法退出')) from error
 except urllib.error.URLError as error:
  if not isinstance(error.reason,TRANSIENT):raise
 except TRANSIENT:
  pass  # The old server may have already stopped. Only poll, never replay the POST.
 for _ in range(20):
  time.sleep(.5)
  try:active=loaded_release()
  except TRANSIENT:continue
  if active is None or active==release:return active
 raise RuntimeError('旧后台退出超时，请稍后打开工作台快捷方式')

def start_backend():
 release=fingerprint()
 for attempt in range(3):
  try:
   active=loaded_release()
   break
  except TRANSIENT:
   if attempt==2:raise
   time.sleep(.4)
 if active and active!=release:active=reload_backend(release)
 if active is None:
  logs=ROOT/'data'/'logs'
  logs.mkdir(parents=True,exist_ok=True)
  with (logs/'server.log').open('ab') as log:
   backend=subprocess.Popen([str(ROOT/'runtime'/'python'/'pythonw.exe'),'-B',str(ROOT/'app'/'server.py')],cwd=ROOT,stdout=log,stderr=log,creationflags=subprocess.CREATE_NO_WINDOW)
  deadline=time.monotonic()+25
  while True:
   try:
    if loaded_release()==release:break
   except TRANSIENT:
    pass  # A newly started backend may still be loading.
   if backend.poll() is not None or time.monotonic()>=deadline:
    raise RuntimeError('工作台后台未能启动，请查看日志 '+str(logs/'server.log'))
   time.sleep(.3)

def open_workbench():
 title='即梦自动生成工作台 · 便携版'
 if focus_title(title,reuse=True):return
 edges=[Path(os.environ.get('PROGRAMFILES(X86)','C:/Program Files (x86)'))/'Microsoft/Edge/Application/msedge.exe',Path(os.environ.get('PROGRAMFILES','C:/Program Files'))/'Microsoft/Edge/Application/msedge.exe']
 edge=next((p for p in edges if p.is_file()),None)
 if edge:
  subprocess.Popen([str(edge),'--app='+url,'--user-data-dir='+str(ROOT/'data'/'app-browser'),'--disk-cache-dir='+str(ROOT/'cache'/'app-browser'),'--no-first-run'],cwd=ROOT)
  # Keep the launch lock until Edge has created the workbench window.
  deadline=time.monotonic()+12
  while time.monotonic()<deadline:
   if focus_title(title,reuse=True):return
   time.sleep(.2)
 else:
  import webbrowser
  webbrowser.open(url)

def main():
 kernel32=ctypes.windll.kernel32
 kernel32.CreateMutexW.argtypes=[ctypes.c_void_p,wintypes.BOOL,wintypes.LPCWSTR]
 kernel32.CreateMutexW.restype=wintypes.HANDLE
 kernel32.WaitForSingleObject.argtypes=[wintypes.HANDLE,wintypes.DWORD]
 kernel32.WaitForSingleObject.restype=wintypes.DWORD
 kernel32.ReleaseMutex.argtypes=[wintypes.HANDLE]
 kernel32.CloseHandle.argtypes=[wintypes.HANDLE]
 root_hash=hashlib.sha256(str(ROOT).casefold().encode('utf-8')).hexdigest()[:16]
 mutex=kernel32.CreateMutexW(None,False,'Local\\JimengAutoWorkbenchLauncher-'+root_hash)
 if not mutex:raise RuntimeError('无法锁定工作台启动流程')
 try:
  wait_result=kernel32.WaitForSingleObject(mutex,45000)
  if wait_result not in (0,0x80):raise RuntimeError('工作台正在启动，请稍后再试')
  try:
   start_backend()
   open_workbench()
  finally:
   kernel32.ReleaseMutex(mutex)
 finally:
  kernel32.CloseHandle(mutex)

if __name__=='__main__':
 try:
  main()
 except (OSError,ValueError,RuntimeError) as error:
  try:
   with (ROOT/'data'/'logs'/'server.log').open('a',encoding='utf8') as log:
    log.write(f'{time.strftime("%Y-%m-%d %H:%M:%S")} launcher: {type(error).__name__}: {error}\n')
  except OSError:pass
  message(str(error))
  sys.exit(1)
