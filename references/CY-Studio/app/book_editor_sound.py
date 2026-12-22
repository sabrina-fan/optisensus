"""Reversible sound edits for verified, single-track BookAuto projects."""
import hashlib
import json
import re
import shutil
import tempfile
import threading

import book_soundtrack
import book_sound_library as library
import engine
import task_versions
from task_legacy_render import path, require

MIX = re.compile(r'book-mix-[a-f0-9]{32}\.m4a')
_LOCK = threading.Lock()


def inputs(folder,d):
    require(d.get('module')=='图书剪辑' and d.get('composition')=='BookAuto' and
            re.fullmatch('[0-9a-f]{12}',d.get('job') or ''),'此工程没有可调整的动作音效。')
    plan=engine.read(path(folder,'source/plan.json'))
    require(plan.get('audio')=='sound.m4a' and plan.get('fps')==d['fps'] and plan.get('frames')==d['frames'])
    start=0
    for s in plan['scenes']:
        require(type(s['from']) is int and type(s['to']) is int and s['from']==start and start<s['to']<=d['frames'])
        start=s['to']
    require(start==d['frames'])
    # A project with an edited mix is self-contained even if its task is later archived.
    archived=folder/'sound-source'
    if archived.is_dir():
        voice=path(folder,'sound-source/voice.m4a')
        meta=engine.read(path(folder,'sound-source/source.json'))
        require(meta['voice']==task_versions.digest(voice),'工程原声已变化。')
    else:
        job=path(folder.parent.parent,d['job'],directory=True)
        info=engine.read(path(job,'remotion/data.json'))
        require(info.get('audioRole')=='narration' and info.get('masterHash') and info.get('fps')==d['fps'] and info.get('frames')==d['frames'])
        voice=path(job,'remotion/public/soundtrack.m4a')
        report=engine.read(path(job,'book-sound.json'))
        require(report['frames']==d['frames'] and report['fps']==d['fps'])
        meta={'master':info['masterHash'],'voice':task_versions.digest(voice),'events':[c['frame'] for c in report['cues']]}
        meta['originalCues']=library.summary(report['cues'])
        if isinstance(report.get('search'),dict):meta['search']=report['search']
    require(task_versions.digest(path(folder,'source/public/sound.m4a'))==meta['master'],'原声与工程版本不符。')
    if 'visuals' not in meta:
        # Old plans did not retain shot categories. Recover labels without copying source paths.
        try:
            job=path(folder.parent.parent,d['job'],directory=True)
            library.attach_footage(plan['scenes'],engine.read(path(job,'book-sources.json')))
        except (ValueError,OSError,TypeError,KeyError):pass
        meta['visuals']=[[i,sc['foleyVisual']] for i,sc in enumerate(plan['scenes']) if sc.get('foleyVisual')]
    else:
        for i,label in meta['visuals']:
            if type(i) is int and 0<=i<len(plan['scenes']):plan['scenes'][i]['foleyVisual']=label
    return plan,voice,meta


def archive(folder,d):
    """Bind the reviewed voice, cue map and master to this cut, even after a rerender."""
    if (folder/'sound-source').is_dir() or d.get('composition')!='BookAuto':return
    plan,voice,meta=inputs(folder,d)
    with tempfile.TemporaryDirectory(dir=folder,prefix='save-voice-') as tmp:
        dest=type(folder)(tmp)/'audio';dest.mkdir()
        shutil.copyfile(voice,dest/'voice.m4a')
        require(task_versions.digest(dest/'voice.m4a')==meta['voice'],'原声已变化，请重新打开工程。')
        engine.write(dest/'source.json',meta)
        if not (folder/'sound-source').exists():dest.rename(folder/'sound-source')


def _choice(plan,request):
    require(isinstance(request,dict))
    profile=request.get('profile','original');muted=request.get('muted',[])
    require(profile in ('original','natural','soft','off'),'无效的动作音效设置。')
    starts={s['from'] for s in plan['scenes']}
    require(isinstance(muted,list) and len(muted)<=len(starts) and all(type(x) is int and x in starts for x in muted),'请选择本工程中的镜头。')
    return profile,sorted(set(muted)) if profile!='off' else []


def _resolve(d,plan,meta,request,online_cache=None):
    profile,muted=_choice(plan,request)
    scenes=plan['scenes'];selection=None
    if profile=='original':
        events=meta['events'];cues=meta.get('originalCues',[])
    else:
        frozen=meta.get('search') or plan.get('soundSearch')
        if frozen and frozen.get('mode')=='off':frozen=None
        selection=library.plan(scenes,d['fps'],d['frames'],profile,search=frozen,
            enabled=online_cache is not None and plan.get('soundOnline',True),cache=online_cache)
        if profile!='off' and online_cache is not None:meta['search']=selection['search']
        events=[c['frame'] for c in selection['cues']];cues=library.summary(selection['cues'])
    import bisect
    ordered=[s['from'] for s in scenes]
    active=sorted({ordered[bisect.bisect_right(ordered,f)-1] for f in events if 0<=f<d['frames']})
    filename=None
    if profile!='original' or muted:
        key=json.dumps([library.VERSION,plan.get('musicSpec'),meta['master'],meta['voice'],scenes,profile,muted,selection],sort_keys=True).encode('utf-8')
        filename='book-mix-'+hashlib.sha256(key).hexdigest()[:32]+'.m4a'
    return dict(profile=profile,muted=muted,active=active,file=filename,cues=cues,engineVersion=library.VERSION),selection


def settings(d,plan,meta,request):
    return _resolve(d,plan,meta,request)[0]


def track(folder,sound):
    if not sound or not sound.get('file'):return path(folder,'original.mp4')
    name=sound['file'];require(isinstance(name,str) and MIX.fullmatch(name))
    return path(folder,'cache/'+name)


def preview(folder,d,request):
    with _LOCK:
        plan,voice,meta=inputs(folder,d)
        profile,_=_choice(plan,request)
        if profile in ('natural','soft'):
            library.scan_turns(plan['scenes'],path(folder,'source/public',directory=True),engine.runtime()['ffmpeg'],d['fps'])
            meta['visuals']=[[i,sc['foleyVisual']] for i,sc in enumerate(plan['scenes']) if sc.get('foleyVisual')]
        spec,selection=_resolve(d,plan,meta,request,folder.parent.parent/'.book-sound-cache')
        if spec['file'] is None:return spec
        cache=path(folder,'cache',directory=True);target=cache/spec['file']
        if target.exists():track(folder,spec);return spec
        with tempfile.TemporaryDirectory(dir=cache,prefix='remix-') as temp:
            from pathlib import Path
            scratch=Path(temp);audio=scratch/'remotion/public/soundtrack.m4a'
            audio.parent.mkdir(parents=True);shutil.copyfile(voice,audio)
            require(task_versions.digest(audio)==meta['voice'],'配音已变化，请重新打开工程。')
            conf=engine.runtime();old=spec['profile']=='original'
            mixed=book_soundtrack.prepare(conf,scratch,plan,plan['scenes'],lambda _:None,
                     profile='off' if old else spec['profile'],muted=spec['muted'],
                     original=path(folder,'source/public/sound.m4a') if old else None,selection=selection)
            require(mixed!=audio and abs(engine.duration(conf,mixed)-d['frames']/d['fps'])<.14,'动作音效混合失败，请检查配音和本地音效。')
            if not (folder/'sound-source').exists():
                backup=scratch/'source';backup.mkdir()
                engine.write(backup/'source.json',meta);audio.replace(backup/'voice.m4a')
                backup.replace(folder/'sound-source')
            elif meta!=engine.read(path(folder,'sound-source/source.json')):
                engine.write(path(folder,'sound-source/source.json'),meta)
            mixed.replace(target)
        return spec


def _pinned(folder,d,plan,meta):
    # A saved mix is a decision, not a request to re-search on every project open.
    previous=d.get('sound') or {}
    if not previous.get('file'):return None
    try:track(folder,previous)
    except (OSError,ValueError):return None
    if 'active' in previous and 'cues' in previous:return previous
    # Keep a legacy cached mix intact until the user explicitly remixes it.
    legacy=dict(previous,cues=[])
    legacy['active']=settings(d,plan,meta,previous)['active']
    return legacy


def describe(folder,d):
    if not d.get('bookScenes'):return None
    try:
        plan,_,meta=inputs(folder,d)
        existing=_pinned(folder,d,plan,meta)
        if existing:return existing
        sound=settings(d,plan,meta,d.get('sound',{}))
        if sound['file'] and not (folder/'cache'/sound['file']).is_file():
            return preview(folder,d,sound)
        track(folder,sound)
        return sound
    except (OSError,KeyError,ValueError,TypeError,IndexError,AttributeError):
        return None


def saved(folder,d,request):
    plan,_,meta=inputs(folder,d)
    profile,muted=_choice(plan,request);previous=d.get('sound') or {}
    if previous.get('file') and previous.get('profile')==profile and previous.get('muted')==muted and previous.get('file')==request.get('file',previous['file']):
        pinned=_pinned(folder,d,plan,meta)
        if pinned:return pinned
    spec=settings(d,plan,meta,request)
    if 'file' in request:require(request['file']==spec['file'],'音效版本已变化，请重新选择自动匹配再保存。')
    track(folder,spec)
    return spec
