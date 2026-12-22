"""Render data-only edits with the Hub's own, verified Remotion template."""
import copy
from pathlib import Path
import re
import shutil
import tempfile

import engine
import task_versions


ROOT = engine.ROOT/'template'
BASE = tuple(n for n in engine.TEMPLATE_FILES if n != 'index.tsx')
REV = (*BASE, 'CaseCameraStudy.tsx', 'CodexCamera.tsx')
ATTACH = re.compile(r'[0-9a-f]{16}[.](?:png|jpe?g|webp|mp4|mov|m4v|mkv|webm)')
OUTPUT = re.compile(r'(?:final|preview)-[A-Za-z0-9_-]{1,55}[.]mp4|layout-[A-Za-z0-9_-]{1,55}[.]png')
CLIP = re.compile(r'clip-[0-9]{3,6}[.]mp4')
EDIT_MEDIA = re.compile(r'edit-[0-9a-f]{32}[.](?:png|mp4)')


def require(ok, msg='剪辑参数无效，请核对范围和字段。'):
    if not ok:
        raise ValueError(msg)


def path(root, name, *, directory=False):
    p = root/name
    require(p.is_relative_to(root) and p.resolve()==p and (p.is_dir() if directory else p.is_file()),'任务文件不存在或不在指定目录。')
    return p


def record(data, required, optional=()):
    require(type(data) is dict and set(required) <= data.keys() <= set(required)|set(optional))


def number(v, lo, hi, *, int_only=False):
    require((type(v) is int if int_only else type(v) in (float,int)) and lo <= v <= hi)


def string(v, n):
    require(type(v) is str and 0 < len(v) <= n and not re.search(r'[\x00-\x1f]',v))


def bind(project, job, context):
    """Freeze inputs before starting the Codex process; never load its executable files."""
    edit=context['editable']
    if not edit.get('matchesRevision') or job.get('finalOverlays') or context.get('legacyColorFilter'):
        return None
    jobdir=project.parent
    active=context.get('activeOutput')
    if edit['kind']=='codex':
        filename=active['file'] if active else context['assets']['final']
        movie=path(project,filename)
        key=task_versions.digest(movie)
        saved=jobdir/'.hub-render'/key
        if saved.resolve()!=saved or not saved.is_dir():
            return None
        recipe=engine.read(path(saved,'hub-recipe.json'))
        source_audio=jobdir/recipe['audio'] if recipe.get('audio') else None
        if source_audio:
            source_audio=path(jobdir,recipe['audio'])
        return {'directory':saved,'public':saved/'public','data':engine.read(path(saved,'data.json')),
                'props':engine.read(path(saved,'revision-props.json')),'movie':movie,
                'audio':source_audio,'kind':active['kind'] if active else 'final','bounds':recipe.get('previewRange')}
    if edit['kind'] not in ('legacy','legacyRevision'):
        return None
    if edit['kind']=='legacyRevision':
        match=re.fullmatch(r'(?:final-|revisions/project-base-)([0-9a-f]{16})[.]mp4',str(job.get('finalOverlayBase') or job.get('final') or ''))
        revision=match[1] if match else (job.get('appliedLook') or {}).get('id')
        if not isinstance(revision,str) or not re.fullmatch(r'[0-9a-f]{16}',revision):
            return None
        source=path(jobdir,'revisions/'+revision,directory=True)
        props=engine.read(path(source,'revision-props.json'))
        expected=job.get('finalProjectLook') if job.get('final') else (job.get('appliedLook') or {}).get('look')
        if props.get('revision')!=expected:
            return None
    else:
        source=path(jobdir,'remotion',directory=True)
        props={k:v for k,v in {'style':job.get('style'),'segmentEffect':job.get('segmentEffect')}.items() if v is not None}
    names=REV if edit['kind']=='legacyRevision' else BASE
    entry='RevisionEntry.tsx' if edit['kind']=='legacyRevision' else 'index.tsx'
    for name, expected in [('index.tsx',entry), *((n,n) for n in names)]:
        if not (source/name).is_file() or task_versions.digest(path(source,name))!=task_versions.digest(ROOT/expected):
            return None
    rev=props.get('revision') or {}
    if rev.get('replacements') or rev.get('illustrations') or props.get('caseCamera'):
        return None
    # The referenced source video and media live outside the Codex work directory.
    legacy=jobdir/'remotion'
    kind='final' if job.get('final') and context.get('selectedAsset')!='preview' else 'preview'
    data=engine.read(path(source,'data.json'))
    if not props.get('style'):
        props['style']='route' if job.get(kind) else 'task-clean'
    return {'directory':source,'public':path(legacy,'public',directory=True),
            'data':data,'props':props,
            'movie':path(jobdir,job[kind]) if job.get(kind) else None,
            'audio':path(jobdir,job['final']) if kind=='final' and job.get('final') else None,
            'kind':kind,'bounds':job.get('previewRange')}


def validate_data(data):
    for k in ('width','height'):
        number(data[k],144,2560,int_only=True)
    number(data['fps'],24,60,int_only=True)
    number(data['frames'],1,data['fps']*1800,int_only=True)
    require(type(data['captions']) is list and len(data['captions'])<=10000)
    require(type(data['clips']) is list and 0<len(data['clips'])<=2000)
    cursor=0
    for clip in data['clips']:
        record(clip,('file','from','length'),('sourceFrame',))
        if data.get('kind') == 'book-animation':
            require(len(data['clips']) == 1 and clip['file'] == 'soundtrack.m4a', '图书音轨无效。')
        else:
            require(type(clip['file']) is str and CLIP.fullmatch(clip['file']))
        number(clip['from'],cursor,cursor,int_only=True)
        number(clip['length'],1,data['frames']-cursor,int_only=True)
        cursor+=clip['length']
    require(cursor==data['frames'])


def edit_data(data, edits):
    require(type(edits) is list and len(edits)<=40)
    replacements={}
    for e in edits:
        record(e,('cue','old','text'))
        n=e['cue']
        number(n,0,len(data['captions'])-1,int_only=True)
        require(n not in replacements and data['captions'][n]['text']==e['old'],'字幕版本不符，请读取当前底稿。')
        string(e['text'],42)
        replacements[n]=e['text']
    return engine.text_timeline(data,{'captionText':{str(k):v for k,v in replacements.items()}})


def route_args(route, data, props, allowed):
    record(route,('from','to','stops'))
    lo,hi=route['from'],route['to']
    fps=data['fps']
    number(lo,0,data['frames']-1,int_only=True)
    number(hi,lo+2*fps,min(data['frames'],lo+60*fps),int_only=True)
    rev=props.get('revision') or {}
    occupied=[props.get('segmentEffect'),rev.get('camera'), *rev.get('montage',[])]
    for part in occupied:
        require(not part or not (lo<part['to'] and hi>part['from']) or lo<=part['from'] and hi>=part['to'],
                '运镜区间必须完整覆盖旧动效，或避开旧动效。')
    stops=route['stops']
    require(type(stops) is list and 2<=len(stops)<=8)
    prev=lo-1
    for i,s in enumerate(stops):
        record(s,('frame','x','y','zoom','bend','title','detail'),('attachment','keepMedia'))
        number(s['frame'],prev+1,lo if i==0 else hi-1,int_only=True)
        prev=s['frame']
        for k in ('x','y'):
            number(s[k],-4,4)
        number(s['zoom'],.7,1.12)
        number(s['bend'],-1.4,1.4)
        string(s['title'],24)
        string(s['detail'],52)
        if 'keepMedia' in s:
            require(type(s['keepMedia']) is bool and 'attachment' not in s)
        if 'attachment' in s:
            key=s['attachment']
            require(type(key) is str and ATTACH.fullmatch(key) and key in allowed,'只能使用本轮明确附上的图片或视频。')


def normalize(conf, public, source, fps, log, cancel):
    ext=source.suffix.lower()
    image=ext in engine.REPLACEMENT_IMAGES
    name='edit-'+task_versions.digest(source)[:32]+('.png' if image else '.mp4')
    dst=public/name
    if not dst.exists():
        vf='scale=960:960:force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1'
        fmt=engine.REPLACEMENT_FORMATS[ext]
        engine.run([conf['ffmpeg'],'-v','error','-nostdin','-protocol_whitelist','file','-f',fmt,
                    *(['-enable_drefs','0','-use_absolute_path','0'] if fmt=='mov' else []),'-i',source,
                    '-map','0:v:0','-an','-sn','-dn','-vf',vf if image else f'fps={fps},'+vf,
                    *(['-frames:v','1','-c:v','png','-update','1'] if image else
                      ['-t','60','-c:v','libx264','-preset','fast','-crf','18','-pix_fmt','yuv420p']),dst],log,timeout=120,cancel=cancel)
    track=next(s for s in engine.media_info(conf,dst)['streams'] if s['codec_type']=='video')
    n=None if image else int(track['nb_frames'])
    require(image or n>0,'实拍视频没有可用画面。')
    return name,n


def install_route(route, props, project, allowed, conf, public, fps, log, cancel):
    old=props.get('routes',[])
    lo,hi=route['from'],route['to']
    prev=next((r for r in old if (r['from'],r['to'])==(lo,hi)),None)
    remaining=[r for r in old if r is not prev]
    require(len(remaining)<8 and all(hi<=r['from'] or lo>=r['to'] for r in remaining),'新版运镜与已有画布重叠。')
    for i,s in enumerate(route['stops']):
        if 'attachment' in s:
            src=path(project,'attachments/'+s.pop('attachment'))
            require(src.stat().st_size<=300_000_000)
            s['media'],n=normalize(conf,public,src,fps,log,cancel)
            if n is not None:
                s['mediaFrames']=n
        elif s.pop('keepMedia',False):
            require(prev and i<len(prev['stops']) and 'media' in prev['stops'][i],'这个镜头没有可保留的实拍。')
            s.update({k:v for k,v in prev['stops'][i].items() if k in ('media','mediaFrames')})
    props['routes']=sorted([*remaining,route],key=lambda r:r['from'])


def write_srt(target, data, lo, hi):
    def stamp(f):
        sec,ms=divmod(round((f-lo)*1000/data['fps']),1000)
        minutes,s=divmod(sec,60)
        h,m=divmod(minutes,60)
        return f'{h:02}:{m:02}:{s:02},{ms:03}'
    cues=[c for c in data['captions'] if c['from']<hi and c['to']>lo]
    target.write_text(''.join(f"{i}\n{stamp(max(lo,c['from']))} --> {stamp(min(hi,c['to']))}\n{c['text']}\n\n" for i,c in enumerate(cues,1)),encoding='utf-8')


def render(project, binding, args, allowed, progress, *, cancel=None, guided_routes=()):
    record(args,('output',),('frame','range','captions','route'))
    name=args['output']
    require(type(name) is str and OUTPUT.fullmatch(name))
    out=path(project,'out',directory=True)
    result=out/name
    srt=result.with_suffix('.srt')
    still=name.endswith('.png')
    require(result.resolve()==result and srt.resolve()==srt and not result.exists() and not srt.exists(),'请使用新的导出版本名。')
    conf=engine.runtime()
    data=copy.deepcopy(binding['data'])
    props=copy.deepcopy(binding['props'])
    validate_data(data)
    data=edit_data(data,args.get('captions',[]))
    route=copy.deepcopy(args.get('route'))
    if route is not None:
        route_args(route,data,props,allowed)
    require(('frame' in args)==still and ('range' not in args or name.startswith('preview-')))
    lo,hi=0,data['frames']
    if still:
        number(args['frame'],0,hi-1,int_only=True)
    elif name.startswith('preview-'):
        bounds=args.get('range') or binding['bounds'] or [0,min(hi,10*data['fps'])]
        require(type(bounds) is list and len(bounds)==2)
        lo,hi=bounds
        number(lo,0,data['frames']-1,int_only=True)
        number(hi,lo+1,min(data['frames'],lo+30*data['fps']),int_only=True)

    with tempfile.TemporaryDirectory(prefix='hub-render-',dir=project.parent) as folder:
        work=Path(folder).resolve()
        src=work/'source'
        public=src/'public'
        public.mkdir(parents=True)
        for n in (*REV,'TaskCanvas.tsx','TaskEntry.tsx'):
            shutil.copyfile(ROOT/n,src/('index.tsx' if n=='TaskEntry.tsx' else n))
        for n in {c['file'] for c in data['clips']}:
            shutil.copyfile(path(binding['public'],n),public/n)
        for r in props.get('routes',[]):
            for n in {s['media'] for s in r['stops'] if 'media' in s}:
                require(EDIT_MEDIA.fullmatch(n))
                shutil.copyfile(path(binding['public'],n),public/n)
        if route is not None:
            install_route(route,props,project,allowed,conf,public,data['fps'],work/'process.log',cancel)
        for route in guided_routes:
            install_route(copy.deepcopy(route),props,project,allowed,conf,public,data['fps'],work/'process.log',cancel)
        engine.write(src/'data.json',data)
        audio=binding.get('audio')
        engine.write(src/'hub-recipe.json',{'previewRange':[lo,hi] if name.startswith('preview-') else binding['bounds'],
                                           'audio':audio.relative_to(project.parent).as_posix() if audio else None})
        progress('正在渲染已核验的工程')
        staged=work/name
        flags=[f"--frame={args['frame']}",'--scale=.5'] if still else [f'--frames={lo}-{hi-1}','--scale=.5' if name.startswith('preview-') else '--scale=1']
        engine.cli(conf,work,'still' if still else 'render',staged,props['style'],[*flags,'--is-production=false'],
                   project=src,public_dir=public,revision_props=props,
                   progress=lambda phase,**p:progress(f"{phase} {p['done']}/{p['total']} 帧"),cancel=cancel)
        progress('正在校验输出')
        require(staged.stat().st_size>1000,'没有生成有效画面。')
        if not still:
            def verify(p):
                tracks={s['codec_type']:s for s in engine.media_info(conf,p)['streams']}
                require({'video','audio'}<=tracks.keys() and int(tracks['video']['nb_frames'])==hi-lo,'导出缺少原声或帧数不符。')
            verify(staged)
            if audio and name.startswith('final-'):
                require(abs(float(engine.media_info(conf,audio)['format']['duration'])-(hi-lo)/data['fps'])<=.14,'与现有成片时长不符。')
                mux=work/'checked.mp4'
                engine.run([conf['ffmpeg'],'-v','error','-nostdin','-i',staged,'-i',audio,'-map','0:v:0','-map','1:a:0',
                            '-c','copy','-movflags','+faststart',mux],work/'process.log',timeout=90,cancel=cancel)
                verify(mux)
                staged=mux
            write_srt(work/'cut.srt',data,lo,hi)

        # The quick re-edit recipe is stored outside the writable task sandbox.
        if not still:
            cache=project.parent/'.hub-render'
            require(cache.resolve()==cache)
            cache.mkdir(exist_ok=True)
            trusted=cache/task_versions.digest(staged)
            require(trusted.resolve()==trusted)
            if not trusted.exists():
                src.rename(trusted)
            progress('正在保存新版本')
        published=False
        staged_srt=False
        try:
            with result.open('xb') as target, staged.open('rb') as source:
                published=True
                shutil.copyfileobj(source,target)
            if not still:
                with tempfile.TemporaryDirectory(prefix='hub-source-',dir=project) as draft:
                    p=Path(draft)/'remotion'
                    shutil.copytree(trusted,p)
                    task_versions.checkpoint(project,result,p,engine='hub-remotion',entry='index.tsx',props=p/'revision-props.json')
                with srt.open('xb') as target, (work/'cut.srt').open('rb') as source:
                    staged_srt=True
                    shutil.copyfileobj(source,target)
        except (ValueError,OSError):
            if published:
                result.unlink(missing_ok=True)
            if staged_srt:
                srt.unlink(missing_ok=True)
            raise
    return name
