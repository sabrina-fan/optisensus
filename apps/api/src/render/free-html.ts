import type { FreeFilm } from '../books/free-film.ts'
import { FREE_RUNTIME_CSS, FREE_RUNTIME_SCRIPT } from '../books/free-runtime-source.ts'
import { compileFreeFragment } from './free-compile.ts'

export type FreeHtmlCaption = {
  from: number
  to: number
  text: string
}

export type FreeHtmlInput = {
  film?: FreeFilm | undefined
  frames?: number
  title: string
  concept: string
  source: string
  captions: readonly FreeHtmlCaption[]
  fps: number
}

const FREE_CSP =
  "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; " +
  "connect-src 'none'; media-src 'none'; font-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'"

function scriptJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</gu, '\\u003c')
    .replace(/>/gu, '\\u003e')
    .replace(/&/gu, '\\u0026')
    .replace(/\u2028/gu, '\\u2028')
    .replace(/\u2029/gu, '\\u2029')
}

function safeScript(script: string): string {
  return script.replace(/<\/script/giu, '<\\/script')
}

export function buildFreeHtml(input: FreeHtmlInput): string {
  const compiled = safeScript(compileFreeFragment(input.source))
  const meta = scriptJson({ title: input.title, concept: input.concept })
  const config = [
    `window.__FREE_FILM__ = ${scriptJson(input.film ?? [])};`,
    `window.__FREE_FRAMES__ = ${scriptJson(input.frames ?? input.captions.at(-1)?.to ?? 1)};`,
    `window.__FREE_FPS__ = ${scriptJson(input.fps)};`,
    `window.__FREE_CAPTIONS__ = ${scriptJson(input.captions)};`,
    `window.__FREE_META__ = ${meta};`,
  ].join('\n')
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${FREE_CSP}">
<style>
${FREE_RUNTIME_CSS}
</style>
</head>
<body>
<div id="root">
  <div id="stage"></div>
  <div id="captions"></div>
</div>
<script>
${config}
</script>
<script>
${FREE_RUNTIME_SCRIPT}
</script>
<script>
${compiled}
</script>
</body>
</html>`
}
