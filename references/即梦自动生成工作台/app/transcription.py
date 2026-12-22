"""Local benchmark transcription, with glossary hints and review evidence."""
import re
from pathlib import Path
from speech_review import simplified

MODELS={'small','medium'}

def quality_issues(rows):
    issues=[]
    for row in rows:
        text=row['text']
        spoken=len(re.findall(r'[\u4e00-\u9fffA-Za-z0-9]',text))
        span=row['end']-row['start']
        if '\ufffd' in text:issues.append('识别出现乱码')
        if len(re.findall('[﹔﹕]',text))>=3:issues.append('识别出现成串异常标点')
        if span>=12 and spoken<span:issues.append('长音频只识别出少量文字，可能漏词')
    return list(dict.fromkeys(issues))

def options(model='medium',keywords=''):
    if model not in MODELS:raise ValueError('文案识别模式无效')
    keywords=str(keywords).strip()
    if len(keywords)>600:raise ValueError('关键词最多600字，请只填写人名、地名、品牌和专业词')
    terms=list(dict.fromkeys(x.strip() for x in re.split(r'[,，;；、\n]+',keywords) if x.strip()))
    if len(terms)>60:raise ValueError('关键词最多60个')
    return model,'，'.join(terms)

def recognize(audio,model_dir,model_name='medium',keywords='',progress=None):
    from faster_whisper import WhisperModel
    model_name,keywords=options(model_name,keywords)
    model_source=model_name
    cache=Path(model_dir)/('models--Systran--faster-whisper-'+model_name)
    ref=cache/'refs/main'
    if ref.is_file():
        revision=ref.read_text().strip()
        if re.fullmatch(r'[a-f0-9]{40}',revision):
            snapshot=cache/'snapshots'/revision
            if all((snapshot/name).is_file() for name in ('model.bin','config.json','tokenizer.json','vocabulary.txt')):
                model_source=str(snapshot)
    duration=len(audio)/16000
    if progress:progress(stage='loading',message=('正在从E盘加载' if model_source!=model_name else '正在下载并加载')+('精准' if model_name=='medium' else '快速')+'识别模型',total_seconds=duration)
    model=WhisperModel(model_source,device='cpu',compute_type='int8',cpu_threads=4,download_root=str(model_dir),local_files_only=model_source!=model_name)
    prompt='大家好，今天和大家聊一聊。'
    if keywords:prompt+='可能出现的词语：'+keywords+'。'
    if progress:progress(stage='decoding',message='正在分析人声并识别文字，等待本轮结果',processed_seconds=0,total_seconds=duration,percent=0)
    segments,_=model.transcribe(audio,language='zh',task='transcribe',beam_size=5,
        temperature=0.0,vad_filter=True,word_timestamps=True,
        vad_parameters={'min_silence_duration_ms':500,'speech_pad_ms':400},
        initial_prompt=prompt,hotwords=keywords or None,condition_on_previous_text=False,chunk_length=20)
    rows=[]
    for segment in segments:
        raw=segment.text.strip()
        if not raw:continue
        text=simplified(raw)
        low=[simplified(w.word.strip()) for w in (segment.words or [])
             if w.probability<.55 and re.search(r'[\w\u4e00-\u9fff]',w.word)]
        reasons=[]
        if '\ufffd' in text:reasons.append('部分文字未能正确解码')
        if low:reasons.append('部分词语把握较低')
        if segment.avg_logprob<-.65:reasons.append('整句识别把握较低')
        if segment.no_speech_prob>.6:reasons.append('人声可能较弱或有干扰')
        if segment.compression_ratio>2.4:reasons.append('可能有重复文字')
        rows.append({'start':round(segment.start,2),'end':round(segment.end,2),
                     'text':text,'raw_text':raw,'needs_review':bool(reasons),
                     'reasons':reasons,'uncertain_words':low,
                     'avg_logprob':round(segment.avg_logprob,3)})
        if progress:progress(stage='decoding',message='正在识别口播，完成后会列出建议回听的句子',processed_seconds=min(duration,segment.end),total_seconds=duration,percent=min(99,int(segment.end/max(.01,duration)*100)))
    text=''.join(row['text'] for row in rows)
    if not text:raise ValueError('没有识别到语音，请确认视频含有清晰人声')
    issues=quality_issues(rows)
    if issues:
        raise ValueError('、'.join(issues)+'；本次异常结果未写入台词，请保留原稿并重试识别或回听校对')
    return {'text':text,'raw_text':''.join(row['raw_text'] for row in rows),
            'segments':rows,'model':model_name,'keywords':keywords,'duration':round(duration,2),
            'review_count':sum(row['needs_review'] for row in rows),
            'note':'可疑句为辅助提示，不代表其他文字一定正确。请重点核对人名、同音词、金额和数字。'}
