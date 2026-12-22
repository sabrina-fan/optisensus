"""Call the installed Codex CLI; accept data, never model-written code."""
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile

import engine
import note_images
import playbook
from planner import clean, simplified


def executable():
    if os.name == 'nt':
        bundled = Path(__file__).resolve().parent.parent/'runtime'/'codex'/'bin'/'codex.exe'
        if bundled.is_file():
            return str(bundled)
        parent = Path.home()/'AppData/Local/OpenAI/Codex/bin'
        paths = [p for p in parent.glob('*/codex.exe') if p.is_file()]
        if paths:
            return str(max(paths, key=lambda p:p.stat().st_mtime))
    return shutil.which('codex.exe' if os.name == 'nt' else 'codex')


def obj(**fields):
    return {'type':'object','properties':fields,'required':list(fields),'additionalProperties':False}


NUM, STR = {'type':'number'}, {'type':'string'}
NODE = obj(at=NUM,title=STR,x=NUM,y=NUM,zoom=NUM)
CAMERA = obj(start=NUM,end=NUM,returnSeconds=NUM,cards={'type':'array','items':NODE})
SCHEMA = obj(reply=STR,camera={'anyOf':[CAMERA,{'type':'null'}]})
def optional(field):
    return {'anyOf':[field,{'type':'null'}]}


ACTION = obj(type={'type':'string','enum':['job','picture','illustration','overlay','style','effect','revise']},
             style=optional(STR),id=optional(STR),start=optional(NUM),end=optional(NUM),
             changes=optional(obj(palette=optional(STR),captions=optional(STR),motion=optional(STR))))
ASSISTANT_SCHEMA = obj(**SCHEMA['properties'],actions={'type':'array','items':ACTION})
SEGMENT = obj(id=STR,first={'type':'integer'},last={'type':'integer'},why=STR)
MONTAGE_SCHEMA = obj(**ASSISTANT_SCHEMA['properties'],segments={'type':'array','items':SEGMENT})
DISABLE = ('shell_tool','unified_exec','shell_snapshot','apps','plugins','hooks','multi_agent','multi_agent_v2',
           'api_key_model_discovery','browser_use','computer_use','image_generation','request_permissions_tool',
           'code_mode_host','skill_search','view_image','goals')


def probe(provider):
    answer = invoke(provider,'无素材连接测试。不要调用工具。reply 只填 HUB_CODEX_OK，camera 填 null。')
    if answer['reply'].strip() != 'HUB_CODEX_OK' or answer.get('camera') is not None:
        raise ValueError('Codex 已返回响应，但未通过结构化输出测试。')


def invoke(provider, prompt, image=None, *, output_schema=SCHEMA, images=()):
    cli = executable()
    if not cli:
        raise ValueError('未找到本机 Codex CLI。请安装或更新 Codex 桌面版。')
    with tempfile.TemporaryDirectory(prefix='hub-codex-') as folder:
        root = Path(folder)
        home = root/'home'
        home.mkdir()
        schema = root/'schema.json'
        schema.write_text(json.dumps(output_schema),encoding='utf-8')
        args = [cli,'-a','never','exec','--ignore-user-config','--ignore-rules','--skip-git-repo-check',
                '--ephemeral','--json','--color','never','-s','read-only','-C',str(root),'-m',provider['model'],
                '--output-schema',str(schema)]
        for feature in DISABLE:
            args.extend(('--disable',feature))
        config = {'web_search':'disabled','model_provider':'hub_vendor','model_providers.hub_vendor.name':'Hub vendor',
                  'model_providers.hub_vendor.base_url':provider['baseUrl'],
                  'model_providers.hub_vendor.env_key':'HUB_CODEX_PROVIDER_KEY',
                  'model_providers.hub_vendor.wire_api':'responses','model_reasoning_effort':provider.get('reasoningEffort') or 'low',
                  'model_providers.hub_vendor.request_max_retries':0,'model_providers.hub_vendor.stream_max_retries':0}
        for name,value in config.items():
            args.extend(('-c',f'{name}={json.dumps(value,ensure_ascii=False)}'))
        for i, frame in enumerate((image,) if image is not None else images):
            picture = root/f'input-{i}.jpg'
            picture.write_bytes(frame)
            args.extend(('-i',str(picture)))
        args.append('-')
        allow = {'path','systemroot','windir','systemdrive','comspec','pathext','userprofile','homedrive','homepath',
                 'localappdata','appdata','programdata','programfiles','programfiles(x86)','temp','tmp','home'}
        env = {k:v for k,v in os.environ.items() if k.lower() in allow}
        env.update(CODEX_HOME=str(home),HUB_CODEX_PROVIDER_KEY=provider['key'])
        try:
            result = subprocess.run(args,input=prompt.encode('utf-8'),capture_output=True,cwd=root,env=env,
                                    timeout=150,creationflags=subprocess.CREATE_NO_WINDOW if os.name=='nt' else 0)
        except subprocess.TimeoutExpired:
            raise ValueError('Codex 响应超时，请缩短要求或重试。') from None
        except OSError:
            raise ValueError('本机 Codex 无法启动，请检查安装。') from None
        if result.returncode:
            diagnostic = (result.stderr+result.stdout).decode('utf-8',errors='replace')
            if re.search(r'\b(401|403|429)\b',diagnostic):
                raise ValueError('供应商拒绝了 Codex 请求，请检查 Key、额度和模型权限。')
            raise ValueError('Codex 未完成请求，请检查供应商的 Responses 接口和模型。')
        answers = []
        for line in result.stdout.splitlines():
            try:
                event = json.loads(line)
                if event.get('type') == 'item.completed' and event.get('item',{}).get('type') == 'agent_message':
                    answers.append(event['item']['text'])
            except (ValueError,TypeError,AttributeError,KeyError):
                continue
        try:
            if not answers or len(answers[-1]) > 16000:
                raise ValueError
            answer = json.loads(answers[-1].replace(provider['key'],'[密钥已隐藏]'))
            if not isinstance(answer,dict) or not isinstance(answer.get('reply'),str) or not answer['reply'].strip():
                raise ValueError
        except (ValueError,TypeError):
            raise ValueError('Codex 没有返回可读的剪辑方案，请重试。') from None
        return answer


def camera_plan(raw, fps, low, high):
    if not isinstance(raw,dict) or set(raw) != set(CAMERA['properties']):
        raise ValueError('镜头方案格式不符。')

    def number(value, a, b):
        if type(value) not in (int,float) or not a <= value <= b:
            raise ValueError('镜头时间或位置超出范围。')
        return value

    span = (high-low)/fps
    start = round(number(raw['start'],0,span)*fps)+low
    end = round(number(raw['end'],0,span)*fps)+low
    if not 4*fps <= end-start <= 30*fps:
        raise ValueError('连续运镜需为 4 到 30 秒。')
    returning = round(number(raw['returnSeconds'],.45,2)*fps)
    rows = raw['cards']
    if not isinstance(rows,list) or not 2 <= len(rows) <= 5:
        raise ValueError('需要 2 到 5 个镜头节点。')
    cards = []
    for row in rows:
        if not isinstance(row,dict) or set(row) != set(NODE['properties']) or not isinstance(row['title'],str):
            raise ValueError('镜头节点格式不符。')
        frame = round(number(row['at'],0,span)*fps)+low
        title = clean(simplified(row['title']),16)
        if not title or not start <= frame < end-returning or (cards and frame-cards[-1]['frame'] < .55*fps):
            raise ValueError('镜头节点太密或超出时间段。')
        cards.append({'frame':frame,'title':title,'x':round(number(row['x'],-1,1),3),
                      'y':round(number(row['y'],-1,1),3),'zoom':round(number(row['zoom'],.85,1.35),3)})
    if cards[0]['frame']-start > fps:
        raise ValueError('第一个镜头节点需落在开场一秒内。')
    if any(abs(a['x']-b['x'])<.72 and abs(a['y']-b['y'])<.46 for i,a in enumerate(cards) for b in cards[i+1:]):
        raise ValueError('镜头节点太近，请分散到不同区域。')
    return {'from':start,'to':end,'returnFrames':returning,'cards':cards}


def ask(provider,body,job=None,root=None):
    # Historical assistant harness only; the shipped Hub has no assistant module.
    import assistant

    question = body.get('message')
    if not isinstance(question,str) or not 1 <= len(question.strip()) <= 2500 or chr(0) in question:
        raise ValueError('请输入 1 至 2500 字的剪辑要求。')
    mark = body.get('at')
    if mark is not None and (type(mark) not in (int,float) or not 0 <= mark <= 1800):
        raise ValueError('时间点无效。')
    history = body.get('history',[])
    if not isinstance(history,list) or len(history)>8 or any(
        not isinstance(row,dict) or row.get('role') not in ('user','assistant') or
        not isinstance(row.get('text'),str) or len(row['text'])>2500 for row in history):
        raise ValueError('对话历史格式不符。')
    context, available = assistant.context(root,job,mark,body.get('includeCaptions') is True)
    if mark is not None and (not job or type(context.get('seconds')) in (int,float) and mark > context['seconds']):
        raise ValueError('时间点超出当前视频。')
    if not body.get('images') and playbook.exact_text(question):
        try:
            action = assistant.text_action(root,job,question,mark)
        except ValueError as exc:
            return str(exc)+' 旧版未改动。',None,[]
        if action:
            return action['label']+'。先看改版截图；原声和旧版保留。',None,[action]
    timeline = None
    if job and job['status']=='preview' and job.get('preview') and not job.get('revisionDraft'):
        try:
            if not engine.revision_project(root,job):
                timeline = engine.text_timeline(engine.read(root/'remotion/data.json'),engine.current_look(job))
        except (OSError,ValueError,KeyError):
            pass
    if timeline:
        fps = timeline['fps']
        low,high = job['previewRange']
        span = (high-low)/fps
        if mark is not None and mark > span:
            raise ValueError('时间点超出当前视频。')
        context.update(style=job['style'],sampleSeconds=round(span,4),markedSeconds=mark,
                       beats=[round((b['frame']-low)/fps,2) for b in timeline.get('beats',[]) if low<=b['frame']<high][:40])
        effect = job.get('segmentEffect')
        if effect and effect['from'] < high and effect['to'] > low:
            context['existingEffect'] = [round((effect[k]-low)/fps,4) for k in ('from','to')]
        if body.get('includeCaptions') is True:
            context['captions'] = [[round((max(low,c['from'])-low)/fps,2),c['text'][:100]] for c in
                                   timeline.get('captions',[]) if c['to']>low and c['from']<high][:30]
    images = body.get('images',[])
    if not isinstance(images,list) or len(images)>1:
        raise ValueError('每轮最多发送一张截图。')
    if images and not provider.get('vision'):
        raise ValueError('请在供应商设置开启图片输入。')
    image = note_images.normalize(images)[0] if images else None
    montage_data = assistant.final_montage(root,job) if body.get('includeCaptions') is True else None
    if montage_data:
        context['montageContext'] = montage_data[2][0]
    elif job and job['status']=='done' and body.get('includeCaptions') is not True:
        context['montageNeedsCaptions'] = '想按台词做成片分段运镜，请勾选附带相关字幕，再发送。'
    montage_rules = (playbook.MONTAGE+'用 segments 生成改版截图提案，此时 camera=null、actions=[]。'
                     '其他请求 segments 填空数组。不要默默丢掉无法执行的额外要求。') if montage_data else ''
    prompt = ('你是朝阳剪辑 Hub 的 Codex 助手，用简体中文。不要调用工具或写程序。'+playbook.TRUST
              +'\n'+playbook.RULES+'\n本轮规则：'+montage_rules+
              '只在用户要求连续运镜且 context 有 sampleSeconds 时给 camera，否则为 null。'
              'start/end 为当前样片的相对秒数，时长 4–30 秒，end 不超过 sampleSeconds；超出时说明限制，不擅自替换。'
              'returnSeconds 范围 .45–2 秒。2 至 5 个节点，首点 at=start，相邻间隔至少 .55 秒，'
              '末点严格早于 end-returnSeconds。x、y 在 -1 到 1，任意两点横向相距至少 .72 或纵向相距至少 .46，'
              '用不同象限，zoom 在 .85–1.35。标题用原话或用户明确提供的短关键词。不要声称已经渲染。'
              '如果存在 existingEffect，只能避开原动效，或在用户要求的区间完整覆盖它；不得部分重叠。'
              'camera 不为空时 actions 必须为空。其他请求可从 availableActions 选至多三个可确认操作。'
              'style 生成此风格的新截图；effect 的 start/end 是剪后整片秒数，id 为 null 表示移除；'
              'revise 仅用于明确的全局调整，局部调整引导到对应任务意见框。各对象无关字段填 null。'
              '询问方法时不执行，只建议；需要新素材时提供导航，不擅自替换。不可编辑时给出具体下一步。')
    def ask_model():
        facts = {'request':question.strip(),'context':context,'availableActions':available,
                 'history':[{k:r[k] for k in ('role','text')} for r in history]}
        schema = MONTAGE_SCHEMA if montage_data else ASSISTANT_SCHEMA if job else SCHEMA
        return invoke(provider,prompt+'\n输入数据：'+json.dumps(facts,ensure_ascii=False),image,output_schema=schema)

    answer = ask_model()
    reply = answer['reply'].strip()[:2200]
    if answer.get('segments'):
        if not montage_data:
            return reply+'\n当前任务无法生成分段提案，旧版未改动。',None,[]
        data,look,ctx = montage_data
        error = None
        for attempt in range(2):
            try:
                if not answer.get('segments') or answer.get('camera') is not None or answer.get('actions'):
                    raise ValueError('分段编排须单独提交，未确认其他修改。')
                track = engine.montage.compile_rows(answer['segments'],data,ctx,mark,look.get('montage',[]))
                label = '生成成片改版截图 · '+str(len(track))+' 段'
                summary = '\n'.join(f"{row['from']/data['fps']:.2f}–{row['to']/data['fps']:.2f} 秒：{row['label']} · {row['why']}" for row in track)
                return summary+'\n确认截图和样片后再导出新版，原声与旧版保留。',None,[
                    {'type':'montage','label':label,'segments':answer['segments'],'at':mark}]
            except ValueError as exc:
                error = str(exc)
            if attempt == 0:
                context['montageContext'] = {**ctx[0],'validationError':error}
                answer = ask_model()
        return '未生成改版，旧版未动。'+error,None,[]
    plan = None
    if timeline and answer.get('camera') is not None:
        try:
            plan = camera_plan(answer['camera'],fps,low,high)
            effect = job.get('segmentEffect')
            if effect and plan['from'] < effect['to'] and effect['from'] < plan['to']:
                if plan['from'] > effect['from'] or plan['to'] < effect['to']:
                    plan = None
                    raise ValueError('与已有单段动效部分重叠。请选择避开它或完整覆盖它的区间。')
                reply += '\n新版将替换这个区间内已有的单段动效，旧样片保留。'
        except ValueError as exc:
            reply += '\n未生成渲染按钮：'+str(exc)
    actions = []
    rows = answer.get('actions',[])
    if not plan and answer.get('camera') is None and isinstance(rows,list):
        for row in rows[:3]:
            if not isinstance(row,dict):
                continue
            kind = row.get('type')
            if kind == 'effect' and row.get('id') is None:
                if row.get('start') is not None or row.get('end') is not None:
                    continue
                row = {'type':'effect','id':None}
            elif kind == 'revise' and isinstance(row.get('changes'),dict):
                row = {'type':'revise','changes':{k:v for k,v in row['changes'].items() if v is not None}}
            try:
                action = assistant.validate(row,available,root,job)
            except (ValueError,TypeError,KeyError,OSError,StopIteration):
                continue
            if action not in actions:
                actions.append(action)
        if rows and not actions:
            reply += '\n这版没有可直接执行的操作，当前视频未改动。'
    return reply,{'plan':plan,'offset':low,'fps':fps} if plan else None,actions
