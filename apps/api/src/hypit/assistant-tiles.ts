import { matchesFrameOrigin, parseClockSeconds } from '../media-clock.ts'
import type { MediaTime } from '../mp-003-contract-common.ts'
import { reduce, type Rational } from '../remake-rational.ts'

export type Clock = {
  firstPts: number
  durationPts: number
  timeBaseNumerator: number
  timeBaseDenominator: number
  endConfirmed: boolean
}
export type Spec = {
  startSec: number
  endSec?: number
  everyFrame: boolean
  everySec?: number
  frames: number
  columns: number
  rows: number
  cell: number
  labelTime: boolean
}
export type Hit = { frameNumber: number; pts: number; endPts: number }
export type Point = MediaTime
export type Next =
  | { kind: 'request'; point: Point }
  | { kind: 'done'; indexes: number[]; truncated: boolean }
  | { kind: 'failed'; code: string }
type Input = { spec: Spec; clock: Clock; hits: readonly Hit[] }

class TileError extends Error {}

function invalid(code = 'TILE_INVALID'): never {
  throw Object.assign(new TileError(code), { code })
}

function integer(n: number, min = 1, max = Number.MAX_SAFE_INTEGER) {
  return Number.isSafeInteger(n) && n >= min && n <= max
}

function checkClock(clock: Clock) {
  if (
    clock.endConfirmed !== true ||
    !integer(clock.durationPts) ||
    !Number.isSafeInteger(clock.firstPts) ||
    !Number.isSafeInteger(clock.firstPts + clock.durationPts) ||
    !integer(clock.timeBaseNumerator) ||
    !integer(clock.timeBaseDenominator)
  )
    invalid('TILE_CLOCK_INVALID')
}

function checkSpec(spec: Spec) {
  if (
    !integer(spec.frames, 1, 200) ||
    !integer(spec.columns, 1, 10) ||
    !integer(spec.rows, 1, 10) ||
    !integer(spec.cell, 120, 1080)
  )
    invalid()
  if (typeof spec.everyFrame !== 'boolean' || typeof spec.labelTime !== 'boolean') invalid()
  if (spec.everySec !== undefined && (spec.everyFrame || spec.everySec < 0.05)) invalid()
}

// Keep targets in fractional source ticks. A rounded tick can select the preceding VFR frame.
function ticks(value: number, clock: Clock): Rational {
  if (!Number.isFinite(value) || value < 0) invalid()
  const seconds = parseClockSeconds(value)
  if (!seconds) invalid()
  return reduce(seconds.n * BigInt(clock.timeBaseDenominator), seconds.d * BigInt(clock.timeBaseNumerator))
}

function windowOf(spec: Spec, clock: Clock) {
  checkClock(clock)
  checkSpec(spec)
  const start = ticks(spec.startSec, clock)
  const step = ticks(spec.everySec ?? 1, clock)
  const end = spec.endSec === undefined ? { n: BigInt(clock.durationPts), d: 1n } : ticks(spec.endSec, clock)
  if (end.n > BigInt(clock.durationPts) * end.d || start.n * end.d >= end.n * start.d)
    invalid('TILE_RANGE_INVALID')
  return { start, step, end }
}

function pointAt(target: Rational, clock: Clock): Point {
  if (target.n % target.d === 0n)
    return {
      pts: Number(target.n / target.d),
      timeBaseNumerator: clock.timeBaseNumerator,
      timeBaseDenominator: clock.timeBaseDenominator,
    }
  const { n, d } = reduce(
    target.n * BigInt(clock.timeBaseNumerator),
    target.d * BigInt(clock.timeBaseDenominator),
  )
  if (!integer(Number(n)) || !integer(Number(d))) invalid('TILE_CLOCK_OVERFLOW')
  return { pts: Number(n), timeBaseNumerator: 1, timeBaseDenominator: Number(d) }
}

function checkHit(hit: Hit, clock: Clock) {
  const { pts, endPts, frameNumber } = hit
  if (
    !Number.isSafeInteger(pts) ||
    !Number.isSafeInteger(endPts) ||
    !integer(frameNumber, 0) ||
    !matchesFrameOrigin(frameNumber, pts, clock.firstPts)
  )
    invalid('TILE_RECEIPT_INVALID')
  if (endPts <= pts || endPts > clock.firstPts + clock.durationPts || frameNumber > pts - clock.firstPts)
    invalid('TILE_RECEIPT_INVALID')
}

function checkOrder(previous: Hit, current: Hit) {
  const skipped = current.frameNumber - previous.frameNumber - 1
  const gap = current.pts - previous.endPts
  if (skipped < 0 || skipped > gap || (skipped === 0 && gap !== 0)) invalid('TILE_ORDER_INVALID')
}

function checkCoverage(hit: Hit, clock: Clock, point: Rational, previous: Hit | undefined) {
  checkHit(hit, clock)
  if (previous) checkOrder(previous, hit)
  const first = BigInt(hit.pts - clock.firstPts) * point.d
  const end = BigInt(hit.endPts - clock.firstPts) * point.d
  if (first > point.n || end <= point.n) invalid('TILE_RECEIPT_INVALID')
}

function finish(indexes: number[], consumed: number, total: number, truncated: boolean): Next {
  if (consumed !== total) invalid('TILE_RECEIPT_INVALID')
  if (!indexes.length) invalid('TILE_EMPTY')
  return { kind: 'done', indexes, truncated }
}

function targetAt(start: Rational, step: Rational, index: number) {
  return { n: start.n * step.d + BigInt(index) * step.n * start.d, d: start.d * step.d }
}

function locate(clock: Clock, everyFrame: boolean, target: Rational, last: Hit | undefined) {
  const edge = last ? BigInt(last.endPts - clock.firstPts) : 0n
  const next = everyFrame && last ? { n: edge, d: 1n } : target
  const reuse = last && BigInt(last.pts - clock.firstPts) * next.d >= next.n
  const point = !reuse && edge * next.d > next.n ? { n: edge, d: 1n } : next
  return { reuse, point }
}

function select({ spec, clock, hits }: Input): Next {
  const { start, step, end } = windowOf(spec, clock)
  const indexes: number[] = []
  let consumed = 0
  let last: Hit | undefined
  // A predecessor advances the request to its exact right edge without filling a slot.
  // A successor may prove several adjacent targets, even across page boundaries.
  for (;;) {
    const { reuse, point } = locate(clock, spec.everyFrame, targetAt(start, step, indexes.length), last)
    const more = point.n * end.d < end.n * point.d
    if (!more || indexes.length === spec.frames) return finish(indexes, consumed, hits.length, more)
    if (!reuse) {
      if (consumed === hits.length) return { kind: 'request', point: pointAt(point, clock) }
      const hit = hits[consumed++]!
      checkCoverage(hit, clock, point, last)
      last = hit
      if (BigInt(hit.pts - clock.firstPts) * point.d < point.n) continue
    }
    indexes.push(consumed - 1)
  }
}

export function nextTilePoint(input: Input): Next {
  try {
    return select(input)
  } catch (error) {
    return {
      kind: 'failed',
      code: error instanceof TileError ? error.message : 'TILE_INVALID',
    }
  }
}
