import type { AnalyzeRange, Frame } from '../hypit-remake/inspect.js'

// 长片只在已确认的四批内分散取样，明确列出实际覆盖的窗口。
export function windows(startMs: number, endMs: number, step: number) {
  const span = step * 8
  const sparse = endMs - startMs > span * 4
  const count = sparse ? 4 : Math.ceil((endMs - startMs) / span)
  const ranges = Array.from({ length: count }, (_, i) => {
    const from = sparse ? startMs + Math.round((endMs - startMs - span) * (i / 3)) : startMs + i * span
    return { startMs: from, endMs: Math.min(from + span, endMs) }
  })
  return { sparse, ranges }
}

// MP-003 的切点是相对首帧的秒数，帧时间已由采样器转为同一时间轴的毫秒。
export function shotEvidence(range: AnalyzeRange, cuts: Set<number>, frames: Frame[]) {
  const times = Array.from(cuts, (at) => Math.round(at * 1000)).filter(
    (ms) => ms > range.startMs && ms < range.endMs,
  )
  const boundaries = [range.startMs, ...new Set(times.sort((a, b) => a - b)), range.endMs]
  return boundaries.slice(1).map((endMs, index) => {
    const startMs = boundaries[index]!
    const center = (startMs + endMs) / 2
    const best = frames
      .filter((frame) => frame.timestampMs >= startMs && frame.timestampMs < endMs)
      .sort((a, b) => Math.abs(a.timestampMs - center) - Math.abs(b.timestampMs - center))[0]
    return { startMs, endMs, keyframeMs: best?.timestampMs ?? null }
  })
}

export type Shot = ReturnType<typeof shotEvidence>[number]

// 优先使用模型明确请求的复核。没有请求时，把唯一一次获准的加密用于切点间漏采的短镜头。
export function shortShot(range: AnalyzeRange, shots: Shot[]) {
  const missed = shots.slice(1, -1).find((s) => s.keyframeMs === null && s.endMs - s.startMs < 1000)
  if (!missed) return
  const startMs = Math.max(range.startMs, Math.min(missed.startMs, range.endMs - 1000))
  return { startMs, endMs: Math.min(range.endMs, startMs + 1000) }
}
