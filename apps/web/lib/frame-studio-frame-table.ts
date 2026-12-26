import {
  normalizeRational,
  timeBaseEqual,
  type FrameMediaTime,
  type FrameMapping,
  type StudioProbeTiming,
  type StudioTimeBase,
} from './frame-studio-rational.ts'

type FrameTableEntry = {
  readonly frameIndex: number
  readonly startPts: number
  readonly endPts: number
}

export type FrameTable = StudioTimeBase & {
  readonly version: string
  readonly firstPts: number
  readonly frames: readonly FrameTableEntry[]
  readonly gaps?: readonly { readonly startPts: number; readonly endPts: number }[]
}

type FrameResolutionFailure =
  | 'MAPPING_UNKNOWN'
  | 'MAPPING_MISMATCH'
  | 'MAPPING_GAP'
  | 'POINT_OUT_OF_FRAME'
  | 'TIME_NOT_REPRESENTABLE'

export type FrameResolution =
  | {
      readonly ok: true
      readonly mapping: FrameMapping
      readonly frameIndex: number
      readonly frameStartPts: number
      readonly frameEndPts: number
    }
  | {
      readonly ok: false
      readonly code: FrameResolutionFailure
      readonly message: string
    }

function mappingFailure(code: FrameResolutionFailure, message: string): FrameResolution {
  return { ok: false, code, message }
}

function validProbeFields(probe: StudioProbeTiming): boolean {
  const {
    firstPts,
    durationPts,
    timeBaseNumerator,
    timeBaseDenominator,
    frameRateNumerator,
    frameRateDenominator,
  } = probe
  const checks = [
    Number.isSafeInteger(firstPts),
    Number.isSafeInteger(firstPts + durationPts),
    Number.isSafeInteger(durationPts),
    durationPts > 0,
    Number.isSafeInteger(timeBaseNumerator),
    timeBaseNumerator >= 1,
    Number.isSafeInteger(timeBaseDenominator),
    timeBaseDenominator >= 1,
    Number.isSafeInteger(frameRateNumerator),
    frameRateNumerator >= 1,
    Number.isSafeInteger(frameRateDenominator),
    frameRateDenominator >= 1,
  ]
  return checks.every((ok) => ok)
}

export function deriveFrameTable(probe: StudioProbeTiming): FrameTable | undefined {
  const {
    firstPts,
    durationPts,
    timeBaseNumerator,
    timeBaseDenominator,
    frameRateNumerator,
    frameRateDenominator,
    endConfirmed,
  } = probe
  if (!endConfirmed) return undefined
  if (!validProbeFields(probe)) return undefined
  const ticksPerFrame = normalizeRational(
    BigInt(timeBaseDenominator) * BigInt(frameRateDenominator),
    BigInt(timeBaseNumerator) * BigInt(frameRateNumerator),
  )
  if (ticksPerFrame.d !== 1n || ticksPerFrame.n < 1n || ticksPerFrame.n > BigInt(Number.MAX_SAFE_INTEGER)) {
    return undefined
  }
  const step = Number(ticksPerFrame.n)
  const fullFrames = Math.floor(durationPts / step)
  if (fullFrames < 1) return undefined
  const frames: FrameTableEntry[] = []
  for (let index = 0; index < fullFrames; index += 1) {
    const startPts = firstPts + index * step
    frames.push({ frameIndex: index, startPts, endPts: startPts + step })
  }
  const coveredEnd = firstPts + fullFrames * step
  const timelineEnd = firstPts + durationPts
  const gaps = coveredEnd < timelineEnd ? [{ startPts: coveredEnd, endPts: timelineEnd }] : []
  return {
    version: `probe-cfr-${timeBaseNumerator}_${timeBaseDenominator}-${frameRateNumerator}_${frameRateDenominator}`,
    timeBaseNumerator,
    timeBaseDenominator,
    firstPts,
    frames,
    ...(gaps.length === 0 ? {} : { gaps }),
  }
}

function pointInGap(table: FrameTable, pts: number): boolean {
  for (const gap of table.gaps ?? []) {
    if (pts >= gap.startPts && pts < gap.endPts) return true
  }
  return false
}

function precheckPoint(table: FrameTable, point: FrameMediaTime): FrameResolution | undefined {
  if (!timeBaseEqual(table, point)) {
    return mappingFailure('MAPPING_MISMATCH', '映射时间基与请求点不一致，无法确定显示帧')
  }
  if (!Number.isSafeInteger(point.pts)) {
    return mappingFailure('POINT_OUT_OF_FRAME', '请求点不在有效时间范围内')
  }
  const first = table.frames[0]
  const last = table.frames.at(-1)
  if (!first || !last) return mappingFailure('MAPPING_UNKNOWN', '映射为空，无法确定所选时刻的显示帧')
  if (pointInGap(table, point.pts)) {
    return mappingFailure('MAPPING_GAP', '映射存在空隙，无法确定所选时刻的显示帧')
  }
  if (point.pts < first.startPts) {
    return mappingFailure('POINT_OUT_OF_FRAME', '所选时刻早于首帧，不吸附也不取整猜帧')
  }
  return undefined
}

function frameAt(frames: readonly FrameTableEntry[], pts: number): FrameTableEntry | undefined {
  for (const frame of frames) {
    if (pts >= frame.startPts && pts < frame.endPts) return frame
  }
  return undefined
}

function resolvedFrame(table: FrameTable, frame: FrameTableEntry): FrameResolution {
  return {
    ok: true,
    mapping: {
      version: table.version,
      timeBaseNumerator: table.timeBaseNumerator,
      timeBaseDenominator: table.timeBaseDenominator,
      frameIndex: frame.frameIndex,
      frameStartPts: frame.startPts,
      frameEndPts: frame.endPts,
      sourceFirstPts: table.firstPts,
    },
    frameIndex: frame.frameIndex,
    frameStartPts: frame.startPts,
    frameEndPts: frame.endPts,
  }
}

function resolvePointInFrameTable(table: FrameTable, point: FrameMediaTime): FrameResolution {
  const prechecked = precheckPoint(table, point)
  if (prechecked !== undefined) return prechecked
  const frame = frameAt(table.frames, point.pts)
  if (frame !== undefined) return resolvedFrame(table, frame)
  const first = table.frames[0]!
  const last = table.frames.at(-1)!
  if (point.pts >= first.startPts && point.pts < last.endPts) {
    return mappingFailure('MAPPING_GAP', '所选时刻落在帧区间之间，无法确定显示帧')
  }
  return mappingFailure('POINT_OUT_OF_FRAME', '所选时刻超出可判定帧区间，不吸附也不取整猜帧')
}

export function resolveProbePoint(probe: StudioProbeTiming, point: FrameMediaTime): FrameResolution {
  const table = deriveFrameTable(probe)
  if (table === undefined) {
    return mappingFailure(
      'MAPPING_UNKNOWN',
      '无法从探测结果确认等间隔帧表（时长未确认或帧间隔非整数时间基），不猜帧',
    )
  }
  return resolvePointInFrameTable(table, point)
}
