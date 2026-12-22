"""Windows user-bound encrypted supplier settings; never part of task projects."""
import ctypes
from ctypes import wintypes
import json
import os
from pathlib import Path
import secrets

from planner import provider_config


class Blob(ctypes.Structure):
    _fields_=[('size',wintypes.DWORD),('data',ctypes.POINTER(ctypes.c_ubyte))]


def crypt(raw, *, decrypt=False):
    if os.name!='nt':
        raise ValueError('加密保存需要 Windows 当前账户。')
    library=ctypes.WinDLL('crypt32',use_last_error=True)
    kernel=ctypes.WinDLL('kernel32',use_last_error=True)
    buffer=ctypes.create_string_buffer(raw)
    source=Blob(len(raw),ctypes.cast(buffer,ctypes.POINTER(ctypes.c_ubyte)));target=Blob()
    function=library.CryptUnprotectData if decrypt else library.CryptProtectData
    function.argtypes=[ctypes.POINTER(Blob),ctypes.c_void_p,ctypes.c_void_p,ctypes.c_void_p,ctypes.c_void_p,wintypes.DWORD,ctypes.POINTER(Blob)]
    function.restype=wintypes.BOOL
    kernel.LocalFree.argtypes=[ctypes.c_void_p];kernel.LocalFree.restype=ctypes.c_void_p
    if not function(ctypes.byref(source),None,None,None,None,1,ctypes.byref(target)):
        raise ValueError('Windows 账户加密操作失败，请重新保存供应商设置。')
    try:
        return ctypes.string_at(target.data,target.size)
    finally:
        if target.data:
            ctypes.memset(target.data,0,target.size);kernel.LocalFree(target.data)


class Store:
    def __init__(self, workspace):
        self.path=Path(workspace)/'.hub-private'/'provider.dpapi'

    def save(self, config):
        if config is None:
            self.path.unlink(missing_ok=True)
            return
        fields={'url':config['baseUrl'],'key':config['key'],'model':config['model'],
                'protocol':config['protocolMode'],'vision':config['vision'],'reasoningEffort':config['reasoningEffort']}
        encrypted=crypt(json.dumps(fields,ensure_ascii=False).encode())
        self.path.parent.mkdir(parents=True,exist_ok=True)
        temp=self.path.with_name('provider-'+secrets.token_hex(8)+'.tmp')
        try:
            with temp.open('xb') as stream:
                stream.write(encrypted);stream.flush();os.fsync(stream.fileno())
            temp.replace(self.path)
        finally:
            temp.unlink(missing_ok=True)

    def load(self):
        try:
            if not self.path.exists():
                return None
            if self.path.stat().st_size>32000:
                raise ValueError
            config=provider_config(json.loads(crypt(self.path.read_bytes(),decrypt=True)))
            config['revision']=secrets.token_hex(8)
            return config
        except (OSError,ValueError,TypeError,KeyError):
            raise ValueError('无法读取本机加密的供应商设置，请重新填写并保存；原加密文件未删除。') from None
