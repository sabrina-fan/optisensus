'use strict';

const galleryPage = 24;
const galleryKinds = {style:'整片风格',effect:'单段动效',reference:'风格参考',engine:'动画工具'};
const galleryOrigins = {source:'原库样片',official:'原库样片',native:'原组件渲染',adapted:'旧版近似演示',
  catalog:'图鉴示例', 'hub-example':'本地演示'};
const galleryCover = e => e.poster || e.casePoster || e.appliedPoster;
const galleryAvailability = e => [e.template && '旧版模板',e.effect && '旧版动效资料',
  e.casePreview && '案例口播样片',e.preview && galleryOrigins[e.previewSource],e.coverSource==='illustration' && '示意封面'].filter(Boolean);
let galleryItems = [], galleryGroups = {}, caseProgress = {}, galleryLimit = galleryPage, galleryTarget, galleryRequest = 0;
const galleryBoth = id => !id ? [] : id === 'batch' ? selectedDrafts() : drafts.filter(d => d.num === id);
const galleryJob = () => galleryTarget?.jobId;
const normGallery = value => String(value || '').normalize('NFKC').trim().toLowerCase();

async function openGallery(target, styleId) {
  const dialog = $('gallery');
  galleryTarget = target ?? (drafts.length ? 'batch' : 'import');
  galleryItems = [];
  galleryLimit = galleryPage;
  $('gallery-search').value = styleId || '';
  $('gallery-mode').value = galleryJob() ? (galleryTarget.mode || 'codex') : target == null ? 'reference' : 'all';
  $('gallery-filters').hidden = true;
  $('gallery-grid').replaceChildren();
  $('gallery-more').hidden = true;
  $('gallery-count').textContent = '读取本机图鉴…';
  const items = galleryBoth(galleryTarget);
  $('gallery-scope').hidden = false;
  $('gallery-scope').textContent = galleryTarget?.onChoose ? galleryTarget.title : galleryJob() ? '当前任务：'+galleryTarget.title : galleryTarget === 'import' ? '下次导入' : galleryTarget === 'batch' ?
    (items.length ? '应用到已勾选的 '+items.length+' 条素材' : '未勾选素材') : items[0]?.video.name || '';
  if (!dialog.open) dialog.showModal();
  const request = ++galleryRequest;
  try {
    const {entries,groups,caseProgress:progress} = await api('/api/gallery');
    if (!dialog.open || request !== galleryRequest) return;
    galleryGroups = groups;
    caseProgress = progress || {};
    galleryItems = entries.map(e => ({...e,search:normGallery([e.name,e.id,e.family,e.note,e.aliases,groups[e.library],galleryKinds[e.kind]].filter(Boolean).join(' '))}));
    $('gallery-library').replaceChildren(new Option('全部来源','all'), ...Object.entries(groups).map(([key,label]) => new Option(label,key)));
    $('gallery-library').value = 'all';
    $('gallery-filters').hidden = false;
    renderGallery(true);
    const entry = styleId && galleryItems.find(e => normGallery(e.id) === normGallery(styleId));
    if (entry) openGalleryEntry(entry);
  } catch (ex) {
    if (dialog.open && request === galleryRequest) $('gallery-count').textContent = ex.message;
  }
}

function renderGallery(reset = false) {
  if (reset) galleryLimit = galleryPage;
  const words = normGallery($('gallery-search').value).split(/\s+/).filter(Boolean);
  const library = $('gallery-library').value, mode = $('gallery-mode').value;
  const entries = galleryItems.filter(e => (library === 'all' || library === e.library) &&
    (mode === 'all' || (mode === 'case' && e.casePreview) || (mode === 'codex' && e.codexStyle) || (mode === 'template' && e.template) || (mode === 'effect' && e.effect) ||
      (mode === 'reference' && e.referenceAllowed) || (mode === 'adapted' && e.preview && !e.referenceAllowed) ||
      (mode === 'poster' && e.poster && !e.preview && !e.template && !e.effect) || (mode === 'guide' && !e.poster && !e.preview && !e.template && !e.effect)) &&
    words.every(word => e.search.includes(word)));
  const grid = $('gallery-grid');
  const start = reset ? 0 : grid.querySelectorAll('.gallery-card').length;
  if (reset) grid.replaceChildren();
  for (const e of entries.slice(start,galleryLimit)) {
    const tile = el('button','','gallery-card');
    tile.type = 'button'; tile.dataset.id = e.id;
    const frame = el('span','','gallery-poster');
    frame.append(icon(galleryCover(e) ? 'image' : 'panels-top-left'));
    if (galleryCover(e)) {
      const im = el('img'); im.src = (mode === 'case' && e.casePoster) || galleryCover(e); im.alt = ''; im.loading = 'lazy';
      im.onerror = () => im.remove(); frame.append(im);
    }
    if (e.preview || e.casePreview) {
      const play = el('span','','gallery-play'); play.append(icon('play')); frame.append(play);
    }
    const copy = el('span','','gallery-copy');
    const labels = galleryAvailability(e);
    if (!labels.length) labels.push(e.poster ? '仅封面 · 不可套用' : '仅资料');
    copy.append(el('strong',e.name),el('span',[galleryGroups[e.library],...labels].filter(Boolean).join(' · '),'meta'),el('code',e.id));
    tile.append(frame,copy); tile.onclick = () => openGalleryEntry(e);
    grid.append(tile);
  }
  if (!entries.length) grid.append(el('p','未找到匹配条目。','empty'));
  const batch = library==='all' ? Object.values(caseProgress) : caseProgress[library] ? [caseProgress[library]] : [];
  const progress = mode==='case' && batch.length ? '案例进度 '+batch.reduce((n,x)=>n+x.rendered,0)+' / '+batch.reduce((n,x)=>n+x.total,0) : '';
  $('gallery-count').textContent = [entries.length+' 项', progress || entries.filter(e=>e.casePreview).length+' 个案例口播', entries.filter(e=>e.referenceAllowed).length+' 个原库参考'].join(' · ');
  $('gallery-more').hidden = entries.length <= galleryLimit;
  if (reset) $('gallery-scroll').scrollTop = 0;
  icons();
}

function openGalleryEntry(entry) {
  $('gallery-name').textContent = entry.name;
  const available = galleryAvailability(entry);
  $('gallery-id').textContent = [entry.id,galleryKinds[entry.kind],entry.family,...(available.length ? available : ['仅供浏览'])].filter(Boolean).join(' · ');
  $('gallery-note').textContent = [entry.hasLegacyImplementation && '与原库同名的旧版适配不再用于新任务。',entry.previewSource==='adapted' &&
    '这段是旧版近似演示，并非原库样片。',entry.note].filter(Boolean).join(' ');
  $('gallery-note').hidden = !$('gallery-note').textContent;
  const media = $('gallery-media');
  media.replaceChildren();
  media.hidden = !entry.casePreview && !entry.preview && !galleryCover(entry);
  if (entry.casePreview) {
    const video=el('video'); video.controls=true; video.playsInline=true; video.preload='none';
    if (entry.casePoster) video.poster=entry.casePoster;
    video.onerror=()=>video.replaceWith(el('p','案例样片无法播放。','message'));
    media.append(el('h3','案例口播样片'),video);
    video.src=entry.casePreview;
    if (entry.caseNote) media.append(el('p',entry.caseNote,'meta'));
  }
  if (entry.preview) {
    const video = el('video'); video.controls = true; video.playsInline = true; video.preload = 'metadata';
    if (entry.poster && entry.coverSource !== 'illustration') video.poster = entry.poster;
    video.onerror = () => video.replaceWith(el('p','样片无法播放。','message'));
    if (entry.casePreview) media.append(el('h3',galleryOrigins[entry.previewSource] || '图鉴示例'));
    media.append(video);
    video.src = entry.preview;
  } else if (!entry.casePreview && galleryCover(entry)) {
    const poster = el('img'); poster.alt = entry.name; poster.src = galleryCover(entry);
    poster.onerror = () => media.replaceChildren(el('p','封面无法打开。','message'));
    media.append(poster);
  }
  const actions = $('gallery-actions');
  actions.replaceChildren();
  const nextImport = galleryTarget === 'import';
  const jobId = galleryJob();
  if (jobId) {
    const job = state.jobs.find(j => j.id === jobId);
    if (galleryTarget.mode === 'codex' && entry.codexStyle && job) {
      const error=el('p','','message'); error.role='status';
      actions.append(button(job.codexStyle===entry.id ? '已绑定此风格' : '绑定到当前任务 Codex','link',async e=>{
        const control=e.currentTarget;
        control.disabled=true;
        try {
          await jobApi(job,'codex-style',{style:entry.id});
          $('gallery-detail').close(); $('gallery').close(); await refresh(true);
        } catch(ex) { error.textContent=ex.message; }
        finally { control.disabled=false; }
      },'primary'),error);
    }
  } else if (galleryTarget?.onChoose || (!working && (nextImport || galleryBoth(galleryTarget).length))) {
    if (entry.codexStyle) actions.append(button(nextImport ? '下次导入绑定 Codex' : '绑定 Codex 风格','link',() => applyGalleryEntry(entry,'codex'),'primary'));
    if (entry.referenceAllowed) actions.append(button(nextImport ? '下次导入用作参考片' : '用样片作参考','film',() => applyGalleryEntry(entry,'preview'),entry.codexStyle ? '' : 'primary'));
  }
  actions.append(button('复制编号','copy',async e => {
    const b = e.currentTarget;
    try { await navigator.clipboard.writeText(entry.id); b.lastChild.textContent = '已复制'; }
    catch { b.lastChild.textContent = '无法复制'; }
  }));
  $('gallery-detail').showModal(); icons();
}

function applyGalleryEntry(entry, mode) {
  if (galleryTarget?.onChoose) {
    galleryTarget.onChoose(entry,mode);
    $('gallery-detail').close(); $('gallery').close();
    return;
  }
  const nextImport = galleryTarget === 'import';
  const items = galleryBoth(galleryTarget);
  if (working || (!nextImport && !items.length)) return;
  if (mode === 'codex') {
    if (!entry.codexStyle) return;
    const style = {id:entry.id,name:entry.name};
    if (nextImport) importCodexStyle = style;
    for (const d of items) d.codexStyle = style;
  } else {
    if (!entry.referenceAllowed) return;
    const file = {galleryId:entry.id,name:'图鉴 · '+entry.name};
    references.set(fileId(file),file);
    if (nextImport) importReference = {file};
    for (const d of items) d.reference = {file};
    if (galleryTarget === 'batch') batchReference = {file};
  }
  $('gallery-detail').close(); $('gallery').close();
  renderDrafts();
  if (nextImport) $('pick').focus();
  else if (galleryTarget === 'batch') $('batch-gallery').focus();
  else [...$('drafts').querySelectorAll('button')].find(b=>b.getAttribute('aria-label') === '从图鉴选 '+items[0].video.name)?.focus();
  message('import-message',(nextImport ? '下次导入将使用 ' : '已为 '+items.length+' 条素材设置')+
    (mode === 'codex' ? 'Codex 风格：' : '参考片：')+entry.name,true);
}

$('gallery-search').oninput = () => renderGallery(true);
for (const id of ['gallery-library','gallery-mode']) $(id).onchange = () => renderGallery(true);
$('gallery-more').onclick = () => { galleryLimit += galleryPage; renderGallery(); };
$('close-gallery').onclick = () => $('gallery').close();
$('close-gallery-detail').onclick = () => $('gallery-detail').close();
$('gallery-detail').addEventListener('close',() => $('gallery-media').replaceChildren());
for (const [id,name] of [['close-gallery','x'],['close-gallery-detail','x'],['batch-gallery','images'],['gallery-more','chevrons-down']]) $(id).prepend(icon(name));
icons();
const galleryParams = new URLSearchParams(location.search);
if (galleryParams.has('gallery')) openGallery(undefined, galleryParams.get('style'));
