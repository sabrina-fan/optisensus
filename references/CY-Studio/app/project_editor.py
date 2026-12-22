"""Explicit project enrollment and non-destructive, source-bound visual edits."""
import copy
import json
import math
import os
from pathlib import Path
import re
import secrets
import shutil
import threading
import time

import engine
import book_editor_sound
import task_project
import task_versions
import task_legacy_render as checked

ID=re.compile('[0-9a-f]{16}')
MEDIA={'.mp4','.mov','.m4v','.webm','.png','.jpg','.jpeg','.webp'}
TOOL={'type':'function','name':'shotcraft_add_to_editor','description':'用户明确要求放入工程/加入工程剪辑时，将当前已交付成片的准确可编辑源码加入工程剪辑。不能自动收录或代替用户同意。',
      'inputSchema':{'type':'object','properties':{},'additionalProperties':False}}

class Store:
    def __init__(self,root):
        self.root=root.resolve()/'.studio-projects'
        self.lock=threading.RLock()
        self.exporting={}

    def folder(self,pid):
        checked.require(isinstance(pid,str) and ID.fullmatch(pid),'工程编号无效。')
        return checked.path(self.root,pid,directory=True)

    def load(self,pid):
        return engine.read(checked.path(self.folder(pid),'project.json'))

    def save(self,pid,data):
        engine.write(self.folder(pid)/'project.json',data)

    def catalog(self):
        if not self.root.exists():return []
        rows=[]
        for p in self.root.glob('*/project.json'):
            if not ID.fullmatch(p.parent.name):continue
            try:
                d=self.load(p.parent.name)
                rows.append({k:d[k] for k in ('id','title','module','created','width','height','fps','frames','job','sourceFinal')})
            except (OSError,ValueError,KeyError):continue
        return sorted(rows,key=lambda d:d['created'],reverse=True)

    def enroll(self,job,folder):
        with self.lock:
            checked.require(job.get('status')=='done' and job.get('final'),'请先生成并确认成片。')
            final=job.get('autoCut',{}).get('final') or {}
            spec=final.get('recipe',{}).get('project')
            checked.require(spec and final.get('published')==job['final'],'这版成片没有已绑定的分层代码工程，不能用样片代替。')
            for old in self.catalog():
                if old['job']==job['id'] and old['sourceFinal']==job['final']:return old['id']
            movie=checked.path(folder.parent,job['final'])
            version=job.get('codexEditableVersions',{}).get(job['final'])
            record=task_versions.lookup(folder,movie,version=version) if version else None
            if record and record['engine'] in ('remotion','hub-remotion'):
                source=checked.path(folder,'versions/'+record['version']+'/project',directory=True)
            else:
                source=task_project.snapshot(folder,spec)
            data=engine.read(checked.path(source,'data.json')) if (source/'data.json').is_file() else engine.read(checked.path(folder.parent,'remotion/data.json'))
            pid=secrets.token_hex(8);dest=self.root/pid
            dest.mkdir(parents=True)
            try:
                shutil.copytree(source,dest/'source')
                for name in ('out','assets','cache'): (dest/name).mkdir()
                shutil.copyfile(movie,dest/'original.mp4')
                d={'id':pid,'title':job['title'],'module':'图书剪辑' if job.get('bookId') else '代码动画','job':job['id'],'bookId':job.get('bookId'),'sourceFinal':job['final'],
                   'created':time.time(),'revision':0,'edits':[],'assets':[],'exports':[],
                   'composition':spec['composition'],'props':engine.read(source.parent/'hub-export-props.json') if record and (source.parent/'hub-export-props.json').is_file() else spec.get('props',{}),
                   **{k:data[k] for k in ('width','height','fps','frames')},'captions':data.get('captions',[]),'clips':data.get('clips',[]),'beats':final['recipe'].get('beats',[])}
                if d['composition']=='BookAuto' and data.get('masterHash'):
                    # Legacy/manual imports may not have a matching sound report.
                    try:book_editor_sound.archive(dest,d)
                    except (ValueError,KeyError,OSError,TypeError):pass
                engine.write(dest/'project.json',d)
            except Exception:
                # Keep incomplete source for diagnostics, but never list it without its manifest.
                raise
            return pid

    def ensure_bundle(self,pid,mode='preview'):
        folder=self.folder(pid);target=folder/'cache'/('preview.js' if mode=='preview' else 'render.js')
        with self.lock:
            stamp=max((engine.ROOT/name).stat().st_mtime for name in ('editor-bundle.cjs','editor-player.tsx','editor-runtime.tsx','editor-remotion.tsx'))
            if not target.is_file() or target.stat().st_mtime<stamp:
                conf=engine.runtime()
                engine.run([conf['node'],engine.ROOT/'editor-bundle.cjs',Path(conf['projectRuntime'])/'node_modules',folder/'source',target,mode],
                           folder/'cache/bundle.log',timeout=180)
                if mode=='preview' and not target.with_suffix('.css').exists():target.with_suffix('.css').touch()
            return target

    def book_scenes(self,d):
        # An immutable source plan, not the visibility span of a reused React
        # element, determines which frames belong to one narrated shot.
        if d.get('module')!='图书剪辑' or d.get('composition')!='BookAuto':return []
        try:
            plan=engine.read(checked.path(self.folder(d['id'])/'source','plan.json'))
            full=next((n['id'] for n in d['nodes'] if n.get('tag')=='book-shot'),None)
            video=next((n['id'] for n in d['nodes'] if n['label']=='实拍镜头' and n['tag']=='div'),None)
            if not full:return []
            scenes=[];start=0
            for s in plan['scenes']:
                if not isinstance(s,dict) or type(s['from'])!=int or type(s['to'])!=int or s['from']!=start or not start<s['to']<=d['frames']:return []
                paper=s.get('page') and (s.get('kind') in ('page','focus') or not s.get('video'))
                background=s.get('video') and not paper and not s.get('proof')
                scenes.append({**{key:s.get(key) for key in ('from','to','kind','text','keyword','effect','printedPage')},
                               'node':video if video and background else full,
                               'visual':'实拍' if background else '截图' if s.get('proof') else '书页' if paper else '画面'})
                start=s['to']
            return scenes if start==d['frames'] else []
        except (OSError,ValueError,KeyError,TypeError):
            # Older or customized book projects still support element editing.
            return []

    def detail(self,pid):
        bundle=self.ensure_bundle(pid)
        d=self.load(pid);d['nodes']=engine.read(Path(str(bundle)+'.nodes.json'))
        if d.get('module')=='图书剪辑':
            d['bookScenes']=self.book_scenes(d)
            d['sound']=book_editor_sound.describe(self.folder(pid),d)
        d['exportStatus']=self.exporting.get(pid)
        if not d['exportStatus'] and d['exports']:d['exportStatus']={'busy':False,'message':'已导出','file':d['exports'][-1]['file'],'revision':d['exports'][-1]['revision']}
        return d

    def preview_sound(self,pid,body):
        d=self.load(pid)
        checked.require(body.get('revision')==d['revision'],'工程已更新，请重新打开后修改。')
        return book_editor_sound.preview(self.folder(pid),d,body)

    def update(self,pid,body):
        with self.lock:
            d=self.load(pid)
            checked.require(body.get('revision')==d['revision'],'工程已更新，请重新打开后修改。')
            edits=body.get('edits')
            checked.require(isinstance(edits,list) and len(edits)<=200,'最多保留200处素材编辑。')
            nodes={n['id'] for n in engine.read(Path(str(self.ensure_bundle(pid))+'.nodes.json'))}
            assets={a['id']:a for a in d['assets']}
            for e in edits:
                checked.record(e,('node','from','to','asset','x','y','hidden'),('instance','sourceIn','sourceFrames','endMode'))
                checked.number(e.get('instance',0),0,10000,int_only=True)
                checked.require(e['node'] in nodes,'所选元素不属于当前工程。')
                checked.number(e['from'],0,d['frames']-1,int_only=True);checked.number(e['to'],e['from']+1,d['frames'],int_only=True)
                checked.number(e['x'],0,100);checked.number(e['y'],0,100)
                checked.require(type(e['hidden']) is bool and (e['hidden'] or e['asset'] in assets),'请先上传替换素材。')
                timing={'sourceIn','sourceFrames','endMode'}
                if timing.intersection(e):
                    a=assets.get(e['asset'],{})
                    checked.require(timing.issubset(e) and a.get('kind')=='video','选段必须绑定视频素材。')
                    checked.number(e['sourceFrames'],1,2**31-1,int_only=True)
                    checked.number(e['sourceIn'],0,e['sourceFrames']-1,int_only=True)
                    checked.require(e['endMode'] in ('loop','hold'),'未知的片尾处理方式。')
                    if a.get('durationSeconds'):
                        checked.require(e['sourceFrames']==max(1,math.ceil(a['durationSeconds']*d['fps']-1e-6)),'素材时长已变化，请重新选段。')
            # Multiple changes may target a reused component, but their time ranges must be distinct.
            for i,e in enumerate(edits):
                checked.require(not any(e['node']==x['node'] and e.get('instance',0)==x.get('instance',0) and e['from']<x['to'] and x['from']<e['to'] for x in edits[:i]),'同一元素的修改时段不能重叠。')
            if 'sound' in body:d['sound']=book_editor_sound.saved(self.folder(pid),d,body['sound'])
            d.update(edits=copy.deepcopy(edits),revision=d['revision']+1);self.save(pid,d)
            return d

    def import_media(self,pid,source,library_key):
        # Library IDs include the source path, size and modification time. Keep
        # an independent copy so an offline drive never breaks an existing edit.
        manifest=self.load(pid)
        checked.require(manifest['module']=='图书剪辑','请先选择图书工程。')
        def existing(d):
            return next((a for a in d['assets'] if a.get('libraryKey')==library_key and
                         (self.folder(pid)/'assets'/a['id']).is_file()),None)
        hit=existing(manifest)
        if hit:return hit
        with source.open('rb') as stream:
            return self.upload(pid,source.name,os.fstat(stream.fileno()).st_size,stream,library_key=library_key)

    def upload(self,pid,name,length,stream,*,library_key=None):
        suffix=Path(name).suffix.lower()
        checked.require(suffix in MEDIA and 0<length<=300_000_000,'支持300MB以内的图片或视频。')
        folder=self.folder(pid);aid=secrets.token_hex(8)+suffix;file=folder/'assets'/aid
        try:
            with file.open('xb') as out:
                while length:
                    chunk=stream.read(min(length,1024*1024));checked.require(chunk,'素材上传中断。');out.write(chunk);length-=len(chunk)
            info=engine.media_info(engine.runtime(),file)
            checked.require(any(x.get('codec_type')=='video' for x in info['streams']),'素材没有可显示的画面。')
            asset={'id':aid,'name':Path(name).name[:180],'kind':'video' if suffix in {'.mp4','.mov','.webm','.m4v'} else 'image'}
            if asset['kind']=='video':
                stream=next(s for s in info['streams'] if s.get('codec_type')=='video')
                # Prefer the video track's clock when it differs from an audio tail.
                try:
                    duration=float(stream.get('duration') or info['format']['duration'])
                    if math.isfinite(duration) and duration>0:asset['durationSeconds']=duration
                except (ValueError,TypeError,KeyError):pass
            with self.lock:
                d=self.load(pid)
                if library_key:
                    for other in d['assets']:
                        if other.get('libraryKey')==library_key and (folder/'assets'/other['id']).is_file():
                            file.unlink(missing_ok=True);return other
                    asset['libraryKey']=library_key
                d['assets'].append(asset);self.save(pid,d)
            return asset
        except Exception:
            file.unlink(missing_ok=True);raise

    def export(self,pid):
        with self.lock:
            checked.require(not self.exporting.get(pid,{}).get('busy'),'当前工程正在导出。')
            d=copy.deepcopy(self.load(pid));self.exporting[pid]={'busy':True,'message':'准备导出','revision':d['revision']}
        def run():
            folder=self.folder(pid);name='edit-'+secrets.token_hex(8)+'.mp4'
            try:
                conf=engine.runtime();movie=folder/'out'/name
                # Sound-only edits can reuse every original video packet, including subtitles.
                audio_only=d.get('module')=='图书剪辑' and not d['edits'] and (d.get('sound') or {}).get('file')
                if not audio_only:
                    self.ensure_bundle(pid,'render')
                    bundle=folder/'cache/render.js'
                    public=folder/'cache/export-public';public.mkdir(exist_ok=True)
                    shutil.copytree(folder/'source/public',public,dirs_exist_ok=True)
                    shutil.copytree(folder/'assets',public/'cy-assets',dirs_exist_ok=True)
                    assets={a['id']:a for a in d['assets']}
                    props={**d['props'],'__cyEdits':[{**e,'kind':assets.get(e['asset'],{}).get('kind','image'),
                            'url':'cy-assets/'+e['asset'],'static':True} for e in d['edits']]}
                    propfile=folder/'cache/export-props.json';engine.write(propfile,props)
                    stage=folder/'cache/export';stage.mkdir(exist_ok=True);shutil.copyfile(bundle,stage/'bundle.js')
                    if bundle.with_suffix('.css').exists():shutil.copyfile(bundle.with_suffix('.css'),stage/'bundle.css')
                    allowed='path pathext systemroot windir systemdrive comspec temp tmp userprofile localappdata appdata programfiles programdata'.split()
                    env=engine.render_environment(stage,{**{k:v for k,v in os.environ.items() if k.lower() in allowed},'REMOTION_DISABLE_TELEMETRY':'1'})
                    def progress(line):
                        if line.startswith('Rendered '):self.exporting[pid]['message']=line
                    engine.run([conf['node'],engine.ROOT/'project-render.cjs',Path(conf['projectRuntime'])/'node_modules',stage,public,folder/'out'/name,
                                'render',json.dumps([0,d['frames']-1]),d['composition'],'1',propfile],folder/'cache/export.log',cwd=conf['projectRuntime'],env=env,timeout=3600,on_line=progress)
                if d.get('module')=='图书剪辑':
                    # Mux the exact mix used by preview, without a second AAC encoding.
                    audio=book_editor_sound.track(folder,d.get('sound'))
                    picture=checked.path(folder,'original.mp4') if audio_only else movie
                    muxed=folder/'cache'/('audio-'+name)
                    try:
                        engine.run([conf['ffmpeg'],'-nostdin','-hide_banner','-v','error','-i',picture,
                                    '-i',audio,'-map','0:v:0','-map','1:a:0' if audio_only or (d.get('sound') or {}).get('file') else '1:a:0?',
                                    '-c','copy','-movflags','+faststart',muxed],folder/'cache/keep-audio.log',timeout=240)
                        muxed.replace(movie)
                    finally:
                        muxed.unlink(missing_ok=True)
                info=engine.media_info(conf,movie)
                checked.require(abs(float(info['format']['duration'])-d['frames']/d['fps'])<.2,'导出时长不符。')
                with self.lock:
                    latest=self.load(pid);latest['exports'].append({'file':name,'revision':d['revision'],'created':time.time()});self.save(pid,latest)
                self.exporting[pid]={'busy':False,'message':'导出完成','file':name,'revision':d['revision']}
            except Exception as e:self.exporting[pid]={'busy':False,'error':str(e)[-400:]}
        threading.Thread(target=run,daemon=True).start()
        return {'ok':True}

    def file(self,pid,kind,name):
        folder=self.folder(pid)
        checked.require(kind in ('assets','public','out','cache'),'路径无效。')
        base=folder/'source/public' if kind=='public' else folder/kind
        checked.require(isinstance(name,str) and not name.startswith(('/','\\')) and '..' not in Path(name).parts)
        if kind=='cache':checked.require(name in ('preview.js','preview.css') or book_editor_sound.MIX.fullmatch(name))
        if kind=='out':checked.require(re.fullmatch(r'edit-[0-9a-f]{16}[.]mp4',name))
        return checked.path(base,name)

def editor_html(pid):
    return ('''<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/editor-media/'''+pid+'''/cache/preview.css"><style>html,body,#root{margin:0;width:100%;height:100%;overflow:hidden;background:#15241e}*{box-sizing:border-box}</style></head>
<body><div id="root"></div><script crossorigin="anonymous" src="/editor-media/'''+pid+'''/cache/preview.js"></script></body></html>''').encode()
