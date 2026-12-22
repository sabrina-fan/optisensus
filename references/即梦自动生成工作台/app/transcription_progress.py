"""Persist actual transcription milestones, without inventing completion rates."""
import time

def initial_progress():
    now=time.time()
    return {'stage':'queued','message':'正在准备文案识别','started_at':now,
            'stage_started_at':now,'advanced_at':now,'updated_at':now,
            'processed_seconds':0,'total_seconds':None,'percent':None}

class ProgressTracker:
    def __init__(self,sink,initial=None):
        self.sink=sink
        self.value=dict(initial or initial_progress())

    def update(self,stage,message,processed_seconds=None,total_seconds=None,percent=None):
        now=time.time();p=self.value
        advanced=stage!=p['stage'] or (processed_seconds is not None and processed_seconds>p.get('processed_seconds',0))
        if stage!=p['stage']:p['stage_started_at']=now
        if advanced:p['advanced_at']=now
        p.update(stage=stage,message=message,updated_at=now,percent=percent)
        if processed_seconds is not None:p['processed_seconds']=round(processed_seconds,2)
        if total_seconds is not None:p['total_seconds']=round(total_seconds,2)
        self.sink(dict(p))
