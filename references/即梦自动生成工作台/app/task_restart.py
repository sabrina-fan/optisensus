"""Stop future submissions and prepare one fresh, unauthorized task per request."""
import threading,time,uuid
import core,appearance

PENDING={'stopping','copying'}

class RestartManager:
    def __init__(self,worker):self.worker=worker

    def request(self,tid,body,uploading=False):
        if body.get('confirmed') is not True:raise ValueError('请确认放弃本次并从第一段重新准备')
        with core.LOCK:
            task=core.get_task(tid);previous=task.get('restart_request',{})
            reuse=body.get('mode')=='reuse'
            if previous.get('status') in PENDING:return task
            if previous.get('status')=='complete' and (not reuse or (body.get('request_key') and previous.get('client_key')==body['request_key'])):return task
            is_uploading=uploading() if callable(uploading) else uploading
            if is_uploading:raise ValueError('正在上传，请等待文件保存完成后再重新生成')
            if task['status'] in ('transcribing','calibrating','assembling'):raise ValueError('正在识别、测量或合成，请完成后再重新生成')
            worker=self.worker
            if worker.restart_pending_tid:raise ValueError('另一个任务正在准备重新生成，请稍候')
            if worker.current_tid!=tid and (worker.busy or worker.current_action or not worker.q.empty()):raise ValueError('其他后台操作正在执行，请结束后再重新生成本任务')
            if task['status'] in ('running','reviewing') and worker.current_tid!=tid:raise ValueError('本任务状态仍在执行中，请先确认任务已停止')
            chosen=appearance.values(task,body)
            if reuse:
                from task_reuse import prepare
                prepare(task,body)  # Validate before stopping or archiving anything.
            request={'key':uuid.uuid4().hex,'status':'stopping','requested_at':time.time(),
                     'message':'正在停止原任务的后续操作，等待当前步骤退出','appearance':chosen}
            if reuse:request.update(mode='reuse',client_key=body.get('request_key') or uuid.uuid4().hex,inputs=body)
            worker.restart_pending_tid=tid
            if worker.current_tid==tid:worker.cancel.set()
            core.update_task(tid,restart_request=request)
            threading.Thread(target=self.finish,args=(tid,),daemon=True).start()
            return core.get_task(tid)

    def finish(self,tid):
        worker=self.worker;deadline=time.monotonic()+600
        try:
            while True:
                with core.LOCK:
                    task=core.get_task(tid)
                    idle=not worker.busy and not worker.current_tid and worker.q.empty()
                    if idle and task['status'] not in ('running','reviewing','assembling','transcribing','calibrating'):break
                if time.monotonic()>=deadline:raise RuntimeError('等待原任务停止超过10分钟，未创建新任务；原视频和积分记录已保留，请检查任务状态后重试')
                threading.Event().wait(.25)
            with core.LOCK:
                task=core.get_task(tid);request=dict(task['restart_request'])
                request.update(status='copying',message='原任务已停止，正在保存历史并准备本轮内容；不会提交即梦生成')
                core.update_task(tid,restart_request=request)
            if request.get('mode')=='reuse':
                from task_reuse import commit
                commit(core.get_task(tid),request)
                return
            with core.LOCK:
                # A new task never inherits a file, tail frame, paid record or authorization.
                fresh=appearance.copy_task(task,request['appearance'],restart_key=request['key'])
                request.update(status='complete',new_task_id=fresh['id'],message='已放弃本次，重新生成任务已准备好，请在新任务确认预算并开始生成')
                core.update_task(tid,status='abandoned',restart_request=request)
                core.log(tid,'已放弃本次并新建重新生成任务；已下载视频、提交记录和积分记录均保留。即梦已提交片段不会因此取消或退款。')
        except Exception as error:
            with core.LOCK:
                task=core.get_task(tid);request=dict(task.get('restart_request',{}))
                request.update(status='failed',message='重新生成准备未完成：'+str(error))
                core.update_task(tid,restart_request=request)
                core.log(tid,request['message'])
        finally:
            with core.LOCK:
                if worker.restart_pending_tid==tid:worker.restart_pending_tid=None

def recover_interrupted():
    for path in (core.DATA/'tasks').glob('*/task.json'):
        task=core.read_json(path);request=task.get('restart_request',{})
        if request.get('status') not in PENDING:continue
        if request.get('mode')=='reuse':
            request.update(status='failed',message='应用重启，本轮覆盖准备已暂停；当前任务与已保存历史保留，可重新点击“在当前任务重新制作”，不会自动扣费')
            task['restart_request']=request;core.save_task(task);continue
        matches=[]
        for candidate in (core.DATA/'tasks').glob('*/task.json'):
            child=core.read_json(candidate)
            if child.get('restarted_from')==task['id'] and child.get('restart_key')==request.get('key') and child.get('restart_copy_complete'):matches.append(child)
        if len(matches)==1:
            request.update(status='complete',new_task_id=matches[0]['id'],message='重新生成任务已准备好，未自动提交生成')
            task['status']='abandoned'
        else:request.update(status='failed',message='应用重启，重新生成准备已暂停；未自动提交新生成。请核对已创建任务后重试')
        task['restart_request']=request;core.save_task(task)
