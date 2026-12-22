'use strict';

const $ = id => document.getElementById(id);
const videoExt = /[.](mp4|mov|mkv|m4v|webm)$/i;
const scriptExt = /[.](txt|md)$/i;
const stem = name => name.replace(/[.][^.]+$/, '').normalize('NFKC').trim().toLowerCase();
const drafts = [], scripts = new Map(), references = new Map(), draftChecked = new Set();
const cards = new Map();
const managingTasks = new Set();
const fileId = file => file.galleryId ? 'gallery:'+file.galleryId : file.history ? 'history:'+file.history.jobId+':'+file.history.file : JSON.stringify([file.name, file.size, file.lastModified]);
const referenceAccept = '.mp4,.mov,.mkv,.m4v,.webm';
const effortLabels = {none:'无',minimal:'极低',low:'低',medium:'中',high:'高',xhigh:'很高',max:'最高'};
const statuses = {draft:'未提交',queued:'排队中',working:'处理中','codex-ready':'待 Codex 剪辑',layout:'待选排版',preview:'待确认样片',done:'已导出',error:'处理失败'};
const TASK_HISTORY_LIMIT = 20;
const taskHistoryDialog = $('task-history-dialog');
const taskConfirmDialog = $('task-confirm-dialog');
const taskDate = new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
let state = {jobs:[],styles:{},provider:{}}, serial = 0, refreshing = null, working = false;
const directorReady = () => !!(state.taskCodex && state.deepCodex && state.provider.host);
let taskHistoryId = null, taskHistoryCard = null, taskHistoryListKey = null;
let batchReference = null;
let importReference = null, importCodexStyle = null;

function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
function icon(name) {
  const node = el('i');
  node.dataset.lucide = name;
  node.setAttribute('aria-hidden', 'true');
  return node;
}
const icons = () => window.lucide?.createIcons();
const studioPages = {
  projects:['工程剪辑','folder-kanban'],
  'code-animation':['代码动画','code-xml'],
  'book-edit':['图书剪辑','book-open'],
  'auto-edit':['自动剪辑','scissors'],
  'jimeng-avatar':['即梦数字人生成','scan-face'],
  drama:['短剧工作室','clapperboard'],
  references:['对标查找','search'],
};
function mountStudioHome() {
  const grid = $('studio-home-grid');
  for (const [page,[name,glyph]] of Object.entries(studioPages)) {
    const card = el('a','','studio-card');
    card.href = '#'+page;
    card.dataset.module = page;
    const tile = el('span','','studio-card-icon');
    tile.append(icon(glyph));
    const copy = el('span','','studio-card-copy');
    copy.append(el('strong',name,'studio-card-name'),el('span',['code-animation','projects','book-edit'].includes(page) ? '可使用' : '待接入','studio-card-state'));
    const arrow = el('span','','studio-card-arrow');
    arrow.append(icon('arrow-up-right'));
    card.append(tile,copy,arrow);
    card.addEventListener('pointermove',event => {
      if (event.pointerType === 'touch' || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      const bounds = card.getBoundingClientRect();
      card.style.setProperty('--pointer-x', Math.round(event.clientX-bounds.left)+'px');
      card.style.setProperty('--pointer-y', Math.round(event.clientY-bounds.top)+'px');
    });
    grid.append(card);
  }
}
function showStudioPage({focus = false} = {}) {
  const requested = location.hash.startsWith('#projects/') ? 'projects' : location.hash.slice(1);
  if (window.allowEditorRoute?.(location.hash) === false) return;
  const page = Object.hasOwn(studioPages,requested) ? requested : 'home';
  const home = page === 'home', queue = page === 'code-animation', editor = page === 'projects', books = page === 'book-edit';
  $('book-studio-page').hidden = !books;
  if (books) window.mountBookStudio?.();
  else window.hideBookStudio?.();
  if(editor)window.mountProjectEditor?.();
  else window.hideProjectEditor?.();
  if($('project-editor-page'))$('project-editor-page').hidden=!editor;
  const heading = home ? $('studio-home-title') : queue ? $('queue-page').querySelector('h1') : editor ? $('editor-heading') : books ? $('book-heading') : $('studio-module-title');
  $('studio-bar').dataset.page = page;
  $('studio-nav').hidden = home;
  $('studio-home').hidden = !home;
  $('queue-page').hidden = !queue;
  $('studio-module-page').hidden = home || queue || editor || books;
  const brand = $('studio-bar').querySelector('.brand');
  if (home) brand.setAttribute('aria-current','page');
  else brand.removeAttribute('aria-current');
  document.querySelectorAll('[data-studio-page]').forEach(link => {
    if (link.dataset.studioPage === page) link.setAttribute('aria-current','page');
    else link.removeAttribute('aria-current');
  });
  if (!home && !queue && !editor && !books) {
    heading.textContent = studioPages[page][0];
    const glyph = icon(studioPages[page][1]);
    glyph.id = 'studio-module-icon';
    $('studio-module-icon').replaceWith(glyph);
  }
  document.title = home ? 'CY·Studio' : studioPages[page][0]+' · CY·Studio';
  icons();
  if (focus) {
    heading.focus({preventScroll:true});
    window.scrollTo(0,0);
  }
}
window.addEventListener('hashchange',()=>showStudioPage({focus:true}));
function button(label, glyph, handler, extra = '', iconOnly = false) {
  const node = el('button', '', 'button '+extra);
  node.type = 'button';
  node.append(icon(glyph));
  if (!iconOnly) node.append(label);
  else { node.title = label; node.setAttribute('aria-label', label); }
  node.onclick = handler;
  return node;
}
function message(id, text = '', ok = false) {
  const node = $(id);
  node.textContent = text;
  node.hidden = !text;
  node.classList.toggle('ok', ok);
}
async function api(path, body) {
  const options = body === undefined ? {} : {method:'POST', headers:{'X-Workspace-Token':state.token || ''}};
  if (body instanceof File) {
    options.headers['X-Filename'] = encodeURIComponent(body.name);
    options.body = body;
  } else if (body !== undefined) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }
  const res = await fetch(path, options);
  const value = await res.json();
  if (!res.ok) throw new Error(value.error || '工作台请求失败');
  return value;
}
const jobApi = (job, action, body = {}) => api('/api/jobs/'+job.id+'/'+action, body);
const media = (job, name) => '/media/'+job.id+'/'+name;

function pick(accept, onFile) {
  const input = el('input');
  input.type = 'file'; input.accept = accept;
  input.onchange = () => { if (input.files.length) onFile(input.files[0]); };
  input.click();
}
function paired(row) {
  if (row.script !== undefined) return row.script;
  const key = stem(row.video.name);
  const candidates = [...scripts.values()].filter(f => stem(f.name) === key);
  const matches = drafts.filter(d => stem(d.video.name) === key);
  return candidates.length === 1 && matches.length === 1 ? candidates[0] : null;
}
function addFiles(files) {
  const ignored = [];
  let addedVideo = false;
  for (const f of files) {
    if (videoExt.test(f.name) && !drafts.some(d => fileId(d.video) === fileId(f))) {
      const d = {video:f, num:++serial, codexStyle:importCodexStyle, reference:importReference ? {...importReference} : null};
      drafts.push(d);
      draftChecked.add(d.num);
      addedVideo = true;
    }
    else if (scriptExt.test(f.name)) scripts.set(fileId(f), f);
    else if (!videoExt.test(f.name)) ignored.push(f.name);
  }
  if (addedVideo && (importReference || importCodexStyle)) {
    if (importReference) {
      references.set(fileId(importReference.file),importReference.file);
      batchReference = importReference;
    }
    importReference = null; importCodexStyle = null;
  }
  message('import-message', ignored.length ? '未导入不支持的文件：'+ignored.join('、') : '');
  renderDrafts();
}
function inputsFor(obj, labelPrefix = '') {
  const row = el('div', '', 'times');
  for (const [key, label] of [['refStart','起始秒'],['refEnd','结束秒']]) {
    const field = el('input');
    field.type = 'number'; field.min = '0'; field.max = '1800'; field.step = 'any';
    field.placeholder = label; field.setAttribute('aria-label', labelPrefix+label);
    field.value = obj[key] ?? '';
    field.oninput = () => { obj[key] = field.validity.badInput ? NaN : field.value === '' ? null : field.valueAsNumber; };
    row.append(field);
  }
  return row;
}
function optionsForReference(select, value) {
  select.replaceChildren(new Option('不使用参考片',''), ...[...references].map(([id, file]) => new Option(file.name,id)));
  select.value = value ? fileId(value.file) : '';
}
function pickReference(onPick) {
  pick(referenceAccept, file => {
    if (working || !drafts.length) return;
    if (!videoExt.test(file.name)) return message('import-message','参考片格式不受支持。');
    references.set(fileId(file), file);
    onPick({file});
    renderDrafts();
  });
}
function selectedDrafts() { return drafts.filter(d => draftChecked.has(d.num)); }
function updateDraftSelection() {
  const selected = selectedDrafts(), n = selected.length;
  const all = $('draft-select-all');
  all.checked = drafts.length > 0 && n === drafts.length;
  all.indeterminate = n > 0 && n < drafts.length;
  all.disabled = working || !drafts.length;
  $('draft-selected').textContent = '已选 '+n+' / '+drafts.length+' 条';
  $('apply-reference').disabled = working || !n;
  $('batch-reference').disabled = $('batch-ref-file').disabled = working;
  $('batch-gallery').hidden = !state.skill?.galleryInline;
  $('batch-gallery').disabled = working || !n;
  $('batch-history').hidden = !state.finalHistory;
  $('batch-history').disabled = working || !n;
  $('batch-ref-times').querySelectorAll('input').forEach(input => { input.disabled = working; });
  $('submit-codex').disabled = working || !state.token || !state.taskCodex || !n;
  $('submit-codex').textContent = (state.guidedCut ? '提交剪辑' : '导入到 Codex')+(n && n<drafts.length?'（'+n+'）':'');
}
function draftField(label, ...contents) {
  const column = el('div', '', 'draft-field');
  column.append(el('span',label,'field-label'),...contents);
  return column;
}
function renderDrafts() {
  const area = $('drafts');
  area.replaceChildren();
  $('draft-config').hidden = !drafts.length;
  $('pick').disabled = $('drop').disabled = working;
  $('trim').disabled = working;
  const preset = $('import-preset');
  const importLabels = [importCodexStyle && 'Codex 风格：'+importCodexStyle.name, importReference && '参考片：'+importReference.file.name].filter(Boolean);
  preset.hidden = !importLabels.length;
  preset.replaceChildren();
  if (importLabels.length) preset.append(el('span','下次导入：'+importLabels.join(' · '),'meta'),
    button('清除下次导入的选择','x',() => { importCodexStyle = null; importReference = null; renderDrafts(); },'icon-only',true));
  optionsForReference($('batch-reference'), batchReference);
  $('batch-ref-times').replaceChildren(...(batchReference ? [inputsFor(batchReference,'批量参考片')] : []));
  const used = new Set();
  for (const d of drafts) {
    const row = el('div', '', 'draft');
    const head = el('div', '', 'draft-head');
    const selection = el('input');
    selection.type = 'checkbox';
    selection.checked = draftChecked.has(d.num);
    selection.setAttribute('aria-label', '选择素材 '+d.video.name);
    selection.onchange = () => {
      if (selection.checked) draftChecked.add(d.num); else draftChecked.delete(d.num);
      updateDraftSelection();
    };
    const name = el('div', d.video.name, 'draft-name');
    if (d.failure) name.append(el('small', d.failure, 'message'));
    const script = paired(d);
    if (script) used.add(fileId(script));
    const scriptControls = el('div', '', 'draft-field-line');
    if (scripts.size) {
      const select = el('select');
      select.setAttribute('aria-label', d.video.name+'的文案');
      select.append(new Option(script && d.script === undefined ? '自动配对：'+script.name : '同名自动配对', ''), new Option('不使用文案', '-'));
      for (const [id, f] of scripts) select.append(new Option(f.name, id));
      select.value = d.script === undefined ? '' : d.script === null ? '-' : fileId(d.script);
      select.onchange = () => { d.script = select.value === '' ? undefined : scripts.get(select.value) ?? null; renderDrafts(); };
      scriptControls.append(select);
    }
    scriptControls.append(button('选择文案', 'file-text', () => pick('.txt,.md', file => {
      if (!scriptExt.test(file.name)) return message('import-message','文案只支持 TXT 或 MD。');
      scripts.set(fileId(file), file); d.script = file; renderDrafts();
    }), scripts.size ? 'icon-only' : '', !!scripts.size));
    const refSelect = el('select');
    refSelect.setAttribute('aria-label',d.video.name+' 的参考片');
    optionsForReference(refSelect, d.reference);
    refSelect.onchange = () => {
      const file = references.get(refSelect.value);
      d.reference = file ? {file} : null;
      renderDrafts();
    };
    const refControls = el('div', '', 'draft-field-line');
    refControls.append(refSelect, button('选择参考片 '+d.video.name,'film', () =>
      pickReference(ref => { if (drafts.includes(d)) d.reference = ref; }), 'icon-only', true));
    if (state.finalHistory) refControls.append(button('从历史成片选参考片 '+d.video.name,'history',()=>openHistory(d.num),'icon-only',true));
    const remove = button('移除 '+d.video.name,'trash-2', async () => {
      if (working || d.removing) return;
      d.removing = true;
      remove.disabled = true;
      updateDraftSelection();
      try {
        if (d.job) await jobApi(d.job,'discard');
        draftChecked.delete(d.num);
        drafts.splice(drafts.indexOf(d),1);
        clearDraftInputs();
        renderDrafts(); await refresh();
      } catch (ex) { message('import-message',ex.message); }
      finally { d.removing = false; remove.disabled = working; updateDraftSelection(); }
    }, 'icon-only', true);
    const generate = button('剪辑本条','plus', () => queueDrafts([d]));
    generate.setAttribute('aria-label','导入到 Codex：'+d.video.name);
    generate.disabled = !state.token || !state.taskCodex;
    const actions = el('div', '', 'draft-row-actions');
    actions.append(generate, remove);
    head.append(selection, name, actions);
    const fields = el('div', '', 'draft-fields');
    const styleControls = el('div', '', 'draft-field-line');
    if (state.skill?.galleryInline) styleControls.append(button('从图鉴选 '+d.video.name, 'images', () => openGallery(d.num),'icon-only',true));
    if (d.codexStyle) {
      const bound = el('span',d.codexStyle.name,'pill');
      bound.append(button('取消绑定 Codex 风格 '+d.video.name,'x',()=>{d.codexStyle=null;renderDrafts();},'icon-only',true));
      styleControls.classList.add('has-codex-style');
      styleControls.append(bound);
    } else styleControls.append(el('span',d.reference ? '按参考片' : '由 Codex 推荐','meta'));
    fields.append(draftField('文案',scriptControls), draftField('风格',styleControls), draftField('参考视频',refControls,
      ...(d.reference ? [inputsFor(d.reference,d.video.name+' 参考片')] : [])));
    row.append(head, fields);
    area.append(row);
  }
  const unmatched = [...scripts].filter(([id]) => !used.has(id)).map(([,f])=>f.name);
  if (unmatched.length) {
    const line = el('div', '', 'shared');
    line.append(el('span','未配对文案：'+unmatched.join('、')), button('移除未配对文案','x',() => {
      for (const id of scripts.keys()) if (!used.has(id)) scripts.delete(id);
      renderDrafts();
    },'icon-only',true));
    area.append(line);
  }
  if (working) area.querySelectorAll('button,select,input').forEach(node => { node.disabled = true; });
  updateDraftSelection();
  icons();
}

function clearDraftInputs() {
  if (drafts.length) return;
  scripts.clear(); references.clear(); draftChecked.clear(); batchReference = null;
}

function timesValid(obj) {
  const a = obj?.refStart ?? 0, b = obj?.refEnd;
  return Number.isFinite(a) && a >= 0 && a <= 1800 && (b == null || Number.isFinite(b) && b > a && b <= 1800);
}
async function queueDrafts(items) {
  if (working || !items.length || !state.token) return;
  if (items.some(d => d.removing)) return message('import-message','请等素材移除完成再提交。');
  const trim = $('trim').checked;
  try {
    for (const d of items) if (!timesValid(d.reference)) throw new Error(d.video.name+'：参考时间应在 0 至 1800 秒之间，结束晚于开始。');
  } catch(ex) { message('import-message',ex.message); return; }
  const batch = items.map(d => ({d, script:paired(d), ref:d.reference}));
  const provider = state.provider;
  const ack = state.guidedCut && directorReady() && confirm('提交后由 Codex 自动制作效果截图：有参考片做同一方案的三个关键帧，无参考片提供 A/B/C 三套排版。允许将这些任务的文案、台词和必要抽帧发送给 '+provider.host+' 的 '+provider.model+'？原视频和音轨留在本机。取消仅在本机准备素材。');
  let submitted = 0, failures = 0;
  working = true;
  renderDrafts();
  for (const {d,script,ref} of batch) {
    message('import-message','正在导入 '+d.video.name+'（'+(submitted+failures+1)+' / '+batch.length+'）',true);
    try {
      d.job ||= await api('/api/jobs',{title:d.video.name.replace(/[.][^.]+$/,'')});
      const upload = async (kind, file) => {
        if (kind === 'reference' && file?.galleryId) await jobApi(d.job,'gallery-reference',{id:file.galleryId});
        else if (kind === 'reference' && file?.history) await jobApi(d.job,'history-reference',file.history);
        else if (file) await jobApi(d.job,kind,file);
        else if (d.uploaded?.has(kind)) await jobApi(d.job,'remove-input',{kind});
        d.uploaded ||= new Set();
        if (file) d.uploaded.add(kind); else d.uploaded.delete(kind);
      };
      await upload('video',d.video);
      await upload('script',script);
      await upload('reference',ref?.file);
      await jobApi(d.job,'prepare-codex',{trim,
        guided:!!state.guidedCut,ack:!!ack,providerRevision:ack ? provider.revision : null,
        codexStyle:d.codexStyle?.id || null,refStart:ref?.refStart ?? null,refEnd:ref?.refEnd ?? null});
      draftChecked.delete(d.num);
      drafts.splice(drafts.indexOf(d),1);
      submitted++;
    } catch(ex) { d.failure = ex.message; failures++; }
  }
  working = false;
  clearDraftInputs();
  message('import-message','已提交 '+submitted+' 条'+(failures ? '，'+failures+' 条导入失败。' : '。'),!failures);
  renderDrafts(); await refresh();
}

function link(job, filename, label) {
  const node = el('a','','button');
  node.href = media(job,filename)+'?download';
  node.append(icon('download'),label);
  return node;
}
async function transition(job, action, body, btn, error) {
  if (btn) btn.disabled = true;
  if (error) error.textContent = '';
  try {
    await jobApi(job,action,body);
    await refresh();
  } catch (ex) {
    if (error) error.textContent = ex.message;
    else message('queue-message',ex.message);
  } finally { if (btn) btn.disabled = false; }
}
function thumbs(job, files, label) {
  const line = el('div', '', 'shots');
  files.forEach((name, i) => {
    const b = el('button');
    const title = label+' '+(i+1);
    b.title = '放大 '+title;
    const im = el('img');
    im.src = media(job,name); im.alt = title; im.loading = 'lazy';
    b.append(im);
    b.onclick = () => { $('zoom').src = im.src; $('zoom').alt = title; $('lightbox').showModal(); };
    line.append(b);
  });
  return line;
}

const jobActive = job => job.status === 'queued' || job.status === 'working';
function clockTime(seconds) {
  const total = Math.max(0, Math.floor(seconds));
  const minutes = String(Math.floor(total/60)%60).padStart(2,'0');
  const remainder = String(total%60).padStart(2,'0');
  return (total >= 3600 ? Math.floor(total/3600)+':' : '')+minutes+':'+remainder;
}

function jobProgress(job) {
  const panel = el('div','','job-progress');
  const summary = el('div','','job-progress-summary');
  const phase = el('strong');
  phase.setAttribute('role','status');
  const percent = el('span','','job-progress-number');
  const meter = el('progress');
  meter.setAttribute('aria-label','当前阶段进度');
  meter.max = 100;
  const timing = el('p','','meta job-progress-timing');
  summary.append(phase,percent);
  panel.append(summary,meter,timing);
  const set = (node, value) => { if (node.textContent !== value) node.textContent = value; };
  const update = (current, now = Date.now()/1000) => {
    const p = current.progress || {};
    const queued = current.status === 'queued';
    set(phase, queued ? '任务排队中' : p.phase || current.message || '正在处理');
    const measured = !queued && Number.isFinite(p.done) && Number.isFinite(p.total) && p.total > 0;
    if (measured) {
      const value = Math.min(100, Math.floor(100*p.done/p.total));
      if (meter.getAttribute('value') !== String(value)) meter.value = value;
      set(percent, value+'%');
    } else {
      meter.removeAttribute('value');
      set(percent, '');
    }
    const start = (queued ? p.queuedAt : p.startedAt) ?? current.updated;
    const details = [];
    if (Number.isFinite(start)) details.push((queued ? '已排队 ' : '已处理 ')+clockTime(now-start));
    if (measured && p.unit === '帧') details.push(p.done+' / '+p.total+' 帧');
    if (measured && Number.isFinite(p.eta) && now-p.sampledAt < 8 && p.done < p.total) {
      details.push('本阶段预计剩余 '+clockTime(Math.ceil(p.eta)));
    }
    set(timing, details.join(' · '));
  };
  update(job);
  return {panel,update};
}

async function changeTask(job, cmd, btn) {
  if (managingTasks.has(job.id)) return;
  managingTasks.add(job.id);
  btn.disabled = true;
  const inHistory = taskHistoryDialog.open;
  const notice = inHistory ? 'task-history-message' : job.bookId ? 'book-notice' : 'queue-message';
  message(notice);
  try {
    const result = await jobApi(job,cmd,cmd === 'delete-task' ? {confirmed:true} : {});
    if (cmd === 'delete-task' || cmd === 'close-task') codexDrafts.delete(job.id);
    if (!await refresh(true)) return message(notice,'操作已保存，工作台暂未刷新，请重新加载。');
    if (cmd === 'reopen-task') {
      if (result.status === 'done' && !job.autoCut) return message(notice,'任务已完成，可继续在历史任务中查看。',true);
      taskHistoryDialog.close();
      if (job.bookId) {
        await window.openBookTask(job);
        return;
      }
      if (location.hash !== '#code-animation') {
        history.pushState(null,'','#code-animation');
        showStudioPage();
      }
      const heading = cards.get(job.id)?.node.querySelector('h3');
      if (heading) { heading.tabIndex = -1; heading.focus(); }
      message('queue-message','已重新打开任务。',true);
    } else if (cmd === 'close-task') {
      $('task-history').focus({preventScroll:true});
      message(notice,jobActive(result) ? '任务已关闭，后台继续处理。' : '任务已关闭。',true);
    } else {
      if (inHistory) $('close-task-history').focus({preventScroll:true});
      else $('task-history').focus({preventScroll:true});
      message(notice,'任务已删除，素材和成片保留。',true);
    }
  } catch (ex) {
    message(notice,ex.message);
    await refresh(true);
  } finally {
    managingTasks.delete(job.id);
    btn.disabled = false;
  }
}

function confirmTaskChange(job, cmd, btn) {
  const deleting = cmd === 'delete-task';
  const submit = $('task-confirm-submit');
  $('task-confirm-title').textContent = deleting ? '删除任务' : '关闭任务';
  $('task-confirm-description').textContent = '「'+job.title+'」'+(deleting ?
    '将从当前任务和历史任务中移除。此操作不可撤销，原素材和已导出的成片会保留。' :
    '有未发送的 Codex 消息或附件，关闭后将丢失。已发送的对话和工程会保留。');
  submit.replaceChildren(icon(deleting?'trash-2':'archive'),deleting?'确认删除':'仍要关闭');
  submit.classList.toggle('task-danger',deleting);
  $('task-confirm-form').onsubmit = event => {
    event.preventDefault();
    taskConfirmDialog.close();
    changeTask(job,cmd,btn);
  };
  taskConfirmDialog.showModal();
  icons();
}
$('task-confirm-cancel').onclick = () => taskConfirmDialog.close();

function taskControls(job, row, inHistory) {
  const controls = el('div','','task-controls');
  const active = jobActive(job) || !!job.autoCut?.pending;
  if (inHistory && job.taskClosedAt && (job.status !== 'done' || job.autoCut)) {
    controls.append(button('重新打开','archive-restore',e=>changeTask(job,'reopen-task',e.currentTarget)));
  } else if (!inHistory) {
    const close = button('关闭任务','archive',e=>{
      if (row.querySelector('.task-codex')?.hasUnsavedChanges()) confirmTaskChange(job,'close-task',e.currentTarget);
      else changeTask(job,'close-task',e.currentTarget);
    });
    close.title = active ? '关闭任务，后台继续处理' : '关闭任务，可从历史任务重新打开';
    controls.append(close);
  }
  const remove = button('删除任务','trash-2',e=>confirmTaskChange(job,'delete-task',e.currentTarget),'task-danger');
  remove.disabled = active;
  if (remove.disabled) remove.title = '排队或处理中，可先关闭任务';
  controls.append(remove);
  return controls;
}

function confirmFreeBook(provider, count=1) {
  const scope = count>1 ? '本批 '+count+' 条配音逐条' : '这条配音';
  const apiNote=provider.protocol!=='responses'?'本次使用 Responses 接口，请先确认供应商支持。\n':'';
  return confirm(apiNote+'使用 '+provider.host+' 的 '+provider.model+' 为'+scope+'设计画面和动效？\n将发送书名、口播文字、创作要求及分镜和素材说明。原音频、照片、视频和 PDF 文件留在本机。\n生成和修正会调用模型，可能产生费用。取消则不提交。');
}

function buildJob(job, {inHistory = false} = {}) {
  const row = el('article','','job');
  row.dataset.jobId = job.id;
  const head = el('div','','job-head'), identity = el('div','','job-id');
  identity.append(el('h3',job.title));
  const badge = el('span',jobStatusLabel(job),'status'+(job.status==='error'?' bad':''));
  const tools = el('div','','job-head-tools');
  tools.append(badge);
  if (state.taskLifecycle) tools.append(taskControls(job,row,inHistory));
  head.append(identity,tools); row.append(head);
  const voiceStatus = job.audioRole==='narration' && job.cueCount
    ? (job.copyMode==='aligned'?'已用原稿校对':'旁白转写')+' · '+job.cueCount+' 句' : '';
  const batchTag=job.batchId?'批次 '+job.batchId.slice(-4)+' · 第 '+job.batchIndex+'/'+job.batchSize+' 条':'';
  const meta = [batchTag,job.bookStyle?.mode==='free' && !job.directReport ? 'Codex 自由创作' : '',job.names?.video,job.names?.audio,job.names?.script,voiceStatus,job.names?.reference ? '参考：'+job.names.reference : '',job.seconds ? job.seconds+' 秒' : ''].filter(Boolean);
  if (meta.length) row.append(el('p',meta.join(' · '),'meta job-meta'));
  const detail = el('div','','job-detail'), actions = el('div','','actions'), error = el('p','','message');
  const assemble = () => {
    const body = el('div','','job-workspace');
    body.append(detail);
    if (state.taskCodex && !(job.bookMode==='auto' && (jobActive(job) || job.status==='error')) && !(job.audioRole==='narration' && job.status==='error' && !job.cueCount)) body.append(taskCodexPanel(job));
    row.append(body);
  };
  error.role = 'status';
  const action = (name, glyph, cmd, data, cls = '', approval = null) => button(name,glyph,e=>{
    if (approval && !approval()) return;
    transition(job,cmd,typeof data==='function'?data():data,e.currentTarget,error);
  },cls);
  const liveProgress = jobActive(job) ? jobProgress(job) : null;
  if (liveProgress) detail.append(liveProgress.panel);
  else if (job.message) detail.append(el('p',job.message,job.status==='error'?'message':'hint'));
  if (inHistory && liveProgress) {
    assemble();
    return {node:row, progress:liveProgress.update};
  }
  if (job.autoCut && !jobActive(job) && job.status!=='error' && job.status!=='draft') {
    detail.append(guidedResults(job));
    assemble();
    return {node:row};
  }
  if (job.status === 'layout') {
    if (job.referenceSummary) {
      const disclosure = el('details','','reference');
      disclosure.append(el('summary',job.referenceSummary),thumbs(job,[0,1,2,3].map(i=>'ref-'+i+'.jpg'),'参考抽帧'));
      detail.append(disclosure);
    }
    const layouts = (job.options || []).filter(opt=>state.styles[opt.style] && opt.files?.length);
    const options = el('div','','choices');
    for (const opt of layouts) {
      const style = state.styles[opt.style];
      const card = el('div','','choice');
      card.append(el('strong',style.name),thumbs(job,opt.files,style.name));
      options.append(card);
    }
    if (layouts.length) detail.append(el('h4','历史排版'),options);
  }
  const final = job.status === 'done' && !!job.final;
  if (job.status === 'preview' || final || (job.status === 'error' && job.preview)) {
    const player = el('video','','video');
    player.controls = true; player.preload = 'metadata'; player.playsInline = true;
    player.src = media(job,final ? job.final : job.preview)+'?v='+job.updated;
    const times = job.previewRange?.map(x=>(x/30).toFixed(1));
    if (final) {
      detail.append(el('p','成片 V'+(job.finalVersions?.length || 1),'meta'));
    } else if (times) {
      const source = job.previewSource?.map(range=>range.map(t=>t.toFixed(2)).join('–')).join('、');
      const styleName = state.styles[job.style]?.name || job.style;
      const timing = (source?'原片 '+source:'剪后 '+times.join('–'))+' 秒';
      const caption = el('p',(job.appliedLook ? '改版样片 · '+job.appliedLook.label : job.previewGrade?.label || '样片 · '+styleName)+' · '+timing,'meta');
      detail.append(caption);
      if (job.preview && !job.previewGrade && !job.appliedLook && job.layoutApprovedAt != null) {
        // Only label the render for the matching approval, not a later sample from this task.
        api(media(job,'plan.json')).then(plan => {
          const revision = plan.previewRevision;
          if (revision?.layoutApprovedAt !== job.layoutApprovedAt || revision?.style !== job.style || typeof revision.label !== 'string') return;
          caption.textContent = '样片 · '+revision.label+' · '+timing;
        }).catch(() => {});
      }
    }
    detail.append(player);
    if (!final) actions.append(link(job,job.preview,'样片 MP4'));
    if (job.final) {
      actions.append(link(job,job.final,'成片 MP4'));
      if (job.finalSrt || !job.codexPublications) actions.append(link(job,job.finalSrt || 'master.srt','字幕 SRT'));
      if (!job.codexPublications) actions.append(link(job,'plan.json','剪辑计划'));
    }
    if (final && !state.finalHistory && job.finalVersions?.length > 1) {
      const versions = el('details','','final-versions');
      versions.append(el('summary','历史成片'),...job.finalVersions.slice(0,-1).map((name,i)=>link(job,name,'成片 V'+(i+1)+' MP4')));
      detail.append(versions);
    }
  }
  if (job.bookMode==='auto' && jobActive(job)) actions.append(action(job.status==='queued'?'取消排队':'停止出片','square','stop-direct',{}));
  if (job.status === 'error') {
    if (job.stage === 'prepare-codex' && job.bookMode==='auto') {
      if(job.bookStyle?.mode==='free') {
        const retry=button('重试自由创作','rotate-ccw',e=>{
          const provider=state.provider;
          if(!directorReady())return $('settings').click();
          if(!confirmFreeBook(provider))return;
          transition(job,'prepare-codex',{bookMode:'auto',bookStyle:job.bookStyle,effort:job.bookEffort,ack:true,providerRevision:provider.revision},e.currentTarget,error);
        });
        if(!directorReady())retry.title='请先连接 Codex 供应商';
        actions.append(retry,action('改用智能匹配','layers','prepare-codex',{bookMode:'auto',bookStyle:{mode:'smart'},ack:false},'',()=>confirm('改用本地风格库重新制作这条视频？这次将不使用 Codex 自由创作。')));
      } else actions.append(action('重新一键出片','rotate-ccw','prepare-codex',{bookMode:'auto',ack:false}));
    } else if (job.stage === 'prepare-codex') {
      actions.append(action('重试准备素材','rotate-ccw','prepare-codex',{trim:job.trim,refStart:job.refStart,refEnd:job.refEnd}));
    }
  }
  if (job.status === 'draft' && !state.taskLifecycle) actions.append(action('移除未提交任务','trash-2','discard',{}));
  actions.append(action('打开工程目录','folder-open','folder',{}));
  detail.append(actions,error); assemble();
  return {node:row, progress:liveProgress?.update};
}

const completedTime = job => job.completedAt ?? job.updated ?? job.created ?? 0;
const taskHistoryTime = job => Math.max(job.taskClosedAt || 0, job.status === 'done' ? completedTime(job) : job.updated || 0);
const jobStatusLabel = job => job.autoCut && !jobActive(job) && job.status!=='error'
  ? (job.autoCut.pending?'剪辑处理中':job.autoCut.paused?'已暂停':({start:'待生成排版',layout:referenceLayout(job)?'待确认截图':'待选排版',preview:'待确认样片',final:job.final?'已导出':'成片已清理'}[job.autoCut.phase]))
  : job.status === 'done' && !job.final ? '成片已清理' : statuses[job.status] || job.status;
const jobViewKey = job => [job.id,job.status,job.updated,job.taskClosedAt,directorReady(),state.provider.revision,!!state.taskLifecycle].join('|');

function releaseJobCard(card) {
  if (!card) return;
  card.node.querySelector('.task-codex')?.dispose();
  for (const player of card.node.querySelectorAll('video')) {
    player.disposePreview?.();
    player.pause(); player.removeAttribute('src'); player.load();
  }
  card.node.remove();
}

function renderTaskHistory() {
  if (!taskHistoryDialog.open) return;
  const list = $('task-history-list'), detail = $('task-history-detail'), back = $('back-task-history');
  const recent = state.jobs.filter(job=>job.status === 'done' || job.taskClosedAt && job.status !== 'discarded')
    .sort((a,b)=>taskHistoryTime(b)-taskHistoryTime(a) || b.id.localeCompare(a.id)).slice(0,TASK_HISTORY_LIMIT);
  const count = '最近 '+recent.length+' / '+TASK_HISTORY_LIMIT;
  if ($('task-history-count').textContent !== count) $('task-history-count').textContent = count;
  const selected = state.jobs.find(job=>job.id === taskHistoryId);
  back.hidden = detail.hidden = !selected;
  list.hidden = !!selected || !recent.length;
  $('task-history-empty').hidden = !!selected || !!recent.length;
  if (selected) {
    const key = jobViewKey(selected);
    if (taskHistoryCard?.key !== key) {
      const hadFocus = detail.contains(document.activeElement);
      releaseJobCard(taskHistoryCard);
      taskHistoryCard = {key,...buildJob(selected, {inHistory:true})};
      detail.append(taskHistoryCard.node);
      if (hadFocus) back.focus({preventScroll:true});
    }
    taskHistoryCard.progress?.(selected);
  } else {
    taskHistoryId = null;
    releaseJobCard(taskHistoryCard);
    taskHistoryCard = null;
    const key = JSON.stringify(recent.map(job=>[job.id,job.title,jobStatusLabel(job),taskHistoryTime(job),job.taskClosedAt]));
    if (key !== taskHistoryListKey) {
      const focusedId = list.contains(document.activeElement) ? document.activeElement.dataset.jobId : null;
      list.replaceChildren(...recent.map(job=>{
        const date = new Date(taskHistoryTime(job)*1000);
        const row = el('li'), control = el('button','','task-history-item');
        const time = el('time',taskDate.format(date),'meta');
        time.dateTime = date.toISOString();
        control.type = 'button'; control.dataset.jobId = job.id;
        const summary = el('span','','task-history-summary');
        summary.append(time,el('span',job.taskClosedAt && job.status !== 'done' ? '已关闭 · '+jobStatusLabel(job) : jobStatusLabel(job),'status'));
        control.append(el('strong',job.bookId ? '《'+job.bookTitle+'》 · '+job.title : job.title),summary,icon('chevron-right'));
        control.onclick = () => {
          taskHistoryId = job.id;
          renderTaskHistory();
          detail.parentElement.scrollTop = 0;
          back.focus();
        };
        row.append(control);
        return row;
      }));
      taskHistoryListKey = key;
      if (focusedId) (list.querySelector('[data-job-id="'+focusedId+'"]') || $('close-task-history')).focus({preventScroll:true});
    }
  }
  icons();
}

$('task-history').onclick = () => {
  if (!taskHistoryDialog.open) taskHistoryDialog.showModal();
  renderTaskHistory();
};
$('close-task-history').onclick = () => taskHistoryDialog.close();
$('back-task-history').onclick = () => {
  const id = taskHistoryId;
  taskHistoryId = null;
  renderTaskHistory();
  ($('task-history-list').querySelector('[data-job-id="'+id+'"]') || $('close-task-history')).focus();
};
taskHistoryDialog.addEventListener('close',()=>{
  message('task-history-message');
  releaseJobCard(taskHistoryCard);
  taskHistoryCard = null;
  taskHistoryId = null;
});

function renderJobs() {
  const holder = $('jobs');
  const activeDrafts = new Set(drafts.map(d=>d.job?.id));
  const jobs = state.jobs.filter(j=>!j.bookId && j.status!=='discarded' && (j.status!=='done' || j.autoCut) && !j.taskClosedAt && !activeDrafts.has(j.id)).sort((a,b)=>b.created-a.created);
  const summary = $('queue-summary');
  const running = jobs.filter(job=>job.status==='working' || job.autoCut?.running).length;
  const queued = jobs.filter(job=>job.status==='queued' || (job.autoCut?.pending && !job.autoCut.running)).length;
  const status = state.parallelJobs ? '处理中 '+running+' / '+(state.standardParallelJobs || state.parallelJobs)+' · 排队 '+queued : '';
  summary.hidden = !status;
  if (summary.textContent !== status) summary.textContent = status;
  $('count').textContent = jobs.length;
  renderJobList(holder,jobs,cards);
}

function renderJobList(holder,jobs,cards) {
  const live = new Set(jobs.map(j=>j.id));
  for (const [id, value] of cards) if (!live.has(id)) { releaseJobCard(value); cards.delete(id); }
  if (!jobs.length && !holder.querySelector('.empty')) holder.append(el('p','暂无待处理任务。','empty'));
  if (jobs.length) holder.querySelector('.empty')?.remove();
  let next = holder.firstChild;
  for (const job of jobs) {
    const key = jobViewKey(job);
    let item = cards.get(job.id);
    if (!item || item.key!==key) {
      const built = buildJob(job);
      if (item && item.node === next) next = next.nextSibling;
      releaseJobCard(item);
      item = {key,...built}; cards.set(job.id,item);
    }
    item.progress?.(job);
    if (item.node !== next) holder.insertBefore(item.node,next);
    next = item.node.nextSibling;
  }
  icons();
}
async function refresh(afterPending = false) {
  if (refreshing && afterPending) await refreshing;
  if (refreshing) return refreshing;
  refreshing = (async () => {
    const hadToken = !!state.token;
    try {
      state = await api('/api/state');
    } catch (e) {
      console.error(e);
      $('provider').textContent = '工作台未连接'; $('provider').classList.add('bad');
      $('settings').disabled = false;
      $('queue-summary').hidden = true;
      workspaceNotice('暂时无法连接本机后台，正在自动重连。已导入素材和未发送内容保留。');
      document.dispatchEvent(new Event('workspace-offline'));
      return false;
    }
    const effort = effortLabels[state.provider.reasoningEffort];
    $('provider').textContent = state.provider.host ? (directorReady()?'Codex · ':'API · ')+state.provider.model+(effort ? ' · 推理 '+effort : '') : '本地模式';
    $('provider').title = state.provider.host || '';
    $('provider').classList.remove('bad');
    $('skill-source').textContent = state.skill?.installed ? '本机日常版 · talking-head-shotcraft' : '未找到本机日常版 Skill';
    $('skill-source').title = state.skill?.path || '';
    $('skill-gallery').disabled = !state.skill?.gallery;
    $('final-history').disabled = !state.finalHistory;
    $('task-history').disabled = false;
    $('settings').disabled = false;
    // A task view failure must not be treated as a failed backend connection.
    const failed = [];
    for (const [name,draw] of [
      ['导入素材',hadToken ? updateDraftSelection : renderDrafts],
      ['任务区域',renderJobs],['历史任务',renderTaskHistory],
    ]) {
      try { draw(); }
      catch(e) { console.error(name,e); failed.push(name); }
    }
    workspaceNotice(failed.length ? failed.join('、')+'显示异常，正在重试。其他入口仍可使用，素材和成片未改动。' : '');
    document.dispatchEvent(new Event('workspace-state'));
    return true;
  })();
  try { return await refreshing; } finally { refreshing = null; }
}

function workspaceNotice(text) {
  $('workspace-message').textContent = text;
  $('workspace-notice').hidden = !text;
}
$('retry-workspace').onclick = () => refresh(true);

$('skill-gallery').onclick = async () => {
  message('skill-message');
  if (state.skill?.galleryInline) return openGallery();
  try { await api('/api/skill/gallery', {}); }
  catch (ex) { message('skill-message', ex.message); }
};
$('batch-gallery').onclick = () => openGallery('batch');
$('pick').onclick = $('drop').onclick = () => $('files').click();
$('files').onchange = e => { addFiles(e.target.files); e.target.value = ''; };
$('drop').ondragover = e => { e.preventDefault(); if (!working) $('drop').classList.add('over'); };
$('drop').ondragleave = () => $('drop').classList.remove('over');
$('drop').ondrop = e => { e.preventDefault(); $('drop').classList.remove('over'); if (!working) addFiles(e.dataTransfer.files); };
$('draft-select-all').onchange = ({currentTarget}) => {
  draftChecked.clear();
  if (currentTarget.checked) for (const d of drafts) draftChecked.add(d.num);
  renderDrafts();
};
$('batch-reference').onchange = ({currentTarget}) => {
  const file = references.get(currentTarget.value);
  batchReference = file ? {file} : null;
  renderDrafts();
};
$('batch-ref-file').onclick = () => pickReference(ref => { batchReference = ref; });
$('apply-reference').onclick = () => {
  const items = selectedDrafts();
  if (!items.length) return;
  if (!timesValid(batchReference)) return message('import-message','请检查批量参考片的起止秒数。');
  for (const d of items) d.reference = batchReference ? {...batchReference} : null;
  renderDrafts();
  message('import-message',batchReference ? '已为 '+items.length+' 条素材设置参考片。' : '已清除 '+items.length+' 条素材的参考片。',true);
};
$('submit-codex').onclick = () => queueDrafts(selectedDrafts());
let modelLookup = 0, settingsRevision = null, settingsSession = 0, settingsRequest = null;
function updateProviderControls() {
  const busy = !!settingsRequest;
  $('provider-form').setAttribute('aria-busy', String(busy));
  for (const node of $('provider-form').querySelectorAll('input,select,button')) {
    if (node.id !== 'close-config') node.disabled = busy;
  }
  $('reasoning-effort').disabled = busy || !state.reasoningEffortSupported;
}
function beginSettingsRequest() {
  if (settingsRequest || !$('config').open) return null;
  const request = {session:settingsSession};
  settingsRequest = request;
  updateProviderControls();
  return request;
}
const currentSettingsRequest = request => request === settingsRequest && request.session === settingsSession && $('config').open;
function finishSettingsRequest(request) {
  if (request !== settingsRequest) return;
  settingsRequest = null;
  updateProviderControls();
}
function providerRequestTarget(form, kind) {
  try {
    const url = new URL(form.url);
    if (url.username || url.password || url.search || url.hash) return '';
    let protocol = form.protocol;
    const explicit = url.pathname.replace(/\/$/,'').endsWith('/responses') ? 'responses' : url.pathname.replace(/\/$/,'').endsWith('/chat/completions') ? 'chat' : null;
    url.pathname = url.pathname.replace(/\/+$/,'').replace(/\/(?:chat\/completions|responses|models)$/,'');
    if (url.hostname === 'api.openai.com' && url.pathname === '/') url.pathname = '/v1';
    if (protocol === 'auto') protocol = explicit || (url.hostname === 'api.openai.com' || /codex/i.test(form.model) ? 'responses' : 'chat');
    const suffix = kind === 'models' ? '/models' : kind === 'codex' || protocol === 'responses' ? '/responses' : '/chat/completions';
    url.pathname = url.pathname.replace(/\/$/,'') + suffix;
    return (kind === 'models' ? 'GET ' : 'POST ') + url.href;
  } catch { return ''; }
}
function providerFailure(label, form, error, kind) {
  const target = kind ? providerRequestTarget(form,kind) : '';
  const detail = error.message || '';
  const prefix = detail.startsWith(label+'失败') ? '' : label+'失败。';
  message('config-message',prefix+detail+(target ? ' 请求：'+target : ''));
}
function updateKeyState() {
  const saved = state.provider.baseUrl;
  const sameAddress = saved && providerRequestTarget({url:saved},'models') === providerRequestTarget({url:$('base').value.trim()},'models');
  const hasKey = settingsRevision && settingsRevision === state.provider.revision && sameAddress;
  $('key-state').textContent = hasKey ? '本机加密保存 · 不回显' :
    settingsRevision && !sameAddress ? '地址已更改，请填写该地址的 Key' :
    settingsRevision ? '设置已更新，请重新打开或填写 Key' : '未保存';
  $('key').required = !hasKey;
  $('key').placeholder = hasKey ? '留空沿用已保存的 Key' : '';
}
function resetModelList() {
  modelLookup++;
  $('model-list').replaceChildren();
  $('model-options').hidden = true;
  $('load-models').disabled = !!settingsRequest;
}
const providerForm = () => ({url:$('base').value.trim(),key:$('key').value,model:$('model').value.trim(),protocol:$('protocol').value,
  vision:$('vision').checked,reasoningEffort:$('reasoning-effort').value || null,providerRevision:settingsRevision});
const protocolLabel = protocol => protocol === 'responses' ? 'Responses' : 'Chat Completions';
$('settings').onclick = () => {
  if ($('config').open) return;
  settingsSession++;
  $('base').value = state.provider.baseUrl || state.provider.url || ''; $('model').value = state.provider.model || '';
  $('protocol').value = state.provider.protocolMode || 'auto';
  $('vision').checked = !!state.provider.vision; $('key').value = '';
  $('reasoning-effort').disabled = !state.reasoningEffortSupported;
  $('reasoning-effort').value = state.provider.reasoningEffort || '';
  $('reasoning-update').hidden = !!state.reasoningEffortSupported;
  $('test-codex').hidden = !state.deepCodex;
  settingsRevision = state.provider.revision || null;
  updateKeyState();
  resetModelList();
  updateProviderControls();
  message('config-message',state.providerStorageWarning || ''); $('config').showModal();
};
$('close-config').onclick = () => $('config').close();
$('close-lightbox').onclick = () => $('lightbox').close();
$('config').addEventListener('close',() => {
  settingsSession++;
  settingsRequest = null;
  $('key').value = ''; settingsRevision = null; resetModelList(); updateProviderControls();
});
for (const id of ['base','key']) $(id).addEventListener('input', () => {
  if (id === 'base') updateKeyState();
  resetModelList(); message('config-message');
});
$('model-list').onchange = () => { if ($('model-list').value) $('model').value = $('model-list').value; };
$('load-models').onclick = async () => {
  if (settingsRequest) return;
  if (!$('base').reportValidity() || !$('key').reportValidity()) return;
  resetModelList();
  const lookup = modelLookup;
  const form = providerForm();
  const request = beginSettingsRequest();
  if (!request) return;
  message('config-message','正在获取模型列表…',true);
  try {
    const {url,key,providerRevision} = form;
    const {models} = await api('/api/settings/models',{url,key,providerRevision});
    if (!currentSettingsRequest(request) || lookup !== modelLookup) return;
    if (!models.length) return message('config-message','API 返回的列表为空。仍可手动填写模型 ID。');
    $('model-list').replaceChildren(new Option('选择模型',''), ...models.map(id => new Option(id,id)));
    $('model-list').value = models.includes($('model').value) ? $('model').value : '';
    $('model-options').hidden = false;
    message('config-message','已获取 '+models.length+' 个模型 ID。选好后可测试连接。',true);
  } catch(ex) {
    if (currentSettingsRequest(request) && lookup === modelLookup) providerFailure('获取模型列表',form,ex,'models');
  } finally {
    finishSettingsRequest(request);
  }
};
$('provider-form').onsubmit = async e => {
  e.preventDefault();
  if (settingsRequest) return;
  const test = e.submitter?.value === 'codex' ? 'codex' : e.submitter?.value === 'test';
  if (test && !confirm((test === 'codex' ? '通过本机 Codex 向' : '向')+'当前填写的供应商发一条不含素材的测试消息？可能产生少量费用。')) return;
  const form = providerForm();
  const request = beginSettingsRequest();
  if (!request) return;
  if (test) message('config-message',test === 'codex' ? '正在测试 Codex…' : '正在测试连接…',true);
  try {
    const result = await api('/api/settings',{...form,test});
    if (!test) {
      const refreshed = await refresh(true);
      if (!currentSettingsRequest(request)) return;
      if (refreshed) $('config').close();
      else message('config-message','设置已保存，暂时无法刷新连接状态。',true);
      return;
    }
    if (!currentSettingsRequest(request)) return;
    if (result.codex) message('config-message',form.model+' · Codex / Responses：测试成功，本次填写尚未保存。',true);
    else if (test) {
      const effort = effortLabels[result.reasoningEffort];
      message('config-message',form.model+' · '+protocolLabel(result.protocol)+(effort ? ' · 推理 '+effort : '')+'：测试成功，本次填写尚未保存。',true);
    }
  } catch(ex) {
    if (currentSettingsRequest(request)) providerFailure(test === 'codex' ? 'Codex 测试' : test ? '连接测试' : '保存设置',form,ex,test ? test === 'codex' ? 'codex' : 'test' : null);
  }
  finally { finishSettingsRequest(request); }
};
$('clear-api').onclick = async () => {
  const request = beginSettingsRequest();
  if (!request) return;
  try {
    await api('/api/settings',{clear:true}); await refresh(true);
    if (currentSettingsRequest(request)) $('config').close();
  }
  catch(ex) { if (currentSettingsRequest(request)) message('config-message',ex.message); }
  finally { finishSettingsRequest(request); }
};
for (const [id,name] of Object.entries({'drop-icon':'upload','settings':'settings-2','skill-gallery':'images','apply-reference':'list-plus','batch-ref-file':'film','pick':'folder-open','submit-codex':'list-plus','clear-api':'unlink','load-models':'list','close-config':'x','close-lightbox':'x'})) $(id).prepend(icon(name));
for (const [id,name] of [['task-history','clipboard-list'],['close-task-history','x'],['back-task-history','arrow-left'],['retry-workspace','refresh-cw']]) $(id).prepend(icon(name));
function startWorkspace() {
  mountStudioHome(); showStudioPage(); refresh(); setInterval(refresh,1800);
}
// Later deferred scripts provide the task, history and gallery components.
if (document.readyState === 'complete') startWorkspace();
else document.addEventListener('DOMContentLoaded',startWorkspace,{once:true});
setInterval(() => {
  const now = Date.now()/1000;
  for (const job of state.jobs) if (jobActive(job)) {
    cards.get(job.id)?.progress?.(job, now);
    if (job.id === taskHistoryId) taskHistoryCard?.progress?.(job, now);
  }
},1000);
