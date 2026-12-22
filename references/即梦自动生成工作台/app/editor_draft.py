"""Durable editor checkpoints, separate from generation tasks and paid records."""
import json,time
from core import LOCK,task_dir,write_json

def read(tid):
 p=task_dir(tid)/'编辑草稿.json'
 with LOCK:return json.loads(p.read_text('utf8')) if p.exists() else None

def save(tid,draft):
 if not isinstance(draft,dict) or draft.get('task')!=tid:raise ValueError('草稿任务不匹配')
 if draft.get('version')!=1 or not isinstance(draft.get('snapshot'),dict):raise ValueError('草稿格式无效')
 encoded=json.dumps(draft,ensure_ascii=False)
 if len(encoded.encode('utf8'))>1024*1024:raise ValueError('草稿超过1MB，请保存后重试')
 with LOCK:
  folder=task_dir(tid)
  # Retain every changed checkpoint, including superseded and completed
  # ones. Never remove task contents or prior drafts during autosave.
  previous=read(tid)
  if previous and previous.get('checkpoint')==draft.get('checkpoint'):return previous
  entry=draft|{'saved_at':time.strftime('%Y-%m-%d %H:%M:%S')}
  with (folder/'编辑草稿历史.jsonl').open('a',encoding='utf8') as stream:
   stream.write(json.dumps(entry,ensure_ascii=False)+'\n')
  if previous and previous.get('edited_at',0)>entry.get('edited_at',0):return previous
  write_json(folder/'编辑草稿.json',entry)
 return entry
