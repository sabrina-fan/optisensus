"""Local reusable identities; all files stay inside the data library."""
import json
import re
import shutil
import time
import uuid
import threading
from functools import wraps
from pathlib import Path

LOCK=threading.RLock()


def synchronized(fn):
    @wraps(fn)
    def wrapped(*args,**kwargs):
        with LOCK:return fn(*args,**kwargs)
    return wrapped


def item_path(data,item_id,area='library'):
    if not re.fullmatch(r'[a-f0-9]{12}',str(item_id)):
        raise ValueError('素材编号无效')
    base=Path(data).resolve()
    root=base/area
    path=root/item_id
    if root.resolve()!=root or path.resolve()!=path:
        raise ValueError('素材目录不允许使用链接或跳转路径')
    return path


def folder(data, item_id):
    path=item_path(data,item_id)
    if not path.is_dir():raise ValueError('素材不存在')
    return path


@synchronized
def read(data,item_id):
    return json.loads((folder(data,item_id)/'template.json').read_text('utf8'))


@synchronized
def write(data,meta):
    path=folder(data,meta['id'])/'template.json'
    temporary=path.with_suffix('.tmp')
    temporary.write_text(json.dumps(meta,ensure_ascii=False,indent=2),encoding='utf8')
    temporary.replace(path)


@synchronized
def create(data,name):
    item_id=uuid.uuid4().hex[:12]
    item_path(data,item_id).mkdir(parents=True)
    meta={'id':item_id,'name':str(name or '新的人物与音色')[:80],
          'assets':{},'created':time.strftime('%Y-%m-%d %H:%M:%S')}
    write(data,meta)
    return meta


@synchronized
def ready(data,meta):
    return all(meta.get('assets',{}).get(role) and (folder(data,meta['id'])/meta['assets'][role]).is_file() for role in ('person','voice'))


def safe_file(data,item_id,name):
    base=folder(data,item_id).resolve()
    path=(base/name).resolve()
    if not path.is_relative_to(base) or not path.is_file():raise ValueError('素材文件不存在')
    meta=read(data,item_id)
    if name not in meta.get('assets',{}).values():raise ValueError('只允许预览已保存的素材')
    return path


@synchronized
def store_task(data,task,task_folder,name):
    if not all(task.get('assets',{}).get(role) for role in ('person','voice')):
        raise ValueError('请先导入人物视频和音色音频')
    meta=create(data,name)
    for role in ('person','voice'):
        name=task['assets'][role]
        src=(Path(task_folder)/name).resolve()
        if not src.is_relative_to(Path(task_folder).resolve()) or not src.is_file():raise ValueError('任务素材不存在')
        dest=('人物参考' if role=='person' else '音色参考')+src.suffix.lower()
        shutil.copy2(src,folder(data,meta['id'])/dest)
        meta['assets'][role]=dest
    if task.get('pace_profile'):meta['pace_profile']=task['pace_profile']
    write(data,meta)
    return meta


@synchronized
def trash(data,item_id):
    source=folder(data,item_id)
    target=item_path(data,item_id,'library-trash')
    if target.exists():raise ValueError('回收站已有同编号素材，请先恢复')
    meta=read(data,item_id)
    if meta.get('id')!=item_id:raise ValueError('素材记录编号不匹配')
    target.parent.mkdir(parents=True,exist_ok=True)
    source.rename(target)
    try:
        removed=dict(meta,deleted_at=time.strftime('%Y-%m-%d %H:%M:%S'))
        temporary=target/'template.tmp'
        temporary.write_text(json.dumps(removed,ensure_ascii=False,indent=2),encoding='utf8')
        temporary.replace(target/'template.json')
    except Exception:
        target.rename(source)
        raise
    return removed


@synchronized
def restore(data,item_id):
    source=item_path(data,item_id,'library-trash')
    target=item_path(data,item_id)
    if not source.is_dir():raise ValueError('回收站素材不存在')
    if target.exists():raise ValueError('素材库已有同编号素材，未覆盖')
    meta=json.loads((source/'template.json').read_text('utf8'))
    if meta.get('id')!=item_id:raise ValueError('素材记录编号不匹配')
    target.parent.mkdir(parents=True,exist_ok=True)
    source.rename(target)
    try:
        clean={k:v for k,v in meta.items() if k!='deleted_at'}
        write(data,clean)
    except Exception:
        target.rename(source)
        raise
    return clean


@synchronized
def trash_items(data):
    items=[]
    for path in (Path(data)/'library-trash').glob('*/template.json'):
        try:
            safe=item_path(data,path.parent.name,'library-trash')
            meta=json.loads((safe/'template.json').read_text('utf8'))
            if meta.get('id')==path.parent.name:
                items.append({k:meta.get(k) for k in ('id','name','deleted_at')})
        except (ValueError,OSError):pass
    return sorted(items,key=lambda item:item.get('deleted_at') or '',reverse=True)
