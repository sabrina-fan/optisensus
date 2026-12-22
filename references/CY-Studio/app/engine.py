import hashlib
import importlib.util
import json
import math
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import time

from planner import LAYOUT_COUNT, SEGMENT_EFFECTS, clean, make_plan, public_copy, simplified, spoken_title, style_picks
import revision
import note_images
import montage


ROOT = Path(__file__).resolve().parent
BUNDLED_SKILL = ROOT.parent / 'skills/talking-head-shotcraft'
SKILL = BUNDLED_SKILL if (ROOT.parent / 'hub-package.json').is_file() else Path.home() / '.codex/skills/talking-head-shotcraft'
SKILL_DOC = SKILL / 'SKILL.md'
SKILL_PIPELINE = SKILL / 'scripts/pipeline.py'
SKILL_GALLERY = SKILL / 'assets/style-library/index.html'
FPS = 30
TEMPLATE_FILES = ('Film.tsx','WarmPaper.tsx','DirectionFilm.tsx','StyleDirections.json','index.tsx','RevisionLook.ts','ReplacementTrack.tsx','Showcase.tsx','LibraryStyles.json','LibraryFilm.tsx','SpeechEffect.tsx')
PRE_LIBRARY_TEMPLATE = {
    'Film.tsx':'65310f5dc24f3eb9aafbf59400f8ddcb8ccede78ce201dc33518f50d45fec078',
    'WarmPaper.tsx':'2702cf0aaa59219087a6bdf9144a4fd24d4328e9f9dec7c397f90ca0e8d0ba79',
    'DirectionFilm.tsx':'1adc6e98acd1cd2b61f98ccf9cefa9f78a73793cd9f1fcb10682cca14ce0df11',
    'StyleDirections.json':'5b6afc157a71a9d3207a98193682b9066c4e95b8cb7228670bcc495993e74a7e',
    'index.tsx':'8c44f572d13da95ecad671fdb911d36c7a54d470907c309dc1236ea1dcaaa60d',
    'RevisionLook.ts':'7a7344a266541238e384e2f9f38af3d86778d46ac05680a291528b9f978de72c',
    'ReplacementTrack.tsx':'ac6f9599b76ce228cd71c9fe30361776a2dcb819c2076c26682a2369e1a13f59',
    'Showcase.tsx':'84a5015a138a6c1caadd77937e5adf7102028e1b06b4c6ccd691c9eff52cd79d',
}
LEGACY_TEMPLATE = {
    'index.tsx':'3d584c778042edaa0fbac7ccb50faaf48d06ef838e026618756e40d14808c9e91',
    'Film.tsx':'5e2537a715880856905b333602840c70c6a2594b703c5add965d537114c09738',
    'DirectionFilm.tsx':'6ac45c0d84576b1273e8e8e2e8e15049e59944fcbc72b6cf2b1f0a5ba78a1537',
    'WarmPaper.tsx':'d18204a29e730af129cc7e5827ffaf2bd5d9fccb8577825b0e3ddf7ba84d19bf',
    'StyleDirections.json':'5b6afc157a71a9d3207a98193682b9066c4e95b8cb7228670bcc495993e74a7e',
}
PRE_MONTAGE_TEMPLATE = {**PRE_LIBRARY_TEMPLATE,
    'Film.tsx':'19f94b0c71d559e47d1859e5005af806ae3036cf18304278215f6a3341feb1e8',
    'Showcase.tsx':'82bbe554a2565b0d894b430ce5fb0a02b1ed048305581496b02f400166d71917',
    'LibraryStyles.json':'69bc54e0ea2b051b1db2658ef3c88e22353709198fe7bacb7480dead754646ff',
    'LibraryFilm.tsx':'4859a3fbe5ea4228a064bc7c73e421934c8d5cec736be8bcddfce2b0be1d668b',
    'SpeechEffect.tsx':'ad0942cc28e9d36327cc9552e8e181d107a05d454528360f77c8529a8fa34528',
}
PRE_PLAYBOOK_TEMPLATE = {**PRE_MONTAGE_TEMPLATE,
    'Showcase.tsx':'6198b6018be02aad58461d1c72550a25074f930217d8410787d138fda737a089',
    'RevisionLook.ts':'3ce849c56613567ab2bf0e5bb09d41ed9ebced7c8d1c3e4a7a2af43ca7fa657e',
}
CASE_CAMERA = {
    'index.tsx':'14467415e95f6da48b566fa70175400ea02bbd9b438937dc8aff4570632d3c79',
    'CameraStudy.tsx':'f680c5457cbb14fa74ea88bdba56aebf085c00288ce9021119bfbac65f84c514',
}
PRIOR_REVISION_TEMPLATE = {**LEGACY_TEMPLATE,
    'Film.tsx':'13cd893179b5083f8a3b88956f5da69d0bd4ccb90d686999ef1a7c4e65f0e30e',
    'DirectionFilm.tsx':'772035da0755351ff3b1573993c0412d6735447629fe6f832968287bc908e794',
    'WarmPaper.tsx':'6f4b00cfa80012eeeff757b8f1af95b43bf83887ffb8941af0731feab2fd17a1',
    'RevisionLook.ts':'8fa6dcd00c7ce578cd0a1fa34dd72815afa412f6cf485b25a818d2c1bb4e937e',
}
PICTURE_TEMPLATE = {**PRIOR_REVISION_TEMPLATE,
    'Film.tsx':'297fbeac3044b1321c3be6dd00d4084ff08a19bdf9f47a301d54cee73785e8a3',
    'DirectionFilm.tsx':'820a4be457e8184fe712100b356884a27e066bd521c37ff5da4881611561dc8b',
    'WarmPaper.tsx':'21653cb43059e486e5cc7906eee50c3453945b4b06b0d92745d3d031c4e6f6ec',
    'RevisionLook.ts':'daff03a9eaed287f8c3464a540a5e7400049ca86d67b434580da198e6c486e3b',
    'ReplacementTrack.tsx':'faf41dbb7835db2b5c8b6f79e4da15684bf7552c17dac54194239fd77c2e3706',
}
ILLUSTRATION_TEMPLATE = {**PICTURE_TEMPLATE,
    'WarmPaper.tsx':'34f2300751d6188221e022c9b21f92f3c96c2b3bf06202225732ab157a05ebf3',
    'RevisionLook.ts':'368c0e3fa173dd68be7a0a649e90e1e97875de2a0671d6b0d1c4b320da1eabe7',
    'ReplacementTrack.tsx':'01545bb1e0b881ee7eb661e8e07f778b7797ff77a18b9c7dfdbfd0d49ef69c13',
}
PRE_SHOWCASE_TEMPLATE = {**ILLUSTRATION_TEMPLATE,
    'RevisionLook.ts':'7a7344a266541238e384e2f9f38af3d86778d46ac05680a291528b9f978de72c',
    'ReplacementTrack.tsx':'ac6f9599b76ce228cd71c9fe30361776a2dcb819c2076c26682a2369e1a13f59',
}
REPLACEMENT_FORMATS = {'.png':'png_pipe', '.jpg':'jpeg_pipe', '.jpeg':'jpeg_pipe', '.webp':'webp_pipe',
                       '.mp4':'mov', '.mov':'mov', '.m4v':'mov', '.mkv':'matroska', '.webm':'matroska'}
REPLACEMENT_IMAGES = {'.png', '.jpg', '.jpeg', '.webp'}
TONES = {
    'warm': ('偏暖', 'colorbalance=rs=.035:bs=-.035:rm=.055:bm=-.047:rh=.035:bh=-.025:pl=1'),
    'cool': ('偏冷', 'colorbalance=rs=-.025:bs=.035:rm=-.042:bm=.055:rh=-.028:bh=.037:pl=1'),
}


def requested_tone(note, at):
    if at is not None:
        return None
    # Match one whole-video instruction; never run arbitrary text or silently drop a second request.
    match = re.fullmatch(
        r'(?:请|帮我)?(?:把|让)?(?:整条视频|整段视频|全片|整体|视频)?'
        r'(?:的)?(?:颜色|色调|画面)?(?:调成|调得|调|改成|改为|改|往|偏|稍微)?'
        r'([暖冷])(?:色调|色)?(?:方向)?(?:一点|一些|点|些)?[。！!]?',
        re.sub(r'[ 	　]', '', note),
    )
    return {'暖':'warm', '冷':'cool'}.get(match[1]) if match else None


def read(path):
    return json.loads(path.read_text(encoding='utf-8-sig'))


def write(path, data):
    tmp = path.with_suffix('.tmp')
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2, allow_nan=False), encoding='utf-8')
    tmp.replace(path)


def runtime():
    if not all(path.is_file() for path in (SKILL_DOC, SKILL_PIPELINE, SKILL / 'runtime.json')):
        raise ValueError(f'本机版 talking-head-shotcraft 不完整，请检查 {SKILL}。')
    conf = read(SKILL / 'runtime.json')
    # Resolve the portable toolchain from its own manifest, also when launched by a shortcut.
    for key in ('python', 'node', 'ffmpeg', 'ffprobe', 'asrDeps', 'whisperModel', 'projectRuntime', 'videoUse'):
        if not Path(conf[key]).is_absolute():
            conf[key] = str((SKILL / conf[key]).resolve())
    for key in ('python', 'node', 'ffmpeg', 'ffprobe', 'asrDeps', 'whisperModel', 'projectRuntime', 'videoUse'):
        if not Path(conf[key]).exists():
            raise ValueError(f'Skill 运行环境缺少 {key}，请检查 runtime.json。')
    return conf


def run(args, log, cwd=None, env=None, timeout=1800, on_line=None, cancel=None):
    args = [str(a) for a in args]
    options = dict(cwd=cwd, env=env, stdin=subprocess.DEVNULL, stderr=subprocess.STDOUT)
    if os.name == 'nt' and (ROOT.parent / 'hub-package.json').is_file():
        options['creationflags'] = subprocess.CREATE_NO_WINDOW
    with log.open('ab') as out:
        if on_line is None and cancel is None:
            returncode = subprocess.run(args, stdout=out, timeout=timeout, **options).returncode
        else:
            # Follow the log without blocking the process on a progress pipe.
            with log.open('rb') as updates:
                updates.seek(log.stat().st_size)
                with subprocess.Popen(args, stdout=out, **options) as proc:
                    deadline = time.monotonic() + timeout
                    pending = b''
                    try:
                        while True:
                            if cancel and cancel():
                                raise ValueError('用户已停止渲染。')
                            left = deadline - time.monotonic()
                            if left <= 0:
                                raise subprocess.TimeoutExpired(args, timeout)
                            try:
                                returncode = proc.wait(timeout=min(left, .25))
                            except subprocess.TimeoutExpired:
                                returncode = None
                            if on_line:
                                *lines, pending = (pending + updates.read()).split(b'\n')
                                if returncode is not None and pending:
                                    lines.append(pending)
                                for line in lines:
                                    on_line(line.decode('utf-8', errors='replace').strip())
                            if returncode is not None:
                                break
                    finally:
                        if proc.poll() is None:
                            try:
                                if os.name=='nt' and cancel is not None:
                                    subprocess.run([os.path.join(os.environ['SystemRoot'],'System32','taskkill.exe'),
                                        '/PID',str(proc.pid),'/T','/F'],capture_output=True,timeout=5,
                                        creationflags=subprocess.CREATE_NO_WINDOW,check=False)
                            finally:
                                if proc.poll() is None:
                                    proc.kill()
    if returncode:
        with log.open('rb') as out:
            out.seek(max(0, log.stat().st_size-3200))
            tail = out.read().decode('utf-8', errors='replace').strip().splitlines()
        diagnostics = [line for line in tail if not re.match(r'^\w+=', line)] if on_line else tail
        raise ValueError('本地处理失败：' + (diagnostics[-1][:240] if diagnostics else f'退出码 {returncode}'))


def stage(conf, job, name, *args):
    run([conf['python'], '-X', 'utf8', '-B', SKILL_PIPELINE, '--config', SKILL/'runtime.json', name, *args], job/'process.log')


def duration(conf, movie):
    p = subprocess.run([conf['ffprobe'], '-v', 'error', '-show_entries', 'format=duration', '-of', 'json', str(movie)],
                       capture_output=True, check=True, timeout=30)
    seconds = float(json.loads(p.stdout)['format']['duration'])
    if not math.isfinite(seconds) or not .5 <= seconds <= 1800:
        raise ValueError('支持 0.5 秒至 30 分钟的视频')
    return seconds


def extract(conf, job, video, time, dest, width):
    run([conf['ffmpeg'], '-v', 'error', '-y', '-ss', f'{time:.3f}', '-i', video, '-map', '0:v:0',
         '-frames:v', '1', '-vf', f'scale={width}:-2', '-q:v', '4', '-update', '1', dest], job/'process.log')
    if not dest.is_file():
        raise ValueError('视频抽帧失败')


def reference_info(conf, job, path, start=None, end=None):
    if path is None:
        return {}
    from PIL import Image, ImageStat, ImageChops
    length = duration(conf, path)
    a = float(start or 0)
    b = float(end if end is not None else length)
    if not 0 <= a < b <= length + .04 or b-a < .35:
        raise ValueError('参考时段超出视频长度，或不足 0.35 秒')
    b = min(b, length)
    frames, images = [], []
    for i, p in enumerate((.12, .34, .60, .82)):
        dest = job/f'ref-{i}.jpg'
        extract(conf, job, path, min(a+(b-a)*p, max(0,length-.10)), dest, 480)
        frames.append(dest)
        with Image.open(dest) as im:
            images.append(im.convert('L').resize((32,32)))
    luma = sum(ImageStat.Stat(im).mean[0] for im in images)/len(images)
    diff = sum(ImageStat.Stat(ImageChops.difference(x,y)).mean[0] for x,y in zip(images,images[1:]))/3
    suggested = 'console' if luma < 104 else 'archive' if diff < 22 and luma > 150 else 'route'
    summary = f'参考 {a:.1f}–{b:.1f} 秒 · '+('画面偏暗' if luma < 104 else '画面偏亮' if luma > 150 else '亮度中等') + ' · ' + ('画面变化较大' if diff >= 28 else '画面变化较缓')
    return {'suggested':suggested, 'summary':summary, 'frames':frames}


def script_text(path, limit=16000):
    if not path:
        return ''
    raw = path.read_bytes()
    for enc in (['utf-16'] if raw.startswith((b'\xff\xfe',b'\xfe\xff')) else ['utf-8-sig','gb18030']):
        try:
            result = raw.decode(enc)
            if chr(0) not in result:
                return result[:limit]
        except UnicodeError:
            pass
    raise ValueError('无法读取文案编码，请用 UTF-8 TXT 或 Markdown')


def input_asset(data, job, key):
    filename = data['input'].get(key)
    return job/'inputs'/filename if filename else None


def shorter_pauses(conf, job, video, length):
    done = subprocess.run([conf['ffmpeg'], '-nostdin', '-hide_banner', '-i', str(video), '-map', '0:a:0',
                           '-vn', '-af', 'silencedetect=noise=-45dB:d=0.62', '-f', 'null', '-'],
                          capture_output=True, timeout=360)
    if done.returncode:
        return [{'start':0,'end':length}]
    import re
    cuts, start = [], None
    for kind, value in re.findall(r'silence_(start|end): ([\d.]+)', done.stderr.decode(errors='replace')):
        t = float(value)
        if kind == 'start':
            start = t
        elif start is not None:
            a, b = start+.20, min(length,t)-.20
            # Preserve the first and last pauses and avoid sub-quarter-second clips.
            if start > .3 and t < length-.3 and b-a > .2 and a-(cuts[-1][1] if cuts else 0) >= .35:
                cuts.append((round(a*FPS)/FPS, round(b*FPS)/FPS))
            start = None
    return [{'start':a,'end':b} for a,b in zip([0]+[b for _,b in cuts],[a for a,_ in cuts]+[length])]


def remotion_progress(line, report):
    match = re.fullmatch(r'(Rendered|Encoded) (\d+)/(\d+)(?:, time remaining: (.+))?', line)
    if not match:
        return
    phase, count, total, remaining = match.groups()
    eta = None
    if remaining and re.fullmatch(r'(?:\d+h\s*)?(?:\d+m\s*)?\d+s', remaining):
        eta = sum(int(n) * {'h':3600, 'm':60, 's':1}[unit] for n, unit in re.findall(r'(\d+)([hms])', remaining))
    report('正在渲染画面' if phase == 'Rendered' else '正在编码视频',
           done=int(count), total=int(total), unit='帧', eta=eta)


def cli(conf, job, command, output, style, flags=(), *, progress=None, project=None, revision_props=None, segment_effect=None, public_dir=None, cancel=None):
    runtime_dir = Path(conf['projectRuntime'])
    modules = runtime_dir/'node_modules'
    project = project or job/'remotion'
    props = project/'revision-props.json' if revision_props else job/f'props-{style}.json'
    write(props, {'style':style, 'segmentEffect':segment_effect, **(revision_props or {})})
    options = [*flags]
    if command == 'render':
        options.extend(['--codec=h264','--pixel-format=yuv420p','--concurrency=2'])
    on_line = (lambda line: remotion_progress(line, progress)) if progress else None
    env = {**os.environ, 'NODE_PATH':str(modules), 'REMOTION_DISABLE_TELEMETRY':'1', 'FORCE_COLOR':'0'}
    log = job/'process.log'
    # The CLI's Webpack cache is shared by all jobs and can be cleared by another render.
    with tempfile.TemporaryDirectory(prefix='render-bundle-', dir=job) as bundle:
        env=render_environment(bundle,env)
        run([conf['node'], ROOT/'bundle.cjs', modules/'@remotion/bundler', project/'index.tsx',
             public_dir or job/'remotion/public', bundle], log, cwd=runtime_dir, env=env,cancel=cancel)
        run([conf['node'], modules/'@remotion/cli/remotion-cli.js', command, bundle, 'TalkingHead', output,
             f'--props={props}', '--log=warn', *options], log, cwd=runtime_dir, env=env, on_line=on_line,cancel=cancel)


def render_environment(work, inherited):
    work=Path(work).resolve()
    scratch=work/'scratch'
    scratch.mkdir(exist_ok=True)
    return {**{k:v for k,v in inherited.items() if k.lower() not in ('temp','tmp','tmpdir')},
            'TEMP':str(scratch),'TMP':str(scratch),'TMPDIR':str(scratch),'HUB_RENDER_TEMP':str(scratch)}


def check_render_space(folder, source, data, frames, *, still=False, scale=1):
    # Conservative working-space budget, not a promise of exact peak usage.
    media=sum(p.stat().st_size for p in Path(source).rglob('*') if p.is_file())
    pixels=data['width']*data['height']*scale*scale
    required=int(max(512*1024**2,media*2+pixels*(1 if still else frames)*4+256*1024**2))
    free=shutil.disk_usage(folder).free
    if free<required:
        raise ValueError(f'渲染盘空间不足：{Path(folder).anchor} 剩余 {free/1024**3:.2f} GB，本轮预检需约 {required/1024**3:.2f} GB。原工程和上一版保留，请释放该盘空间后重试。')
    return required


def preview_range(data):
    n = data['frames']
    fps = data.get('fps', FPS)
    captions = data['captions']
    if n <= 12*fps or not captions:
        return 0, min(n,12*fps)
    beats = data.get('beats', [])
    aim = beats[1]['frame'] if len(beats) > 1 else captions[0]['from']+4*fps
    starts = [0] + [c['from'] for c in captions if c['from'] <= n-8*fps]
    lo = max(0, min(starts, key=lambda f:abs(f-max(0,aim-2*fps)))-3)
    ends = [c['to']+3 for c in captions if lo+8*fps <= c['to'] < lo+12*fps]
    hi = min(ends, key=lambda f:abs(f-lo-10*fps)) if ends else lo+10*fps
    return lo, min(n, hi)


def segment_effect_spec(body, data):
    if body.get('id') is None:
        if 'id' not in body or 'start' in body or 'end' in body:
            raise ValueError('请选择单段动效，或明确移除现有动效。')
        return None
    effect = body['id']
    if not isinstance(effect, str) or effect not in SEGMENT_EFFECTS:
        raise ValueError('请选择可插入的单段动效。')
    frames, fps = data['frames'], data['fps']
    values = [body.get(k) for k in ('start', 'end')]
    if any(type(t) not in (int, float) or not 0 <= t <= round(frames/fps, 2) for t in values):
        raise ValueError('动效时间必须在剪后成片时长内。')
    a, b = (round(t*fps) for t in values)
    spec = SEGMENT_EFFECTS[effect]
    if not spec['minSeconds']*fps <= b-a <= spec['maxSeconds']*fps:
        raise ValueError(f"动效时长须为 {spec['minSeconds']} 到 {spec['maxSeconds']} 秒。")
    if not any(c['from'] < b and c['to'] > a and c['text'].strip() for c in data['captions']):
        raise ValueError('这段没有可用的口播字幕，请换一个有讲解的时间段。')
    return {'id':effect,'from':a,'to':b}


def segment_preview_range(data, effect):
    if not effect:
        return preview_range(data)
    fps, n = data['fps'], data['frames']
    a, b = effect['from'], effect['to']
    length = min(n, max(10*fps, b-a+fps))
    lo = min(n-length, max(0, a-(length-b+a)//2))
    return lo, lo+length


def preview_source_ranges(data, bounds):
    lo, hi = bounds
    fps=data.get('fps',FPS)
    return [[round((max(lo,c['from'])-c['from']+c.get('sourceFrame',0))/fps,2),
             round((min(hi,c['from']+c['length'])-c['from']+c.get('sourceFrame',0))/fps,2)]
            for c in data['clips'] if c['from'] < hi and c['from']+c['length'] > lo]


def sync_template(project):
    for name in TEMPLATE_FILES:
        shutil.copyfile(ROOT/'template'/name, project/name)


def refresh_public_copy(job, *, approved=False):
    project = job/'remotion'
    data_path, plan_path = project/'data.json', job/'plan.json'
    data, plan = read(data_path), read(plan_path)
    new_data, new_plan = public_copy(data, timeline=True), public_copy(plan)
    if approved and new_data != data:
        raise ValueError('字幕或字卡需要更新。请返回排版重新生成样片，再确认导出。')
    for path, old, new in ((data_path, data, new_data), (plan_path, plan, new_plan)):
        if old != new:
            write(path, new)
    srt = job/'master.srt'
    if srt.is_file():
        old = srt.read_text(encoding='utf-8-sig')
        new = simplified(old)
        if new != old:
            tmp = srt.with_suffix('.tmp')
            tmp.write_text(new, encoding='utf-8')
            tmp.replace(srt)
    return new_plan, new_data, new_data != data


def shown_styles(state):
    return list(dict.fromkeys([*state.get('shownStyles', []), *[opt['style'] for opt in state.get('options', [])]]))


def layout_options(conf, job, data, bounds, picks, manual=None, previous=(), *, segment_effect=None, focus_style=None, target=None,
                   shot_frame=None, reasons=None, reference_frames=()):
    lo, hi = bounds
    windows = [b['frame'] for b in data['beats'][1:]]
    focus = shot_frame if shot_frame is not None else min(range(lo, hi), key=lambda f: (any(t-14 <= f <= t+17 for t in windows), abs(f-(lo+hi)/2)))
    choices = []
    if manual:
        saved = next((opt for opt in previous if opt['style'] == manual), None)
        if saved and all((job/name).is_file() for name in saved['files']):
            choices.append(saved)
    for style in ([manual] if manual and not choices else []) + picks:
        points = (list(reference_frames) if reference_frames else sorted({lo+round((hi-lo-1)*x) for x in (.22,.48,.77)})) if style == manual else [focus]
        if not manual and style == picks[0] and reference_frames:
            points = sorted({focus, *reference_frames})
        shots = [(frame, None) for frame in points]
        if segment_effect and style == (focus_style or manual or picks[0]):
            start, length = segment_effect['from'], segment_effect['to']-segment_effect['from']
            shots = [(points[len(points)//2],None)] + [(start+round((length-1)*tick),segment_effect) for tick in (.25,.44,.63,.82)]
        files = []
        for i, (frame, effect) in enumerate(shots):
            filename = f'layout-{style}-{i}.png'
            cli(conf, job, 'still', (target or job)/filename, style, [f'--frame={frame}', '--scale=0.45', '--is-production=false'],
                segment_effect=effect)
            files.append(filename)
        option = {'style':style,'files':files}
        if reasons and style in reasons:
            option.update(reason=reasons[style],shotSeconds=round(focus/data.get('fps',FPS),2))
        if len(shots)>1:
            option['shotTimes'] = [round(frame/data.get('fps',FPS),2) for frame,_ in shots]
        choices.append(option)
    return choices


def regenerate_layout(conf, job, state, progress, provider=None, change=None):
    project = job/'remotion'
    plan, data, updated = refresh_public_copy(job)
    manual, seen = state.get('preferredStyle'), shown_styles(state)
    reference = {'summary':state.get('referenceSummary','')}
    frame, reasons, extra = None, None, ()
    if provider:
        import codex_director
        progress('Codex 正在重选风格和截图落点')
        if provider.get('vision'):
            reference['frames'] = [job/f'ref-{i}.jpg' for i in range(4) if (job/f'ref-{i}.jpg').is_file()]
        picks,frame,reasons,extra = codex_director.layouts(provider,data,state['previewRange'],reference,seen,manual,(change or {}).get('direction',''))
    else:
        picks = style_picks(plan,reference,seen,manual)
    if len(picks) != LAYOUT_COUNT:
        raise ValueError('没有足够的未展示风格再组成三套方案。')
    sync_template(project)
    progress('正在渲染三套新风格')
    options = layout_options(conf, job, data, state['previewRange'], picks, manual, () if updated else state['options'],
                             segment_effect=state.get('segmentEffect'),shot_frame=frame,reasons=reasons,reference_frames=extra)
    return {'options':options, 'suggested':picks[0], 'note':'', 'shownStyles':seen+picks,
            'layoutRound':state.get('layoutRound', 1)+1, 'preferredStyleExtra':bool(manual),
            'layoutDirector':'codex' if provider else 'local'}


def select_layout_style(conf, job, state, style, progress):
    _, data, updated = refresh_public_copy(job)
    previous = state.get('preferredStyle')
    was_extra = state.get('preferredStyleExtra', True)
    options = [opt for opt in state['options']
               if not (was_extra and opt['style'] == previous and previous != style)]
    selected = next((opt for opt in options if opt['style'] == style), None)
    if updated or not selected or not all((job/name).is_file() for name in selected['files']):
        sync_template(job/'remotion')
        progress('正在渲染手选风格截图')
        if updated:
            picks = [opt['style'] for opt in options if opt['style'] != style]
            options = layout_options(conf, job, data, state['previewRange'], picks, style, segment_effect=state.get('segmentEffect'))
        else:
            rendered = layout_options(conf, job, data, state['previewRange'], [style], segment_effect=state.get('segmentEffect'), focus_style=style)[0]
            options = [rendered, *[opt for opt in options if opt['style'] != style]]
    return {'options':options, 'preferredStyle':style,
            'preferredStyleExtra':not selected or (was_extra and style == previous),
            'shownStyles':list(dict.fromkeys([*shown_styles(state), style]))}


def select_segment_effect(conf, job, state, change, progress):
    effect, focus_style = change['effect'], change['style']
    if revision_project(job, {'style':focus_style}):
        raise ValueError('此项目使用独立运镜工程，暂不能叠加图鉴动效。')
    _, data, _ = refresh_public_copy(job)
    bounds = segment_preview_range(data, effect)
    progress('正在渲染单段动效截图' if effect else '正在恢复无动效排版')
    sync_template(job/'remotion')
    styles = [opt['style'] for opt in state['options']]
    with tempfile.TemporaryDirectory(prefix='segment-layout-', dir=job) as directory:
        target = Path(directory)
        manual = state.get('preferredStyle')
        options = layout_options(conf, job, data, bounds, [s for s in styles if s != manual], manual,
                                 segment_effect=effect, focus_style=focus_style, target=target)
        for option in options:
            for name in option['files']:
                (target/name).replace(job/name)
    return {'options':options, 'previewRange':list(bounds), 'previewSource':preview_source_ranges(data,bounds),
            'segmentEffect':effect, 'layoutFocus':focus_style}


def prepare_for_codex(conf, job, state, progress):
    video = input_asset(state, job, 'video')
    duration(conf, video)
    progress('本地识别口播')
    stage(conf, job, 'prepare', video, job, '--language', 'zh')
    seconds = read(job/'source.json')['duration']
    if state.get('trim'):
        progress('标记可收紧的长气口')
        write(job/'codex-keeps.json', shorter_pauses(conf, job, video, seconds))
    progress('建立可编辑口播底稿')
    # Keep the complete source as the baseline; pause suggestions are not applied without review.
    plan = read(job/'plan.json')
    write(job/'plan.json', {**plan, 'title':simplified(state['title'])})
    stage(conf, job, 'build', job)
    project = job/'remotion'
    sync_template(project)
    data = public_copy(read(project/'data.json'), timeline=True)
    data.setdefault('beats', [])
    write(project/'data.json', data)
    return {'seconds':round(seconds,2)}


def analyze(conf, job, state, api, progress):
    video = input_asset(state, job, 'video')
    ref = input_asset(state, job, 'reference')
    duration(conf, video)
    progress('读取文案与参考片')
    reference = reference_info(conf, job, ref, state.get('refStart'), state.get('refEnd'))
    script = script_text(input_asset(state, job, 'script'))
    progress('本地识别口播')
    stage(conf, job, 'prepare', video, job, '--language', 'zh')
    source = read(job/'source.json')
    spec = importlib.util.spec_from_file_location('installed_shotcraft', SKILL_PIPELINE)
    pipeline = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(pipeline)
    progress('Codex 正在校对字幕和挑选讲解重点' if api else '对齐文案与口播')
    if api:
        import codex_director
    plan = make_plan(pipeline, source, read(job/'transcript.json'), script, reference, api,
                     director=codex_director.analyze if api else None)
    keeps = shorter_pauses(conf, job, video, source['duration']) if state.get('trim') else [{'start':0,'end':source['duration']}]
    plan.update({'title':simplified(state['title']), 'keeps':keeps, 'scenes':[], 'preferredStyle':state.get('preferredStyle')})
    write(job/'plan.json', plan)
    progress('建立本地剪辑工程')
    stage(conf, job, 'build', job)
    project = job/'remotion'
    sync_template(project)
    data = read(project/'data.json')
    data['beats'] = []
    for beat in plan['beats']:
        f = round(beat['at']*FPS)
        clip = next((c for c in data['clips'] if c['sourceFrame'] <= f < c['sourceFrame']+c['length']), None)
        if clip:
            data['beats'].append({**beat, 'frame':f-clip['sourceFrame']+clip['from']})
    data = public_copy(data, timeline=True)
    write(project/'data.json', data)
    lo, hi = preview_range(data)
    manual = plan['preferredStyle']
    frame,reasons,extra = None,None,()
    if api:
        progress('Codex 正在选三套排版和截图落点')
        picks,frame,reasons,extra = codex_director.layouts(api,data,(lo,hi),reference,manual=manual)
    else:
        picks = style_picks(plan, reference, manual=manual)
    progress('渲染排版截图')
    choices = layout_options(conf, job, data, (lo,hi), picks, manual,shot_frame=frame,reasons=reasons,reference_frames=extra)
    source_ranges = preview_source_ranges(data, (lo,hi))
    return {'options':choices, 'suggested':picks[0], 'shownStyles':picks, 'layoutRound':1, 'preferredStyleExtra':bool(manual),
            'note':plan['styleNote'] if plan['style']==picks[0] and api else '', 'previewRange':[lo,hi],
            'previewSource':source_ranges,
            'seconds':round(data['frames']/FPS,2), 'referenceSummary':reference.get('summary',''), 'usedApi':bool(api),
            'layoutDirector':'codex' if api else 'local'}


def media_info(conf, movie):
    command = [conf['ffprobe'], '-v', 'error', '-show_entries',
               'stream=codec_type,codec_name,width,height,nb_frames,avg_frame_rate,sample_rate,channels,start_time,duration:format=duration',
               '-of', 'json', str(movie)]
    return json.loads(subprocess.run(command, capture_output=True, check=True, timeout=30).stdout)


def grade_movie(conf, job, source, staged, tone, *, progress=None):
    staged.unlink(missing_ok=True)
    try:
        old = media_info(conf, source)
        frames = next((s.get('nb_frames') for s in old['streams'] if s['codec_type'] == 'video'), None)
        total = int(frames) if frames and frames.isdecimal() else 0
        seconds = float(old['format']['duration'])
        fields = {}

        def on_line(line):
            key, _, value = line.partition('=')
            if key in ('frame', 'out_time_us', 'speed'):
                fields[key] = value
            elif key == 'progress':
                frame = fields.get('frame', 'N/A')
                speed = fields.get('speed', '')
                timestamp = fields.get('out_time_us', 'N/A')
                eta = None
                if (value == 'continue' and timestamp.isdecimal() and
                        re.fullmatch(r'\d+(?:\.\d+)?x', speed) and float(speed[:-1]) > 0):
                    eta = (seconds - int(timestamp)/1_000_000) / float(speed[:-1])
                if total and frame.isdecimal():
                    progress('正在调色并编码视频', done=int(frame), total=total, unit='帧', eta=eta)
                fields.clear()

        if progress:
            progress('正在调色并编码视频')
        flags = ['-progress', 'pipe:1', '-stats_period', '0.25', '-nostats'] if progress else []
        run([conf['ffmpeg'], '-nostdin', '-v', 'error', *flags, '-y', '-i', source,
             '-map', '0:v:0', '-map', '0:a:0', '-vf', TONES[tone][1], '-c:v', 'libx264',
             '-preset', 'fast', '-crf', '17', '-pix_fmt', 'yuv420p', '-c:a', 'copy',
             '-movflags', '+faststart', staged], job/'process.log', on_line=on_line if progress else None)
        if progress:
            progress('正在校验画幅、时长和音轨')
        new = media_info(conf, staged)
        tracks = lambda info, kind: [s for s in info['streams'] if s['codec_type'] == kind]
        a, b = tracks(old, 'video')[0], tracks(new, 'video')[0]
        if (any(a.get(k) != b.get(k) for k in ('width', 'height', 'nb_frames', 'avg_frame_rate')) or
                not tracks(new, 'audio') or tracks(old, 'audio') != tracks(new, 'audio') or
                abs(float(old['format']['duration']) - float(new['format']['duration'])) > 1/FPS):
            raise ValueError('调色结果的画幅、时长或音轨与原版不一致')
    except Exception:
        staged.unlink(missing_ok=True)
        raise


def revise_tone(conf, job, state, note_id, tone, *, progress=None):
    # Every new tone starts from the original preview for this layout, so grades never stack.
    prior = state.get('previewGrade') or {}
    if prior:
        base = job/'revisions'/prior['base']
    else:
        base = job/'revisions'/f'before-{note_id}.mp4'
        base.parent.mkdir(exist_ok=True)
        shutil.copyfile(job/state['preview'], base)
    filename = f'preview-{note_id}.mp4'
    staged = job/'revisions'/f'render-{note_id}.mp4'
    grade_movie(conf, job, base, staged, tone, progress=progress)
    staged.replace(job/filename)
    return {'preview':filename, 'previewGrade':{'base':base.name, 'tone':tone, 'noteId':note_id,
            'label':'调色样片 · '+TONES[tone][0]}}


def revision_project(job, state):
    source = job/'remotion'
    def matches(expected):
        return all((source/name).is_file() and hashlib.sha256((source/name).read_bytes()).hexdigest() == value
                   for name, value in expected.items())
    if state['style'] == 'minimal-ui' and matches({**LEGACY_TEMPLATE, **CASE_CAMERA}):
        return True
    stock = ROOT/'template'
    if (any(matches(version) for version in (LEGACY_TEMPLATE, PRIOR_REVISION_TEMPLATE, PICTURE_TEMPLATE, ILLUSTRATION_TEMPLATE, PRE_SHOWCASE_TEMPLATE, PRE_LIBRARY_TEMPLATE, PRE_MONTAGE_TEMPLATE, PRE_PLAYBOOK_TEMPLATE)) or
            all((source/name).is_file() and (source/name).read_bytes() == (stock/name).read_bytes() for name in TEMPLATE_FILES)):
        return False
    raise ValueError('这个工程使用了未适配的自定义模板，修改意见已保留，旧样片未改动。')


def revision_shot(conf, job, state, draft, command, output, flags, progress=None):
    project = job/'revisions'/draft['id']
    return cli(conf, job, command, output, state['style'], flags, progress=progress, project=project,
               segment_effect=state.get('segmentEffect'),
               revision_props={'revision':draft['look'], 'caseCamera':draft['caseCamera']})


def prepare_revision_project(job, draft):
    project = job/'revisions'/draft['id']
    project.mkdir(parents=True, exist_ok=False)
    for name in (*(name for name in TEMPLATE_FILES if name != 'index.tsx'), 'RevisionEntry.tsx', 'CaseCameraStudy.tsx', 'CodexCamera.tsx'):
        shutil.copyfile(ROOT/'template'/name, project/('index.tsx' if name == 'RevisionEntry.tsx' else name))
    data = read(job/'remotion/data.json')
    write(project/'data.json',text_timeline(data,draft['look']))


def current_look(state, *, final=False):
    return (state.get('finalProjectLook') if final else None) or (state.get('appliedLook') or {}).get('look', {})


def text_timeline(data, look):
    edits = look.get('captionText') or {}
    if not edits:
        return data
    captions = [{**cue,'text':edits.get(str(i),cue['text'])} for i,cue in enumerate(data['captions'])]
    beats = []
    for beat in data.get('beats', []):
        pair = next(((old,new) for old,new in zip(data['captions'],captions)
                     if old['from'] <= beat['frame'] < old['to'] and old['text'] != new['text']),None)
        if pair:
            beat = {**beat,'title':spoken_title(beat['title'],pair[1]['text'])}
        beats.append(beat)
    return {**data,'captions':captions,'beats':beats}


def version_subtitles(job, movie, draft):
    filename = Path(movie).with_suffix('.srt').name
    data = read(job/'revisions'/draft['id']/'data.json')
    def stamp(frame):
        seconds, ms = divmod(round(frame*1000/data['fps']),1000)
        minutes, seconds = divmod(seconds,60)
        hours, minutes = divmod(minutes,60)
        return f'{hours:02}:{minutes:02}:{seconds:02},{ms:03}'
    srt = '\n\n'.join(f"{i}\n{stamp(c['from'])} --> {stamp(c['to'])}\n{c['text']}" for i,c in enumerate(data['captions'],1))
    target = job/filename
    pending = target.with_suffix('.srt.tmp')
    pending.write_text(srt+'\n',encoding='utf-8')
    pending.replace(target)
    return filename


def text_change(data, look, change, lo, hi, mark=None):
    text = change['new']
    if not text or len(text) > 32 or text != clean(text,32) or any(ord(c) < 32 for c in text):
        raise ValueError('文字应为 1 至 32 个字符，不能包含换行。')
    text = simplified(text)
    if change['kind'] == 'header':
        if mark is not None:
            raise ValueError('栏目字是整片共用的。请清除时间标记后重新提交。')
        current = look.get('header', data.get('title'))
        if change.get('old') and simplified(change['old']) != current:
            raise ValueError('旧文字与当前栏目的文字不符。请核对，或直接写「左上角换成……」。')
        if text == current:
            raise ValueError('栏目字已经是这个文字，未重复改版。')
        return {**look,'header':text},'栏目字改为「'+text+'」',None
    old = simplified(change['old'])
    if not old:
        raise ValueError('请写出需要替换的原字幕。')
    hits = [(i,cue) for i,cue in enumerate(data['captions']) if cue['from'] < hi and cue['to'] > lo
            and (mark is None or cue['from'] <= lo+mark*data['fps'] < cue['to']) and old in cue['text']]
    if len(hits) != 1 or hits[0][1]['text'].count(old) != 1:
        raise ValueError('没有找到唯一匹配的字幕，请标记播放时间，或写出更完整的原字幕。')
    i,cue = hits[0]
    if text == old:
        raise ValueError('新旧文字相同。')
    patched = cue['text'].replace(old,text,1)
    if len(patched) > max(32,len(cue['text'])):
        raise ValueError('改后的字幕过长，请缩短，避免超出字幕安全区。')
    edits = {**look.get('captionText',{}),str(i):patched}
    return {**look,'captionText':edits},'字幕「'+old+'」改为「'+text+'」',(cue['from'],cue['to'])


def text_draft(conf, job, state, task, data, previous, lo, hi, final, progress):
    look,label,cue = text_change(data,previous,task['confirmedText'],lo,hi,task.get('at'))
    fps = data['fps']
    frame = (max(lo,cue[0])+min(hi,cue[1])-1)//2 if cue else lo+min((hi-lo-1)//2,round(3*fps))
    if cue is None:
        effects = [previous.get('camera'),state.get('segmentEffect'),*previous.get('montage',[])]
        clear = [f for f in range(max(lo,round(1.6*fps)),min(hi,data['frames']-round(1.3*fps)))
                 if not any(part and part['from'] <= f < part['to'] for part in effects)]
        if not clear:
            raise ValueError('当前区间的栏目被全屏画面遮住，无法验收。请选有栏目显示的样片或先调整全屏动效。')
        frame = min(clear,key=lambda f:abs(f-frame))
    bounds = [max(lo,min(frame-4*fps,hi-10*fps)),hi]
    bounds[1] = min(hi,bounds[0]+10*fps)
    draft = {'id':task['id'],'baseRevision':task['revision'],'look':look,'caseCamera':False,'label':label}
    if final:
        draft.update(scope='final',sampleRange=bounds,fps=fps,reviewKind='text')
    prepare_revision_project(job,draft)
    progress('渲染文字修改截图',done=0,total=1,unit='张')
    filename = f"revision-{task['id']}-0.png"
    revision_shot(conf,job,state,draft,'still',job/filename,[f'--frame={frame}','--scale=0.45','--is-production=false'])
    if not (job/filename).stat().st_size:
        raise ValueError('未生成有效的文字修改截图。')
    return {'status':'review','draft':{**draft,'files':[filename]}}


def camera_revision(conf, job, state, task, progress):
    if revision_project(job,state):
        raise ValueError('此项目使用自定义模板，暂不支持连续运镜。')
    camera = task['camera']
    effect = state.get('segmentEffect')
    if effect and camera['from'] < effect['to'] and effect['from'] < camera['to'] and (
            camera['from'] > effect['from'] or camera['to'] < effect['to']):
        raise ValueError('新运镜与原单段动效部分重叠，请指定完整覆盖它的区间，或避开它。')
    look = {**(state.get('appliedLook') or {}).get('look',{}),'camera':camera}
    draft = {'id':task['id'],'look':look,'caseCamera':False,'label':'Codex 连续运镜','baseRevision':task['revision']}
    prepare_revision_project(job,draft)
    files = []
    points = sorted({camera['from']+round((camera['to']-camera['from']-1)*p) for p in (.23,.49,.74)})
    for i, frame in enumerate(points):
        progress('渲染连续运镜截图',done=i,total=len(points))
        filename = f"revision-{task['id']}-{i}.png"
        revision_shot(conf,job,state,draft,'still',job/filename,[f'--frame={frame}','--scale=0.45','--is-production=false'])
        if not (job/filename).stat().st_size:
            raise ValueError('运镜截图为空。')
        files.append(filename)
    return {**draft,'files':files}


def montage_draft(conf, job, state, task, data, track, protected, previous, progress):
    bounds = montage.sample_range(track,data,protected)
    look = {**previous,'montage':track,'effectColors':montage.colors(state['style'])}
    if look == previous:
        return {'status':'unchanged'}
    draft = {'id':task['id'],'baseRevision':task['revision'],'look':look,'caseCamera':False,
             'label':'分段动效编排','scope':'final','sampleRange':bounds,'fps':data['fps']}
    prepare_revision_project(job,draft)
    files = []
    for i, row in enumerate(track):
        frame = row['from'] + round((row['to']-row['from']-1)*.51)
        if row.get('camera'):
            frame = min(row['camera']['cards'][1:],key=lambda card:abs(card['frame']-frame))['frame']
        progress('正在渲染分段动效截图',done=i,total=len(track),unit='张')
        filename = f"revision-{task['id']}-{i}.png"
        png = job/filename
        revision_shot(conf,job,state,draft,'still',png,[f'--frame={frame}','--scale=0.45','--is-production=false'])
        if not png.is_file() or not png.stat().st_size:
            raise ValueError('未生成有效的分段动效截图。')
        files.append(filename)
    return {'status':'review','draft':{**draft,'files':files},'message':'分段方案已渲染截图，可以先确认再看样片。'}


def replacement_timing(state, start, end, offset):
    lo, hi = state['previewRange']
    if (any(type(t) not in (int, float) or not 0 <= t <= 1800 for t in (start, end, offset)) or
            not start < end <= (hi-lo)/FPS):
        raise ValueError('替换起止时间必须在当前样片内，且结束晚于开始。')
    first, last = lo+round(start*FPS), lo+round(end*FPS)
    if last-first < 3:
        raise ValueError('替换区间至少需要 0.10 秒。')
    existing = state.get('appliedLook', {}).get('look', {}).get('replacements', [])
    if any(first < r['to'] and last > r['from'] and (first, last) != (r['from'], r['to']) for r in existing):
        raise ValueError('与已有替换区间重叠。请填写同一组起止时间来更换该素材，或选择不重叠的区间。')
    return first, last


def replace_picture(conf, job, state, task, progress):
    changes = task['replacement']
    note_id, ext = task['id'], changes['ext']
    raw = job/'revisions'/f'upload-{note_id}{ext}'
    still = ext in REPLACEMENT_IMAGES
    suffix = 'png' if still else 'mp4'
    output = job/'remotion/public'/f'replacement-{note_id}.{suffix}'
    staged = job/'revisions'/output.name
    try:
        case_camera = revision_project(job, state)
        first, last = changes['from'], changes['to']
        frames = last-first
        progress('正在读取替换素材')
        # Decode only the declared local media format; the replacement never supplies audio.
        seek = [] if still else ['-ss', f"{changes['sourceStart']:.6f}"]
        opts = ['-frames:v', str(frames if not still else 1)]
        filters = 'scale=1920:1920:force_original_aspect_ratio=decrease:force_divisible_by=2:reset_sar=1'
        if still:
            opts += ['-vf', filters, '-update', '1']
        else:
            opts += ['-vf', f'fps={FPS},'+filters, '-c:v', 'libx264', '-crf', '18', '-preset', 'fast', '-pix_fmt', 'yuv420p']
        try:
            run([conf['ffmpeg'], '-nostdin', '-v', 'error', '-y', *seek, '-protocol_whitelist', 'file',
                 '-f', REPLACEMENT_FORMATS[ext], '-i', raw, '-map', '0:v:0', '-an', '-sn', '-dn', *opts, staged],
                job/'process.log', timeout=180)
            info = media_info(conf, staged)
            video = next(s for s in info['streams'] if s['codec_type'] == 'video')
        except (ValueError, OSError, StopIteration, subprocess.SubprocessError, KeyError) as exc:
            raise ValueError('无法读取这段替换素材，请检查文件格式和素材起点。') from exc
        if not still and video.get('nb_frames') != str(frames):
            raise ValueError('素材从所选起点开始不够长，请缩短替换区间或提前素材起点。')
        staged.replace(output)
        look = dict(state.get('appliedLook', {}).get('look', {}))
        existing = [r for r in look.get('replacements', []) if (r['from'], r['to']) != (first, last)]
        look['replacements'] = sorted([*existing, {'from':first, 'to':last, 'offset':0, 'file':output.name,
                                       'kind':'image' if still else 'video', 'name':changes['name']}], key=lambda r:r['from'])
        draft = {'id':note_id, 'look':look, 'caseCamera':case_camera, 'label':'素材已替换', 'baseRevision':task['revision']}
        prepare_revision_project(job, draft)
        return revised_preview(conf, job, state, draft, progress)
    except Exception:
        output.unlink(missing_ok=True)
        raise
    finally:
        raw.unlink(missing_ok=True)
        staged.unlink(missing_ok=True)


def hidden_illustration_look(state, slot):
    previous = state.get('finalProjectLook') or (state.get('appliedLook') or {}).get('look', {})
    return {**previous, 'hiddenIllustrations':sorted(set(previous.get('hiddenIllustrations', [])) | {slot})}


def plan_revision(conf, job, state, task, provider, progress, *, final=False, slots=()):
    case_camera = revision_project(job, state)
    note = next(n for n in read(job/'revision-notes.json') if n['id'] == task['id'])
    previous = current_look(state,final=final)
    data = text_timeline(read(job/'remotion/data.json'),previous)
    lo, hi = (0, data['frames']) if final else state['previewRange']
    fps = data['fps']
    if case_camera:
        windows = [(1,1.87*fps,3.08*fps),(2,5.28*fps,6.8*fps)]
    else:
        if state['style'] == 'warm-paper':
            before, after = .14, .44
        elif state['style'] in ('route','console','archive'):
            before, after = .4, 22/fps
        else:
            before, after = 0, .5
        windows = [(i,b['frame']-fps*before,b['frame']+fps*after) for i,b in enumerate(data['beats']) if i]
    windows = [(i, start, end) for i,start,end in windows if lo < end and start < hi]
    if 'confirmedSegments' in task:
        if not final or case_camera:
            raise ValueError('此工程不能执行该成片分段提案。')
        montage_ctx = montage.available(data,state,previous,slots)
        if not montage_ctx:
            raise ValueError('当前成片没有可编辑的台词区间。')
        track = montage.compile_rows(task['confirmedSegments'],data,montage_ctx,note['at'],previous.get('montage',[]))
        return montage_draft(conf,job,state,task,data,track,montage_ctx[2],previous,progress)
    if 'confirmedText' in task:
        if case_camera:
            raise ValueError('此自定义工程暂不能修改标题或字幕。')
        return text_draft(conf,job,state,task,data,previous,lo,hi,final,progress)
    if 'confirmedChanges' in task:
        progress('正在准备已确认的助手修改')
        plan = {'status':'edit', 'changes':task['confirmedChanges']}
    else:
        images = note_images.data_urls(job, note) if final and note.get('images') else []
        codex = task.get('director') == 'codex'
        who = 'Codex' if codex else '模型'
        progress(who+(' 正在查看截图和修改意见' if images else ' 正在理解修改意见'))
        args = (provider, note['text'], note['at'], (hi-lo)/fps, bool(windows))
        if codex:
            import codex_director
            montage_ctx = montage.available(data,state,previous,slots) if final and not case_camera and task.get('timelineAck') else None
            camera_context = None if final or case_camera else {
                'sampleSeconds':(hi-lo)/fps,
                'beatSeconds':[round((b['frame']-lo)/fps,2) for b in data['beats'] if lo<=b['frame']<hi],
                'existingEffect':[(state['segmentEffect'][k]-lo)/fps for k in ('from','to')] if state.get('segmentEffect') else None,
            }
            frames = note_images.jpeg_bytes(job,note) if images else ()
            def feedback(context):
                return codex_director.feedback(*args,final=final,images=images,frames=frames,slots=slots,
                                               camera_context=camera_context,montage_context=context)

            plan = feedback(montage_ctx[0] if montage_ctx else None)
            if plan['status'] == 'montage' and montage_ctx:
                def compile_segments(proposal):
                    return montage.compile_rows(proposal['segments'],data,montage_ctx,note['at'],previous.get('montage',[]))

                try:
                    track = compile_segments(plan)
                except ValueError as error:
                    progress('Codex 正在修正动效区间')
                    correction = feedback({**montage_ctx[0],'validationError':str(error)})
                    if correction['status'] != 'montage':
                        return {'status':'clarify','message':'未找到符合要求的分段方案：'+str(error)}
                    track = compile_segments(correction)
                return montage_draft(conf,job,state,task,data,track,montage_ctx[2],previous,progress)
            if plan['status'] == 'camera':
                camera = codex_director.cli.camera_plan(plan['camera'],fps,lo,hi)
                return {'status':'review','draft':camera_revision(conf,job,state,{**task,'camera':camera},progress)}
            if plan['status'] == 'tone':
                if plan['tone'] == (state.get('previewGrade') or {}).get('tone'):
                    return {'status':'unchanged'}
                return plan
        elif images:
            plan = revision.interpret(*args, final=True, images=images, slots=slots)
        else:
            plan = revision.interpret(*args, final=True) if final else revision.interpret(*args)
    if plan['status'] != 'edit':
        return plan
    changes = plan['changes']
    look = dict(previous)
    descriptions = []
    if 'hideIllustration' in changes:
        target = changes['hideIllustration']['id']
        look = hidden_illustration_look(state, target)
        descriptions.append('移除独立插画')
    if 'palette' in changes:
        look['palette'] = changes['palette']
        descriptions.append(revision.PALETTES[look['palette']]+'配色')
    if 'captions' in changes:
        if not any(c['from'] < hi and c['to'] > lo for c in data.get('captions', [])):
            return {'status':'unsupported', 'message':'当前视频没有可调整的字幕。'}
        look['captions'] = changes['captions']
        descriptions.append(revision.CAPTIONS[look['captions']])
    if 'motion' in changes:
        motion = changes['motion']
        speed = revision.MOTION[motion['speed']]
        if motion['at'] is None:
            look['motion'] = {'all':speed}
        else:
            frame = lo + motion['at']*fps
            targets = [i for i,a,b in windows if a-fps*.35 <= frame <= b+fps*.35]
            if len(targets) != 1:
                return {'status':'clarify', 'message':'标记时间附近没有唯一可调的动效，请标记正在运镜或切换的画面。'}
            look['motion'] = {**look.get('motion', {}), str(targets[0]):speed}
        descriptions.append(('标记位置' if motion['at'] is not None else '现有')+('动效放慢' if speed > 1 else '动效加快'))
    if look == previous:
        return {'status':'unchanged'}
    draft = {'id':task['id'], 'look':look, 'caseCamera':case_camera, 'label':'、'.join(descriptions),
             'baseRevision':task['revision']}
    prepare_revision_project(job, draft)
    if look.get('palette') != previous.get('palette'):
        files = []
        points = sorted({lo+round((hi-lo-1)*x) for x in (.22,.48,.77)})
        for i, frame in enumerate(points):
            progress('渲染改版截图', done=i, total=len(points))
            filename = f"revision-{task['id']}-{i}.png"
            png = job/filename
            revision_shot(conf, job, state, draft, 'still', png, [f'--frame={frame}','--scale=0.45','--is-production=false'])
            if not png.is_file() or not png.stat().st_size:
                raise ValueError('未生成有效的改版截图')
            files.append(filename)
        return {'status':'review', 'draft':{**draft, 'files':files}}
    return {'status':'ready', 'draft':draft}


def revised_preview(conf, job, state, draft, progress):
    lo, hi = state['previewRange']
    staged = job/f"render-preview-{draft['id']}.mp4"
    # Keep the current preview resolution and the original clip's speech timeline.
    source = media_info(conf, job/state['preview'])
    video = next(s for s in source['streams'] if s['codec_type'] == 'video')
    data = read(job/'remotion/data.json')
    axes = ('width','height')
    # The usual half-size render may be rounded by up to two pixels for H.264.
    # Recovering the scale from a rounded width produces fractional dimensions.
    scale = next((s for s in (.5,1) if all(abs(data[k]*s-video[k]) <= 2 for k in axes)), None)
    progress('准备渲染修改后的样片')
    flags = [f'--frames={lo}-{hi-1}', f'--scale={scale or 1}', '--is-production=false']
    if scale is None:
        # For legacy sizes, render in the original layout coordinates, then scale the encoded image only.
        with tempfile.TemporaryDirectory(prefix='revision-size-', dir=job) as folder:
            native = Path(folder)/'native.mp4'
            revision_shot(conf, job, state, draft, 'render', native, flags, progress)
            progress('正在匹配原样片画幅')
            run([conf['ffmpeg'], '-nostdin', '-v', 'error', '-y', '-i', native, '-map', '0:v:0', '-map', '0:a:0',
                 '-vf', f"scale={video['width']}:{video['height']}:flags=lanczos,setsar=1", '-c:v', 'libx264',
                 '-preset', 'fast', '-crf', '18', '-pix_fmt', 'yuv420p', '-c:a', 'copy', '-movflags', '+faststart', staged],
                job/'process.log')
    else:
        revision_shot(conf, job, state, draft, 'render', staged, flags, progress)
    check = media_info(conf, staged)
    tracks = {s['codec_type']:s for s in check['streams']}
    if ('audio' not in tracks or 'video' not in tracks or
            abs(float(check['format']['duration'])-float(source['format']['duration'])) > .075 or
            any(abs(tracks['video'][axis]-video[axis]) > 2 for axis in ('width','height'))):
        raise ValueError('新样片的时长、画幅或音轨校验未通过')
    filename = f"preview-{draft['id']}.mp4"
    grade = state.get('previewGrade')
    if grade:
        base = job/'revisions'/f"before-{draft['id']}.mp4"
        staged.replace(base)
        grade_movie(conf, job, base, staged, grade['tone'], progress=progress)
        grade = {**grade, 'base':base.name}
    staged.replace(job/filename)
    return {'preview':filename, 'appliedLook':{k:v for k,v in draft.items() if k != 'files'}, 'previewGrade':grade}


def render(conf, job, state, final, *, progress=None):
    refresh_public_copy(job, approved=final)
    style = state['style']
    flags = []
    if not final:
        lo, hi = state['previewRange']
        flags = [f'--frames={lo}-{hi-1}','--scale=0.5','--is-production=false']
    effect = state.get('segmentEffect')
    if final:
        name = 'final.mp4'
    elif state.get('layoutApprovedAt'):
        name = f"preview-{hashlib.sha256(str(state['layoutApprovedAt']).encode()).hexdigest()[:16]}.mp4"
    else:
        name = 'preview.mp4'
    staged = job/('render-'+name)
    staged.unlink(missing_ok=True)
    applied = state.get('appliedLook') if final else None
    if applied:
        revision_shot(conf, job, state, applied, 'render', staged, flags, progress)
    else:
        cli(conf, job, 'render', staged, style, flags, progress=progress, segment_effect=effect)
    grade = state.get('previewGrade') if final else None
    if grade:
        graded = job/'render-graded-final.mp4'
        grade_movie(conf, job, staged, graded, grade['tone'], progress=progress)
        graded.replace(staged)
    if progress:
        progress('正在校验导出文件')
    result = media_info(conf, staged)
    if not {'video','audio'} <= {s['codec_type'] for s in result['streams']}:
        raise ValueError('导出检查未通过：缺少视频或原声音轨')
    if final:
        plan = read(job/'plan.json')
        plan.setdefault('suggestedStyle',plan['style'])
        plan.update(style=style, layoutApprovedAt=state['layoutApprovedAt'], previewApprovedAt=state['previewApprovedAt'])
        if effect:
            plan['segmentEffect'] = {**effect, 'timebase':'edited-frames', 'fps':FPS}
        else:
            plan.pop('segmentEffect', None)
        if grade:
            plan['workbenchColorGrade'] = {'tone':grade['tone'], 'noteId':grade['noteId'],
                                           'filter':TONES[grade['tone']][1]}
        else:
            plan.pop('workbenchColorGrade', None)
        if applied:
            plan['workbenchRevision'] = {**applied, 'entry':f"revisions/{applied['id']}/index.tsx"}
        else:
            plan.pop('workbenchRevision', None)
        write(job/'plan.json',plan)
        composition_data = job/'remotion/data.json'
        data = read(composition_data)
        data['selectedStyle'] = style
        if effect:
            data['segmentEffect'] = effect
        else:
            data.pop('segmentEffect', None)
        write(composition_data,data)
    result = {('final' if final else 'preview'):name}
    if applied and applied['look'].get('captionText'):
        result['finalSrt'] = version_subtitles(job,name,applied)
    staged.replace(job/name)
    return result
