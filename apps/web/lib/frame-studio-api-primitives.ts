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

function integer(value: unknown, min = Number.MIN_SAFE_INTEGER): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min
}

function parseTimeBase(row: Record<string, unknown>) {
  const { timeBaseNumerator, timeBaseDenominator } = row
  if (!integer(timeBaseNumerator, 1) || !integer(timeBaseDenominator, 1)) return undefined
  return { timeBaseNumerator, timeBaseDenominator }
}

export function parseTime(value: unknown): FrameMediaTime | undefined {
  const row = asRecord(value)
  if (!row || !integer(row.pts)) return undefined
  const base = parseTimeBase(row)
  return base && { ...base, pts: row.pts }
}

function parseFrameBounds(row: Record<string, unknown>) {
  const { frameStartPts, frameEndPts } = row
  if (!integer(frameStartPts) || !integer(frameEndPts) || frameEndPts <= frameStartPts) return undefined
  return { frameStartPts, frameEndPts }
}

function validOrigin(origin: unknown, start: number, index: number): origin is number {
  if (!integer(origin)) return false
  return index === 0 ? start === origin : start > origin
}

export function parseMapping(value: unknown): FrameMapping | undefined {
  const row = asRecord(value)
  if (!row) return undefined
  const base = parseTimeBase(row)
  const { version, frameIndex, sourceFirstPts } = row
  if (!base || typeof version !== 'string' || !integer(frameIndex, 0)) return undefined
  const bounds = parseFrameBounds(row)
  if (!bounds) return undefined
  const { frameStartPts, frameEndPts } = bounds
  const mapping = { ...base, version, frameIndex, frameStartPts, frameEndPts }
  if (sourceFirstPts === undefined) return frameStartPts >= 0 ? mapping : undefined
  if (!validOrigin(sourceFirstPts, frameStartPts, frameIndex)) return undefined
  return { ...mapping, sourceFirstPts }
}
