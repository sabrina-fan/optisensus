import type { RemakeKeyframe, RemakeMotionAuditEntry, RemakeShot } from './types.ts'

export const ANALYSIS_WIDTH = 64
export const ANALYSIS_HEIGHT = 36

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000
}

function round5(value: number): number {
  return Number(value.toFixed(5))
}

export function frameAt(
  raw: Buffer,
  index: number,
  width = ANALYSIS_WIDTH,
  height = ANALYSIS_HEIGHT,
): Uint8Array {
  const size = width * height * 3
  return raw.subarray(index * size, (index + 1) * size)
}

function luminanceAt(frame: Uint8Array, pixelIndex: number): number {
  const offset = pixelIndex * 3
  return frame[offset]! * 0.299 + frame[offset + 1]! * 0.587 + frame[offset + 2]! * 0.114
}

export function frameSeries(
  raw: Buffer,
  frameCount: number,
): {
  diff: number[]
  bright: number[]
} {
  const pixels = ANALYSIS_WIDTH * ANALYSIS_HEIGHT
  const diff: number[] = []
  const bright: number[] = []
  let previous: Uint8Array | undefined
  for (let index = 0; index < frameCount; index += 1) {
    const current = frameAt(raw, index)
    let lumSum = 0
    let deltaSum = 0
    for (let p = 0; p < pixels; p += 1) {
      lumSum += luminanceAt(current, p)
      if (previous !== undefined) {
        const off = p * 3
        deltaSum +=
          (Math.abs(current[off]! - previous[off]!) +
            Math.abs(current[off + 1]! - previous[off + 1]!) +
            Math.abs(current[off + 2]! - previous[off + 2]!)) /
          3
      }
    }
    bright.push(round3(lumSum / pixels))
    diff.push(previous === undefined ? 0 : round3(deltaSum / pixels))
    previous = current
  }
  return { diff, bright }
}

function median(values: readonly number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((left, right) => left - right)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2
}

export type DetectedCut = {
  readonly frame: number
  readonly start: number
  readonly end: number
  readonly kind: 'cut' | 'dissolve'
  readonly confidence: number
}

function isPeak(diff: readonly number[], index: number): boolean {
  const current = diff[index]!
  for (let offset = -3; offset <= 3; offset += 1) {
    if (offset === 0) continue
    if ((diff[index + offset] ?? 0) > current) return false
  }
  return true
}

function expandCutWindow(diff: readonly number[], index: number, floor: number): [number, number] {
  let left = index
  let right = index
  while (left > 0 && left > index - 7 && diff[left - 1]! > floor) left -= 1
  while (right < diff.length - 1 && right < index + 7 && diff[right + 1]! > floor) right += 1
  return [left, right]
}

function isFlashFrame(bright: readonly number[], index: number): boolean {
  const neighborBright = Math.max(bright[index - 3] ?? 0, bright[index + 3] ?? 0)
  return bright[index]! > 213 && bright[index]! - neighborBright > 72
}

function classifyCutCandidate(
  peak: number,
  windowBase: number,
  width: number,
): { kind: 'cut' | 'dissolve'; confidence: number } | undefined {
  if (width <= 2 && peak > Math.max(12, windowBase * 6)) return { kind: 'cut', confidence: 0.92 }
  if (width >= 3 && width <= 12 && peak > Math.max(4.5, windowBase * 4.2)) {
    return { kind: 'dissolve', confidence: 0.76 }
  }
  return undefined
}

function isTooClose(
  index: number,
  count: number,
  cuts: readonly DetectedCut[],
  flashes: readonly number[],
): boolean {
  if (Math.min(index, count - index) < 8) return true
  return cuts.some((c) => Math.abs(c.frame - index) < 10) || flashes.some((f) => Math.abs(f - index) < 8)
}

export function detectCutsAndFlashes(
  diff: readonly number[],
  bright: readonly number[],
): { cuts: DetectedCut[]; flashes: number[] } {
  const cuts: DetectedCut[] = []
  const flashes: number[] = []
  const count = diff.length
  for (let i = 4; i < count - 4; i += 1) {
    const windowBase = Math.max(0.2, median(diff.slice(Math.max(0, i - 16), i + 17)))
    if (diff[i]! < Math.max(4, windowBase * 3.8) || !isPeak(diff, i)) continue
    if (isFlashFrame(bright, i)) {
      flashes.push(i)
      continue
    }
    if (isTooClose(i, count, cuts, flashes)) continue
    const [left, right] = expandCutWindow(diff, i, Math.max(1.2, windowBase * 1.65, diff[i]! * 0.28))
    const kind = classifyCutCandidate(diff[i]!, windowBase, right - left + 1)
    if (kind === undefined) continue
    cuts.push({ frame: i, start: Math.max(0, left - 1), end: Math.min(count - 1, right + 1), ...kind })
  }
  return { cuts, flashes }
}

function rgbToHex(r: number, g: number, b: number): string {
  const byte = (v: number) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')
  return `#${byte(r)}${byte(g)}${byte(b)}`
}

export function extractPalette(frame: Uint8Array): { color: string; palette: string[] } {
  const bins = new Map<string, { count: number; r: number; g: number; b: number }>()
  const pixels = ANALYSIS_WIDTH * ANALYSIS_HEIGHT
  for (let p = 0; p < pixels; p += 2) {
    const r = frame[p * 3]!
    const g = frame[p * 3 + 1]!
    const b = frame[p * 3 + 2]!
    const key = `${r >> 5}-${g >> 5}-${b >> 5}`
    const current = bins.get(key)
    if (current === undefined) bins.set(key, { count: 1, r, g, b })
    else {
      current.count += 1
      current.r += r
      current.g += g
      current.b += b
    }
  }
  const ranked = [...bins.values()]
    .sort((left, right) => right.count - left.count)
    .slice(0, 4)
    .map((entry) => rgbToHex(entry.r / entry.count, entry.g / entry.count, entry.b / entry.count))
  return { color: ranked[0] ?? '#102030', palette: ranked }
}

function grayFrame(frame: Uint8Array): Float32Array {
  const pixels = ANALYSIS_WIDTH * ANALYSIS_HEIGHT
  const gray = new Float32Array(pixels)
  for (let p = 0; p < pixels; p += 1) gray[p] = luminanceAt(frame, p)
  return gray
}

function frameVariance(gray: Float32Array): number {
  let sum = 0
  for (let i = 0; i < gray.length; i += 1) sum += gray[i]!
  const mean = sum / gray.length
  let variance = 0
  for (let i = 0; i < gray.length; i += 1) {
    const delta = gray[i]! - mean
    variance += delta * delta
  }
  return variance / gray.length
}

function shiftSad(prev: Float32Array, curr: Float32Array, dx: number, dy: number): number {
  let sum = 0
  let count = 0
  const marginX = 5
  const marginY = 4
  for (let y = marginY; y < ANALYSIS_HEIGHT - marginY; y += 1) {
    for (let x = marginX; x < ANALYSIS_WIDTH - marginX; x += 1) {
      sum += Math.abs(curr[(y + dy) * ANALYSIS_WIDTH + (x + dx)]! - prev[y * ANALYSIS_WIDTH + x]!)
      count += 1
    }
  }
  return count === 0 ? Number.POSITIVE_INFINITY : sum / count
}

function bestShift(prev: Float32Array, curr: Float32Array): { dx: number; dy: number; ok: boolean } {
  if (frameVariance(prev) < 6 || frameVariance(curr) < 6) return { dx: 0, dy: 0, ok: false }
  let bestDx = 0
  let bestDy = 0
  let bestScore = Number.POSITIVE_INFINITY
  for (let dy = -3; dy <= 3; dy += 1) {
    for (let dx = -4; dx <= 4; dx += 1) {
      const score = shiftSad(prev, curr, dx, dy)
      if (score < bestScore) {
        bestScore = score
        bestDx = dx
        bestDy = dy
      }
    }
  }
  const zeroScore = shiftSad(prev, curr, 0, 0)
  if (bestDx === 0 && bestDy === 0) return { dx: 0, dy: 0, ok: true }
  return { dx: bestDx / ANALYSIS_WIDTH, dy: bestDy / ANALYSIS_HEIGHT, ok: bestScore < zeroScore * 0.92 }
}

function classifyCamera(keys: readonly RemakeKeyframe[], trackedSteps: number): string {
  if (trackedSteps === 0) return '未确定'
  const maxX = Math.max(...keys.map((key) => Math.abs(key[1])))
  const maxY = Math.max(...keys.map((key) => Math.abs(key[2])))
  if (Math.max(maxX, maxY) < 0.019) return '固定'
  const last = keys[keys.length - 1]!
  if (maxX >= maxY) return last[1] >= 0 ? '右移' : '左移'
  return last[2] >= 0 ? '下移' : '上移'
}

export function trackShotMotion(
  raw: Buffer,
  startFrame: number,
  endFrame: number,
): { cameraLabel: string; keys: RemakeKeyframe[]; trackedSteps: number } {
  const keys: RemakeKeyframe[] = [[0, 0, 0, 1, 0]]
  let previous: Float32Array | undefined
  let accX = 0
  let accY = 0
  let trackedSteps = 0
  const stride = Math.max(1, Math.floor((endFrame - startFrame) / 40))
  for (let frame = startFrame; frame < endFrame; frame += stride) {
    const current = grayFrame(frameAt(raw, frame))
    if (previous !== undefined) {
      const shift = bestShift(previous, current)
      if (shift.ok) {
        accX = clamp(accX + shift.dx, -0.65, 0.65)
        accY = clamp(accY + shift.dy, -0.65, 0.65)
        trackedSteps += 1
      }
      keys.push([frame - startFrame, round5(accX), round5(accY), 1, 0])
    }
    previous = current
  }
  const endLocal = Math.max(0, endFrame - startFrame - 1)
  if (keys[keys.length - 1]![0] !== endLocal) {
    keys.push([endLocal, round5(accX), round5(accY), 1, 0])
  }
  return { cameraLabel: classifyCamera(keys, trackedSteps), keys, trackedSteps }
}

function shotActivityWindow(
  shots: readonly RemakeShot[],
  index: number,
  actualDiff: readonly number[],
): { ref: number[]; out: number[] } | undefined {
  const shot = shots[index]!
  const left = index > 0 ? Math.max(1, Math.round(shot.transitionFrames / 2) + 1) : 1
  const next = shots[index + 1]
  const right = next !== undefined ? Math.round(next.transitionFrames / 2) + 1 : 0
  const ref = shot.activity.slice(left, shot.activity.length - right)
  const out = actualDiff.slice(shot.startFrame + left, shot.endFrame - right)
  if (ref.length !== out.length || ref.length < 4) return undefined
  return { ref, out }
}

function peakOffsetOf(a: readonly number[], b: readonly number[]): number | undefined {
  const maxA = Math.max(...a)
  const maxB = Math.max(...b)
  const meanA = a.reduce((s, v) => s + v, 0) / a.length
  const meanB = b.reduce((s, v) => s + v, 0) / b.length
  if (Math.min(maxA, maxB) <= 0.2) return undefined
  if (Math.min(maxA / Math.max(0.01, meanA), maxB / Math.max(0.01, meanB)) <= 2) return undefined
  return b.indexOf(maxB) - a.indexOf(maxA)
}

export function compareShotMotion(
  shots: readonly RemakeShot[],
  actualDiff: readonly number[],
): RemakeMotionAuditEntry[] {
  const entries: RemakeMotionAuditEntry[] = []
  for (let index = 0; index < shots.length; index += 1) {
    const window = shotActivityWindow(shots, index, actualDiff)
    if (window === undefined) continue
    const a = window.ref.map((v) => Math.max(v - 0.04, 0))
    const b = window.out.map((v) => Math.max(v - 0.04, 0))
    const sumA = a.reduce((s, v) => s + v, 0)
    const sumB = b.reduce((s, v) => s + v, 0)
    const quiet = Math.max(sumA, sumB) / a.length < 0.08
    const amplitude = Math.min(sumA, sumB) / Math.max(sumA, sumB, 1e-8)
    const shape = a.reduce(
      (sum, val, i) => sum + Math.sqrt((val / Math.max(sumA, 1e-8)) * (b[i]! / Math.max(sumB, 1e-8))),
      0,
    )
    const peakOffset = quiet ? undefined : peakOffsetOf(a, b)
    entries.push({
      shot: index + 1,
      activity: quiet ? 1 : round3(shape * Math.sqrt(amplitude)),
      quiet,
      ...(peakOffset === undefined ? {} : { peakOffset }),
    })
  }
  return entries
}

export function pearsonCorrelation(a: Float32Array, b: Float32Array): number {
  const n = Math.min(a.length, b.length)
  if (n === 0) return 0
  let dot = 0
  let normA = 0
  let normB = 0
  for (let i = 0; i < n; i += 1) {
    const av = a[i]!
    const bv = b[i]!
    dot += av * bv
    normA += av * av
    normB += bv * bv
  }
  const denom = Math.max(1e-7, Math.sqrt(normA) * Math.sqrt(normB))
  return round3(clamp(dot / denom, -1, 1))
}
