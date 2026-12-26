import { createHash } from 'node:crypto'
import type { MediaTime, ProbeResultV3 } from '../mp-003-contract.ts'
import { mapPreviewTime, parsePreviewSeconds, previewDurationSeconds } from '../mp-003-preview.ts'
import { compareRational, formatRational, reduce, type Rational } from '../remake-rational.ts'
import {
  frameDurationSeconds,
  frameWindowFailure,
  mediaTimeSeconds,
  probeStartSeconds,
  subtractRational,
  validateFrameInterval,
} from '../media-clock.ts'
import { ReferenceError } from './errors.ts'
import type { ReferenceFramePlan, ReferenceInterval, ReferenceSource } from './types.ts'

const FRAME_PLAN = [
  { fraction: 0.12, n: 12n, d: 100n },
  { fraction: 0.34, n: 34n, d: 100n },
  { fraction: 0.6, n: 60n, d: 100n },
  { fraction: 0.82, n: 82n, d: 100n },
] as const

const MIN_LENGTH = { n: 35n, d: 100n } as const

export const FRAME_FRACTIONS: readonly number[] = FRAME_PLAN.map((entry) => entry.fraction)
export const NO_REFERENCE_BINDING = createHash('sha256')
  .update('optisensus.cy.reference@1:no-reference')
  .digest('hex')

export function precheckInterval(startSeconds: number, endSeconds: number): ReferenceError | undefined {
  if (
    !Number.isFinite(startSeconds) ||
    !Number.isFinite(endSeconds) ||
    startSeconds < 0 ||
    endSeconds <= startSeconds
  ) {
    return new ReferenceError('CY_REFERENCE_INTERVAL_INVALID', '分析区间起点和终点不合法')
  }
  if (endSeconds - startSeconds < 0.35) {
    return new ReferenceError('CY_REFERENCE_INTERVAL_TOO_SHORT', '分析区间不能短于 0.35 秒')
  }
  return undefined
}

function parseIntervalRationals(interval: ReferenceInterval): { start: Rational; end: Rational } | undefined {
  const start = parsePreviewSeconds(String(interval.startSeconds))
  const end = parsePreviewSeconds(String(interval.endSeconds))
  return start === undefined || end === undefined ? undefined : { start, end }
}

function lengthOf(start: Rational, end: Rational): Rational {
  return reduce(end.n * start.d - start.n * end.d, end.d * start.d)
}

export function checkIntervalAgainstDuration(
  probe: ProbeResultV3,
  interval: ReferenceInterval,
): ReferenceError | undefined {
  const duration = previewDurationSeconds(probe)
  const rationals = parseIntervalRationals(interval)
  if (duration === undefined || rationals === undefined) {
    return new ReferenceError('CY_REFERENCE_INTERVAL_INVALID', '分析区间起点和终点不合法')
  }
  if (
    compareRational(rationals.start, { n: 0n, d: 1n }) < 0 ||
    compareRational(rationals.end, rationals.start) <= 0
  ) {
    return new ReferenceError('CY_REFERENCE_INTERVAL_INVALID', '分析区间起点和终点不合法')
  }
  if (compareRational(rationals.end, duration) > 0) {
    return new ReferenceError('CY_REFERENCE_INTERVAL_OUT_OF_RANGE', '分析区间超出参考片时长')
  }
  if (compareRational(lengthOf(rationals.start, rationals.end), MIN_LENGTH) < 0) {
    return new ReferenceError('CY_REFERENCE_INTERVAL_TOO_SHORT', '分析区间不能短于 0.35 秒')
  }
  return undefined
}

function requestedAt(start: Rational, length: Rational, fraction: { n: bigint; d: bigint }): Rational {
  const scaled = reduce(length.n * fraction.n, length.d * fraction.d)
  return reduce(start.n * scaled.d + scaled.n * start.d, start.d * scaled.d)
}

export function planFrames(probe: ProbeResultV3, interval: ReferenceInterval): ReferenceFramePlan[] {
  const rationals = parseIntervalRationals(interval)
  if (rationals === undefined) {
    throw new ReferenceError('CY_REFERENCE_INTERVAL_INVALID', '分析区间起点和终点不合法')
  }
  const length = lengthOf(rationals.start, rationals.end)
  return FRAME_PLAN.map((entry, index) => {
    const requested = requestedAt(rationals.start, length, entry)
    const mapped = mapPreviewTime(probe, formatRational(requested))
    if (!mapped.ok) {
      if (mapped.code === 'OUT_OF_RANGE') {
        throw new ReferenceError('CY_REFERENCE_INTERVAL_OUT_OF_RANGE', '分析区间超出参考片时长')
      }
      throw new ReferenceError('CY_REFERENCE_FRAME_PLAN_INVALID', '关键帧时间点无法映射')
    }
    const point = parsePreviewSeconds(mapped.pointSeconds)
    if (
      point === undefined ||
      compareRational(point, rationals.start) < 0 ||
      compareRational(point, rationals.end) >= 0
    ) {
      throw new ReferenceError('CY_REFERENCE_FRAME_PLAN_INVALID', '关键帧时间点超出分析区间')
    }
    return {
      index,
      fraction: entry.fraction,
      requestedSeconds: mapped.requestedSeconds,
      pointSeconds: mapped.pointSeconds,
      selection: mapped.selection,
    }
  })
}

export function actualSecondsText(actual: MediaTime): string {
  return formatRational(
    reduce(BigInt(actual.pts) * BigInt(actual.timeBaseNumerator), BigInt(actual.timeBaseDenominator)),
  )
}

export function validateFrameTiming(
  probe: ProbeResultV3,
  plan: ReferenceFramePlan,
  actual: MediaTime,
  frameInterval?: unknown,
): string | undefined {
  if (!Number.isSafeInteger(actual.pts) || actual.pts < 0) return 'actual_pts_invalid'
  if (!Number.isSafeInteger(actual.timeBaseNumerator) || actual.timeBaseNumerator < 1) {
    return 'actual_timebase_invalid'
  }
  if (!Number.isSafeInteger(actual.timeBaseDenominator) || actual.timeBaseDenominator < 1) {
    return 'actual_timebase_invalid'
  }
  const point = parsePreviewSeconds(plan.pointSeconds)
  if (point === undefined) return 'mapping_invalid'
  if (frameInterval !== undefined) {
    const checked = validateFrameInterval({ interval: frameInterval, actual, probe, point })
    return checked.ok ? undefined : checked.reason
  }
  const actualValue = mediaTimeSeconds(actual)
  const displayActual = subtractRational(actualValue, probeStartSeconds(probe))
  return frameWindowFailure(displayActual, point, frameDurationSeconds(probe))
}

export function bindingKeyOf(source: ReferenceSource, interval: ReferenceInterval): string {
  const payload = JSON.stringify([
    'optisensus.cy.reference@1',
    source.assetId,
    source.versionId,
    source.objectVersion,
    source.sha256,
    source.byteSize,
    source.contentType,
    source.fileName,
    interval.startSeconds,
    interval.endSeconds,
  ])
  return createHash('sha256').update(payload).digest('hex')
}
