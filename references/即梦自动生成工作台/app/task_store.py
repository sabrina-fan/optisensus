"""Recoverable task removal. Exported finished videos stay in their own folder."""
import re
import time
from pathlib import Path
from core import LOCK,read_json,write_json

ACTIVE={'running','reviewing','assembling','transcribing','calibrating'}


def path_for(data,tid,area='tasks'):
    if not re.fullmatch(r'[a-f0-9]{12}',str(tid)):raise ValueError('任务编号无效')
    base=Path(data).resolve();root=base/area;path=root/tid
    if root.resolve()!=root or path.resolve()!=path:raise ValueError('任务目录不允许使用链接或跳转路径')
    return path


def trash(data,tid):
    with LOCK:
        source=path_for(data,tid);target=path_for(data,tid,'task-trash')
        if not source.is_dir():raise ValueError('任务不存在')
        if target.exists():raise ValueError('回收站已有同编号任务，请先恢复')
        task=read_json(source/'task.json')
        if task.get('id')!=tid:raise ValueError('任务记录编号不匹配')
        if task.get('restart_request',{}).get('status') in ('stopping','copying'):raise ValueError('正在准备重新生成，请等待完成后再删除')
        if task.get('status') in ACTIVE:raise ValueError('任务正在执行，请先停止并等待结束后删除')
        if any(s.get('status') in ('submitted','submitting','uncertain') and not s.get('file') for s in task.get('segments',[])):
            raise ValueError('任务还有已提交但未取回的片段，请先核对或下载后再删除')
        target.parent.mkdir(parents=True,exist_ok=True)
        source.rename(target)
        try:write_json(target/'task.json',dict(task,deleted_at=time.strftime('%Y-%m-%d %H:%M:%S')))
        except Exception:
            target.rename(source);raise
        return {'id':tid,'name':task.get('name'),'deleted_at':time.strftime('%Y-%m-%d %H:%M:%S')}


def restore(data,tid):
    with LOCK:
        source=path_for(data,tid,'task-trash');target=path_for(data,tid)
        if not source.is_dir():raise ValueError('回收站任务不存在')
        if target.exists():raise ValueError('已有同编号任务，未覆盖')
        task=read_json(source/'task.json')
        if task.get('id')!=tid:raise ValueError('任务记录编号不匹配')
        target.parent.mkdir(parents=True,exist_ok=True);source.rename(target)
        try:
            task.pop('deleted_at',None);write_json(target/'task.json',task)
        except Exception:
            target.rename(source);raise
        return task


def trash_items(data):
    with LOCK:
        items=[]
        for path in (Path(data)/'task-trash').glob('*/task.json'):
            try:
                safe=path_for(data,path.parent.name,'task-trash');task=read_json(safe/'task.json')
                if task.get('id')==path.parent.name:items.append({k:task.get(k) for k in ('id','name','deleted_at')})
            except (ValueError,OSError):pass
        return sorted(items,key=lambda t:t.get('deleted_at') or '',reverse=True)
