import subprocess

import engine


STAGE = 'add-final-overlay'
ILLUSTRATION = 'replace-final-illustration'
REMOVE_ILLUSTRATION = 'remove-final-illustration'
FEEDBACK = 'plan-final-revision'
SAMPLE = 'sample-final-revision'
PUBLISH = 'publish-final-revision'
STAGES = (STAGE, ILLUSTRATION, REMOVE_ILLUSTRATION, FEEDBACK, SAMPLE, PUBLISH)
LIMIT = 24


def details(state, start, end, offset, rect):
    if (any(type(t) not in (int, float) or not 0 <= t <= 1800 for t in (start, end, offset)) or
            not start < end <= (state.get('seconds') or 0) or round(end*engine.FPS)-round(start*engine.FPS) < 3):
        raise ValueError('请选择成片内至少 0.10 秒的区间。')
    if (not isinstance(rect, list) or len(rect) != 4 or
            any(type(v) not in (int, float) or not 0 <= v <= 1 for v in rect)):
        raise ValueError('请选择画面内的矩形位置。')
    x, y, w, h = rect
    if min(w, h) < .02 or x+w > 1.000001 or y+h > 1.000001:
        raise ValueError('请框出画面内更大的区域。')
    if len(state.get('finalOverlays', [])) >= LIMIT:
        raise ValueError(f'一条成片最多添加 {LIMIT} 个素材图层。')
    return {'from':round(start*engine.FPS)/engine.FPS, 'to':round(end*engine.FPS)/engine.FPS,
            'offset':offset, 'rect':rect}


def tracks(info, media_type):
    return [s for s in info['streams'] if s['codec_type'] == media_type]


def illustration_slots(job, state):
    if state.get('status') != 'done' or not state.get('final') or state.get('style') not in ('minimal-ui','warm-paper'):
        return []
    try:
        case = engine.revision_project(job, state)
        data = engine.read(job/'remotion/data.json')
        if case:
            items = [('case-question','问号插画',1.87,6.80,3.7), ('case-hours','8 小时图示',5.28,9.29,7.3)]
        elif state['style'] == 'warm-paper':
            beats, fps = data['beats'], data['fps']
            items = [(f'paper-{i}',f"第 {i+1} 段插画 · {beat['title']}",beat['frame']/fps,
                      (beats[i+1]['frame'] if i+1<len(beats) else data['frames'])/fps,beat['frame']/fps+.45)
                     for i,beat in enumerate(beats)]
        else:
            return []
        look = state.get('finalProjectLook') or (state.get('appliedLook') or {}).get('look', {})
        result = []
        for key, label, start, end, sample in items:
            end = min(end, state['seconds'])
            if end-start < .1:
                continue
            row = {'id':key, 'label':label, 'start':start, 'end':end,
                   'sample':min(sample, max(start, end-.04))}
            if key in look.get('hiddenIllustrations', []):
                row['hidden'] = True
            replacement = look.get('illustrations', {}).get(key)
            if replacement:
                low, high = (replacement['from']/engine.FPS, replacement['to']/engine.FPS)
                row['replacement'] = {'kind':replacement['kind'], 'start':low, 'end':high}
                if not low <= row['sample'] < high:
                    row['sample'] = (low + high) / 2
            result.append(row)
        return result
    except (OSError, ValueError, KeyError, TypeError):
        return []


def normalize(conf, raw, asset, suffix, frames, offset, log):
    still = suffix in engine.REPLACEMENT_IMAGES
    scale = 'scale=1440:1440:force_original_aspect_ratio=decrease:force_divisible_by=2:reset_sar=1'
    seek = [] if still else ['-ss',f'{offset:.6f}']
    opts = ['-frames:v','1','-vf',scale+',format=rgba','-update','1'] if still else [
        '-frames:v',frames,'-vf',f'fps={engine.FPS},'+scale,'-c:v','libx264','-crf','18','-preset','fast','-pix_fmt','yuv420p']
    try:
        engine.run([conf['ffmpeg'],'-nostdin','-v','error','-y',*seek,'-protocol_whitelist','file',
                    '-f',engine.REPLACEMENT_FORMATS[suffix],'-i',raw,'-map','0:v:0','-an','-sn','-dn',*opts,asset],log,timeout=180)
        video = tracks(engine.media_info(conf, asset), 'video')[0]
    except (ValueError, OSError, KeyError, IndexError, subprocess.SubprocessError) as exc:
        raise ValueError('无法读取新素材，请检查文件格式和素材起点。') from exc
    if not still and video.get('nb_frames') != str(frames):
        raise ValueError('新视频不够长，请缩短出现时段或提前素材起点。')


def check_movie(conf, source, output):
    before, after = engine.media_info(conf, source), engine.media_info(conf, output)
    base, new = tracks(before, 'video')[0], tracks(after, 'video')[0]
    if (any(base.get(k) != new.get(k) for k in ('width','height','nb_frames','avg_frame_rate')) or
            tracks(before,'audio') != tracks(after,'audio') or not tracks(after,'audio') or
            abs(float(before['format']['duration'])-float(after['format']['duration'])) > 1/engine.FPS):
        raise ValueError('新版成片的画幅、帧数、时长或音轨校验未通过。')


def compose(conf, job, source, layers, staged, progress):
    directory = job/'revisions'
    base = tracks(engine.media_info(conf, source), 'video')[0]
    width, height = base['width'], base['height']
    sources = []
    filters = ['[0:v:0]setpts=PTS-STARTPTS[v0]']
    for i, layer in enumerate(layers, 1):
        sources.extend(['-i',directory/layer['file']])
        x,y,w,h = layer['rect']
        left, top = round(x*width), round(y*height)
        rw,rh = min(width-left,round(w*width)), min(height-top,round(h*height))
        start, stop = layer['from'], layer['to']
        filters.append(f'[{i}:v:0]scale={rw}:{rh}:force_original_aspect_ratio=decrease:reset_sar=1,'
                       f'format=yuva420p,setpts=PTS-STARTPTS+{start:.6f}/TB[a{i}]')
        filters.append(f'[v{i-1}][a{i}]overlay=x={left}+({rw}-overlay_w)/2:y={top}+({rh}-overlay_h)/2:'
                       f"enable='gte(t,{start:.6f})*lt(t,{stop:.6f})'[v{i}]")
    total = int(base.get('nb_frames') or 0) if str(base.get('nb_frames','')).isdigit() else None

    def on_line(line):
        key, _, value = line.partition('=')
        if key == 'frame' and value.strip().isdecimal():
            progress('正在合成新版成片', done=int(value), total=total, unit='帧')

    progress('正在合成新版成片')
    engine.run([conf['ffmpeg'],'-nostdin','-v','error','-y','-progress','pipe:1','-nostats',
                '-i',source,*sources,'-filter_complex_threads','1','-filter_complex',';'.join(filters),
                '-map',f'[v{len(layers)}]','-map','0:a?','-map_metadata','0','-c:v','libx264','-crf','17',
                '-preset','fast','-pix_fmt','yuv420p','-c:a','copy','-movflags','+faststart',staged],
                job/'process.log',on_line=on_line)
    progress('正在校验新版成片')
    check_movie(conf, source, staged)


def render(conf, job, state, task, progress):
    directory = job/'revisions'
    item = task['overlay'].copy()
    nid = task['id']
    suffix = item.pop('ext')
    original = state.get('finalOverlayBase', state['final'])
    source = job/original
    out = job/f'final-{nid}.mp4'
    staged = directory/f'render-final-{nid}.mp4'
    raw = directory/f'overlay-upload-{nid}{suffix}'
    still = suffix in engine.REPLACEMENT_IMAGES
    asset = directory/(f'overlay-{nid}.png' if still else f'overlay-{nid}.mp4')
    log = job/'process.log'
    try:
        progress('正在读取叠加素材')
        item['file'] = asset.name
        item['kind'] = 'image' if still else 'video'
        frames = round(item['to']*engine.FPS)-round(item['from']*engine.FPS)
        normalize(conf, raw, asset, suffix, frames, item['offset'], log)
        layers = [*state.get('finalOverlays', []), item]
        compose(conf, job, source, layers, staged, progress)
        staged.replace(out)
        return {'final':out.name,'finalOverlayBase':original,'finalOverlays':layers}
    except Exception:
        asset.unlink(missing_ok=True)
        raise
    finally:
        raw.unlink(missing_ok=True)
        staged.unlink(missing_ok=True)


def render_project(conf, job, state, draft, progress):
    directory = job/'revisions'
    nid = draft['id']
    raw = directory/f'project-picture-{nid}.mp4'
    graded = directory/f'project-grade-{nid}.mp4'
    base = directory/f'project-base-{nid}.mp4'
    staged = directory/f'render-final-{nid}.mp4'
    out = job/f'final-{nid}.mp4'
    old = job/state['final']
    layers = state.get('finalOverlays', [])
    try:
        progress('正在重渲染成片工程')
        engine.revision_shot(conf, job, state, draft, 'render', raw, [], progress)
        grade = state.get('previewGrade')
        if grade:
            engine.grade_movie(conf, job, raw, graded, grade['tone'], progress=progress)
        engine.run([conf['ffmpeg'],'-nostdin','-v','error','-y','-i',graded if grade else raw,'-i',old,
                    '-map','0:v:0','-map','1:a','-c','copy','-movflags','+faststart',base],job/'process.log')
        check_movie(conf, old, base)
        if layers:
            compose(conf, job, base, layers, staged, progress)
            staged.replace(out)
            relative_base = base.relative_to(job).as_posix()
        else:
            base.replace(out)
            relative_base = out.name
        result = {'final':out.name,'finalOverlayBase':relative_base,'finalProjectLook':draft['look']}
        if draft['look'].get('captionText'):
            result['finalSrt'] = engine.version_subtitles(job,out.name,draft)
        return result
    finally:
        for path in (raw, graded, staged):
            path.unlink(missing_ok=True)
        if not out.is_file():
            base.unlink(missing_ok=True)


def sample_project(conf, job, state, draft, progress):
    lo,hi = draft['sampleRange']
    fps = draft['fps']
    out = job/f"final-review-{draft['id']}.mp4"
    raw = job/'revisions'/f"review-picture-{draft['id']}.mp4"
    graded = job/'revisions'/f"review-grade-{draft['id']}.mp4"
    work = job/'revisions'/f"review-audio-{draft['id']}.mp4"
    try:
        engine.revision_shot(conf,job,state,draft,'render',raw,[f'--frames={lo}-{hi-1}','--scale=0.5','--is-production=false'],progress)
        grade = state.get('previewGrade')
        if grade:
            engine.grade_movie(conf,job,raw,graded,grade['tone'],progress=progress)
        engine.run([conf['ffmpeg'],'-nostdin','-v','error','-y','-i',graded if grade else raw,
                    '-ss',f'{lo/fps:.6f}','-i',job/state['final'],'-map','0:v:0','-map','1:a:0',
                    '-t',f'{(hi-lo)/fps:.6f}','-c:v','copy','-c:a','aac','-movflags','+faststart',work],job/'process.log')
        check = engine.media_info(conf,work)
        if not tracks(check,'audio') or not tracks(check,'video') or abs(float(check['format']['duration'])-(hi-lo)/fps)>.1:
            raise ValueError('新版样片的画面、时长或原声校验未通过。')
        work.replace(out)
        return {'revisionDraft':{**draft,'sample':out.name}}
    finally:
        for path in (raw,graded,work):
            path.unlink(missing_ok=True)


def remove_illustration(conf, job, state, task, progress):
    available = illustration_slots(job, {**state, 'status':'done'})
    if not any(s['id'] == task['slot'] and not s.get('hidden') for s in available):
        raise ValueError('选定图层已隐藏或不可编辑，请刷新后核对。')
    look = engine.hidden_illustration_look(state, task['slot'])
    draft = {'id':task['renderId'], 'look':look, 'caseCamera':engine.revision_project(job, state)}
    engine.prepare_revision_project(job, draft)
    return render_project(conf, job, state, draft, progress)


def replace_illustration(conf, job, state, task, progress):
    item = task['illustration']
    nid, suffix = task['id'], item['ext']
    raw = job/'revisions'/f'illustration-upload-{nid}{suffix}'
    still = suffix in engine.REPLACEMENT_IMAGES
    output = job/'remotion/public'/(f'illustration-{nid}.png' if still else f'illustration-{nid}.mp4')
    try:
        case = engine.revision_project(job, state)
        first, last = round(item['from']*engine.FPS), round(item['to']*engine.FPS)
        progress('正在读取实拍素材')
        normalize(conf, raw, output, suffix, last-first, item['offset'], job/'process.log')
        look = dict(state.get('finalProjectLook') or (state.get('appliedLook') or {}).get('look', {}))
        look['illustrations'] = {**look.get('illustrations', {}), item['slot']:{
            'from':first,'to':last,'offset':0,'kind':'image' if still else 'video','name':item['name'],'file':output.name}}
        if 'hiddenIllustrations' in look:
            look['hiddenIllustrations'] = [key for key in look['hiddenIllustrations'] if key != item['slot']]
        draft = {'id':nid,'look':look,'caseCamera':case}
        engine.prepare_revision_project(job,draft)
        return render_project(conf,job,state,draft,progress)
    except Exception:
        output.unlink(missing_ok=True)
        raise
    finally:
        raw.unlink(missing_ok=True)
