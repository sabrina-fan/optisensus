import ctypes
from ctypes import wintypes

def focus_title(marker, *, reuse=False):
 # Reuse matches an existing app window even when Windows denies foreground activation.
 u=ctypes.windll.user32
 u.GetForegroundWindow.restype=wintypes.HWND
 u.GetWindowTextW.argtypes=[wintypes.HWND,wintypes.LPWSTR,ctypes.c_int]
 u.IsWindowVisible.argtypes=[wintypes.HWND]
 u.IsIconic.argtypes=[wintypes.HWND]
 u.GetClassNameW.argtypes=[wintypes.HWND,wintypes.LPWSTR,ctypes.c_int]
 u.GetWindowThreadProcessId.argtypes=[wintypes.HWND,ctypes.POINTER(wintypes.DWORD)]
 for name in ('ShowWindow','SetForegroundWindow','BringWindowToTop'):
  getattr(u,name).argtypes=[wintypes.HWND,ctypes.c_int] if name=='ShowWindow' else [wintypes.HWND]
 found=[]
 cb=ctypes.WINFUNCTYPE(wintypes.BOOL,wintypes.HWND,wintypes.LPARAM)
 @cb
 def visit(h,_):
  title=ctypes.create_unicode_buffer(1024);u.GetWindowTextW(h,title,1024)
  if reuse:
   if title.value==marker and u.IsWindowVisible(h):
    class_name=ctypes.create_unicode_buffer(80)
    u.GetClassNameW(h,class_name,len(class_name))
    if class_name.value=='Chrome_WidgetWin_1':found.append(h)
  elif marker in title.value:found.append(h)
  return True
 u.EnumWindows(visit,0)
 if not found or (len(found)!=1 and not reuse):return False
 h=found[0];current=ctypes.windll.kernel32.GetCurrentThreadId();owner=u.GetWindowThreadProcessId(u.GetForegroundWindow(),None);attached=False
 try:
  if owner and owner!=current:attached=bool(u.AttachThreadInput(current,owner,True))
  if not reuse or u.IsIconic(h):u.ShowWindow(h,9)
  u.BringWindowToTop(h)
  activated=bool(u.SetForegroundWindow(h))
  return activated or reuse
 finally:
  if attached:u.AttachThreadInput(current,owner,False)