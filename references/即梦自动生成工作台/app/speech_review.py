"""Local speech checks are an initial screen, not proof of perfect diction."""
import difflib
import re
import os
import unicodedata


def simplified(text):
    if os.name != 'nt' or not text:return text
    # Use Windows' built-in conversion so offline installs need no model or
    # network dependency to compare traditional and simplified transcripts.
    import ctypes
    from ctypes import wintypes
    convert=ctypes.WinDLL('kernel32',use_last_error=True).LCMapStringEx
    convert.argtypes=[wintypes.LPCWSTR,wintypes.DWORD,wintypes.LPCWSTR,
                      ctypes.c_int,wintypes.LPWSTR,ctypes.c_int,
                      ctypes.c_void_p,ctypes.c_void_p,ctypes.c_ssize_t]
    convert.restype=ctypes.c_int
    size=convert('zh-CN',0x02000000,text,-1,None,0,None,None,0)
    if not size:raise ctypes.WinError(ctypes.get_last_error())
    output=ctypes.create_unicode_buffer(size)
    if not convert('zh-CN',0x02000000,text,-1,output,size,None,None,0):
        raise ctypes.WinError(ctypes.get_last_error())
    return output.value


def normalized(text):
    text=simplified(unicodedata.normalize('NFKC',text)).lower()
    # Orthographic variants share the same spoken words. Do not equate
    # arbitrary homophones, which could conceal an actual wording mistake.
    text=text.translate(str.maketrans('妳後壹贰叁肆伍陆柒捌玖拾佰仟','你后一二三四五六七八九十百千'))
    return ''.join(re.findall(r'[\u4e00-\u9fff]|[a-z0-9]',text))


def assess_speech(expected, heard, duration, silences, opening_activity_seconds=0):
    transcript=heard
    expected, heard = normalized(expected), normalized(heard)
    matcher = difflib.SequenceMatcher(None,expected,heard,autojunk=False)
    matched = sum(block.size for block in matcher.get_matching_blocks())
    coverage = matched / max(1,len(expected))
    tail = expected[-min(10,len(expected)):]
    tail_coverage = sum(b.size for b in difflib.SequenceMatcher(None,tail,heard[-max(20,len(tail)*3):],autojunk=False).get_matching_blocks()) / max(1,len(tail))
    reasons=[]
    if not heard or coverage < .85:
        reasons.append('识别内容与台词差异较大，可能存在漏词或未完整说出')
    if tail_coverage < .7:
        reasons.append('未可靠识别出结尾台词，需检查是否被截断')
    # Exempt only the explicitly planned action window at the beginning.
    # Silence extending beyond it and all later pauses still need review.
    opening=max(0,min(float(opening_activity_seconds),duration))
    gaps = [(round(max(a,opening),2),round(b,2)) for a,b in silences if b-max(a,opening) >= 1.5]
    if gaps:
        reasons.append('发现超过1.5秒的静音，需检查是否停顿过长')
    return {'status':'review' if reasons else 'passed','coverage':round(coverage,3),
            'tail_coverage':round(tail_coverage,3),'silences':gaps,'reasons':reasons,
            'recognized_text':transcript,'normalized_text':heard,'assessment_version':3,
            'opening_activity_seconds':opening,
            'duration':round(duration,2),
            'note':'本地识别初筛；口型、音色及识别歧义仍需试听检查'}


def parse_silences(stderr, duration):
    spans=[];start=None
    for match in re.finditer(r'silence_(start|end):\s*([0-9.]+)',stderr):
        value=float(match[2])
        if match[1]=='start':start=value
        elif start is not None:spans.append((start,value));start=None
    if start is not None:spans.append((start,duration))
    return spans


def voiced_pitch(audio, rate):
    """Estimate typical speaking pitch from energetic, periodic frames only."""
    import numpy as np
    # Only called with 16 kHz PCM. Work at 8 kHz, at most three 12-second windows.
    if rate != 16000 or len(audio) < rate:
        return None
    chunks = np.array_split(audio, 3)
    estimates = []
    for chunk in chunks:
        samples = chunk[:12*rate:2]
        if len(samples) < 400:
            continue
        frames = np.lib.stride_tricks.sliding_window_view(samples,400)[::160].copy()
        frames -= frames.mean(axis=1,keepdims=True)
        energy = np.linalg.norm(frames,axis=1)
        frames = frames[energy > max(float(np.quantile(energy,.3)),.03)]
        if not len(frames):
            continue
        spec = np.fft.rfft(frames,n=1024)
        ac = np.fft.irfft(abs(spec)**2)[:,:120]
        corr = ac[:,22:106]/np.maximum(ac[:,:1],1e-9)
        good = corr.max(axis=1)>.55
        estimates.extend(8000/(22+corr[good].argmax(axis=1)))
    return round(float(np.median(estimates)),1) if len(estimates)>=40 else None


def pitch_notice(current, reference, first=None):
    from math import log2
    if not current or not reference:
        return ''
    shifts=[12*log2(current/base) for base in (reference,first) if base]
    if min(shifts)>=4 or max(shifts)<=-4:
        return '本段常用音区较参考音频明显偏'+('高' if shifts[0]>0 else '低')+'，建议对比试听音色。'
    return ''


def review_file(path, expected, ffmpeg, model_name, model_dir, opening_activity_seconds=0):
    import subprocess
    import numpy as np
    from faster_whisper import WhisperModel
    result=subprocess.run([ffmpeg,'-v','error','-i',str(path),'-vn','-ac','1','-ar','16000','-f','f32le','-'],capture_output=True,timeout=600)
    if result.returncode:raise RuntimeError('无法读取生成视频的人声')
    audio=np.frombuffer(result.stdout,dtype=np.float32).copy()
    if not len(audio):raise RuntimeError('生成视频没有音轨')
    duration=len(audio)/16000
    model=WhisperModel(model_name,device='cpu',compute_type='int8',download_root=str(model_dir))
    segments,_=model.transcribe(audio,language='zh',beam_size=5,vad_filter=True)
    heard=''.join(s.text.strip() for s in segments)
    silence=subprocess.run([ffmpeg,'-hide_banner','-i',str(path),'-vn','-af','silencedetect=noise=-40dB:d=1.5','-f','null','-'],capture_output=True,timeout=600)
    if silence.returncode:raise RuntimeError('无法检查生成视频的停顿')
    check=assess_speech(expected,heard,duration,parse_silences(silence.stderr.decode('utf8','replace'),duration),opening_activity_seconds)
    check['median_pitch_hz']=voiced_pitch(audio,16000)
    return check


def measure_reference_pace(path, ffmpeg, model_name, model_dir):
    """Use reference audio only to measure delivery; never reuse its sentences."""
    import subprocess
    import numpy as np
    from faster_whisper import WhisperModel
    result=subprocess.run([ffmpeg,'-v','error','-i',str(path),'-vn','-ac','1','-ar','16000','-f','f32le','-'],capture_output=True,timeout=600)
    if result.returncode:raise RuntimeError('无法读取音色参考音频')
    audio=np.frombuffer(result.stdout,dtype=np.float32).copy()
    model=WhisperModel(model_name,device='cpu',compute_type='int8',download_root=str(model_dir))
    segments,_=model.transcribe(audio,language='zh',beam_size=5,vad_filter=True,word_timestamps=True)
    words=[]
    for segment in segments:
        words.extend(w for w in (segment.words or []) if normalized(w.word) and w.end>w.start)
    count=sum(len(normalized(w.word)) for w in words)
    if not words or count<15:raise RuntimeError('清晰口播太短，暂用正常语速；建议提供至少一句完整口播')
    elapsed=words[-1].end-words[0].start
    for previous,current in zip(words,words[1:]):
        gap=current.start-previous.end
        if gap>1.5:elapsed-=gap-.3
    rate=count/max(.1,elapsed)
    if not 2.5<=rate<=7:raise RuntimeError('无法可靠估算参考语速，暂用正常语速，请试听后调整')
    return {'speed':round(rate,2),'sample_seconds':round(elapsed,2),'spoken_characters':count,
            'source':'参考音频自然语速','note':'已排除明显长停顿；参考音频内容不作为台词'}
