"""Prepare one saved segment for another attempt; keep originals and cumulative spend."""
import copy
import shutil
import uuid
import core


def generation_indices(task):
    index = task.get('remake_index')
    if index is None:
        return range(len(task['segments']))
    if type(index) is not int or not 0 <= index < len(task['segments']):
        raise ValueError('重做段号无效，请核对任务记录')
    return (index,)


def begin(task, body, worker, uploading):
    # Caller holds core.LOCK through both the durable update and worker enqueue.
    index = body.get('index')
    segments = task['segments']
    if type(index) is not int or not 0 <= index < len(segments):
        raise ValueError('请选择已有视频的片段')
    if body.get('authorized') is not True or body.get('watermark') is not True:
        raise ValueError('请确认生成授权和即梦去水印设置')
    if (uploading or worker.busy or worker.current_action or not worker.q.empty()
            or worker.restart_pending_tid or task['status']=='abandoned'):
        raise ValueError('任务正在执行或已放弃，请核对状态后重试')
    if any(s['status'] in ('submitted','submitting','uncertain') for s in segments):
        raise ValueError('请先取回已提交的结果，再重做已下载的片段')
    active = task.get('remake_index')
    if active is not None and active != index and not segments[active].get('file'):
        raise ValueError('当前还有一段正在重做，请先完成该段')
    segment = segments[index]
    if not segment.get('file') or segment['file'] != body.get('file'):
        raise ValueError('片段版本已变化，请刷新后选择要重做的视频')
    if type(body.get('budget')) is not int or body['budget'] <= task['spent']:
        raise ValueError('剩余预算不足，请先调整任务积分上限')
    folder = core.task_dir(task['id'])
    source = (folder/segment['file']).resolve()
    if not source.is_relative_to(folder.resolve()) or not source.is_file():
        raise ValueError('找不到待重做的分段原片')
    if not all(task['assets'].get(key) for key in ('person','voice')):
        raise ValueError('本任务缺少人物或音色参考素材')
    if index and task.get('production_mode')!='tour' and not segments[0].get('file'):
        raise ValueError('连续口播模式需要先取回第一段尾帧')

    archive = core.DATA/'分段重做历史'/task['id']/uuid.uuid4().hex
    archive.mkdir(parents=True)
    shutil.copy2(source,archive/source.name)
    if (archive/source.name).stat().st_size != source.stat().st_size:
        raise OSError('原片备份校验失败')
    core.write_json(archive/'task.json',task)
    updated = copy.deepcopy(task)
    candidate = updated['segments'][index]
    for key in ('speech_check','record_key','records_before_submit','submitted_at','brand_check',
                'download_original','generation','pricing_context','list_cost','jimeng_account','jimeng_workspace'):
        candidate.pop(key,None)
    candidate.update(status='draft',file=None,cost=0)
    candidate['prompt'] = core.prompt_for(updated,candidate)
    updated.update(remake_index=index,status='running',budget=body['budget'],
                   generation_authorized=True,watermark_confirmed=True)
    updated.setdefault('segment_versions',[]).append(dict(index=index,archive=str(archive),
                                      file=segment['file'],finished_file=task.get('finished_file')))
    core.save_task(updated)
    try:
        worker.enqueue('run',task['id'])
    except Exception:
        core.save_task(task)
        raise
    core.log(task['id'],f'已安排只重做第{index+1}段，原片和原任务记录已备份到 {archive}。')
