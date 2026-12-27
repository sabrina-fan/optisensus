import { bundleBookEffect, type BookBundleRow } from '../gallery/book-bundle.ts'

// 仅登记能由本地绘制的目录标识。素材不能指定绘法、变体或执行内容。
const effects = {
  'HAT9-FX-burst': ['pop', 1],
  'HAT9-FX-callout': ['track', 0],
  'HAT9-FX-chapter_bar': ['bar', 0],
  'HAT9-FX-hud_lock': ['frame', 1],
  'HAT9-FX-list_stack': ['stack', 0],
  'HAT9-FX-mask_up': ['wipe', 0],
  'HAT9-FX-pros_cons': ['split', 2],
  'HAT9-FX-scanline': ['scan', 0],
  'HAT9-FX-scribble': ['line', 1],
  'HAT9-FX-stamp_press': ['stamp', 0],
  'HAT9-FX-steps': ['bar', 1],
  'HAT9-FX-stomp': ['stamp', 1],
  'HAT9-FX-typewriter': ['type', 0],
  'HAT9-FX-write_on': ['track', 2],
  'SHOTCRAFT-AttentionBounce': ['pop', 0],
  'SHOTCRAFT-BarnDoorSplit': ['split', 0],
  'SHOTCRAFT-BeatStepListThemeCycle': ['bar', 2],
  'SHOTCRAFT-BlindsSlice': ['wipe', 2],
  'SHOTCRAFT-BrandFrameSnap': ['frame', 0],
  'SHOTCRAFT-CardStack': ['stack', 1],
  'SHOTCRAFT-ComicPanelSplit': ['split', 1],
  'SHOTCRAFT-DocumentTypewriterReveal': ['type', 1],
  'SHOTCRAFT-DrawSvgTrace': ['track', 1],
  'SHOTCRAFT-GlassPillDictationTyping': ['type', 2],
  'SHOTCRAFT-LineCarryTransition': ['wipe', 1],
  'SHOTCRAFT-ListStackPress': ['stack', 2],
  'SHOTCRAFT-MarkerUnderlineTitle': ['line', 0],
  'SHOTCRAFT-NeonFrameForerun': ['frame', 2],
  'SHOTCRAFT-RadialRipplePhoneChips': ['ring', 1],
  'SHOTCRAFT-RadialWave': ['ring', 0],
  'SHOTCRAFT-ReticleLockOn': ['ring', 2],
  'SHOTCRAFT-ScanBracketSweep': ['scan', 1],
  'SHOTCRAFT-ScanlineAnnotateFocus': ['scan', 2],
  'SHOTCRAFT-StrokeSegmentBuild': ['line', 2],
} as const

type Drawing = (typeof effects)[keyof typeof effects]
export type MotionCue = { id: string; name: string; kind: Drawing[0]; variant: Drawing[1] }

export function cuePool(rows: readonly BookBundleRow[], now: Date) {
  const pool = new Map<string, MotionCue>()
  for (const row of rows) {
    const id = row.sourceKey
    if (!Object.hasOwn(effects, id)) continue
    const entry = bundleBookEffect(row, now)
    if (!entry || entry.library !== (id.startsWith('HAT9-') ? 'hat9' : 'shotcraft')) continue
    const [kind, variant] = effects[id as keyof typeof effects]
    pool.set(id, { id, name: entry.name, kind, variant })
  }
  return [...pool.values()]
}
