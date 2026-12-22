"""Local speech timing for a user-supplied audio file. No network calls."""
import json
import os
from pathlib import Path
import subprocess
import sys

request=json.loads(Path(sys.argv[1]).read_text(encoding='utf-8'))
sys.path.insert(0,request['asrDeps'])
import numpy as np
from faster_whisper import WhisperModel
samples=subprocess.run([request['ffmpeg'],'-nostdin','-v','error','-i',request['audio'],'-vn','-ac','1','-ar','16000','-f','s16le','-'],capture_output=True,check=True).stdout
model=WhisperModel(request['model'],device='cpu',compute_type='int8',local_files_only=True,cpu_threads=max(1,min(8,os.cpu_count() or 4,int(request.get('cpuThreads',8)))))
opts={}
if request.get('vocabulary'):
    opts.update(initial_prompt=request['vocabulary'][:150], condition_on_previous_text=False)
segments,info=model.transcribe(np.frombuffer(samples,dtype='<i2').astype('float32')/32768,language='zh',beam_size=4 if opts else 5,vad_filter=True,word_timestamps=True,**opts)
words=[]
for segment in segments:
    for w in (segment.words or []):
        words.append({'text':w.word,'start':w.start,'end':w.end})
    if opts and segment.words:words[-1]['boundary']=True
if not words:raise ValueError('没有识别到配音，请检查音频。')
Path(request['output']).write_text(json.dumps({'words':words,'language':info.language},ensure_ascii=False),encoding='utf-8')
