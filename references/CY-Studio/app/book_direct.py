"""One-click book editing. This path produces a new final without manufacturing review events."""
from fractions import Fraction
from pathlib import Path
import re
import shutil

import engine
import book_story
import task_project
import task_autocut as autocut
import task_codex
import task_versions
from task_legacy_render import write_srt,require,path


def validate_image(src,dest=None):
    from PIL import Image,ImageOps
    try:
        with Image.open(src,formats=('PNG','JPEG','WEBP')) as im:
            require(0<im.width*im.height<=24000000 and not getattr(im,'is_animated',False),'截图应为不超过 2400 万像素的静态图片。')
            if dest is None:im.verify()
            else:ImageOps.exif_transpose(im).convert('RGBA').save(dest,format='PNG',compress_level=2)
    except (OSError,Image.DecompressionBombError,TypeError,SyntaxError) as e:
        raise ValueError('无法读取这张图片，请更换 JPG、PNG 或 WebP 文件。') from e


def check_movie(conf,movie,data,progress,cancel):
    progress('检查成片画幅、帧数与音画同步')
    info=engine.media_info(conf,movie);video=[v for v in info['streams'] if v['codec_type']=='video'];audio=[a for a in info['streams'] if a['codec_type']=='audio']
    require(len(video)==len(audio)==1,'导出文件必须包含一条画面和一条混音。')
    v=video[0]
    require((v['width'],v['height'],Fraction(v['avg_frame_rate']),int(v['nb_frames']))==
            (data['width'],data['height'],data['fps'],data['frames']),'导出画面尺寸、帧率或总帧数不符。')
    expected=data['frames']/data['fps']
    for stream in (v,audio[0]):
        require(abs(float(stream.get('start_time') or 0))<.07 and abs(float(stream.get('duration') or 0)-expected)<.14,'音画起点或时长不符。')
    progress('完整解码检查')
    engine.run([conf['ffmpeg'],'-nostdin','-loglevel','error','-xerror','-i',movie,'-map','0:v:0','-map','0:a:0',
                '-f','null','-'],movie.parent/'decode.log',timeout=1800,cancel=cancel)


def make_recipe(job,plan,project,directory):
    spec=task_project.seal(project,{'directory':directory,'composition':'BookAuto','props':{}})
    n=plan['frames'];fps=plan['fps'];beats=[]
    for sc in plan['scenes']:
        if not beats or sc['from']-beats[-1]['frame']>=fps*max(3,n/fps/36):
            label=sc['keyword'] or sc['text'] or plan['title'] or '图书'
            beats.append({'frame':sc['from'],'title':label[:23]})
    recipe={'style':'book-direct','label':plan.get('designName','一键出片'),'reason':plan.get('creativeConcept') or '旁白定时，实拍、图书案例和动作音效按段落编排。',
            'range':[0,n if n<=12*fps else 10*fps],'frame':min(n-1,fps),'beats':beats,'project':spec}
    return autocut.validate(recipe,autocut.base(project),{})


def remember(folder):
    # A temporary unavailable media share cannot invalidate a completed export.
    try:
        import book_footage
        book_footage.commit(folder,engine.read(folder/'book-sources.json'))
    except Exception as exc:
        try:(folder/'book-history.log').write_text(str(exc)[:480],encoding='utf-8')
        except OSError:pass


def produce(folder,job,books,project,provider,progress,cancel):
    import book_footage,book_soundtrack,book_sound_library
    conf=engine.runtime();base=folder/'remotion';data=engine.read(base/'data.json')
    if cancel():raise ValueError('已停止自动出片。')
    director=books.ws.book_styles
    free=(job.get('bookStyle') or {}).get('mode')=='free'
    if free:require(provider,'供应商配置已变更，请在本条重新确认 Codex 自由创作。')
    progress('准备自由创作 · 分析旁白节奏和配乐' if free else '匹配图鉴风格、旁白节奏和配乐')
    direction=director.reserve(job,data);job['bookDirection']=direction
    progress('分析停顿、划分镜头 · '+direction['styleName'])
    spoken=data['captions']
    if free:data['captions']=book_story.clean_free_cues(data)
    plan,mode,notes=book_story.cut_list(data,job,None if free else provider,progress)
    scenes=plan['scenes'];plan['captions'],flags=book_story.visible_cues(data)
    # Screen text and SRT must agree. Keep the original complete voice transcript separately.
    if free:plan['captions']=book_story.split_free_cues(data,plan['captions'])
    data['spokenCaptions']=spoken;data['captions']=plan['captions']
    if flags:notes.append('口播中有订单或收益数字（如第 '+str(flags[0])+' 秒）。已保留原声，未加数字字幕；投放前请核实口径。')
    if job['input'].get('insert'):
        notes.append('截图由你提供，请确认其时间范围和统计口径与口播相符。')
    project.mkdir(exist_ok=True);(project/'out').mkdir(exist_ok=True)
    version=autocut.new_id();directory='book-'+version;source=project/directory
    public=source/'public';public.mkdir(parents=True)
    if job['input'].get('insert'):validate_image(path(folder/'inputs',job['input']['insert']),public/'insert.png')
    progress('从本机素材库匹配实拍并检查重复镜头')
    import book_design
    book_story.prioritize_pages(books,job,plan)
    book_design.stage(plan)
    sources=book_footage.prepare(conf,folder,job,data,scenes,public,progress,cancel)
    if cancel():raise ValueError('已停止自动出片。')
    engine.write(folder/'book-sources.json',sources)
    count=sum(bool(sc.get('video')) for sc in scenes)
    if not count and any(s['kind'] not in ('page','focus','proof') for s in scenes):
        notes.append('没有匹配到可用实拍，本条使用书页和动画。')
    pages,miss=book_story.place_pages(books,job,data,plan,public,folder,progress,cancel)
    # Specific products with no matching local clip get a real page rather than
    # an unrelated generic action panel. Keep the speech used for matching off screen.
    for sc in scenes:
        if sc.get('page') and not sc.get('video') and sc['kind'] not in ('page','focus','proof') and re.search('猫抓板|胸背带|尺码|软尺|直尺|鞋带|喷雾|喷头|瓶身|一件代发|运费|平台费用|选品广场',sc.get('speechText','')):
            sc.update(kind='page',effect='flip')
    if data.get('copyMode')=='transcribed':notes.append('仅凭录音自动转写，建议核对专有名词和书页。下次可随音频附上对应文案。')
    if miss:notes.append('没有在印刷页码索引中找到第 '+ '、'.join(map(str,miss[:5]))+' 页，已改用相关书页，请核对。')
    for s in scenes:
        require(s['to']>s['from'] and any(s.get(k) for k in ('video','proof','page')),'镜头缺少可用画面。')
        for key in ('video','page','proof'):
            if s.get(key):path(public,s[key])
    require(scenes[0]['from']==0 and scenes[-1]['to']==data['frames'] and all(x['to']==y['from'] for x,y in zip(scenes,scenes[1:])),'分镜时间不连续。')
    book_sound_library.attach_footage(scenes,sources)
    if free:
        import book_free
        mode='Codex 自由创作'
        motions=book_free.generate(books.ws,job,plan,data,source,provider,conf,progress,cancel)
    else:
        book_design.assign(job,plan,data)
        import book_styles
        motions=book_styles.direct_motion(plan,director.effects)
    progress('编排'+plan['designName']+'画面和动作音效')
    profile=job.get('soundProfile','natural')
    if profile!='off' and not book_sound_library.INDEX.is_file():
        notes.append('本地动作音效库缺失，已保留配音和配乐。')
        profile='off'
    if profile!='off':book_sound_library.scan_turns(scenes,public,conf['ffmpeg'],data['fps'],cancel)
    selection=book_sound_library.plan(scenes,data['fps'],data['frames'],profile,
        cache=folder.parent/'.book-sound-cache',enabled=job.get('soundOnline',True),progress=progress)
    if selection['search'].get('mode')=='offline':notes.append('开放库暂时未返回结果，已用本机音效库匹配。')
    plan['soundSearch']=selection['search'];plan['soundOnline']=job.get('soundOnline',True)
    mixed=Path(book_soundtrack.prepare(conf,folder,data,scenes,progress,cancel,profile=profile,selection=selection))
    if cancel():raise ValueError('已停止自动出片。')
    original=base/'public'/'soundtrack.m4a';master=base/'auto-mix.m4a'
    if mixed!=original:
        if mixed!=master:shutil.copyfile(mixed,master)
        require(abs(engine.duration(conf,master)-data['frames']/data['fps'])<.14,'本地混音与原始配音时长不符。')
        data['masterHash']=task_versions.digest(master)
    else:
        data.pop('masterHash',None)
        notes.append('未能加载声音素材，已保留完整原声。')
    plan['audio']='sound.m4a';shutil.copyfile(mixed,public/plan['audio'])
    effect_count=None;mix_report={}
    if mixed!=original and (folder/'book-sound.json').is_file():
        mix_report=engine.read(folder/'book-sound.json');cues=mix_report.get('cues',[])
        if isinstance(cues,list):effect_count=len(cues)
    engine.write(base/'data.json',data);write_srt(folder/'master.srt',data,0,data['frames'])
    engine.write(source/'plan.json',plan)
    if not free:
        shutil.copyfile(engine.ROOT/'template/book-auto.tsx',source/'index.tsx')
        for extra in (engine.ROOT/'template').glob('book-auto-*.tsx'):shutil.copyfile(extra,source/extra.name)
    progress('封存可编辑工程')
    recipe=make_recipe(job,plan,project,directory)
    binding=autocut.base(project)
    def report(msg):
        if cancel():raise ValueError('已停止自动出片。')
        match=re.search(r'Rendered (\d+)/(\d+)',msg)
        if match:progress('渲染竖屏成片',done=int(match[1]),total=int(match[2]),unit='帧')
        else:progress(msg)
    filename=autocut.render(project,binding,recipe,'final-'+version+'.mp4',report,cancel)
    check_movie(conf,project/'out'/filename,data,progress,cancel)
    if cancel():raise ValueError('已停止自动出片。')
    progress('保存成片、字幕与工程')
    result=task_codex.publish(project,job,filename);require(result,'成片已存在。')
    flow={**autocut.fresh(),'phase':'final','version':version,'direct':True,'final':{'version':version,'file':filename,'recipe':recipe,'published':result['final']}}
    report=dict(mode=mode,design=plan.get('designName'),music=mix_report.get('music'),shots=len(scenes),videos=count,pages=len(pages),mix=bool(data.get('masterHash')),sounds=effect_count,
                soundClips=mix_report.get('distinctClips',0),soundOnlineHits=mix_report.get('onlineHits',0),
                soundProfile=profile if mixed!=original else None,verified=True,notes=notes,version=version)
    report.update(motions,styleId=direction['styleId'],styleName=direction['styleName'],styleMode=direction['mode'],
                  styleReason=direction['styleReason'],layout=plan['design'],opening=direction['opening'],sourceJob=direction['sourceJob'])
    result.update(autoCut=flow,style=recipe['style'],pageNumbers=pages,cueCount=len(data['captions']),directReport=report)
    return result
