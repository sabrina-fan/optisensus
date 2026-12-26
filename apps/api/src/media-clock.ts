import { hasExactKeys } from './mp-003-validation-common.ts'
import type { MediaTime, SelectionPolicy } from './mp-003-contract-common.ts'
import { compareRational, reduce, type Rational } from './remake-rational.ts'

export type FrameInterval = {
  readonly index: number
  readonly firstPts: number
  readonly endPts: number
}

type ProbeTiming = {
  readonly endConfirmed?: boolean
  readonly firstPts: number
  readonly durationPts: number
  readonly timeBaseNumerator: number
  readonly timeBaseDenominator: number
  readonly frameRateNumerator: number
  readonly frameRateDenominator: number
}

export type FrameIntervalFailure =
  | 'frame_interval_invalid'
  | 'frame_interval_probe_mismatch'
  | 'frame_interval_out_of_range'
  | 'frame_interval_actual_outside'
  | 'actual_after_requested'
  | 'actual_frame_not_covering_point'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isSafeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value)
}

/** 绝对源时间允许负 PTS，展示时间及中台选择点另行限制为非负。 */
export function parseSourceTime(value: unknown): MediaTime | undefined {
  if (!isRecord(value) || !hasExactKeys(value, ['pts', 'timeBaseNumerator', 'timeBaseDenominator'])) {
    return undefined
  }
  const { pts, timeBaseNumerator, timeBaseDenominator } = value
  if (!isSafeInteger(pts)) return undefined
  if (!isSafeInteger(timeBaseNumerator) || timeBaseNumerator < 1) return undefined
  if (!isSafeInteger(timeBaseDenominator) || timeBaseDenominator < 1) return undefined
  return { pts, timeBaseNumerator, timeBaseDenominator }
}

export function matchesFrameOrigin(index: number, startPts: number, firstPts: number): boolean {
  return index === 0 ? startPts === firstPts : index > 0 && startPts > firstPts
}

function secondsOfPts(pts: number, numerator: number, denominator: number): Rational {
  return reduce(BigInt(pts) * BigInt(numerator), BigInt(denominator))
}

export function mediaTimeSeconds(time: MediaTime): Rational {
  return secondsOfPts(time.pts, time.timeBaseNumerator, time.timeBaseDenominator)
}

export function probeStartSeconds(
  probe: Pick<ProbeTiming, 'firstPts' | 'timeBaseNumerator' | 'timeBaseDenominator'>,
): Rational {
  return secondsOfPts(probe.firstPts, probe.timeBaseNumerator, probe.timeBaseDenominator)
}

export function probeDurationSeconds(
  probe: Pick<ProbeTiming, 'durationPts' | 'timeBaseNumerator' | 'timeBaseDenominator'>,
): Rational {
  return secondsOfPts(probe.durationPts, probe.timeBaseNumerator, probe.timeBaseDenominator)
}

export function frameDurationSeconds(probe: ProbeTiming): Rational {
  return reduce(BigInt(probe.frameRateDenominator), BigInt(probe.frameRateNumerator))
}

export function subtractRational(left: Rational, right: Rational): Rational {
  return reduce(left.n * right.d - right.n * left.d, left.d * right.d)
}

export function addRational(left: Rational, right: Rational): Rational {
  return reduce(left.n * right.d + right.n * left.d, left.d * right.d)
}

function parseFractionText(text: string): Rational | undefined {
  const fraction = /^(-?)(\d+)\/(\d+)$/u.exec(text)
  if (fraction === null) return undefined
  const denominator = BigInt(fraction[3]!)
  if (denominator === 0n) return undefined
  const numerator = BigInt(fraction[2]!)
  return reduce(fraction[1] === '-' ? -numerator : numerator, denominator)
}

function parseDecimalText(text: string): Rational | undefined {
  const decimal = /^(-?)(\d+)(?:\.(\d+))?$/u.exec(text)
  if (decimal === null) return undefined
  const whole = BigInt(decimal[2]!)
  const fractionalDigits = decimal[3] ?? ''
  const denominator = 10n ** BigInt(fractionalDigits.length)
  const fractional = fractionalDigits.length === 0 ? 0n : BigInt(fractionalDigits)
  const numerator = whole * denominator + fractional
  return reduce(decimal[1] === '-' ? -numerator : numerator, denominator)
}

export function parseClockSeconds(value: string | number): Rational | undefined {
  const text = typeof value === 'number' ? (Number.isFinite(value) ? String(value) : '') : value.trim()
  if (text.length === 0) return undefined
  return parseFractionText(text) ?? parseDecimalText(text)
}

export function parseFrameInterval(value: unknown): FrameInterval | undefined {
  if (!isRecord(value)) return undefined
  const keys = Object.keys(value)
  if (keys.length !== 3 || keys.some((key) => !['index', 'firstPts', 'endPts'].includes(key))) {
    return undefined
  }
  if (!isSafeInteger(value.index) || value.index < 0) return undefined
  if (!isSafeInteger(value.firstPts)) return undefined
  if (!isSafeInteger(value.endPts) || value.endPts <= value.firstPts) return undefined
  return { index: value.index, firstPts: value.firstPts, endPts: value.endPts }
}

export function frameIntervalSelfConsistent(actual: MediaTime, interval: FrameInterval): boolean {
  return matchesFrameOrigin(interval.index, actual.pts, interval.firstPts) && actual.pts < interval.endPts
}

function probeIntervalFailure(
  probe: ProbeTiming | undefined,
  first: Rational,
  end: Rational,
  tail = false,
): FrameIntervalFailure | undefined {
  if (tail && !probe?.endConfirmed) return 'frame_interval_out_of_range'
  if (!probe) return undefined
  const origin = probeStartSeconds(probe)
  if (compareRational(first, origin) !== 0) return 'frame_interval_probe_mismatch'
  const order = compareRational(end, addRational(origin, probeDurationSeconds(probe)))
  if (order > 0 || (tail && order !== 0)) return 'frame_interval_out_of_range'
  return undefined
}

export function validateFrameInterval(input: {
  readonly interval: unknown
  readonly actual: MediaTime
  readonly probe?: ProbeTiming
  readonly point?: Rational
  readonly tail?: boolean
}):
  | { readonly ok: true; readonly interval: FrameInterval }
  | { readonly ok: false; readonly reason: FrameIntervalFailure } {
  const interval = parseFrameInterval(input.interval)
  if (interval === undefined) return { ok: false, reason: 'frame_interval_invalid' }
  if (!frameIntervalSelfConsistent(input.actual, interval)) {
    return { ok: false, reason: 'frame_interval_actual_outside' }
  }
  const numerator = input.actual.timeBaseNumerator
  const denominator = input.actual.timeBaseDenominator
  const firstSeconds = secondsOfPts(interval.firstPts, numerator, denominator)
  const endSeconds = secondsOfPts(interval.endPts, numerator, denominator)
  const failure = probeIntervalFailure(input.probe, firstSeconds, endSeconds, input.tail)
  if (failure) return { ok: false, reason: failure }
  if (input.point !== undefined) {
    const relativeStart = subtractRational(mediaTimeSeconds(input.actual), firstSeconds)
    const relativeEnd = subtractRational(endSeconds, firstSeconds)
    if (compareRational(input.point, relativeStart) < 0) {
      return { ok: false, reason: 'actual_after_requested' }
    }
    if (compareRational(input.point, relativeEnd) >= 0) {
      return { ok: false, reason: 'actual_frame_not_covering_point' }
    }
  }
  return { ok: true, interval }
}

export function frameWindowFailure(
  actualDisplay: Rational,
  point: Rational,
  frameDuration: Rational,
): 'actual_after_requested' | 'actual_frame_not_covering_point' | undefined {
  if (actualDisplay.n < 0n) return 'actual_frame_not_covering_point'
  if (compareRational(actualDisplay, point) > 0) return 'actual_after_requested'
  const upper = addRational(actualDisplay, frameDuration)
  if (compareRational(point, upper) >= 0) return 'actual_frame_not_covering_point'
  return undefined
}

export function frameSelectionFailure(
  output: { readonly actual: MediaTime; readonly frameInterval?: unknown },
  selection: SelectionPolicy,
  probe: ProbeTiming,
): FrameIntervalFailure | undefined {
  const { actual, frameInterval: interval } = output
  // 尾帧没有展示请求点，必须能从区间右界证明已到片尾。
  if (selection.strategy === 'tail') {
    const checked = validateFrameInterval({ interval, actual, probe, tail: true })
    return checked.ok ? undefined : checked.reason
  }
  const point = selection.strategy === 'head' ? { n: 0n, d: 1n } : mediaTimeSeconds(selection.point)
  if (interval !== undefined) {
    const checked = validateFrameInterval({ interval, actual, probe, point })
    return checked.ok ? undefined : checked.reason
  }
  const displayActual = subtractRational(mediaTimeSeconds(actual), probeStartSeconds(probe))
  return frameWindowFailure(displayActual, point, frameDurationSeconds(probe))
}

function rationalTicks(delta: Rational, numerator: number, denominator: number): bigint | undefined {
  const scaledNumerator = delta.n * BigInt(denominator)
  const scaledDenominator = delta.d * BigInt(numerator)
  if (scaledDenominator <= 0n || scaledNumerator < 0n) return undefined
  if (scaledNumerator % scaledDenominator !== 0n) return undefined
  return scaledNumerator / scaledDenominator
}

/**
 * 将绝对容器 PTS 选择点换算为中台展示时钟选择点（相对源首帧）。
 * 仅在帧任务边界调用；优先保留原时间基，其次探测时间基，最后使用精确有理秒。
 */
export function displaySelectionPoint(
  point: MediaTime,
  probe: Pick<ProbeTiming, 'firstPts' | 'timeBaseNumerator' | 'timeBaseDenominator'>,
): MediaTime | undefined {
  const delta = subtractRational(mediaTimeSeconds(point), probeStartSeconds(probe))
  if (delta.n < 0n) return undefined
  const ticks = rationalTicks(delta, point.timeBaseNumerator, point.timeBaseDenominator)
  if (ticks !== undefined && ticks <= BigInt(Number.MAX_SAFE_INTEGER)) {
    return {
      pts: Number(ticks),
      timeBaseNumerator: point.timeBaseNumerator,
      timeBaseDenominator: point.timeBaseDenominator,
    }
  }
  const probeTicks = rationalTicks(delta, probe.timeBaseNumerator, probe.timeBaseDenominator)
  if (probeTicks !== undefined && probeTicks <= BigInt(Number.MAX_SAFE_INTEGER)) {
    return {
      pts: Number(probeTicks),
      timeBaseNumerator: probe.timeBaseNumerator,
      timeBaseDenominator: probe.timeBaseDenominator,
    }
  }
  if (
    delta.n <= BigInt(Number.MAX_SAFE_INTEGER) &&
    delta.d >= 1n &&
    delta.d <= BigInt(Number.MAX_SAFE_INTEGER)
  ) {
    return { pts: Number(delta.n), timeBaseNumerator: 1, timeBaseDenominator: Number(delta.d) }
  }
  return undefined
}
