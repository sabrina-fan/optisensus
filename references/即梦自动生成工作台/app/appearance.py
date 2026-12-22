"""Save appearance independently; copy paid tasks without reusing generated frames."""
import copy
import shutil
import core
from shooting import mode

def locked(task):
    return bool(task.get('spent') or any(s.get('file') or s.get('status') in ('submitted','submitting','uncertain') for s in task.get('segments',[])))

def values(task,body):
    result={key:str(body.get(key,task[key])).strip() for key in ('wardrobe','scene')}
    if any(not v or len(v)>2000 for v in result.values()):raise ValueError('服装和场景描述不能为空，且各不超过2000字')
    result['shooting_mode']=mode(body.get('shooting_mode',task.get('shooting_mode')))
    import tour
    result.update(tour.values(task,body))
    return result

def apply(task,body):
    if locked(task):raise ValueError('本条已有生成记录，后续片段需要沿用第一段画面。请点击“在当前任务重新制作”，原视频会保留')
    import tour
    previous=tour.config(task)
    task.update(values(task,body))
    if tour.enabled(task):
        if any(previous[k]!=tour.config(task)[k] for k in ('theme','route','outfit_policy','shot_pacing')) or any(not s.get('tour') for s in task['segments']):tour.decorate(task)
        else:
            for s in task['segments']:
                if previous['camera']!=tour.config(task)['camera']:s['tour']['camera']='selfie' if s['tour']['area']=='pool_inside' else 'follow' if s['tour']['area']=='pool_edge' else tour.config(task)['camera']
        import tour_ending
        tour_ending.validate(task)
        for s in task['segments']:
            s['tour']['action']=tour_ending.action(task,s)
            s['tour']['shots']=tour.shot_rows(task,s,None)
    for segment in task['segments']:segment['prompt']=core.prompt_for(task,segment)
    task.pop('preflight',None)
    core.save_task(task)
    return task

def copy_task(task,body,*,restart_key=None):
    chosen=values(task,body)
    folder=core.task_dir(task['id']).resolve();assets=[]
    names={'person':'人物参考','voice':'音色参考','benchmark':'对标视频','wardrobe_image':'服装选款图','scene_image':'场景选款图','product_reference':'产品参考','location_reference':'场地参考'}
    for role,name in task.get('assets',{}).items():
        if role not in names:continue
        path=(folder/name).resolve()
        if not path.is_relative_to(folder) or not path.is_file():raise ValueError('原任务素材文件不可用，未创建新任务')
        assets.append((role,path,names[role]+path.suffix.lower()))
    suffix=' · 重新生成' if restart_key else ' · 换装'
    new=core.create_task({'name':(task['name'][:80-len(suffix)]+suffix),'script':'',**chosen,
                          'speed':task['speed'],'budget':task['budget']})
    new['copied_from']=task['id']
    if restart_key:new.update(restarted_from=task['id'],restart_key=restart_key,restart_copy_complete=False)
    core.save_task(new)
    try:
        for role,path,name in assets:
            shutil.copy2(path,core.task_dir(new['id'])/name);new['assets'][role]=name
        for key in ('library_id','library_name','pace_profile','asset_metadata','benchmark_duration','duration_source','expected_seconds','transcribe_model','transcribe_keywords'):
            if key in task:new[key]=copy.deepcopy(task[key])
        new['script']=task['script']
        if task['segments']:
            new['segments']=[{'index':i+1,'text':s['text'],'duration':s['duration'],'status':'draft','file':None,'cost':0} for i,s in enumerate(task['segments'])]
            new['script']=''.join(s['text'] for s in new['segments'])
            if task.get('timing'):new['timing']=copy.deepcopy(task['timing'])
            import tour
            tour.decorate(new)
            for s in new['segments']:
                s['speech_rate']=round(core.weighted_count(s['text'])/s['duration'],2)
                s['prompt']=core.prompt_for(new,s)
        elif new['script'].strip():core.plan_task(new)
        if restart_key:new['restart_copy_complete']=True
        core.save_task(new)
        core.log(new['id'],('已从放弃的任务复制文案、人物、音色与服装场景；' if restart_key else '已复制文案、人物和音色，并应用新服装与场景；')+'从新第一段开始生成，不沿用原任务视频或尾帧。复制本身不扣积分。')
        return core.get_task(new['id'])
    except Exception:
        new['status']='attention';core.save_task(new)
        core.log(new['id'],'换装任务复制未完成，原任务保持不变，请检查素材文件。')
        raise
