import type { AnimationLook } from './card-look.ts'
import { captionFade } from './card-motion.ts'
import { cardBoxes, type CardLayout } from './card-layout.ts'
import { MACOS_CJK_FALLBACKS, fontManifestEntry } from './templates.ts'
import { renderFail } from './errors.ts'

export const CARD_FONT_SELECTOR = '#render-caption'
export const CARD_RENDER_FUNCTION = '__renderSandboxFrame'
const CARD_SAMPLE_TEXT = '固定配方渲染校验'

const CARD_STYLE = `
*{box-sizing:border-box;}
html,body{margin:0;padding:0;width:__W__px;height:__H__px;overflow:hidden;background:#0b1220;}
#render-stage{position:relative;width:__W__px;height:__H__px;overflow:hidden;background:linear-gradient(135deg,#0b1220,#1e3a5f);}
#render-source{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:0.55;}
#render-title{position:absolute;left:24px;top:18px;font-family:"__FONT__","PingFang SC","Hiragino Sans GB",sans-serif;font-size:__TITLE__px;font-weight:700;color:#fde68a;text-shadow:0 2px 5px rgba(0,0,0,0.85);}
#render-caption{position:absolute;left:0;right:0;bottom:18%;text-align:center;font-family:"__FONT__","PingFang SC","Hiragino Sans GB",sans-serif;font-size:__CAPTION__px;font-weight:700;color:#f8fafc;letter-spacing:1px;text-shadow:0 2px 6px rgba(0,0,0,0.85);}
#render-frame{position:absolute;right:24px;bottom:18px;font-family:"__FONT__","PingFang SC","Hiragino Sans GB",sans-serif;font-size:14px;color:#e2e8f0;}
#render-motion{position:absolute;top:56%;left:0;width:24px;height:24px;border-radius:12px;background:#f59e0b;box-shadow:0 0 12px rgba(245,158,11,0.7);}
`

const CARD_SCRIPT = `
(function(){
  var frames = __FRAMES__;
  var width = __W__;
  var bar = document.getElementById('render-motion');
  var frameEl = document.getElementById('render-frame');
  window.__RENDER_FN__ = function(frame){
    var n = Number(frame);
    var span = Math.max(1, frames - 1);
    __LOOK_CLOCK__
    var x = Math.round((pose / span) * (width - __BAR__));
    if (bar) bar.style.left = x + 'px';
    __LAYOUT_MOTION__
    if (frameEl) frameEl.textContent = String(n + 1) + '/' + String(frames);
    return new Promise(function(resolve){
      requestAnimationFrame(function(){
        requestAnimationFrame(function(){ resolve(n); });
      });
    });
  };
  return window.__RENDER_FN__(0);
})();
`

export type CardDocumentOptions = {
  look?: AnimationLook | undefined
  lookMedia?: ReadonlyMap<string, Buffer> | undefined
  width: number
  height: number
  frames: number
  fontFamily: string
  title: string
  layout?: CardLayout | undefined
  dataUrl: string
}

export function escapeHtml(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function fillStyle(options: CardDocumentOptions): string {
  const captionSize = Math.max(18, Math.round(options.width / 16))
  const titleSize = Math.max(14, Math.round(options.width / 28))
  return CARD_STYLE.replaceAll('__W__', String(options.width))
    .replaceAll('__H__', String(options.height))
    .replaceAll('__FONT__', options.fontFamily)
    .replaceAll('__CAPTION__', String(captionSize))
    .replaceAll('__TITLE__', String(titleSize))
}

// 只按受控版式和绝对帧号计算。单帧直接展示落稳画面。
function layoutMotion(layout: CardLayout | undefined): string {
  if (!layout || layout.layoutKey === 'atlas-route') return ''
  const { start, end } = captionFade[layout.layoutKey]
  const progress = `
    var progress = frames === 1 ? 1 : pose / span;
    var source = document.getElementById('render-source');
    var caption = document.getElementById('render-caption');
    caption.style.opacity = Math.max(0, Math.min(1, (progress - ${start}) / ${end - start}));
  `
  if (layout.layoutKey === 'stage-dark') {
    return (
      progress +
      `
      source.style.transform = 'scale(' + (1 + 0.08 * progress) + ')';
    `
    )
  }
  return (
    progress +
    `
    source.style.transform = 'translateY(' + (Math.max(0, 1 - progress * 4) * 4) + '%)';
  `
  )
}

function fillScript(options: CardDocumentOptions): string {
  return CARD_SCRIPT.replaceAll('__BAR__', options.layout ? 'width * 0.15' : '24')
    .replaceAll('__LAYOUT_MOTION__', layoutMotion(options.layout))
    .replaceAll('__LOOK_CLOCK__', lookClock(options.look))
    .replaceAll('__FRAMES__', String(options.frames))
    .replaceAll('__W__', String(options.width))
    .replaceAll('__RENDER_FN__', CARD_RENDER_FUNCTION)
}

export function buildCardHtml(options: CardDocumentOptions): string {
  if (options.layout) return layoutHtml(options, options.layout)
  const title = escapeHtml(options.title)
  const style = fillStyle(options)
  const script = fillScript(options)
  return (
    '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">' +
    `<title>Optisensus 固定配方渲染</title><style>${style}${options.look ? lookStyle(options.look, options.width) : ''}</style></head><body>` +
    `<div id="render-stage"><img id="render-source" src="${options.dataUrl}" alt=""/>` +
    `<div id="render-title">${title}</div>` +
    `<div id="render-caption">${CARD_SAMPLE_TEXT}</div>` +
    `<div id="render-frame">1/${String(options.frames)}</div>` +
    `<div id="render-motion"></div></div>${options.look ? lookLayers(options, options.look) : ''}<script>${script}</script></body></html>`
  )
}

export type FontCheckResult = {
  requested: string
  rendered: string[]
  matched: boolean
  fallback: boolean
  approved: true
  license: string
}

export function verifyRenderedFonts(
  requested: string,
  rendered: readonly string[],
  platform: NodeJS.Platform = process.platform,
): FontCheckResult {
  const manifest = fontManifestEntry(requested)
  if (manifest === undefined || !manifest.approved) {
    renderFail('RENDER_FONT_FORBIDDEN', `字体未获准用于渲染：${requested}`, `FONT:${requested}`)
  }
  if (rendered.length === 0) {
    renderFail('RENDER_FONT_UNSUPPORTED', 'Chromium 未报告实际使用字体')
  }
  const matched = rendered.includes(requested)
  const alternatives = rendered.filter((family) => family !== requested)
  const fallback = alternatives.length > 0
  if (
    fallback &&
    (platform !== 'darwin' || !alternatives.every((family) => MACOS_CJK_FALLBACKS.has(family)))
  ) {
    renderFail(
      'RENDER_FONT_UNSUPPORTED',
      `实际渲染字体不符合受控字体：${rendered.join(',')}`,
      `FONT_RENDERED:${rendered.join(',')}`,
    )
  }
  return {
    requested,
    rendered: [...rendered],
    matched,
    fallback,
    approved: true,
    license: manifest.license,
  }
}

function boxStyle([left, top, width, height]: readonly number[]): string {
  return `position:absolute;left:${left}%;top:${top}%;width:${width}%;height:${height}%`
}

function layoutHtml(options: CardDocumentOptions, layout: CardLayout): string {
  const boxes = cardBoxes(layout)
  const [background, foreground, accent = foreground] = layout.palette
  const stage = layout.layoutKey === 'stage-dark'
  const size = Math.min(options.width * 0.06, options.height * 0.12)
  const style = `
  body{margin:0;overflow:hidden;background:${background}}
  #render-source{${boxStyle(boxes.image)};object-fit:${stage ? 'cover' : 'contain'};opacity:${stage ? 0.55 : 1}}
  #render-caption{${boxStyle(boxes.title)};display:grid;place-items:center;overflow:hidden;text-align:center;
    overflow-wrap:anywhere;font:700 ${size}px/1.15 "${options.fontFamily}","PingFang SC","Hiragino Sans GB",sans-serif;
    background:${stage ? background + 'cc' : 'transparent'};color:${foreground}}
  #render-motion{position:absolute;bottom:0;width:15%;height:4%;background:${accent}}
  `
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>${style}${options.look ? lookStyle(options.look, options.width) : ''}</style></head>
  <body><img id="render-source" src="${options.dataUrl}" alt="">
  <div id="render-caption">${escapeHtml(options.title)}</div><div id="render-motion"></div>
  ${options.look ? lookLayers(options, options.look) : ''}<script>${fillScript(options)}</script></body></html>`
}

const palettes = {
  cream: ['#fff3d9', '#382517'],
  white: ['#f7fbff', '#152844'],
  dark: ['#101828', '#f8fafc'],
} as const

function lookStyle(look: AnimationLook, width: number) {
  const size = Math.round(
    width * (look.captions === 'larger' ? 0.078 : look.captions === 'smaller' ? 0.04 : 0.055),
  )
  const caption =
    '.revision-caption{position:absolute;z-index:3;bottom:7%;left:4%;right:4%;text-align:center;color:white;font:bold ' +
    size +
    'px/1.2 sans-serif;text-shadow:0 1px 3px black;overflow-wrap:anywhere}'
  if (!look.palette) return caption
  const [bg, fg] = palettes[look.palette]
  return (
    caption +
    'body,#render-stage{background:' +
    bg +
    '}#render-title,#render-caption,.revision-caption{background:' +
    bg +
    ';color:' +
    fg +
    ';text-shadow:none}'
  )
}
function lookLayers(options: CardDocumentOptions, look: AnimationLook) {
  const captions = (look.subtitles ?? []).map(
    (s) =>
      '<div class="revision-caption" data-from="' +
      s.fromFrame +
      '" data-to="' +
      s.toFrame +
      '">' +
      escapeHtml(s.text) +
      '</div>',
  )
  const art = (look.illustrations ?? [])
    .filter((i) => !i.hidden)
    .map((i) => {
      const bytes = options.lookMedia?.get(i.sha256)
      if (!bytes) renderFail('RENDER_RECIPE_INVALID', '插画素材不可用')
      return (
        '<img style="position:absolute;left:5%;top:5%;width:40%;height:40%;object-fit:contain" data-from="' +
        i.fromFrame +
        '" data-to="' +
        i.toFrame +
        '" src="data:' +
        i.contentType +
        ';base64,' +
        bytes.toString('base64') +
        '">'
      )
    })
  return [...art, ...captions].join('')
}
function lookClock(look: AnimationLook | undefined) {
  if (!look) return 'var pose=n;'
  const speeds = (look.motions ?? [])
    .filter((m) => m.speed)
    .map((m) => [m.fromFrame, m.toFrame, m.speed === 'faster' ? 0.72 : 1.4])
  return `
 document.querySelectorAll('[data-from]').forEach(function(el){el.hidden=n<Number(el.dataset.from)||n>=Number(el.dataset.to);});
 var pose=n;
 ${JSON.stringify(speeds)}.forEach(function(m){
 if(n>=m[0]&&n<m[1])pose=Math.min(m[1]-1,m[0]+(n-m[0])/m[2]);
 });
 `
}
