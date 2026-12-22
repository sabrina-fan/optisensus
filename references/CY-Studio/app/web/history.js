'use strict';

const historyDialog = $('history-dialog');
const historyTable = historyDialog.querySelector('table');
const historyDay = new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'long',day:'numeric',weekday:'short'});
const historyClock = new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const historyDeadline = new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
let historyRequest = 0, historyTimer, historyOffsets = [], historyNext = null;
let showingDeleted = false, historyMutation = false;

let historyBook = null;
function openHistory(target) {
  historyBook = target?.onChoose ? target : null;
  const menu = $('history-target');
  const presets = [new Option('下次导入','import')];
  if (selectedDrafts().length) presets.push(new Option('已勾选的 '+selectedDrafts().length+' 条素材','batch'));
  for (const draft of drafts) presets.push(new Option(draft.video.name,String(draft.num)));
  if (historyBook) {
    presets.splice(0,presets.length,new Option(historyBook.title,'book'));
    target='book';
  }
  menu.replaceChildren(...presets);
  menu.value = String(target ?? (selectedDrafts().length ? 'batch' : 'import'));
  if (!menu.value) menu.value = 'import';
  $('history-search').value = '';
  $('history-deleted').hidden = !state.finalHistoryDelete;
  showingDeleted = false;
  $('history-deleted').setAttribute('aria-pressed','false');
  menu.hidden = false;
  $('history-message').textContent = '';
  historyOffsets = [0];
  if (!historyDialog.open) historyDialog.showModal();
  loadHistory();
}

function applyHistory(entry) {
  if (working || historyMutation || !state.token) return;
  const target = $('history-target').value;
  const items = target === 'batch' ? selectedDrafts() : drafts.filter(d => String(d.num) === target);
  if (target === 'book' && historyBook) {
    historyBook.onChoose({history:{jobId:entry.jobId,file:entry.file},name:'历史成片 · '+entry.title+' V'+entry.version});
    historyDialog.close();
    return;
  }
  if (target !== 'import' && !items.length) {
    $('history-status').textContent = '没有可应用的素材，请重新选择。';
    return;
  }
  const file = {history:{jobId:entry.jobId,file:entry.file}, name:'历史成片 · '+entry.title+' V'+entry.version};
  references.set(fileId(file),file);
  if (target === 'import') importReference = {file};
  if (target === 'batch') batchReference = {file};
  for (const draft of items) draft.reference = {file};
  historyDialog.close();
  renderDrafts();
  message('import-message', target === 'import' ? '' : '已为 '+items.length+' 条素材设置参考片：'+entry.title+' V'+entry.version,true);
  if (target === 'batch') $('batch-history').focus();
  else if (target === 'import') $('final-history').focus();
  else [...$('drafts').querySelectorAll('button')].find(b=>b.getAttribute('aria-label') === '从历史成片选参考片 '+items[0].video.name)?.focus();
}

async function setHistoryDeleted(entry, deleted, control) {
  if (historyMutation) return;
  const label = entry.title+' V'+entry.version;
  const days = state.historyRetentionDays;
  const policy = days ? '可在「已删除」中恢复，满 '+days+' 天后会永久删除该版本的 MP4。' : '可在「已删除」中恢复。';
  if (deleted && !confirm('从历史成片中删除「'+label+'」？'+policy)) return;
  historyMutation = true;
  control.disabled = true;
  const status = $('history-message');
  status.textContent = '';
  try {
    await api('/api/history/'+entry.jobId+'/'+entry.file+'/visibility',{deleted});
    if (deleted) {
      const id = fileId({history:{jobId:entry.jobId,file:entry.file}});
      references.delete(id);
      const same = ref => ref && fileId(ref.file) === id;
      if (same(importReference)) importReference = null;
      if (same(batchReference)) batchReference = null;
      for (const draft of drafts) if (same(draft.reference)) draft.reference = null;
      renderDrafts();
    }
    if (historyDialog.open) {
      await loadHistory();
      $('history-deleted').focus();
      status.textContent = (deleted?'已删除「':'已恢复「')+label+'」。';
    }
  } catch (error) {
    if (historyDialog.open) status.textContent = error.message;
  } finally {
    historyMutation = false;
    control.disabled = false;
  }
}

function historyRow(entry) {
  const row = el('tr','','history-entry');
  const label = entry.title+' V'+entry.version;
  const videoCell = el('td','','history-video');
  const player = el('video');
  player.controls = true; player.preload = 'metadata'; player.playsInline = true;
  player.src = media({id:entry.jobId},entry.file);
  player.setAttribute('aria-label','播放 '+label);
  player.onplay = () => historyTable.querySelectorAll('video').forEach(other => { if (other !== player) other.pause(); });
  const playbackError = el('p','无法播放该视频。','message'); playbackError.hidden = true;
  player.onerror = () => { playbackError.hidden = false; };
  const info = el('div','','history-video-info');
  const stamp = el('time',historyClock.format(entry.time*1000),'meta'); stamp.dateTime = new Date(entry.time*1000).toISOString();
  const name = el('strong',entry.title);
  const version = el('div','V'+entry.version+(entry.current ? ' · 当前版' : ''),'meta');
  info.append(name,version,stamp);
  videoCell.append(player,info,playbackError);
  const styleCell = el('td','','history-style');
  styleCell.append(el('span',entry.style,'history-style-label'));
  const scriptCell = el('td','','history-script');
  if (!entry.textSource) {
    scriptCell.append(el('p','暂无文案','meta'));
  } else {
    const copy = el('p',entry.excerpt+(entry.hasMoreText?'…':''),'history-excerpt');
    scriptCell.append(el('p',entry.textSource,'meta'),copy);
    if (entry.hasMoreText) {
      const read = button('展开文案','file-text',async ()=>{
        if (read.getAttribute('aria-expanded') === 'true') {
          copy.textContent = entry.excerpt+'…';
          read.lastChild.textContent = '展开文案'; read.setAttribute('aria-expanded','false');
          return;
        }
        read.disabled = true;
        error.textContent = '';
        try {
          const {text} = await api('/api/history/'+entry.jobId+'/'+entry.file+'/script');
          copy.textContent = text;
          read.lastChild.textContent = '收起文案'; read.setAttribute('aria-expanded','true');
        } catch (err) { error.textContent = err.message; }
        finally { read.disabled = false; }
      },'history-read');
      read.setAttribute('aria-expanded','false');
      const error = el('p','','message'); error.role = 'status';
      scriptCell.append(read,error);
    }
  }
  const actions = el('td','','history-actions');
  if (showingDeleted) {
    const restore = button('恢复','rotate-ccw',e=>setHistoryDeleted(entry,false,e.currentTarget));
    if (entry.expiresAt) {
      const expires = new Date(entry.expiresAt*1000);
      restore.disabled = expires.getTime() <= Date.now();
      const deadline = el('time',restore.disabled ? '已到期，等待清理' : historyDeadline.format(expires)+' 到期','meta history-expiry');
      deadline.dateTime = expires.toISOString();
      actions.append(restore,deadline);
    } else actions.append(restore);
  } else {
    actions.append(button('用作参考','film',()=>applyHistory(entry),'history-use'),link({id:entry.jobId},entry.file,'下载'));
    if (state.finalHistoryDelete) actions.append(button('删除','trash-2',e=>setHistoryDeleted(entry,true,e.currentTarget),'history-remove'));
  }
  row.append(videoCell,styleCell,scriptCell,actions);
  return row;
}

function clearHistoryTable() {
  for (const player of historyTable.querySelectorAll('video')) {
    player.pause(); player.removeAttribute('src'); player.load();
  }
  for (const body of [...historyTable.tBodies]) body.remove();
}

async function loadHistory() {
  const request = ++historyRequest;
  const offset = historyOffsets.at(-1);
  const search = $('history-search').value.trim();
  const scroll = $('history-scroll'), empty = $('history-empty');
  $('history-next').disabled = $('history-prev').disabled = true;
  scroll.setAttribute('aria-busy','true');
  try {
    const params = new URLSearchParams({q:search,offset:String(offset)});
    if (showingDeleted) params.set('deleted','1');
    const {entries,total,nextOffset} = await api('/api/history?'+params);
    if (!historyDialog.open || request !== historyRequest) return;
    if (!entries.length && offset > 0) {
      historyOffsets.pop();
      return await loadHistory();
    }
    clearHistoryTable();
    historyTable.hidden = !entries.length;
    empty.hidden = !!entries.length;
    if (!entries.length) empty.textContent = search ? '没有匹配的成片。' : showingDeleted ? '没有已删除的成片。' : '没有可显示的成片。';
    let day, body;
    for (const entry of entries) {
      const nextDay = historyDay.format(entry.time*1000);
      if (nextDay !== day) {
        day = nextDay; body = historyTable.createTBody();
        const date = el('th',day); date.scope = 'rowgroup'; date.colSpan = 4;
        const divider = el('tr','','history-date'); divider.append(date); body.append(divider);
      }
      body.append(historyRow(entry));
    }
    historyNext = nextOffset;
    $('history-status').textContent = (entries.length ? (offset+1)+'–'+(offset+entries.length)+' / ' : '')+total+' 个版本';
    $('history-next').disabled = nextOffset == null;
    $('history-prev').disabled = historyOffsets.length < 2;
    scroll.scrollTop = 0;
    icons();
  } catch (error) {
    if (request === historyRequest) {
      clearHistoryTable(); historyTable.hidden = true; empty.hidden = false;
      empty.textContent = error.message;
      $('history-status').textContent = '';
      $('history-prev').disabled = historyOffsets.length < 2;
    }
  } finally {
    if (request === historyRequest) scroll.setAttribute('aria-busy','false');
  }
}

$('final-history').onclick = () => openHistory();
$('batch-history').onclick = () => openHistory('batch');
$('close-history').onclick = () => historyDialog.close();
$('history-deleted').onclick = () => {
  clearTimeout(historyTimer);
  showingDeleted = !showingDeleted;
  $('history-deleted').setAttribute('aria-pressed',String(showingDeleted));
  $('history-target').hidden = showingDeleted;
  $('history-message').textContent = '';
  historyOffsets = [0];
  clearHistoryTable();
  historyTable.hidden = $('history-empty').hidden = true;
  loadHistory();
};
$('history-search').oninput = () => {
  clearTimeout(historyTimer);
  ++historyRequest;
  historyOffsets = [0];
  $('history-next').disabled = $('history-prev').disabled = true;
  historyTimer = setTimeout(loadHistory,180);
};
$('history-next').onclick = () => { if (historyNext != null) { historyOffsets.push(historyNext); loadHistory(); } };
$('history-prev').onclick = () => { if (historyOffsets.length > 1) { historyOffsets.pop(); loadHistory(); } };
historyDialog.addEventListener('close',()=>{
  clearTimeout(historyTimer); ++historyRequest;
  clearHistoryTable();
  historyTable.hidden = $('history-empty').hidden = true;
  $('history-status').textContent = '';
});
for (const [id,name] of [['final-history','history'],['batch-history','history'],['close-history','x'],['history-deleted','trash-2'],['history-prev','chevron-left'],['history-next','chevron-right']]) $(id).prepend(icon(name));
icons();
