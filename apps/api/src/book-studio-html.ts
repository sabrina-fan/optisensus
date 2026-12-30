import { cueLayerSource } from './book-studio-cue-layer.js'
import { creationLayoutCss } from './books/creation-layouts.ts'
import type { PageSlot } from './book-studio-pages.js'
import { referenceStyles } from './book-studio-reference-template.js'
import type { StudioCaption, StudioPalette, StudioScene } from './books/studio.js'

export type BookHtmlInput = {
  slots?: readonly PageSlot[]
  title: string
  variant?: 0 | 1 | 2
  scenes: readonly StudioScene[]
  captions: readonly StudioCaption[]
  frames: number
  fps: number
  width: number
  height: number
  palette: Omit<StudioPalette, 'option' | 'label'>
}

function scriptJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</gu, '\\u003c')
    .replace(/>/gu, '\\u003e')
    .replace(/&/gu, '\\u0026')
    .replace(/\u2028/gu, '\\u2028')
    .replace(/\u2029/gu, '\\u2029')
}

const paperSource = `
const paperImages = new Map();
async function installBookPage(number, bytes) {
  const image = new Image();
  image.src = 'data:image/jpeg;base64,' + bytes;
  image.alt = '书页 P' + number;
  await image.decode();
  paperImages.set(number, image);
}
function showPaper(root, slot) {
  const host = document.getElementById('paper');
  root.dataset.paper = slot ? (slot.full ? 'full' : 'inset') : 'none';
  const badge = document.getElementById('scene-page');
  badge.hidden = !slot;
  if (!slot) {
    host.replaceChildren();
    return;
  }
  badge.textContent = '书页 P' + slot.page;
  const image = paperImages.get(slot.page);
  if (!image) throw new Error('缺少书页');
  if (slot.behind !== undefined && slot.behind !== slot.page) {
    const cover = paperImages.get(slot.behind);
    if (!cover) throw new Error('缺少封面');
    if (host.firstChild !== cover || host.lastChild !== image) host.replaceChildren(cover, image);
  } else if (host.firstChild !== image || host.childElementCount !== 1) host.replaceChildren(image);
}
`
function renderFunctionSource(): string {
  return `
${paperSource}
${cueLayerSource}
function renderBookFrame(frame) {
  var data = window.__BOOK_STUDIO__;
  var scenes = data.scenes;
  var root = document.getElementById('book-root');
  var index = -1;
  for (var i = 0; i < scenes.length; i += 1) {
    if (frame >= scenes[i].from && frame < scenes[i].to) { index = i; break; }
  }
  if (index < 0) index = scenes.length > 0 && frame >= scenes[scenes.length - 1].to ? scenes.length - 1 : 0;
  var scene = scenes[index] || { id: 'scene-1', from: 0, to: data.frames, title: data.title, text: '', tokens: [], motion: 'type-reveal', page: 1 };
  var progress = Math.max(0, Math.min(1, (frame - scene.from) / Math.max(1, scene.to - scene.from)));
  root.dataset.motion = scene.motion;
  root.style.setProperty('--progress', String(progress));
  document.getElementById('scene-index').textContent = String(index + 1).padStart(2, '0') + ' / ' + String(Math.max(1, scenes.length)).padStart(2, '0');
  document.getElementById('scene-title').textContent = scene.title || data.title;
  document.getElementById('scene-body').textContent = scene.text || '';
  if (scene.footage && window.liveFrame) {
    root.dataset.paper = 'live';
    document.getElementById('scene-page').hidden = true;
    document.getElementById('paper').replaceChildren(window.liveFrame);
  } else showPaper(root, data.slots[index]);
  document.getElementById('motion-badge').textContent = scene.motion || 'type-reveal';
  var tokenHost = document.getElementById('scene-tokens');
  tokenHost.innerHTML = '';
  var tokens = Array.isArray(scene.tokens) ? scene.tokens : [];
  for (var t = 0; t < tokens.length; t += 1) {
    var chip = document.createElement('span');
    chip.className = 'token';
    chip.textContent = tokens[t];
    chip.style.animationDelay = String(t * 90) + 'ms';
    tokenHost.appendChild(chip);
  }
  var caption = '';
  for (var c = 0; c < data.captions.length; c += 1) {
    var item = data.captions[c];
    if (frame >= item.from && frame < item.to) { caption = item.text; }
    else if (item.from <= frame) { caption = item.text; }
  }
  document.getElementById('caption-text').textContent = caption;
  paintCue(scene.motionCue, frame-scene.from, scene.to-scene.from);
  document.getElementById('progress-fill').style.width = String(Math.round(progress * 100)) + '%';
}
window.renderBookFrame = renderBookFrame;
`
}

function bookStyles(input: BookHtmlInput): string {
  return `  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: ${input.width}px; height: ${input.height}px; overflow: hidden; background: ${input.palette.bg}; }
  body { font-family: "PingFang SC", "Hiragino Sans GB", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif; color: ${input.palette.ink}; }
  #book-root { position: relative; width: ${input.width}px; height: ${input.height}px; overflow: hidden; background: ${input.palette.bg}; color: ${input.palette.ink}; }
  .backdrop { position: absolute; inset: 0; background: radial-gradient(circle at 86% 12%, ${input.palette.accent}33 0, transparent 44%), radial-gradient(circle at 8% 88%, ${input.palette.accent}22 0, transparent 40%); }
  .frame { position: absolute; inset: 72px 64px 92px; display: flex; flex-direction: column; gap: 28px; }
  .topline { display: flex; align-items: center; justify-content: space-between; font-size: 30px; letter-spacing: 2px; opacity: 0.75; }
  .page-badge { border: 3px solid ${input.palette.ink}; border-radius: 999px; padding: 10px 26px; font-weight: 700; }
  .card { flex: 1; background: ${input.palette.paper}; border-radius: 44px; padding: 56px 52px; display: flex; flex-direction: column; gap: 28px; box-shadow: 0 30px 90px rgba(0,0,0,0.14); border: 2px solid ${input.palette.accent}44; }
  .eyebrow { font-size: 28px; font-weight: 700; color: ${input.palette.accent}; letter-spacing: 3px; }
  #scene-title { font-size: 78px; line-height: 1.18; font-weight: 800; letter-spacing: 1px; }
  #scene-tokens { display: flex; flex-wrap: wrap; gap: 16px; min-height: 70px; }
  .token { background: ${input.palette.accent}1f; color: ${input.palette.ink}; border: 2px solid ${input.palette.accent}66; border-radius: 18px; padding: 12px 22px; font-size: 31px; font-weight: 600; }
  #scene-body { font-size: 42px; line-height: 1.6; font-weight: 500; opacity: 0.92; }
  .caption-box { background: ${input.palette.ink}; color: ${input.palette.bg}; border-radius: 30px; padding: 32px 40px; min-height: 150px; display: flex; align-items: center; border-left: 18px solid ${input.palette.accent}; }
  #caption-text { font-size: 46px; line-height: 1.35; font-weight: 700; }
  .progress { height: 14px; border-radius: 999px; background: ${input.palette.ink}22; overflow: hidden; }
  #progress-fill { height: 100%; background: ${input.palette.accent}; border-radius: 999px; }
  .card:has(#cue-layer:not([hidden])) { position:relative; }
  #cue-layer { position:absolute; inset:0; width:100%; height:100%; border-radius:inherit; pointer-events:none; z-index:2; color:${input.palette.accent}; }
  #paper { display:none; }
  [data-paper]:not([data-paper="none"]) .card { min-height:0; overflow:hidden; }
  [data-paper]:not([data-paper="none"]) #scene-body,
  [data-paper]:not([data-paper="none"]) #scene-tokens { display:none; }
  [data-paper]:not([data-paper="none"]) #paper { display:block; position:relative; flex:1; min-height:0; }
  [data-paper="inset"]:is([data-motion="type-reveal"],[data-motion="orbit-detail"],[data-motion="mask-uncover"]) #scene-tokens { display:flex; max-height:220px; overflow:hidden; }
  #paper img { position:absolute; inset:0; width:100%; height:100%; object-fit:contain; filter:drop-shadow(0 9px 12px #0002); }
  [data-paper="live"] #paper img { object-fit:contain; }
  [data-paper="inset"][data-motion="page-turn"] img:last-child { transform-origin:left; transform:perspective(1400px) rotateY(calc(-80deg * max(0, 1 - var(--progress)*3))); }
  [data-paper="inset"][data-motion="mask-uncover"] img { clip-path:circle(calc(var(--progress)*200%)); }
  [data-paper="inset"][data-motion="page-focus"] img { scale:calc(.95 + var(--progress)*.05); }
  [data-paper="inset"][data-motion="book-close"] img { scale:calc(.92 - var(--progress)*.05); }
  .footline { display: flex; justify-content: space-between; font-size: 28px; letter-spacing: 2px; opacity: 0.72; }`
}

function bookMarkup(input: BookHtmlInput, data: unknown): string {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:;">
<style>
${bookStyles(input)}
${referenceStyles(input.variant)}${creationLayoutCss(input.scenes[0])}
</style>
</head>
<body>
<div id="book-root" data-motion="type-reveal">
  <div class="backdrop"></div>
  <div class="frame">
    <div class="topline"><span id="scene-index">01 / 01</span><span class="page-badge" id="scene-page">书页 P1</span></div>
    <div class="card">
      <div class="eyebrow">CY STUDIO · 图书口播</div>
      <div id="scene-title"></div>
      <div id="scene-tokens"></div>
      <div id="scene-body"></div>
      <div id="paper"></div>
      ${input.scenes.some((s) => s.motionCue) ? '<canvas hidden id="cue-layer" aria-hidden="true" width="900" height="1200"></canvas>' : ''}
    </div>
    <div class="caption-box"><div id="caption-text"></div></div>
    <div class="progress"><div id="progress-fill"></div></div>
    <div class="footline"><span id="motion-badge">type-reveal</span><span id="book-title"></span></div>
  </div>
</div>
<script>
window.__BOOK_STUDIO__ = ${scriptJson(data)};
document.getElementById('book-title').textContent = window.__BOOK_STUDIO__.title || '';
${renderFunctionSource()}
document.getElementById('scene-title').textContent = window.__BOOK_STUDIO__.title || '';
if (!window.__BOOK_STUDIO__.slots.length) renderBookFrame(0);
</script>
</body>
</html>`
}

export function buildBookHtml(input: BookHtmlInput): string {
  const data = {
    title: input.title,
    slots: input.slots ?? [],
    frames: input.frames,
    fps: input.fps,
    scenes: input.scenes,
    captions: input.captions,
  }
  return bookMarkup(input, data)
}
