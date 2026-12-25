import { cameraPathForShot, changeoverForShot, type ShotChangeover } from './controls.ts'
import type { RemakeShot } from './types.ts'

export function xfadeName(changeover: ShotChangeover): string {
  const direction = changeover.direction ?? 'left'
  if (changeover.transition === 'dissolve') return 'dissolve'
  if (changeover.transition === 'fade') return 'fade'
  if (changeover.transition === 'zoom') return 'zoomin'
  if (changeover.transition === 'wipe') return `wipe${direction}`
  return `slide${direction}`
}

function linearPiecewise(
  keys: readonly (readonly [number, number])[],
  fallback: string,
  frameVar = 'n',
): string {
  if (keys.length === 0) return fallback
  if (keys.length === 1) return keys[0]![1].toFixed(5)
  let expr = keys[keys.length - 1]![1].toFixed(5)
  for (let i = keys.length - 2; i >= 0; i -= 1) {
    const [f0, v0] = keys[i]!
    const [f1, v1] = keys[i + 1]!
    const span = Math.max(1, f1 - f0)
    const slope = (v1 - v0) / span
    const seg = `(${v0.toFixed(5)}+${slope.toFixed(7)}*(${frameVar}-${f0}))`
    expr = `if(lt(${frameVar},${f1}),${seg},${expr})`
  }
  return expr
}

function zoomMotionFilter(
  keys: readonly (readonly [number, number, number, number, number])[],
  width: number,
  height: number,
): string {
  const maxZoom = Math.max(1, ...keys.map((k) => k[3]))
  const upScale = Math.max(2, Math.ceil(maxZoom * 1.25 * 10) / 10)
  const upW = Math.ceil((width * upScale) / 2) * 2
  const upH = Math.ceil((height * upScale) / 2) * 2
  const zExpr = linearPiecewise(
    keys.map(([f, , , z]) => [f, Math.max(1, z)]),
    '1',
    'on',
  )
  const xExpr = linearPiecewise(
    keys.map(([f, dx]) => [f, Math.max(0, Math.min(1, 0.5 - dx * 2))]),
    '0.5',
    'on',
  )
  const yExpr = linearPiecewise(
    keys.map(([f, , dy]) => [f, Math.max(0, Math.min(1, 0.5 - dy * 2))]),
    '0.5',
    'on',
  )
  return (
    `scale=${upW}:${upH}:force_original_aspect_ratio=increase,crop=${upW}:${upH},` +
    `zoompan=z='${zExpr}':x='clip((iw-iw/zoom)*(${xExpr}),0,iw-iw/zoom)':y='clip((ih-ih/zoom)*(${yExpr}),0,ih-ih/zoom)':d=1:s=${width}x${height}:fps=30,` +
    'setsar=1,format=yuv420p'
  )
}

export function motionFilterForShot(input: {
  shot: RemakeShot
  width: number
  height: number
  media: boolean
}): string {
  const keys = cameraPathForShot(input.shot, input.media)
  const maxShiftX = Math.max(...keys.map((k) => Math.abs(k[1])))
  const maxShiftY = Math.max(...keys.map((k) => Math.abs(k[2])))
  const zooms = keys.map((k) => k[3])
  const minZoom = Math.min(...zooms)
  const maxZoom = Math.max(1, ...zooms)
  const hasZoomDelta = maxZoom - minZoom > 0.002
  const still = maxShiftX < 0.002 && maxShiftY < 0.002 && !hasZoomDelta && Math.abs(maxZoom - 1) < 0.002
  if (still) {
    return `scale=${input.width}:${input.height}:force_original_aspect_ratio=increase,crop=${input.width}:${input.height},setsar=1,format=yuv420p`
  }
  if (hasZoomDelta) return zoomMotionFilter(keys, input.width, input.height)
  const overscan = Math.min(1.85, Math.max(maxZoom, 1 + 2.2 * Math.max(maxShiftX, maxShiftY)))
  const padW = Math.ceil((input.width * overscan) / 2) * 2
  const padH = Math.ceil((input.height * overscan) / 2) * 2
  const xExpr = linearPiecewise(
    keys.map(([f, dx]) => [f, Math.max(0, Math.min(1, 0.5 - dx * 2))]),
    '0.5',
  )
  const yExpr = linearPiecewise(
    keys.map(([f, , dy]) => [f, Math.max(0, Math.min(1, 0.5 - dy * 2))]),
    '0.5',
  )
  return (
    `scale=${padW}:${padH}:force_original_aspect_ratio=increase,` +
    `crop=w=${input.width}:h=${input.height}:x='clip((iw-ow)*(${xExpr}),0,iw-ow)':y='clip((ih-oh)*(${yExpr}),0,ih-oh)',` +
    'setsar=1,format=yuv420p'
  )
}

export function buildTransitionGraph(input: {
  shots: readonly RemakeShot[]
  segmentFrames: readonly number[]
}): { filterComplex: string; outLabel: string; totalFrames: number } {
  const parts: string[] = []
  const count = input.shots.length
  let current = '0:v'
  let cumulativeFrames = input.segmentFrames[0]!
  for (let i = 1; i < count; i += 1) {
    const changeover = changeoverForShot(input.shots, i)
    const nextInput = `${i}:v`
    const out = `v${i}`
    if (changeover === undefined) {
      parts.push(`[${current}][${nextInput}]concat=n=2:v=1:a=0[${out}]`)
      cumulativeFrames += input.segmentFrames[i]!
    } else {
      const duration = (changeover.frames / 30).toFixed(6)
      const offset = ((cumulativeFrames - changeover.frames) / 30).toFixed(6)
      parts.push(
        `[${current}][${nextInput}]xfade=transition=${xfadeName(changeover)}:duration=${duration}:offset=${offset}[${out}]`,
      )
      cumulativeFrames = cumulativeFrames + input.segmentFrames[i]! - changeover.frames
    }
    current = out
  }
  return { filterComplex: parts.join(';'), outLabel: current, totalFrames: cumulativeFrames }
}
