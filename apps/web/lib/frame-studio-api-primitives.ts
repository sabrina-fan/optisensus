import { asRecord } from './identity-client.ts'
import type { FrameMapping, FrameMediaTime } from './frame-studio-rational.ts'

export function stringOf(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined
}

export function numberField(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

export function missing(values: readonly unknown[]): boolean {
  for (const value of values) {
    if (value === undefined) return true
  }
  return false
}

export function safeRotation(value: number): 0 | 90 | 180 | 270 {
  return value === 90 || value === 180 || value === 270 ? value : 0
}

export function parseTime(value: unknown): FrameMediaTime | undefined {
  const row = asRecord(value)
  if (!row) return undefined
  const pts = numberField(row.pts)
  const timeBaseNumerator = numberField(row.timeBaseNumerator)
  const timeBaseDenominator = numberField(row.timeBaseDenominator)
  if (missing([pts, timeBaseNumerator, timeBaseDenominator])) return undefined
  return {
    pts: pts!,
    timeBaseNumerator: timeBaseNumerator!,
    timeBaseDenominator: timeBaseDenominator!,
  }
}

export function parseMapping(value: unknown): FrameMapping | undefined {
  const row = asRecord(value)
  if (!row) return undefined
  const version = stringOf(row.version)
  const timeBaseNumerator = numberField(row.timeBaseNumerator)
  const timeBaseDenominator = numberField(row.timeBaseDenominator)
  const frameIndex = numberField(row.frameIndex)
  const frameStartPts = numberField(row.frameStartPts)
  const frameEndPts = numberField(row.frameEndPts)
  if (missing([version, timeBaseNumerator, timeBaseDenominator, frameIndex, frameStartPts, frameEndPts])) {
    return undefined
  }
  if (row.sourceFirstPts !== undefined) {
    const sourceFirstPts = numberField(row.sourceFirstPts)
    if (sourceFirstPts === undefined || !Number.isSafeInteger(sourceFirstPts) || sourceFirstPts < 0) {
      return undefined
    }
  }
  return {
    version: version!,
    timeBaseNumerator: timeBaseNumerator!,
    timeBaseDenominator: timeBaseDenominator!,
    frameIndex: frameIndex!,
    frameStartPts: frameStartPts!,
    frameEndPts: frameEndPts!,
    ...(row.sourceFirstPts === undefined ? {} : { sourceFirstPts: row.sourceFirstPts as number }),
  }
}
