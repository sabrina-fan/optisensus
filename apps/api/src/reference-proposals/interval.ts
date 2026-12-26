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

const PROPOSAL_PLAN = [11, 33, 56, 78, 92].map((percent) => ({
  fraction: percent / 100,
  n: BigInt(percent),
  d: 100n,
}))
const END_TOLERANCE = { n: 40n, d: 1000n } as const
const TAIL_MARGIN = { n: 1n, d: 10n } as const
const MIN_LENGTH = { n: 35n, d: 100n } as const

export const FRAME_FRACTIONS: readonly number[] = FRAME_PLAN.map((entry) => entry.fraction)
export const NO_REFERENCE_BINDING = createHash('sha256')
  .update('optisensus.cy.reference@1:no-reference')
  .digest('hex')

function requestedInterval({ startSeconds, endSeconds }: ReferenceInterval) {
  const start = parsePreviewSeconds(startSeconds)
  const end = parsePreviewSeconds(endSeconds)
  if (!start || !end || start.n < 0n || compareRational(end, start) <= 0) {
    return new ReferenceError('CY_REFERENCE_INTERVAL_INVALID', '分析区间起点和终点不合法')
  }
  if (compareRational(subtractRational(end, start), MIN_LENGTH) < 0) {
    return new ReferenceError('CY_REFERENCE_INTERVAL_TOO_SHORT', '分析区间不能短于 0.35 秒')
  }
  return { start, end }
}

export function precheckInterval(startSeconds: number, endSeconds: number): ReferenceError | undefined {
  const result = requestedInterval({ startSeconds, endSeconds })
  return result instanceof ReferenceError ? result : undefined
}

function resolveInterval(probe: ProbeResultV3, interval: ReferenceInterval) {
  // 原版先判断请求是否满 350 ms，再把容差内的终点截到实际片尾。
  const requested = requestedInterval(interval)
  if (requested instanceof ReferenceError) return requested
  const duration = previewDurationSeconds(probe)
  if (!duration) return new ReferenceError('CY_REFERENCE_INTERVAL_INVALID', '分析区间起点和终点不合法')
  const overrun = subtractRational(requested.end, duration)
  if (compareRational(overrun, END_TOLERANCE) > 0) {
    return new ReferenceError('CY_REFERENCE_INTERVAL_OUT_OF_RANGE', '分析区间超出参考片时长')
  }
  // 数据库以浮点秒保存区间。重新打开时，片尾仍用探针的精确分数规划。
  const durationSeconds = Number(duration.n) / Number(duration.d)
  const atEnd = overrun.n >= 0n || interval.endSeconds === durationSeconds
  return {
    interval: {
      ...(interval.sampling ? { sampling: interval.sampling } : {}),
      startSeconds: interval.startSeconds,
      endSeconds: atEnd ? durationSeconds : interval.endSeconds,
    },
    start: requested.start,
    end: atEnd ? duration : requested.end,
    latest: subtractRational(duration, interval.sampling ? { n: 2n, d: 25n } : TAIL_MARGIN),
  }
}

export function matchesStoredInterval(
  probe: ProbeResultV3,
  stored: ReferenceInterval,
  input: ReferenceInterval,
): boolean {
  const resolved = resolveInterval(probe, input)
  return (
    !(resolved instanceof ReferenceError) &&
    stored.sampling === input.sampling &&
    stored.startSeconds === resolved.interval.startSeconds &&
    stored.endSeconds === resolved.interval.endSeconds
  )
}

export function checkIntervalAgainstDuration(
  probe: ProbeResultV3,
  interval: ReferenceInterval,
): ReferenceError | undefined {
  const result = resolveInterval(probe, interval)
  return result instanceof ReferenceError ? result : undefined
}

function requestedAt(start: Rational, length: Rational, fraction: { n: bigint; d: bigint }): Rational {
  const scaled = reduce(length.n * fraction.n, length.d * fraction.d)
  return reduce(start.n * scaled.d + scaled.n * start.d, start.d * scaled.d)
}

export function planFrames(probe: ProbeResultV3, interval: ReferenceInterval): ReferenceFramePlan[] {
  return planReferenceAnalysis(probe, interval).plans
}

export function planReferenceAnalysis(probe: ProbeResultV3, interval: ReferenceInterval) {
  const resolved = resolveInterval(probe, interval)
  if (resolved instanceof ReferenceError) throw resolved
  const { start, end, latest } = resolved
  const length = subtractRational(end, start)
  const frames = interval.sampling ? PROPOSAL_PLAN : FRAME_PLAN
  const plans = frames.map((entry, index) => {
    const target = requestedAt(start, length, entry)
    const requested = compareRational(target, latest) > 0 ? latest : target
    const mapped = mapPreviewTime(probe, formatRational(requested))
    if (!mapped.ok) {
      if (mapped.code === 'OUT_OF_RANGE') {
        throw new ReferenceError('CY_REFERENCE_INTERVAL_OUT_OF_RANGE', '分析区间超出参考片时长')
      }
      throw new ReferenceError('CY_REFERENCE_FRAME_PLAN_INVALID', '关键帧时间点无法映射')
    }
    const point = parsePreviewSeconds(mapped.pointSeconds)
    if (point === undefined || compareRational(point, start) < 0 || compareRational(point, end) >= 0) {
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
  return { interval: resolved.interval, plans }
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
  if (!Number.isSafeInteger(actual.pts)) return 'actual_pts_invalid'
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
    interval.sampling ? 'optisensus.cy.reference.proposal@1' : 'optisensus.cy.reference@1',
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
