import argparse
import base64
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import logging
import mimetypes
import os
from pathlib import Path, PurePath
import book_batch
import book_styles
import book_footage
import re
import secrets
import shutil
import threading
import time
from urllib.parse import parse_qs, quote, unquote, urlsplit
import webbrowser

import deep_codex
import engine
import final_overlay
import history
import note_images
import provider_store
import project_editor
import editor_library
import book_studio
import book_animation
import task_autocut as autocut
import task_codex
from gallery import Gallery, ID as GALLERY_ID
from planner import (SEGMENT_EFFECTS, SELECTABLE_STYLES, STYLES, clean, list_provider_models,
                     probe_provider, provider_config, provider_connection)

ROOT = Path(__file__).resolve().parent
VIDEO = {'.mp4', '.mov', '.mkv', '.m4v', '.webm'}
SCRIPT = {'.txt', '.md'}
STYLE_FILES = '|'.join(map(re.escape, STYLES))
PREVIEW_FILES = r'preview(?:-[0-9a-f]{16})?[.]mp4'
FINAL_SAMPLE = r'final-review-[0-9a-f]{16}[.]mp4'
FINAL_FILES = history.FINAL_FILES
HISTORY_SWEEP_INTERVAL = 60
VISIBLE = re.compile(rf'(?:layout-(?:{STYLE_FILES})-[0-9]+[.]png|revision-[0-9a-f]{{16}}-[0-5][.]png|ref-[0-3][.]jpg|{PREVIEW_FILES}|{FINAL_FILES}|{FINAL_SAMPLE}|(?:master|final(?:-[0-9a-f]{{16}})?)[.]srt|plan[.]json)')
CATALOG = engine.SKILL_GALLERY.with_name('catalog.json')
RESELECT_LAYOUT = ('regenerate', 'select-style', 'select-effect')
REVISION_STAGES = ('revise', 'plan-revision', 'render-revision', 'replace-picture', 'codex-camera', *final_overlay.STAGES)


def record_revision(item, status, **details):
    task = item.pop('revisionTask')
    item.setdefault('revisionResults', {})[task['id']] = {'status':status, **details}


class Workspace:
    def __init__(self, root):
        self.root = root
        self.root.mkdir(parents=True, exist_ok=True)
        self.lock = threading.RLock()
        self.jobs = {}
        # In-place upgrades keep one user-bound settings store, outside exported tasks.
        settings_root = ROOT.parent/'jobs' if root in (ROOT.parent/'jobs-v5', ROOT.parent/'jobs-v6') else root
        self.provider_store=provider_store.Store(settings_root)
        self.provider_storage_warning=''
        try:
            self.provider=self.provider_store.load()
        except ValueError as exc:
            self.provider=None
            self.provider_storage_warning=str(exc)
        self.gallery = Gallery(CATALOG, STYLES, ROOT/'gallery-samples/samples.json', SEGMENT_EFFECTS,
                               ROOT/'gallery-applied', selectable=SELECTABLE_STYLES, cases=ROOT/'gallery-cases/index.json')
        self.task_codex = task_codex.Manager(root,self.gallery)
        self.editor = project_editor.Store(root)
        self.editor_library = editor_library.Library(root)
        self.books = book_studio.Store(root,self)
        self.book_styles = book_styles.Director(self)
        self.task_codex.editor_enroll = self.enroll_project
        self.token = secrets.token_urlsafe(24)
        self.pending = book_batch.Scheduler(root)
        self.guided = {}
        self.import_consent = {}
        self.direct_cancels = {}
        self.connection_tests = threading.BoundedSemaphore(2)
        started = time.time()
        for file in root.glob('*/job.json'):
            if not re.fullmatch('[0-9a-f]{12}', file.parent.name):
                continue
            try:
                item = engine.read(file)
                if item['status'] in ('queued','working'):
                    if item.get('stage') in REVISION_STAGES and item.get('revisionTask'):
                        record_revision(item, 'failed', message='上次旧版修改中断，原版本已保留。')
                        restored = 'done' if item.get('stage') in final_overlay.STAGES else 'preview'
                    else:
                        restored = ('preview' if item.get('preview') else 'layout') if item.get('stage') in RESELECT_LAYOUT else 'error'
                    item.update(status=restored, message='上次处理中断，可以重试。')
                    item.pop('progress', None)
                    engine.write(file,item)
                if flow := item.get('autoCut'):
                    if flow.pop('pending',None):
                        flow['error']='上次剪辑中断。已保留可用版本，请重试。'
                        engine.write(file,item)
                if item['status'] == 'done':
                    item.setdefault('completedAt', item.get('updated') or item.get('created', 0))
                # In-memory repair; persist with the next user action, leaving saved jobs untouched at launch.
                try:
                    autocut.recover_final(self.task_codex.project(item['id']),item)
                except (OSError,ValueError,KeyError,TypeError):
                    if item.get('autoCut',{}).get('phase')=='final' and not item['autoCut'].get('final'):
                        item['autoCut']['error']='当前成片源码尚未核验，不能改用样片代替。'
                self.jobs[file.parent.name] = item
                removed = item.get('historyDeleted')
                if isinstance(removed, list):
                    # Old versions of the workbench did not record when an entry was deleted.
                    migrated = {name:started for name in removed if isinstance(name, str) and re.fullmatch(FINAL_FILES, name)}
                    engine.write(file, {**item, 'historyDeleted':migrated})
                    item['historyDeleted'] = migrated
            except (ValueError, OSError, KeyError):
                continue
        self.purge_history(now=started)
        for slot in range(max(book_batch.STANDARD_LIMIT, self.pending.max_parallel)):
            threading.Thread(target=self.work, name=f'clip-worker-{slot + 1}', daemon=True).start()

    def save(self, item, *, exported=False):
        item['updated'] = time.time()
        if exported:
            item['completedAt'] = item['updated']
        engine.write(self.root/item['id']/'job.json', item)

    def enroll_project(self, jid):
        with self.lock:
            job=self.jobs.get(jid)
            if not job or job.get('taskDeletedAt'):raise ValueError('任务不存在。')
            pid=self.editor.enroll(job,self.task_codex.project(jid))
            job['editorProject']=pid
            self.save(job)
            return pid

    def purge_history(self, *, now=None):
        now = time.time() if now is None else now
        with self.lock:
            for jid, job in self.jobs.items():
                deleted = job.get('historyDeleted')
                if job['status'] in ('queued', 'working') or not isinstance(deleted, dict):
                    continue
                # If both the current export and its base have expired, clear the current one first.
                for filename in sorted(deleted, key=lambda name: name != job.get('final')):
                    stamp = deleted[filename]
                    expires = history.expiry(stamp)
                    if expires is None or expires > now or filename not in history.versions(job):
                        continue
                    try:
                        path = history.export_path(self.root, jid, filename)
                        if filename != job.get('final') and filename == job.get('finalOverlayBase') and job.get('final'):
                            self.preserve_overlay_base(jid, job, path)
                        updated = {**job, 'updated':now, 'historyDeleted':{k:v for k,v in job['historyDeleted'].items() if k != filename},
                                   'finalVersions':[None if name == filename else name for name in history.versions(job)]}
                        if filename == updated.get('final'):
                            updated.pop('final')
                        if filename == updated.get('finalOverlayBase'):
                            updated.pop('finalOverlayBase')
                        path.unlink(missing_ok=True)
                        engine.write(self.root/jid/'job.json', updated)
                        job.clear()
                        job.update(updated)
                    except (OSError, ValueError, RuntimeError) as error:
                        logging.warning('Could not purge expired export %s/%s: %s', jid, filename, error)

    def preserve_overlay_base(self, jid, job, source):
        # A newer export may still need the uncomposited video to add another layer.
        directory = self.root/jid/'revisions'
        relative = f'revisions/archive-base-{source.name}'
        base = self.root/jid/relative
        if base.resolve() != self.root.resolve()/jid/relative:
            raise ValueError('工程底片路径无效')
        directory.mkdir(exist_ok=True)
        scratch = directory/(secrets.token_hex(8)+'.part')
        try:
            shutil.copyfile(source, scratch)
            scratch.replace(base)
        finally:
            scratch.unlink(missing_ok=True)
        updated = {**job, 'finalOverlayBase':relative}
        engine.write(self.root/jid/'job.json', updated)
        job.update(updated)

    def maintain_history(self, stop):
        while not stop.wait(HISTORY_SWEEP_INTERVAL):
            self.purge_history()

    def new(self, title, book_id=None, *, batch=None):
        book = self.books.load(book_id) if book_id is not None else None
        with self.lock:
            if batch:
                for old in self.jobs.values():
                    if old.get('batchId') != batch['batchId'] or old['status']=='discarded' or old.get('taskDeletedAt'):
                        continue
                    if old.get('bookId') != book_id or old.get('batchSize') != batch['batchSize']:
                        raise ValueError('批次对应的书籍或条数已变更，请重新创建批次。')
                    if old.get('batchIndex') == batch['batchIndex']:
                        return old.copy()
            jid = secrets.token_hex(6)
            (self.root/jid/'inputs').mkdir(parents=True)
            item = {'id':jid, 'title':clean(title, 86) or '未命名视频', 'input':{}, 'names':{},
                    'status':'draft','created':time.time()}
            if batch:item.update(batch)
            if book:
                item.update(kind='book-animation', bookId=book['id'], bookTitle=book['title'], audioRole='narration')
            self.save(item)
            self.jobs[jid] = item
            return item.copy()

    def enqueue_preparation(self, item):
        with self.lock:
            if self.task_codex.is_busy(item['id']):
                raise ValueError('请等当前 Codex 工作结束后再启动队列渲染。')
            if item['status'] in ('queued', 'working'):
                raise ValueError('该任务已在队列中，请等当前阶段完成。')
            item.update(status='queued', stage='prepare-codex', message='正在排队', progress={'queuedAt':time.time()})
            self.save(item)
            if item.get('bookMode')=='auto':
                self.direct_cancels[item['id']]=threading.Event()
            self.pending.put(item['id'], direct=item.get('bookMode')=='auto', seconds=item.get('audioSeconds'))

    def cancel_waiting(self, item):
        # Called with the workspace lock. A task already claimed by a worker is
        # never cancelled by the batch-level 'cancel waiting' action.
        jid=item['id']
        if item['status']!='queued' or not self.pending.remove(jid):
            return False
        self.direct_cancels.pop(jid,None)
        self.import_consent.pop(jid,None)
        item.pop('progress',None)
        item.update(status='error',message='已从队列取消，原素材已保留，可重试。')
        self.save(item)
        return True

    def work(self):
        while True:
            jid = self.pending.get()
            if isinstance(jid,dict):
                try:
                    self.run_guided(jid)
                finally:
                    self.pending.task_done()
                continue
            direct = None
            try:
                def progress(message, *, done=None, total=None, unit=None, eta=None):
                    if direct and unit=='帧' and done and done>=20:
                        self.pending.rendering_started()
                    with self.lock:
                        item = self.jobs[jid]
                        now = time.time()
                        timing = item.setdefault('progress', {})
                        detail = {'queuedAt':timing.get('queuedAt', now), 'startedAt':timing.get('startedAt', now),
                                  'phase':message, 'sampledAt':now}
                        if total and done is not None:
                            detail.update(done=max(0, min(done, total)), total=total, unit=unit)
                        if eta is not None and 0 < eta < 86_400:
                            detail['eta'] = eta
                        first = item['status'] != 'working'
                        item.update(status='working', message=message, progress=detail)
                        if first:
                            self.save(item)
                direct=self.direct_cancels.get(jid)
                if direct and direct.is_set():raise ValueError('已停止自动出片。')
                progress('准备配音与图书素材' if direct else '准备 Codex 任务')
                with self.lock:
                    snapshot = self.jobs[jid].copy()
                root = self.root/jid
                if snapshot.get('bookId'):
                    if direct:snapshot['cpuThreads']=self.pending.speech_threads()
                    result = book_animation.prepare(engine.runtime(), root, snapshot, self.books, progress,
                                                    cancel=direct.is_set if direct else None)
                    if direct:
                        import book_direct
                        with self.lock:
                            consent=self.import_consent.get(jid) or {}
                            model=self.provider.copy() if self.provider and consent.get('ack') and self.provider['revision']==consent.get('providerRevision') else None
                            if model and snapshot.get('bookEffort'):model['reasoningEffort']=snapshot['bookEffort']
                        extra=book_direct.produce(root,{**snapshot,**result},self.books,self.task_codex.project(jid),
                                                  model,progress,direct.is_set)
                        with self.lock:
                            if direct.is_set():raise ValueError('已停止自动出片。')
                            item=self.jobs[jid]
                            item.pop('progress',None)
                            item.update(result);item.update(extra)
                            self.save(item,exported=True)
                        book_direct.remember(root)
                        if snapshot.get('batchId') and snapshot.get('batchEnroll'):
                            # Enrollment copies the movie and source. Do not hold the workspace
                            # lock during that I/O or turn a completed film into a failed job.
                            try:
                                pid = self.editor.enroll(item.copy(), self.task_codex.project(jid))
                                with self.lock:
                                    if item.get('final')==extra['final'] and not item.get('taskDeletedAt'):
                                        item['editorProject']=pid
                                        self.save(item)
                            except Exception as error:
                                logging.warning('Batch editor enrollment %s: %s', jid, task_codex.redact(error)[:180])
                                with self.lock:
                                    item['directReport'].setdefault('notes',[]).append('成片已保留，自动加入工程剪辑失败，可手动放入工程。')
                                    try:self.save(item)
                                    except OSError:pass
                        continue
                else:
                    result = engine.prepare_for_codex(engine.runtime(), root, snapshot, progress)
                with self.lock:
                    item = self.jobs[jid]
                    item.pop('progress', None)
                    item.update(result, status='codex-ready', message='')
                    self.save(item)
                    if consent := self.import_consent.get(jid):
                        try:
                            self.queue_guided(item,'start',consent,[],consent['origin'])
                        except (ValueError,OSError) as exc:
                            item['autoCut']['error']=str(exc)[:280]
                            self.save(item)
            except Exception as error:
                with self.lock:
                    item = self.jobs[jid]
                    item.pop('progress', None)
                    stopped=self.direct_cancels.get(jid)
                    # A retry can be submitted as soon as the failure becomes visible.
                    if direct is not None and stopped is direct:
                        self.book_styles.release(jid)
                        book_footage.release(self.root/jid)
                        self.direct_cancels.pop(jid,None)
                        self.import_consent.pop(jid,None)
                    detail='已停止自动出片，原素材已保留。' if stopped and stopped.is_set() else task_codex.redact(error)[:320]
                    item.update(status='error',message=detail or type(error).__name__)
                    self.save(self.jobs[jid])
            finally:
                with self.lock:
                    if self.direct_cancels.get(jid) is direct:
                        if direct is not None:
                            self.book_styles.release(jid)
                            book_footage.release(self.root/jid)
                        self.import_consent.pop(jid,None)
                        self.direct_cancels.pop(jid,None)
                self.pending.task_done()

    def queue_guided(self, job, cmd, body, images, origin, *, slot=None, resume=None):
        jid=job['id']
        flow=job['autoCut']
        if jid in self.guided or self.task_codex.is_busy(jid):
            raise ValueError('当前任务正在处理。')
        if job['status'] in ('queued','working','draft','error') or job.get('taskClosedAt'):
            raise ValueError('请先准备并打开当前任务。')
        reference=autocut.reference_layout(job,flow)
        if cmd=='confirm-layout':
            if flow['phase']!='layout' or not reference:
                raise ValueError('请先查看本轮参考效果截图。')
            if not resume:
                autocut.check_reference_scenes([x['recipe'] for x in flow.get('options',[])])
            cmd,slot='select','A'
        elif cmd=='select' and reference:
            raise ValueError('有参考片时请确认整套截图，不需要选择 A/B/C。')
        if cmd=='select' and not (flow['phase']=='layout' and slot in tuple(autocut.SLOTS)):
            raise ValueError('请在已出图的本轮 A/B/C 中选版。')
        if cmd=='approve' and flow['phase']!='preview':
            raise ValueError('请先选排版，再确认当前样片。')
        if cmd=='start' and flow['phase']!='start':
            raise ValueError('本任务已有排版。')
        if cmd=='rechoose' and flow['phase']=='start':
            raise ValueError('请先生成首轮排版。')
        model=True
        if model:
            provider=self.provider
            if not provider or body.get('ack') is not True or provider['revision']!=body.get('providerRevision'):
                raise ValueError('请连接供应商并确认本轮发送。')
            if not deep_codex.executable():
                raise ValueError('没有找到本机 Codex。')
            if (images or job['input'].get('reference')) and not provider.get('vision'):
                raise ValueError('请在供应商设置启用图片输入后重试。')
        flow['pending']=cmd
        flow.pop('error',None)
        flow.pop('notice',None)
        flow.pop('paused',None)
        flow.pop('retry',None)
        self.save(job)
        flow_snapshot=resume['flow'] if resume else {k:v for k,v in flow.items() if k not in ('paused','pending')}
        entry={'jid':jid,'job':job.copy(),'flow':flow_snapshot,'cmd':cmd,'body':body,'images':images,
               'origin':origin,'slot':slot,'cancel':threading.Event(),'status':'剪辑排队中'}
        if resume:
            entry['resumePlan']=resume.get('plan')
        self.guided[jid]=entry
        self.pending.put(entry)

    def run_guided(self, entry):
        jid,flow,cmd=entry['jid'],entry['flow'],entry['cmd']
        manager=self.task_codex
        cancel=entry['cancel'].is_set
        body=entry['body']
        plan=None
        def progress(message):
            if cancel():
                raise ValueError('已停止。')
            with self.lock:
                entry['status']=message
        try:
            progress('准备剪辑工程')
            project=manager.project(jid)
            if flow.get('engine')!='project-v1':
                progress('将当前版本交给 Codex 续改')
                if cmd in ('start','rechoose'):
                    flow={**flow,'engine':'project-v1'}
                else:
                    migrated={**entry['job'],'autoCut':flow}
                    autocut.promote_projects(project,migrated)
                    flow=migrated['autoCut']
            plan=entry.get('resumePlan')
            if plan is not None:
                progress('继续已提交方案的渲染')
            elif cmd in ('select','approve') and flow.get('engine')!='project-v1':
                if cmd=='select':
                    chosen=next(x for x in flow['options'] if x['slot']==entry['slot'])
                    plan={'kind':'sample','recipe':chosen['recipe'],'selected':chosen['slot'],'layoutVersion':flow['version']}
                else:
                    plan={'kind':'final','recipe':flow['sample']['recipe'],'approvedSample':flow['sample']['version']}
            else:
                if cmd=='select':
                    flow['selectedSlot']=entry['slot']
                if cmd in ('select','approve'):
                    prompt='用户已确认当前样片，沿此风格完善并导出完整全片。'
                    if cmd=='select':
                        prompt=('用户已确认参考片同一方案的全部三张效果截图，沿整套工程制作约10秒样片，不是在 A/B/C 中选版。'
                                if autocut.reference_layout(entry['job'],flow) else '用户确认排版 '+entry['slot']+'，沿此工程制作约10秒样片。')
                    body={**body,'prompt':prompt}
                progress('等待本机 Codex')
                while not cancel():
                    with self.lock,manager.lock:
                        provider=self.provider
                        if not provider or provider['revision']!=body.get('providerRevision'):
                            raise ValueError('供应商设置已更新，请重新确认发送。')
                        if len(manager.active)<2:
                            settings={**body,'effort':body.get('effort') or provider.get('reasoningEffort')}
                            if settings['effort'] not in task_codex.EFFORTS:
                                settings['effort']='medium'
                            run=manager.start(entry['job'],provider.copy(),settings,entry['images'],entry['origin'],
                                              guided={'cmd':cmd,'flow':flow})
                            entry['status']='Codex 正在剪辑'
                            break
                    entry['cancel'].wait(.25)
                else:
                    raise ValueError('已停止。')
                while not run.finished.wait(.2):
                    if cancel() and not run.cancel.is_set():
                        manager.stop(jid,pause=bool(entry.get('pause')))
                if cancel():
                    plan=run.recipe
                    raise ValueError('已停止。')
                if run.status!='已完成':
                    raise ValueError((run.clean(run.events[-1]) if run.events else run.status)[:280])
                plan=run.recipe
                if plan is None:
                    if cmd in ('start','rechoose'):
                        raise ValueError('Codex 没有提交可渲染的三套方案，请重试。')
                    with self.lock:
                        job=self.jobs[jid]
                        job['autoCut']={**flow,'notice':'这轮没有生成新版本，上一版仍保留。'}
                        job['autoCut'].pop('pending',None)
                        self.save(job)
                    return
            binding=autocut.base(project)
            version=autocut.new_id()
            new={**flow,'version':version}
            result={}
            if plan['kind']=='layouts':
                rows={r['slot']:r for r in flow.get('options',[])} if plan.get('partial') else {}
                for slot,recipe in plan['recipes'].items():
                    file=autocut.render(project,binding,recipe,f'layout-{version}-{slot}.png',
                                         lambda msg:progress(f'{slot} · {msg}'),cancel)
                    rows[slot]={'slot':slot,'file':file,'recipe':recipe}
                # Detect the common failure mode where three designs all render the same video-only frame.
                hashes={task_codex.task_versions.digest(project/'out'/x['file']) for x in rows.values()}
                if len(hashes)!=3:
                    raise ValueError('三套截图中有重复画面，请换截图落点或重新设计后重试。')
                new.update(phase='layout',options=[rows[k] for k in autocut.SLOTS],
                           layoutMode='reference' if entry['job']['input'].get('reference') else 'choices',
                           seen=list(dict.fromkeys([*flow['seen'],*(autocut.seen_layout(x['recipe']) for x in rows.values())])))
                new.pop('sample',None)
            elif plan['kind']=='sample':
                old=flow.get('sample') or {}
                recipe=plan['recipe']
                sample=autocut.render(project,binding,recipe,f'preview-{version}.mp4',progress,cancel)
                new.update(phase='preview',sample={'version':version,'file':sample,'recipe':recipe,
                    'selected':plan.get('selected',old.get('selected')),'layoutVersion':plan.get('layoutVersion',old.get('layoutVersion')),
                    'source':engine.preview_source_ranges(binding['data'],recipe['range'])})
            else:
                file=autocut.render(project,binding,plan['recipe'],f'final-{version}.mp4',progress,cancel)
                new.update(phase='final',approvedSample=plan.get('approvedSample',flow.get('approvedSample')),
                           final={'version':version,'file':file,'recipe':plan['recipe'],
                                  'revises':plan.get('revises')})
            progress('保存剪辑版本')
            with self.lock:
                job=self.jobs[jid]
                if cancel():
                    raise ValueError('已停止。')
                if plan['kind']=='final':
                    result=task_codex.publish(project,job,file) or {}
                    result['style']=plan['recipe']['style']
                    if job.get('bookMode')=='auto' and result.get('final') and result['final']!=job.get('final'):
                        # The old editor copy belongs to its published version, never to the next revision.
                        job.pop('editorProject',None)
                    new['final']['published']=result.get('final',job.get('final'))
                new.pop('pending',None)
                new.pop('paused',None)
                new.pop('retry',None)
                job.update(result,autoCut=new)
                self.save(job,exported=plan['kind']=='final')
        except Exception as exc:
            with self.lock:
                job=self.jobs[jid]
                job['autoCut'].pop('pending',None)
                retryable=not cancel() and bool(re.search(r'(?:HTTP|status)\s+(?:502|503|504|524)\b|供应商.*(?:超时|连接中断)',str(exc),re.I))
                if cancel() and entry.get('pause') or retryable:
                    # Save the in-flight command, never the provider key or its consent.
                    paused={'command':cmd,'slot':entry['slot'],'version':flow['version'],
                        'body':{k:body[k] for k in ('prompt','effort','assets','frames') if k in body},
                        'images':[base64.b64encode(x).decode('ascii') for x in entry['images']],
                        'plan':plan,'flow':flow,'at':time.time()}
                    manager.home.mkdir(exist_ok=True)
                    engine.write(manager.pause_path(jid),paused)
                    marker='retry' if retryable else 'paused'
                    job['autoCut'][marker]={k:paused[k] for k in ('command','version','at')}
                    if retryable:
                        job['autoCut']['error']=task_codex.redact(exc)[:300]
                    else:
                        job['autoCut'].pop('error',None)
                        job['autoCut']['notice']='已暂停，工程和上一版保留。点击继续执行可接着处理。'
                else:
                    job['autoCut']['error']='已停止，上一版保留。' if cancel() else task_codex.redact(exc)[:300]
                self.save(job)
        finally:
            with self.lock:
                self.guided.pop(jid,None)


class Handler(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.0'

    @property
    def ws(self):
        return self.server.ws

    def log_message(self, *_):
        pass

    def headers_for(self, status, content_type, length):
        self.send_response(status)
        self.send_header('Content-Type',content_type)
        self.send_header('Content-Length',str(length))
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('Cross-Origin-Resource-Policy','same-origin')
        self.send_header('Referrer-Policy','no-referrer')
        self.send_header('Cache-Control','no-store')
        preview=getattr(self.server,'editor_origin','')
        self.send_header('Content-Security-Policy',"default-src 'self'; frame-src 'self' "+preview+"; frame-ancestors 'none'; object-src 'none'; img-src 'self' blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'")

    def json(self, value, status=200):
        content = json.dumps(value,ensure_ascii=False,allow_nan=False).encode()
        self.headers_for(status,'application/json; charset=utf-8',len(content))
        self.end_headers()
        self.wfile.write(content)

    def allowed(self, mutate=False):
        origin = f'http://127.0.0.1:{self.server.server_port}'
        if self.headers.get('Host') != origin.removeprefix('http://') or self.headers.get('Sec-Fetch-Site') == 'cross-site':
            return False
        return not mutate or (self.headers.get('Origin',origin) == origin and
                              secrets.compare_digest(self.headers.get('X-Workspace-Token',''),self.ws.token))

    def body(self, limit=24_000, size_error='设置数据超限'):
        length = int(self.headers.get('Content-Length','0'))
        if not 0 <= length <= limit:
            raise ValueError(size_error)
        value = json.loads(self.rfile.read(length) or b'{}')
        if not isinstance(value,dict):
            raise ValueError('设置格式有误')
        return value

    def provider_input(self, body):
        if str(body.get('key') or '').strip():
            return body, None
        with self.ws.lock:
            saved = self.ws.provider
            if not saved or saved['revision'] != body.get('providerRevision'):
                raise ValueError('请填写当前供应商的 API Key')
            reused = {**body,'key':saved['key']}
            connection, _ = provider_connection(reused)
            if connection['baseUrl'] != saved['baseUrl']:
                raise ValueError('供应商 API 地址已更改，请重新填写 API Key')
            return reused, saved['revision']

    def file(self, file, download=None):
        size = file.stat().st_size
        if not file.is_file():
            raise FileNotFoundError
        start, end, status = 0, size-1, 200
        value = self.headers.get('Range')
        if value:
            match = re.fullmatch(r'bytes=([0-9]*)-([0-9]*)',value)
            if not match or not any(match.groups()) or size == 0:
                return self.json({'error':'Invalid range'},416)
            a,b = match.groups()
            start = int(a) if a else max(0,size-int(b))
            end = min(size-1,int(b)) if a and b else size-1
            if not 0 <= start <= end < size:
                return self.json({'error':'Invalid range'},416)
            status = 206
        mime = mimetypes.guess_type(file.name)[0] or 'application/octet-stream'
        self.headers_for(status,mime,end-start+1)
        self.send_header('Accept-Ranges','bytes')
        if status == 206:
            self.send_header('Content-Range',f'bytes {start}-{end}/{size}')
        if download:
            self.send_header('Content-Disposition',"attachment; filename*=UTF-8''"+quote(download,safe=''))
        self.end_headers()
        with file.open('rb') as f:
            f.seek(start)
            while start <= end:
                chunk = f.read(min(1024*256,end-start+1))
                if not chunk:
                    break
                self.wfile.write(chunk)
                start += len(chunk)

    def do_GET(self):
        if not self.allowed():
            return self.json({'error':'仅允许本机工作台访问'},403)
        path = urlsplit(self.path)
        try:
            if path.path.startswith('/api/codex-relay/'):
                return task_codex.relay(self,path.path)
            if path.path in ('/','/app.js','/app.css','/lucide.js','/gallery.js','/history.js','/task-codex.js','/project-editor.js','/project-editor.css','/editor-library.js','/editor-library.css','/book-studio.js','/book-studio.css','/brand-wordmark.svg','/brand-icon.svg'):
                return self.file(ROOT/'web'/('index.html' if path.path == '/' else path.path[1:]))
            if path.path=='/api/books':return self.json(self.ws.books.catalog())
            if path.path=='/api/book-styles':
                bid=parse_qs(path.query,max_num_fields=4).get('bookId',[''])[0]
                return self.json(self.ws.book_styles.catalog(bid))
            match=re.fullmatch(r'/api/books/([0-9a-f]{16})',path.path)
            if match:return self.json(self.ws.books.detail(match[1]))
            match=re.fullmatch(r'/book-media/([0-9a-f]{16})/page/([0-9]+)[.]jpg',path.path)
            if match:return self.file(self.ws.books.page_image(match[1],int(match[2])))
            match=re.fullmatch(r'/book-media/([0-9a-f]{16})/(.+)',path.path)
            if match:return self.file(self.ws.books.file(match[1],unquote(match[2])),Path(match[2]).name if path.query=='download' else None)
            if path.path=='/api/editor/projects':return self.json({'projects':self.ws.editor.catalog(),'library':True})
            if path.path in ('/api/editor/library','/api/editor/library/items'):
                try:
                    args=parse_qs(path.query,max_num_fields=6)
                    query={key:args[key][0] for key in ('folder','q','offset','limit','kind') if key in args}
                    return self.json(self.ws.editor_library.list(**query))
                except ValueError as exc:
                    return self.json({'error':str(exc)},400)
            match=re.fullmatch(r'/editor-library/([0-9a-f]{16})/([0-9a-f]{16})/(media|thumb)',path.path)
            if match:
                lib=self.ws.editor_library
                return self.file((lib.thumbnail if match[3]=='thumb' else lib.file)(match[1],match[2]))
            match=re.fullmatch(r'/api/editor/projects/([0-9a-f]{16})',path.path)
            if match:return self.json({**self.ws.editor.detail(match[1]),'previewOrigin':self.server.editor_origin})
            match=re.fullmatch(r'/editor-media/([0-9a-f]{16})/(assets|out)/(.+)',path.path)
            if match:return self.file(self.ws.editor.file(match[1],match[2],unquote(match[3])), 'CY-Studio-'+match[3] if path.query=='download' else None)
            match=re.fullmatch(r'/editor-original/([0-9a-f]{16})',path.path)
            if match:return self.file(self.ws.editor.folder(match[1])/'original.mp4')
            if path.path == '/api/history':
                params = parse_qs(path.query, max_num_fields=6)
                offset = params.get('offset', ['0'])[0]
                if not re.fullmatch(r'[0-9]{1,9}', offset):
                    return self.json({'error':'历史列表页码无效'},400)
                self.ws.purge_history()
                with self.ws.lock:
                    jobs = {jid: job.copy() for jid, job in self.ws.jobs.items()}
                return self.json(history.catalog(self.ws.root, jobs, params.get('q', [''])[0], int(offset),
                                                 deleted=params.get('deleted', ['0'])[0] == '1'))
            match = re.fullmatch(rf'/api/history/([0-9a-f]{{12}})/({FINAL_FILES})/script',path.path)
            if match:
                jid, filename = match.groups()
                with self.ws.lock:
                    job = (self.ws.jobs.get(jid) or {}).copy()
                history.movie(self.ws.root, jid, job, filename)
                text, source = history.script(self.ws.root, jid, job)
                return self.json({'text':text, 'source':source})
            if path.path == '/api/gallery':
                try:
                    return self.json(self.ws.gallery.metadata())
                except (OSError, ValueError, KeyError):
                    return self.json({'error':'无法读取日常版 Skill 的风格目录'},503)
            match = re.fullmatch(r'/gallery-media/('+GALLERY_ID+r')/(poster|preview|appliedPoster|casePreview|casePoster)',path.path)
            if match:
                return self.file(self.ws.gallery.media(*match.groups()))
            if path.path == '/api/health':
                return self.json({'app':'shotcraft-batch','output':str(self.ws.root),'taskLifecycle':True,'taskCodex':True,'guidedCut':True,
                                  'bookStudio':True,'bookDirect':True,'bookSoundProfiles':True,'bookSoundSearch':True,'bookWorkflowVersion':5,'bookStyleVersion':3,'bookBatch':self.ws.pending.status(),'editorLibrary':True,
                                  'editorOrigin':getattr(self.server,'editor_origin',''),
                                  'jobProgress':True,'parallelJobs':self.ws.pending.max_parallel,'finalHistory':True,'finalHistoryDelete':True,
                                  'historyRetentionDays':history.RETENTION_DAYS})
            if path.path == '/api/state':
                with self.ws.lock:
                    api = self.ws.provider or {}
                    jobs = []
                    for job in self.ws.jobs.values():
                        if job.get('taskDeletedAt'):
                            continue
                        entry=self.ws.guided.get(job['id'])
                        jobs.append({**job,'autoCut':{**job['autoCut'],'running':entry['status']!='剪辑排队中'}} if entry else job)
                    return self.json({'token':self.ws.token,'jobs':jobs,'bookAnimation':True,'bookNarration':True,'bookDirect':True,'bookSoundProfiles':True,'bookSoundSearch':True,'bookStyleVersion':3,'taskLifecycle':True,'styles':{**STYLES, **SELECTABLE_STYLES},
                                      'selectableStyles':list(SELECTABLE_STYLES),'manualStyle':True,'parallelJobs':self.ws.pending.max_parallel,'standardParallelJobs':book_batch.STANDARD_LIMIT,'bookBatch':self.ws.pending.status(),
                                      'taskCodex':True, 'guidedCut':True, 'deepCodex':bool(deep_codex.executable()),
                                      'reasoningEffortSupported':True, 'finalHistory':True, 'finalHistoryDelete':True, 'historyRetentionDays':history.RETENTION_DAYS,
                                      'providerStorageWarning':self.ws.provider_storage_warning,
                                      'provider':{k:api[k] for k in ('url','baseUrl','model','protocol','protocolMode','vision','host','revision','reasoningEffort') if k in api},
                                      'skill':{'path':str(engine.SKILL_DOC), 'installed':engine.SKILL_DOC.is_file(),
                                               'gallery':CATALOG.is_file(), 'galleryInline':True},
                                      'output':str(self.ws.root)})
            match = re.fullmatch(r'/api/jobs/([0-9a-f]{12})/codex',path.path)
            if match:
                with self.ws.lock:
                    job = self.ws.jobs.get(match[1])
                    if not job or job.get('taskDeletedAt') or job['status']=='discarded':
                        raise FileNotFoundError
                    result=self.ws.task_codex.state(match[1])
                    if error:=job.get('autoCut',{}).get('error'):
                        result.update(status='需要修正后提交',workflowError=error)
                    if entry := self.ws.guided.get(match[1]):
                        if not result['busy']:
                            result.update(busy=True,status=entry['status'])
                    return self.json(result)
            match = re.fullmatch(r'/codex-media/([0-9a-f]{12})/([^/]+)',path.path)
            if match:
                jid,filename=match[1],unquote(match[2])
                job=self.ws.jobs.get(jid)
                if not job or job.get('taskDeletedAt') or job['status']=='discarded' or not task_codex.FILE.fullmatch(filename):
                    raise FileNotFoundError
                file=task_codex.local(self.ws.task_codex.project(jid)/'out'/filename,file=True)
                return self.file(file,file.name if path.query=='download' or file.suffix.lower() not in ('.mp4','.png','.jpg','.webp') else None)
            match = re.fullmatch(r'/media/([0-9a-f]{12})/([^/]+)',path.path)
            if match and VISIBLE.fullmatch(match[2]) and match[1] in self.ws.jobs:
                job = self.ws.jobs[match[1]]
                is_preview = bool(re.fullmatch(PREVIEW_FILES, match[2]))
                if is_preview and match[2] != job.get('preview'):
                    raise FileNotFoundError
                if re.fullmatch(FINAL_SAMPLE,match[2]) and match[2] != (job.get('revisionDraft') or {}).get('sample'):
                    raise FileNotFoundError
                file = (history.movie(self.ws.root, match[1], job, match[2]) if re.fullmatch(FINAL_FILES, match[2])
                        else self.ws.root/match[1]/match[2])
                suffix = PurePath(match[2]).suffix
                label = '-样片' if is_preview else ''
                name = re.sub('[\\/:*?"<>|]', '_', job['title'])+label+suffix if path.query == 'download' else None
                return self.file(file, name)
            return self.json({'error':'文件不存在'},404)
        except ConnectionError:
            pass
        except (OSError, ValueError, KeyError):
            return self.json({'error':'文件不存在或不可读'},404)

    def do_POST(self):
        path = urlsplit(self.path).path
        if path.startswith('/api/codex-relay/'):
            return task_codex.relay(self,path)
        if not self.allowed(mutate=True):
            return self.json({'error':'本机校验失败，请刷新页面'},403)
        try:
            if path=='/api/book-copy':
                text=book_animation.read_copy(unquote(self.headers.get('X-Filename','')),int(self.headers.get('Content-Length','0')),self.rfile)
                return self.json({'text':text})
            if path=='/api/books':
                return self.json(self.ws.books.create_pdf(unquote(self.headers.get('X-Filename','book.pdf')),int(self.headers.get('Content-Length','0')),self.rfile),201)
            match=re.fullmatch(r'/api/books/([0-9a-f]{16})/(settings|references|runs|ideas|select|assets|research|research-stop|browser)',path)
            if match:
                bid,action=match.groups()
                if action=='assets':return self.json(self.ws.books.asset(bid,unquote(self.headers.get('X-Filename','')),int(self.headers.get('Content-Length','0')),self.rfile,self.headers.get('X-Book-Role','audio')))
                body=self.body(100_000)
                if action=='settings':return self.json(self.ws.books.configure(bid,body))
                if action=='references':return self.json(self.ws.books.reference(bid,body))
                if action=='runs':return self.json(self.ws.books.add_run(bid,body))
                if action=='ideas':return self.json(self.ws.books.generate_ideas(bid,body.get('mode','local')))
                if action=='research':return self.json(self.ws.books.research(bid),202)
                if action=='research-stop':return self.json(self.ws.books.cancel_research(bid))
                if action=='browser':return self.json(self.ws.books.open_browser(bid,body))
                return self.json(self.ws.books.select(bid,body))
            match=re.fullmatch(r'/api/books/([0-9a-f]{16})/drafts/([0-9a-f]{16})/(save|reference|lock|layouts|approve|editor)',path)
            if match:
                bid,did,action=match.groups();body=self.body(100_000)
                if action=='save':return self.json(self.ws.books.update_draft(bid,did,body))
                if action=='reference':return self.json(self.ws.books.reference_settings(bid,did,body))
                if action=='lock':return self.json(self.ws.books.lock_audio(bid,did))
                if action=='layouts':return self.json(self.ws.books.layouts(bid,did))
                if action=='approve':return self.json(self.ws.books.approve(bid,did,body))
                return self.json(self.ws.books.editor(bid,did))
            match=re.fullmatch(r'/api/editor/library/(pick|link|rescan|unlink)',path)
            if match:
                body=self.body(12_000)
                lib=self.ws.editor_library
                if match[1]=='pick':return self.json({'path':editor_library.pick_directory()})
                if match[1]=='link':return self.json(lib.link(body.get('path')))
                if match[1]=='rescan':return self.json(lib.refresh(body.get('id','')))
                return self.json(lib.unlink(body.get('id')))
            match=re.fullmatch(r'/api/editor/projects/([0-9a-f]{16})/(save|upload|export|library-import|sound)',path)
            if match:
                pid,action=match.groups()
                if action=='upload':return self.json(self.ws.editor.upload(pid,unquote(self.headers.get('X-Filename','')),int(self.headers.get('Content-Length','0')),self.rfile))
                body=self.body(100_000)
                if action=='library-import':
                    folder,mid=body.get('folder'),body.get('id')
                    source=self.ws.editor_library.file(folder,mid)
                    return self.json(self.ws.editor.import_media(pid,source,folder+':'+mid))
                if action=='sound':return self.json(self.ws.editor.preview_sound(pid,body))
                if action=='save':return self.json(self.ws.editor.update(pid,body))
                return self.json(self.ws.editor.export(pid))
            match=re.fullmatch(r'/api/jobs/([0-9a-f]{12})/editor-enroll',path)
            if match:
                body=self.body()
                if body.get('confirmed') is not True:raise ValueError('请先确认放入工程。')
                return self.json({'id':self.ws.enroll_project(match[1])})
            match=re.fullmatch(r'/api/jobs/([0-9a-f]{12})/(codex-(?:start|stop|pause|resume|publish|style|upload|review|recover-layouts))',path)
            if match:
                if match[2]=='codex-upload':
                    jid=match[1]
                    with self.ws.lock:
                        job=self.ws.jobs.get(jid)
                        if not job or job.get('taskDeletedAt') or job['status']=='discarded':
                            return self.json({'error':'任务不存在。'},404)
                        if jid in self.ws.guided or self.ws.task_codex.is_busy(jid):
                            return self.json({'error':'请等当前 Codex 工作完成。'},409)
                    return self.json(self.ws.task_codex.upload(jid,unquote(self.headers.get('X-Filename','')),
                                      int(self.headers.get('Content-Length','0')),self.rfile))
                return self.manage_task_codex(*match.groups())
            if path == '/api/skill/gallery':
                if os.name != 'nt' or not engine.SKILL_GALLERY.is_file():
                    raise ValueError('找不到本机版的风格图鉴')
                os.startfile(engine.SKILL_GALLERY)
                return self.json({'ok':True})
            if path == '/api/settings/models':
                body, _ = self.provider_input(self.body())
                return self.json({'models':list_provider_models(body)})
            if path == '/api/settings':
                body = self.body()
                reuse_revision = None
                if body.get('clear'):
                    config = None
                else:
                    form, reuse_revision = self.provider_input(body)
                    config = provider_config(form)
                if body.get('test'):
                    if not config:
                        raise ValueError('请先填写供应商设置')
                    if body['test'] == 'codex':
                        if not self.ws.connection_tests.acquire(blocking=False):
                            return self.json({'error':'已有连接测试正在处理，请稍后再试。'},429)
                        try:
                            self.ws.task_codex.probe(config,f'http://127.0.0.1:{self.server.server_port}')
                        finally:
                            self.ws.connection_tests.release()
                        return self.json({'ok':True,'protocol':'responses','codex':True})
                    probe_provider(config)
                    return self.json({'ok':True,'protocol':config['protocol'],'reasoningEffort':config['reasoningEffort']})
                with self.ws.lock:
                    if reuse_revision is not None and (self.ws.provider or {}).get('revision') != reuse_revision:
                        raise ValueError('供应商设置已更新，请重新打开设置')
                    if config:
                        config['revision'] = secrets.token_hex(8)
                    self.ws.provider_store.save(config)
                    self.ws.provider = config
                    self.ws.provider_storage_warning=''
                return self.json({'ok':True})
            if path == '/api/book-batch/cancel':
                batch_id=self.body().get('batchId')
                if not isinstance(batch_id,str) or not re.fullmatch('[0-9a-f]{16}',batch_id):
                    raise ValueError('请选择一个批次。')
                with self.ws.lock:
                    cancelled=sum(self.ws.cancel_waiting(job) for job in self.ws.jobs.values() if job.get('batchId')==batch_id)
                return self.json({'cancelled':cancelled})
            if path == '/api/book-batch/settings':
                return self.json(self.ws.pending.configure(self.body().get('mode')))
            if path == '/api/jobs':
                body = self.body()
                return self.json(self.ws.new(body.get('title'),body.get('bookId'),batch=book_batch.identity(body)),201)
            match = re.fullmatch(rf'/api/history/([0-9a-f]{{12}})/({FINAL_FILES})/visibility',path)
            if match:
                return self.set_history_visibility(*match.groups(), self.body())
            match = re.fullmatch(r'/api/jobs/([0-9a-f]{12})/(video|audio|script|insert|stop-direct|reference|gallery-reference|history-reference|remove-input|prepare-codex|discard|folder|close-task|reopen-task|delete-task)',path)
            if not match or match[1] not in self.ws.jobs:
                return self.json({'error':'任务不存在'},404)
            jid, action = match.groups()
            with self.ws.lock:
                item = self.ws.jobs[jid]
                if item.get('taskDeletedAt'):
                    return self.json({'error':'任务已删除'},404)
            if action in ('video','audio','script','reference','insert'):
                return self.upload(item,action)
            body = self.body()
            if action == 'gallery-reference':
                return self.gallery_reference(item, body.get('id'))
            if action == 'history-reference':
                return self.history_reference(item, body.get('jobId'), body.get('file'))
            with self.ws.lock:
                if item.get('taskDeletedAt'):
                    return self.json({'error':'任务已删除'},404)
                if action in ('close-task','reopen-task','delete-task'):
                    return self.task_lifecycle(item, action, body)
                if self.ws.task_codex.is_busy(jid) and action!='folder':
                    return self.json({'error':'请等当前 Codex 工作完成。'},409)
                if action=='stop-direct':
                    stop=self.ws.direct_cancels.get(jid)
                    if stop and item.get('bookMode')=='auto' and item['status'] in ('working','queued'):
                        stop.set()
                        if not self.ws.cancel_waiting(item):
                            item['message']='正在停止自动出片…'
                            if item.get('progress'):item['progress']['phase']=item['message']
                    return self.json({'ok':True})
                if action == 'folder':
                    if os.name == 'nt':
                        os.startfile(self.ws.root/jid)
                elif action == 'discard' and item['status'] == 'draft':
                    item.update(status='discarded')
                    self.ws.save(item)
                elif action == 'remove-input' and item['status'] == 'draft':
                    kind = body.get('kind')
                    if kind not in ('script','reference','insert'):
                        raise ValueError('只能移除未提交任务的可选素材')
                    filename = item['input'].pop(kind,None)
                    if filename:
                        (self.ws.root/jid/'inputs'/filename).unlink(missing_ok=True)
                    item['names'].pop(kind,None)
                    self.ws.save(item)
                elif action == 'prepare-codex' and (item['status'] == 'draft' or (item['status'] == 'error' and item.get('stage')==action)):
                    is_book = bool(item.get('bookId'))
                    if is_book and 'audio' not in item['input']:
                        raise ValueError('请先上传朗读文案的配音，无需真人出镜。')
                    if not is_book and 'video' not in item['input']:
                        raise ValueError('缺少口播视频')
                    ref_times = {}
                    for key in ('refStart','refEnd'):
                        val = body.get(key)
                        if val is not None and (type(val) not in (int,float) or not 0 <= val <= 1800):
                            raise ValueError('参考时间应填写 0 至 1800 秒')
                        ref_times[key] = val
                    if ref_times['refEnd'] is not None and ref_times['refEnd'] <= (ref_times['refStart'] or 0):
                        raise ValueError('参考结束必须晚于起点')
                    codex_style = body.get('codexStyle', item.get('codexStyle'))
                    if codex_style is not None and (not isinstance(codex_style,str) or not self.ws.gallery.can_bind(codex_style)):
                        raise ValueError('该图鉴条目未提供可用的原库资料。')
                    item.update(ref_times, trim=not is_book and body.get('trim') is True)
                    if codex_style:
                        item['codexStyle'] = codex_style
                    if is_book and body.get('effort') in task_codex.EFFORTS:
                        item['bookEffort'] = body['effort']
                    mode=body.get('bookMode',item.get('bookMode','guided'))
                    if is_book and mode not in ('auto','guided'):raise ValueError('请选择一键出片或分步确认。')
                    if item.get('batchId'):
                        if mode!='auto':raise ValueError('批量任务请使用一键出片。')
                        enroll=body.get('batchEnroll',item.get('batchEnroll',False))
                        if type(enroll) is not bool:raise ValueError('请确认是否加入工程剪辑。')
                        item['batchEnroll']=enroll
                    if is_book and mode=='auto':
                        at=body.get('insertAt',item.get('insertAt'))
                        label=body.get('insertLabel',item.get('insertLabel',''))
                        if at is not None and (type(at) not in (float,int) or not 0<=at<1800):raise ValueError('截图时间无效。')
                        if not isinstance(label,str) or len(label)>32:raise ValueError('图片说明最多 32 个字。')
                        if item['input'].get('reference') or codex_style:raise ValueError('外部参考片和原库源码绑定请使用分步确认。')
                        if item['input'].get('insert') and at is not None and at>=book_animation.audio_duration(engine.runtime(),self.ws.root/jid/'inputs'/item['input']['audio']):
                            raise ValueError('截图时间应早于配音结束时间。')
                        profile=body.get('soundProfile',item.get('soundProfile','natural'))
                        if profile not in ('natural','soft','off'):raise ValueError('请选择自动匹配、轻柔或关闭音效。')
                        online=body.get('soundOnline',item.get('soundOnline',True))
                        if type(online) is not bool:raise ValueError('请检查开放音效库设置。')
                        style_pref=self.ws.book_styles.validate(item['bookId'],body.get('bookStyle',item.get('bookStyle')))
                        if style_pref['mode']=='free':
                            if not deep_codex.executable():raise ValueError('本机未找到 Codex，请检查安装或选择本地风格。')
                            provider=self.ws.provider
                            if not provider or body.get('ack') is not True or provider['revision']!=body.get('providerRevision'):
                                raise ValueError('Codex 自由创作需要确认当前供应商和模型，请刷新并重新提交。')
                            effort=body.get('effort') or item.get('bookEffort') or provider.get('reasoningEffort') or 'medium'
                            if effort not in task_codex.EFFORTS:raise ValueError('请选择有效的自由创作推理强度。')
                            item['bookEffort']=effort
                        item.update(bookMode='auto',bookStyle=style_pref,insertAt=at,insertLabel=clean(label,32),soundProfile=profile,soundOnline=online)
                    elif is_book:
                        if item['input'].get('insert'):raise ValueError('请使用一键出片添加截图。')
                        item['bookMode']='guided'
                    if is_book or body.get('guided') is True or item.get('autoCut'):
                        item.setdefault('autoCut',autocut.fresh())
                        if body.get('ack') is True and body.get('providerRevision'):
                            self.ws.import_consent[jid]={'ack':True,'providerRevision':body['providerRevision'],
                               'origin':f'http://127.0.0.1:{self.server.server_port}',
                               'effort':body.get('effort'),
                               'prompt':('用上传的文案配音制作图书带货代码动画。原声完整保留，字幕、书页和动画逐句同步，无需真人出镜。先提交'+
                                         ('同一参考方案的三张不同内容截图。' if item['input'].get('reference') else '三套不同的 A/B/C 排版。')) if is_book else
                                         '用 talking-head-shotcraft 剪这条口播。按本任务参考片（如有）设计并提交三套可实渲的 A/B/C 排版。'}
                    self.ws.enqueue_preparation(item)
                else:
                    return self.json({'error':'任务已更新，请刷新或等待当前阶段结束'},409)
                return self.json({'ok':True})
        except (ValueError, TypeError, KeyError, OSError, RecursionError) as error:
            return self.json({'error':str(error)[:300]},400)

    def manage_task_codex(self,jid,action):
        manager=self.ws.task_codex
        body=self.body(note_images.BODY_LIMIT+30000 if action=='codex-start' else 24_000)
        images=note_images.normalize(body.get('images',[])) if action=='codex-start' else []
        with self.ws.lock:
            job=self.ws.jobs.get(jid)
            if not job or job.get('taskDeletedAt') or job['status']=='discarded':
                return self.json({'error':'任务不存在。'},404)
            if action in ('codex-stop','codex-pause'):
                if entry := self.ws.guided.get(jid):
                    entry['pause']=action=='codex-pause'
                    entry['cancel'].set()
                    entry['status']='正在暂停' if entry['pause'] else '正在停止'
                manager.stop(jid,pause=action=='codex-pause')
                return self.json({'ok':True})
            if job['status'] in ('queued','working') or jid in self.ws.guided or manager.is_busy(jid):
                return self.json({'error':'当前任务正在处理。'},409)
            origin=f'http://127.0.0.1:{self.server.server_port}'
            flow=job.get('autoCut')
            if action=='codex-start' and re.fullmatch(r'(?:请|帮我)?(?:把(?:这版|成片))?(?:放入|加入|添加到)工程(?:剪辑)?[。！! ]*',str(body.get('prompt','')).strip()):
                pid=self.ws.enroll_project(jid)
                saved=manager.saved(jid)
                saved['messages']=[*saved.get('messages',[]),{'role':'user','text':body['prompt']},{'role':'reply','text':'已将当前成片及对应源码放入工程剪辑，可在顶部工程剪辑中打开。'}][-50:]
                manager.home.mkdir(exist_ok=True);engine.write(manager.metadata(jid),saved)
                return self.json({'ok':True,'project':pid})
            if action=='codex-recover-layouts':
                if body.get('confirmed') is not True or not flow or body.get('version')!=flow['version']:
                    return self.json({'error':'请核对当前版本再恢复截图。'},409)
                job['autoCut']=manager.recover_layouts(job,body.get('manifest'))
                self.ws.save(job)
                return self.json({'ok':True})
            if flow and flow.get('paused') and action in ('codex-start','codex-review'):
                return self.json({'error':'任务已暂停，请先继续执行，再提交新的确认或修改。'},409)
            if action=='codex-resume':
                marker=(flow or {}).get('paused') or (flow or {}).get('retry')
                if not marker or marker['version']!=flow['version'] or body.get('version')!=flow['version']:
                    raise ValueError('没有可继续的暂停或超时任务，或当前版本已改变。')
                paused=engine.read(manager.pause_path(jid))
                if paused['version']!=flow['version']:
                    raise ValueError('暂停记录与当前版本不一致。')
                resume={**paused['body'],**{k:body[k] for k in ('ack','providerRevision','effort') if k in body}}
                resume_images=note_images.normalize(paused.get('images',[]))
                cmd=paused['command']
                self.ws.queue_guided(job,'confirm-layout' if cmd=='select' and autocut.reference_layout(job,flow) else cmd,
                                     resume,resume_images,origin,slot=paused.get('slot'),resume=paused)
                return self.json({'ok':True})
            if flow and action in ('codex-start','codex-review'):
                if body.get('version')!=flow['version']:
                    return self.json({'error':'版本已更新，请查看左边的最新结果后再确认。'},409)
                if action=='codex-review':
                    cmd,slot=body.get('action'),body.get('slot')
                    if cmd not in ('start','select','confirm-layout','approve','rechoose'):
                        raise ValueError('不支持的剪辑操作。')
                    target='同一参考风格的三个关键节点截图' if autocut.reference_layout(job,flow) else '三套不同排版'
                    body['prompt']=(f'重新制作{target}，落实用户要求。' if cmd=='rechoose' else
                        f'继续当前任务的排版制作。先核对恢复记录和现有工程，保留已完成工作，补齐并提交{target}，不要求推翻重做。')
                else:
                    prompt=body.get('prompt')
                    if not isinstance(prompt,str) or not prompt.strip() or len(prompt)>14000:
                        raise ValueError('请输入 14000 字以内的剪辑要求。')
                    cmd,slot=autocut.review_action(prompt,flow,reference=autocut.reference_layout(job,flow))
                    if cmd=='approve' and flow['phase']=='final':
                        raise ValueError('当前样片已经生成过成片。')
                    if cmd and (images or body.get('assets') or body.get('frames')):
                        raise ValueError('确认与附素材修改请分开提交。')
                    cmd=cmd or autocut.revision_command(flow)
                self.ws.queue_guided(job,cmd,body,images,origin,slot=slot)
                return self.json({'ok':True})
            if action=='codex-review' or flow and action=='codex-publish':
                return self.json({'error':'请在当前剪辑流程确认对应版本。'},409)
            if action=='codex-start':
                provider=self.ws.provider
                if not provider or body.get('ack') is not True or body.get('providerRevision')!=provider['revision']:
                    return self.json({'error':'请连接供应商并确认本轮发送。'},409)
                if images and not provider.get('vision'):
                    raise ValueError('请在供应商设置启用图片输入。')
                manager.start(job.copy(),provider.copy(),body,images,origin)
            elif action=='codex-style':
                style=body.get('style')
                if not isinstance(style,str) or not self.ws.gallery.can_bind(style):
                    raise ValueError('该图鉴条目未提供原库资料。')
                job['codexStyle']=style
                self.ws.save(job)
            else:
                filename=body.get('file')
                if body.get('confirmed') is not True or not isinstance(filename,str) or filename not in manager.files(jid):
                    raise ValueError('请核对并确认这版成片。')
                result=task_codex.publish(manager.project(jid),job,filename)
                if not result:
                    return self.json({'ok':True,'alreadyPublished':True})
                job.update(result)
                job.pop('revisionDraft',None)
                self.ws.save(job,exported=True)
            return self.json({'ok':True})

    def task_lifecycle(self, item, action, body):
        # Task visibility is independent of render status and of the final-video archive.
        if item['status'] == 'discarded':
            return self.json({'error':'任务已移除'},404)
        updated = item.copy()
        if action == 'delete-task':
            if body.get('confirmed') is not True:
                raise ValueError('请确认删除任务。')
            if item['status'] in ('queued','working') or item['id'] in self.ws.guided or self.ws.task_codex.is_busy(item['id']):
                return self.json({'error':'任务正在排队或处理，暂不能删除。可以先关闭，后台会继续处理。'},409)
            updated['taskDeletedAt'] = time.time()
        elif action == 'close-task':
            updated.setdefault('taskClosedAt',time.time())
        else:
            updated.pop('taskClosedAt',None)
        if updated != item:
            engine.write(self.ws.root/item['id']/'job.json', updated)
            item.clear()
            item.update(updated)
        return self.json({'ok':True, 'status':item['status']})

    def set_history_visibility(self, job_id, filename, body):
        deleted = body.get('deleted')
        if type(deleted) is not bool:
            raise ValueError('请选择删除或恢复')
        with self.ws.lock:
            now = time.time()
            job = self.ws.jobs.get(job_id)
            try:
                history.movie(self.ws.root, job_id, job, filename)
            except (FileNotFoundError, ValueError, RuntimeError):
                return self.json({'error':'该成片版本已不存在，请刷新列表'},404)
            removed = job.get('historyDeleted', {})
            if not isinstance(removed, dict):
                return self.json({'error':'无法读取删除记录，请重启工作台后重试'},409)
            expires = history.expiry(removed.get(filename))
            if not deleted and expires is not None and expires <= now:
                return self.json({'error':'该成片已超过恢复期限'},410)
            if deleted != (filename in removed):
                removed = removed.copy()
                if deleted:
                    removed[filename] = now
                else:
                    removed.pop(filename)
                updated = {**job, 'historyDeleted':removed}
                engine.write(self.ws.root/job_id/'job.json', updated)
                job.update(updated)
        return self.json({'ok':True})

    def gallery_reference(self, item, style_id):
        if not isinstance(style_id, str) or not re.fullmatch(GALLERY_ID,style_id):
            raise ValueError('请选择有样片的图鉴条目')
        source = self.ws.gallery.reference(style_id)
        return self.copy_reference(item, source, '图鉴 · '+style_id)

    def history_reference(self, item, job_id, filename):
        if not isinstance(job_id, str) or not re.fullmatch(r'[0-9a-f]{12}', job_id):
            raise ValueError('请选择历史成片中的一个版本')
        with self.ws.lock:
            original = (self.ws.jobs.get(job_id) or {}).copy()
        if filename in original.get('historyDeleted', []):
            raise ValueError('该成片已从历史列表删除，请恢复后再使用，或选择其他参考片')
        try:
            source = history.movie(self.ws.root, job_id, original, filename)
        except OSError:
            raise ValueError('该版本的历史成片不存在，请重新选择') from None
        label = f"历史成片 · {original['title']} V{history.versions(original).index(filename)+1}"
        return self.copy_reference(item, source, label)

    def copy_reference(self, item, source, label):
        with self.ws.lock:
            if item['status'] != 'draft' or item.get('taskDeletedAt'):
                raise ValueError('只有未提交的任务可更换参考片')
        if not 0 < source.stat().st_size <= 3_000_000_000:
            raise ValueError('参考片为空或超出大小限制')
        root = self.ws.root/item['id']/'inputs'
        scratch = root/(secrets.token_hex(6)+'.part')
        try:
            shutil.copyfile(source,scratch)
            with self.ws.lock:
                if item['status'] != 'draft' or item.get('taskDeletedAt'):
                    raise ValueError('任务已提交，未覆盖参考片')
                scratch.replace(root/'reference.mp4')
                old = item['input'].get('reference')
                if old and old != 'reference.mp4':
                    (root/old).unlink(missing_ok=True)
                item['input']['reference'] = 'reference.mp4'
                item['names']['reference'] = label
                self.ws.save(item)
        finally:
            scratch.unlink(missing_ok=True)
        return self.json({'ok':True})

    def upload(self,item,kind):
        with self.ws.lock:
            if item['status']!='draft' or item.get('taskDeletedAt'):
                raise ValueError('只有未提交的任务可更换素材')
        original = PurePath(unquote(self.headers.get('X-Filename',''))).name
        ext = Path(original).suffix.lower()
        length = int(self.headers.get('Content-Length','0'))
        if kind=='audio' and not item.get('bookId') or kind=='video' and item.get('bookId'):
            raise ValueError('当前任务不支持这种主素材。')
        if kind=='audio' and ext not in book_animation.AUDIO:
            raise ValueError('音频支持 MP3、WAV、M4A、AAC、FLAC、OGG 或 OPUS。')
        if kind=='insert' and (not item.get('bookId') or ext not in ('.png','.jpg','.jpeg','.webp') or length>20000000):
            raise ValueError('补充图片支持 JPG、PNG 和 WebP，最大 20 MB。')
        if kind not in ('audio','insert') and ext not in (SCRIPT if kind=='script' else VIDEO):
            raise ValueError('文案支持 TXT / MD；视频支持 MP4 / MOV / MKV / M4V / WebM')
        if not 0 < length <= (500_000 if kind=='script' else 3_000_000_000):
            raise ValueError('素材为空或超出大小限制')
        filename = kind+ext
        root = self.ws.root/item['id']/'inputs'
        scratch = root/(secrets.token_hex(6)+'.part')
        try:
            with scratch.open('wb') as fp:
                while length:
                    chunk = self.rfile.read(min(length,1024*1024))
                    if not chunk:
                        raise ValueError('文件传输未完成')
                    fp.write(chunk)
                    length -= len(chunk)
            if kind == 'audio':
                audio_seconds=book_animation.audio_duration(engine.runtime(), scratch)
            elif kind=='insert':
                from book_direct import validate_image
                validate_image(scratch)
            with self.ws.lock:
                if item['status']!='draft' or item.get('taskDeletedAt'):
                    raise ValueError('任务已提交，未覆盖素材')
                scratch.replace(root/filename)
                old = item['input'].get(kind)
                if old and old != filename:
                    (root/old).unlink(missing_ok=True)
                item['input'][kind]=filename
                if kind=='audio':item['audioSeconds']=audio_seconds
                item['names'][kind]=original
                self.ws.save(item)
        finally:
            scratch.unlink(missing_ok=True)
        return self.json({'ok':True})


class EditorPreviewHandler(Handler):
    # A separate origin prevents executable animation source from reaching the Hub or credentials.
    def headers_for(self,status,content_type,length):
        self.send_response(status)
        self.send_header('Content-Type',content_type)
        self.send_header('Content-Length',str(length))
        self.send_header('Cache-Control','no-store')
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('Referrer-Policy','no-referrer')
        self.send_header('Content-Security-Policy',"default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; frame-ancestors http://127.0.0.1:*; sandbox allow-scripts allow-same-origin")

    def do_GET(self):
        if self.headers.get('Host')!=f'127.0.0.1:{self.server.server_port}':return self.json({'error':'Invalid host'},403)
        path=urlsplit(self.path).path
        try:
            match=re.fullmatch(r'/editor-frame/([0-9a-f]{16})',path)
            if match:
                self.ws.editor.ensure_bundle(match[1]);content=project_editor.editor_html(match[1])
                self.headers_for(200,'text/html; charset=utf-8',len(content));self.end_headers();self.wfile.write(content);return
            match=re.fullmatch(r'/editor-media/([0-9a-f]{16})/(assets|public|cache)/(.+)',path)
            if match:return self.file(self.ws.editor.file(match[1],match[2],unquote(match[3])))
        except ConnectionError:return  # Seeking or leaving cancels in-flight media ranges.
        except (OSError,ValueError,KeyError):pass
        return self.json({'error':'Not found'},404)

    def do_POST(self):return self.json({'error':'Read-only preview'},405)

class StudioHTTPServer(ThreadingHTTPServer):
    # The local WebView opens scripts, thumbnails and media ranges in bursts.
    request_queue_size = 64


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--port', type=int, default=8789)
    parser.add_argument('--workspace', type=Path, default=ROOT/'jobs')
    parser.add_argument('--no-browser', action='store_true')
    args = parser.parse_args()
    server = StudioHTTPServer(('127.0.0.1',args.port),Handler)
    server.ws = Workspace(args.workspace.resolve())
    server.ws.origin=f'http://127.0.0.1:{server.server_port}'
    server.ws.books.start_research_service()
    preview=StudioHTTPServer(('127.0.0.1',0),EditorPreviewHandler)
    preview.ws=server.ws
    server.editor_origin=f'http://127.0.0.1:{preview.server_port}'
    threading.Thread(target=preview.serve_forever,daemon=True).start()
    stop = threading.Event()
    threading.Thread(target=server.ws.maintain_history, args=(stop,), daemon=True).start()
    url = f'http://127.0.0.1:{server.server_port}/'
    print(url,flush=True)
    if not args.no_browser:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        stop.set()
        server.ws.books.shutdown()
        preview.shutdown();preview.server_close()
        server.server_close()


if __name__ == '__main__':
    main()
