"""Start a fresh production round in one task, preserving a verified archive."""
import copy,hashlib,math,shutil,time,uuid
from pathlib import Path
import core,appearance

def prepare(task,body):
    fresh={k:copy.deepcopy(task[k]) for k in ('id','created','assets','asset_metadata','library_id','library_name','pace_profile','benchmark_duration') if k in task}
    fresh.update(name=str(body.get('name',task['name']))[:80],script=str(body.get('script',task['script'])),
                 **appearance.values(task,body),speed=float(body.get('speed',task['speed'])),segment_seconds=30,
                 budget=int(body.get('budget',task['budget'])),duration_source=body.get('duration_source',task.get('duration_source','auto')),
                 expected_seconds=body.get('expected_seconds',task.get('expected_seconds')),
                 transcribe_model=body.get('transcribe_model',task.get('transcribe_model','medium')),
                 transcribe_keywords=str(body.get('transcribe_keywords',task.get('transcribe_keywords',''))),
                 status='draft',segments=[],spent=0,events=[],output=None,generation_authorized=False,watermark_confirmed=False,
                 asset_revision=uuid.uuid4().hex)
    if fresh['budget']<1:raise ValueError('本轮预算必须大于0')
    if not math.isfinite(fresh['speed']) or not 2<=fresh['speed']<=9:raise ValueError('语速须为2—9字/秒')
    if fresh['duration_source'] not in ('auto','text','benchmark'):raise ValueError('时长来源无效')
    if fresh['expected_seconds'] not in (None,'',0):
        seconds=float(fresh['expected_seconds'])
        if not math.isfinite(seconds) or not 0<seconds<=6000:raise ValueError('预计总时长须大于0且不超过6000秒')
    from transcription import options
    fresh['transcribe_model'],fresh['transcribe_keywords']=options(fresh['transcribe_model'],fresh['transcribe_keywords'])
    if fresh['script'].strip():
        import unified_save,tour
        # Start from an editable plan, dropping only the old run's generated
        # state. The same editor validation preserves manual speech and shots.
        editable=copy.deepcopy(task)
        editable.update(spent=0,status='draft',output=None,generation_authorized=False,watermark_confirmed=False)
        editable['segments']=[{'index':i+1,'text':s['text'],'duration':s['duration'],'status':'draft','file':None,'cost':0,
                              **({'tour':copy.deepcopy(s['tour'])} if s.get('tour') else {}),
                              **({'prompt_override':s['prompt_override']} if s.get('prompt_override') else {})}
                             for i,s in enumerate(task.get('segments',[]))]
        # Changing the route filter alone must not randomize a saved plan.
        # A genuinely different theme still gets the normal editor validation.
        if tour.enabled(editable) and tour.enabled(fresh) and tour.config(editable)['theme']==tour.config(fresh)['theme']:
            editable['tour_settings']['route']=tour.config(fresh)['route']
        prepared=unified_save.prepare(editable,body)
        fresh['script']=prepared['script'];fresh['segments']=prepared['segments']
        for key in ('timing','planning_error','tour_plan_version'):
            if key in prepared:fresh[key]=copy.deepcopy(prepared[key])
    return fresh

def digest(path):
    value=hashlib.sha256()
    with path.open('rb') as stream:
        for block in iter(lambda:stream.read(1024*1024),b''):value.update(block)
    return value.digest()

def commit(task,request):
    folder=core.task_dir(task['id']);key=request['key'];archive=folder/'history'/key
    # Pending restart blocks uploads/edits/submissions; reading the UI stays responsive.
    archive.mkdir(parents=True,exist_ok=True)
    sources=[p for p in folder.rglob('*') if 'history' not in p.relative_to(folder).parts and p.is_file()]
    for source in sources:
        if source.is_symlink() or not source.resolve().is_relative_to(folder.resolve()):raise ValueError('任务文件不允许外部链接，未覆盖当前任务')
        dest=archive/source.relative_to(folder);dest.parent.mkdir(parents=True,exist_ok=True)
        shutil.copy2(source,dest)
        if digest(source)!=digest(dest):raise OSError('历史文件校验失败，未覆盖当前任务')
    snapshot=copy.deepcopy(task);snapshot.pop('restart_request',None)
    core.write_json(archive/'task.json',snapshot)
    record={'key':key,'folder':'history/'+key,'name':task['name'],'archived_at':time.strftime('%Y-%m-%d %H:%M:%S'),
            'spent':task.get('spent',0),'status':task['status'],'output':task.get('output'),'finished_file':task.get('finished_file'),
            'segments':[{'index':s['index'],'file':s.get('file'),'status':s['status'],'cost':s.get('cost',0)} for s in task['segments']]}
    core.write_json(archive/'archive.json',record)
    fresh=prepare(task,request['inputs'])
    fresh['round_history']=copy.deepcopy(task.get('round_history',[]))+[record]
    fresh['round_number']=task.get('round_number',1)+1
    fresh['round_key']=key
    fresh['restart_request']={**request,'status':'complete','new_task_id':task['id'],
                              'message':'已保留分段和分镜设置，在当前任务准备新一轮；上一轮视频与记录保存在历史中，请确认预算与授权后开始生成'}
    fresh['restart_request'].pop('inputs',None)
    with core.LOCK:
        current=core.get_task(task['id'])
        if current.get('restart_request',{}).get('key')!=key:raise RuntimeError('覆盖请求已变化，当前任务未覆盖')
        core.save_task(fresh)
        core.log(task['id'],'上一轮视频、文案和积分记录已保存到本任务历史；本轮从第一段重新准备，未提交生成。')
    return fresh
