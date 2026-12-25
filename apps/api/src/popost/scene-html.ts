import type { PopostScene, PopostSpec } from './types.ts'

export const POPOST_FONT_SELECTOR = '#popost-caption'
export const POPOST_RENDER_FUNCTION = '__renderPopostFrame'

export function escapeHtml(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

export type SceneHtmlOptions = {
  spec: Pick<PopostSpec, 'width' | 'height' | 'fontFamily' | 'format' | 'scenes'>
  scene: Pick<PopostScene, 'heading' | 'body'>
  index: number
  count: number
  overlay: boolean
  total?: number
}

const SCENE_STYLE = `
*{box-sizing:border-box;}
html{margin:0;padding:0;width:__W__px;height:__H__px;overflow:hidden;background:transparent;}
body{margin:0;padding:0;width:__W__px;height:__H__px;overflow:hidden;background:#0b1220;}
body[data-overlay="true"]{background:transparent;}
#popost-stage{position:relative;width:__W__px;height:__H__px;overflow:hidden;
background:linear-gradient(160deg,#0f172a 0%,#1d4ed8 55%,#0e7490 100%);}
body[data-overlay="true"] #popost-stage{background:transparent;}
#popost-veil{position:absolute;inset:0;background:#000;opacity:0;}
#popost-text{position:absolute;left:7%;right:7%;bottom:12%;padding:__PAD__px __PAD__px;
background:rgba(2,6,23,0.62);border-radius:18px;text-align:center;
font-family:"__FONT__","PingFang SC","Hiragino Sans GB","Noto Sans CJK SC",sans-serif;color:#f8fafc;}
body[data-overlay="true"] #popost-text{background:transparent;}
#popost-heading{font-size:__HEAD__px;font-weight:800;line-height:1.25;margin-bottom:__GAP__px;
text-shadow:0 3px 10px rgba(0,0,0,0.85);}
#popost-caption{font-size:__BODY__px;font-weight:600;line-height:1.45;letter-spacing:0.5px;
text-shadow:0 2px 6px rgba(0,0,0,0.85);}
#popost-progress{position:absolute;left:0;bottom:0;height:6px;width:0;background:#fbbf24;}
#popost-index{position:absolute;right:18px;top:16px;font-family:"__FONT__","PingFang SC","Hiragino Sans GB",sans-serif;
font-size:16px;color:#e2e8f0;text-shadow:0 2px 4px rgba(0,0,0,0.8);}
`

const SCENE_SCRIPT = `
(function(){
  var frames = __COUNT__;
  var span = Math.max(1, frames - 1);
  var bar = document.getElementById('popost-progress');
  var veil = document.getElementById('popost-veil');
  window.__RENDER_FN__ = function(frame){
    var n = Math.max(0, Math.min(frames - 1, Number(frame) || 0));
    if (bar) bar.style.width = Math.round((n / span) * 100) + '%';
    if (veil) veil.style.opacity = n < 7 ? String((1 - n / 7) * 0.35) : '0';
    return new Promise(function(resolve){
      requestAnimationFrame(function(){
        requestAnimationFrame(function(){ resolve(n); });
      });
    });
  };
  return window.__RENDER_FN__(0);
})();
`

function fillStyle(options: SceneHtmlOptions): string {
  const base = Math.min(options.spec.width, options.spec.height)
  const pad = Math.max(14, Math.round(base * 0.05))
  const heading = Math.max(22, Math.round(base * 0.095))
  const body = Math.max(18, Math.round(base * 0.062))
  return SCENE_STYLE.replaceAll('__W__', String(options.spec.width))
    .replaceAll('__H__', String(options.spec.height))
    .replaceAll('__FONT__', options.spec.fontFamily)
    .replaceAll('__PAD__', String(pad))
    .replaceAll('__GAP__', String(Math.max(8, Math.round(base * 0.025))))
    .replaceAll('__HEAD__', String(heading))
    .replaceAll('__BODY__', String(body))
}

export function buildSceneHtml(options: SceneHtmlOptions): string {
  const { scene, spec, index, count, overlay } = options
  const heading = escapeHtml(scene.heading)
  const caption = escapeHtml(scene.body.length > 0 ? scene.body : scene.heading)
  const totalScenes = options.total ?? spec.scenes.length
  const style = fillStyle(options)
  const script = SCENE_SCRIPT.replaceAll('__COUNT__', String(Math.max(1, count))).replaceAll(
    '__RENDER_FN__',
    POPOST_RENDER_FUNCTION,
  )
  return (
    '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">' +
    `<title>Optisensus 场景 ${escapeHtml(String(index + 1))}</title><style>${style}</style></head>` +
    `<body data-overlay="${overlay ? 'true' : 'false'}"><div id="popost-stage">` +
    '<div id="popost-veil"></div>' +
    `<div id="popost-index">${String(index + 1)}/${String(totalScenes)}</div>` +
    `<div id="popost-text"><div id="popost-heading">${heading}</div>` +
    `<div id="popost-caption">${caption}</div></div>` +
    '<div id="popost-progress"></div></div>' +
    `<script>${script}</script></body></html>`
  )
}
