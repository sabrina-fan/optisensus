import type {
  EditApprovalStage,
  EditPlayback,
  EditReferenceInterval,
  EditSampleRange,
  EditScreenshotMode,
  EditTimeline,
} from './edit-approval-types.ts'

export type Rec = Record<string, unknown>

export const STAGES: readonly EditApprovalStage[] = ['screenshots', 'sample', 'final']
export const MODES: readonly EditScreenshotMode[] = ['layouts', 'reference']

export function isRecord(value: unknown): value is Rec {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export type RequiredFields<T> = { [K in keyof T]: Exclude<T[K], undefined> }

export function completeFields<T extends Record<string, unknown>>(fields: T): RequiredFields<T> | undefined {
  return Object.values(fields).some((value) => value === undefined)
    ? undefined
    : (fields as RequiredFields<T>)
}

export function str(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined
}

export function num(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

export function bool(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined
}

export function nullableStr(value: unknown): string | null | undefined {
  return value === null ? null : str(value)
}

export function nullableNum(value: unknown): number | null | undefined {
  return value === null ? null : num(value)
}

export function strList(value: unknown): string[] | undefined {
  if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) return undefined
  return [...(value as string[])]
}

export function pickStrings<K extends string>(value: Rec, keys: readonly K[]): Record<K, string> | undefined {
  const result = {} as Record<K, string>
  for (const key of keys) {
    const parsed = str(value[key])
    if (parsed === undefined) return undefined
    result[key] = parsed
  }
  return result
}

export function pickNullableStrings<K extends string>(
  value: Rec,
  keys: readonly K[],
): Record<K, string | null> | undefined {
  const result = {} as Record<K, string | null>
  for (const key of keys) {
    const parsed = nullableStr(value[key])
    if (parsed === undefined) return undefined
    result[key] = parsed
  }
  return result
}

export function pickNumbers<K extends string>(value: Rec, keys: readonly K[]): Record<K, number> | undefined {
  const result = {} as Record<K, number>
  for (const key of keys) {
    const parsed = num(value[key])
    if (parsed === undefined) return undefined
    result[key] = parsed
  }
  return result
}

export function oneOf<T extends string>(value: unknown, values: readonly T[]): T | undefined {
  return typeof value === 'string' && (values as readonly string[]).includes(value) ? (value as T) : undefined
}

export function parseArray<T>(value: unknown, parse: (item: unknown) => T | undefined): T[] | undefined {
  if (!Array.isArray(value)) return undefined
  const items: T[] = []
  for (const entry of value) {
    const parsed = parse(entry)
    if (parsed === undefined) return undefined
    items.push(parsed)
  }
  return items
}

export type WithPlayback = { playback?: EditPlayback }

export function parsePlaybackField(value: unknown): WithPlayback | undefined {
  if (value === undefined) return {}
  if (!isRecord(value)) return undefined
  const strings = pickStrings(value, ['url', 'method', 'purpose', 'versionId', 'expiresAt'])
  return strings ? { playback: strings } : undefined
}

export function parseTimeline(value: unknown): EditTimeline | undefined {
  if (!isRecord(value)) return undefined
  const width = num(value.width)
  const height = num(value.height)
  const fps = num(value.fps)
  const frames = num(value.frames)
  const durationSeconds = num(value.durationSeconds)
  if (
    width === undefined ||
    height === undefined ||
    fps === undefined ||
    frames === undefined ||
    durationSeconds === undefined
  ) {
    return undefined
  }
  return { width, height, fps, frames, durationSeconds }
}

export function parseInterval(value: unknown): EditReferenceInterval | undefined {
  if (!isRecord(value)) return undefined
  const startSeconds = num(value.startSeconds)
  const endSeconds = num(value.endSeconds)
  if (startSeconds === undefined || endSeconds === undefined) return undefined
  return { startSeconds, endSeconds }
}

export function parseSampleRange(value: unknown): EditSampleRange | undefined {
  const interval = parseInterval(value)
  if (!interval || !isRecord(value)) return undefined
  const startFrame = num(value.startFrame)
  const endFrame = num(value.endFrame)
  if (startFrame === undefined || endFrame === undefined) return undefined
  return { ...interval, startFrame, endFrame }
}
