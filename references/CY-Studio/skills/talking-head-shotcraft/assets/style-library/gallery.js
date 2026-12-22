'use strict';

const {groups, entries} = window.SHOTCRAFT_CATALOG;
const kinds = {all:'全部', style:'整片风格', effect:'单段动效', reference:'风格参考', engine:'动画工具'};
const pageSize = 24;
const get = id => document.getElementById(id);
const query = get('query');
const library = get('library');
const playable = get('playable');
const modes = get('modes');
const grid = get('grid');
const dialog = get('detail');
const media = get('media');
const more = get('more');
let activeKind = 'all';
let limit = pageSize;

function element(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text) node.textContent = text;
  return node;
}

function icon(name) {
  const node = document.createElement('i');
  node.dataset.lucide = name;
  node.setAttribute('aria-hidden', 'true');
  return node;
}

function addThumbnails(entry, card) {
  const frame = element('span', 'thumb');
  if (entry.poster) {
    const image = element('img');
    image.loading = 'lazy';
    image.alt = '';
    image.src = entry.poster;
    image.addEventListener('error', () => image.replaceWith(icon('image-off')));
    frame.append(image);
  } else {
    const file = icon('panels-top-left');
    file.className = 'file-icon';
    frame.append(file);
  }
  if (entry.preview) {
    const play = element('span', 'play-icon');
    play.append(icon('play'));
    frame.append(play);
  }
  card.append(frame);
}

const normalized = text => (text || '').normalize('NFKC').trim().toLowerCase();
const searchable = entries.map(entry => ({...entry, search:normalized([
  entry.id, entry.name, entry.family, entry.note, entry.aliases, groups[entry.library],
].filter(Boolean).join(' '))}));

function render() {
  const words = normalized(query.value).split(/\s+/).filter(Boolean);
  const results = searchable.filter(entry => (
    (activeKind === 'all' || entry.kind === activeKind) &&
    (library.value === 'all' || entry.library === library.value) &&
    (!playable.checked || entry.preview) &&
    words.every(word => entry.search.includes(word))
  ));
  const visible = results.slice(0, limit);
  grid.replaceChildren();
  get('results').textContent = `${results.length.toLocaleString('zh-CN')} 项`;
  for (const entry of visible) {
    const card = element('button', 'item');
    card.type = 'button';
    card.dataset.id = entry.id;
    addThumbnails(entry, card);
    const info = element('span', 'item-text');
    info.append(element('span', 'item-title', entry.name),
      element('span', 'meta', [groups[entry.library], entry.family].filter(Boolean).join(' · ')),
      element('span', 'code', entry.id));
    card.append(info);
    card.addEventListener('click', () => showEntry(entry));
    grid.append(card);
  }
  if (!results.length) grid.append(element('p', 'empty', '未找到匹配的条目。'));
  more.hidden = visible.length === results.length;
  window.lucide?.createIcons();
}

function showEntry(entry) {
  get('item-id').textContent = entry.id;
  get('item-title').textContent = entry.name;
  get('item-meta').textContent = [groups[entry.library], kinds[entry.kind], entry.family, entry.legacy && '旧版兼容'].filter(Boolean).join(' · ');
  get('item-note').textContent = entry.note || '';
  get('copy-status').textContent = '';
  media.replaceChildren();
  if (entry.preview) {
    const video = document.createElement('video');
    video.src = entry.preview;
    video.controls = true;
    video.playsInline = true;
    video.preload = 'metadata';
    if (entry.poster) video.poster = entry.poster;
    video.addEventListener('error', () => media.replaceChildren(element('p', 'meta', '本机视频暂时无法播放。')));
    media.append(video);
  } else if (entry.poster) {
    const image = document.createElement('img');
    image.src = entry.poster;
    image.alt = `${entry.name}的参考画面`;
    image.addEventListener('error', () => media.replaceChildren(element('p', 'meta', '本机参考图暂时无法打开。')));
    media.append(image);
  }
  const actions = get('actions');
  const copy = element('button', 'action primary', '复制编号');
  copy.prepend(icon('copy'));
  copy.addEventListener('click', async () => {
    const status = get('copy-status');
    try {
      await navigator.clipboard.writeText(entry.id);
      status.textContent = `已复制 ${entry.id}`;
    } catch {
      const range = document.createRange();
      range.selectNodeContents(get('item-id'));
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      status.textContent = document.execCommand('copy') ? `已复制 ${entry.id}` : '已选中编号，可手动复制。';
    }
  });
  actions.replaceChildren(copy);
  for (const [href, label, symbol] of [[entry.source, '来源文件', 'file-text'], [entry.guide, '参考说明', 'book-open']]) {
    if (!href) continue;
    const link = element('a', 'action', label);
    link.href = href;
    link.target = '_blank';
    link.rel = 'noopener';
    link.prepend(icon(symbol));
    actions.append(link);
  }
  dialog.showModal();
  window.lucide?.createIcons();
}

function resetPage() {
  limit = pageSize;
  render();
}

for (const [kind, label] of Object.entries(kinds)) {
  const button = element('button', '', label);
  button.type = 'button';
  button.setAttribute('aria-pressed', String(kind === activeKind));
  button.addEventListener('click', () => {
    activeKind = kind;
    for (const child of modes.children) child.setAttribute('aria-pressed', String(child === button));
    resetPage();
  });
  modes.append(button);
}
library.add(new Option('全部来源', 'all'));
for (const [key, name] of Object.entries(groups)) library.add(new Option(name, key));
get('total').textContent = `${Object.keys(groups).length} 个来源 · ${entries.length.toLocaleString('zh-CN')} 个条目`;
query.addEventListener('input', resetPage);
library.addEventListener('change', resetPage);
playable.addEventListener('change', resetPage);
more.addEventListener('click', () => { limit += pageSize; render(); });
get('close').addEventListener('click', () => dialog.close());
dialog.addEventListener('close', () => media.replaceChildren());
const linkedStyle = new URLSearchParams(location.search).get('style');
const linkedEntry = linkedStyle && entries.find(entry => normalized(entry.id) === normalized(linkedStyle));
if (linkedEntry) query.value = linkedEntry.id;
render();
if (linkedEntry) showEntry(linkedEntry);
