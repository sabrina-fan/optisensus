import { isIdentifier } from './access-policy.js'

export const FRAME_MEDIA_KINDS = ['material', 'sample', 'final', 'output'] as const
export type FrameMediaKind = (typeof FRAME_MEDIA_KINDS)[number]

export type FramePlayerVersion = {
  readonly versionId: string
  readonly fileName: string
  readonly kind: FrameMediaKind
  readonly marker: string
}

export type FrameMappingContext = {
  readonly version: string
  readonly timeBaseNumerator: number
  readonly timeBaseDenominator: number
  readonly frameIndex: number
  readonly frameStartPts: number
  readonly frameEndPts: number
}

export type TaskFrameContext = {
  readonly projectRevision: number
  readonly playerVersion: FramePlayerVersion
  readonly mapping: FrameMappingContext
  readonly attachmentsBefore: number
}

const SAFE_FILE_NAME = /^[^\s/\\:<>|"?*]{1,180}$/u
const SAFE_MARKER = /^[A-Za-z0-9._:-]{1,64}$/u
const PLAYER_KEYS = ['versionId', 'fileName', 'kind', 'marker']
const MAPPING_KEYS = [
  'version',
  'timeBaseNumerator',
  'timeBaseDenominator',
  'frameIndex',
  'frameStartPts',
  'frameEndPts',
]
const CONTEXT_KEYS = ['projectRevision', 'playerVersion', 'mapping', 'attachmentsBefore']

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function exactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  return (
    Object.keys(value).every((key) => keys.includes(key)) && keys.every((key) => Object.hasOwn(value, key))
  )
}

function intInRange(value: unknown, min: number, max = Number.MAX_SAFE_INTEGER): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max
}

function hasControlCharacter(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    if (value.charCodeAt(index) < 0x20) return true
  }
  return false
}

export function isSafeFileName(value: unknown): value is string {
  if (typeof value !== 'string') return false
  if (hasControlCharacter(value) || !SAFE_FILE_NAME.test(value)) return false
  if (value === '.' || value === '..' || value.startsWith('~') || value.startsWith('.')) return false
  return !value.includes('://') && !value.includes('..')
}

function parsePlayerVersion(value: unknown): FramePlayerVersion | undefined {
  if (!isRecord(value) || !exactKeys(value, PLAYER_KEYS)) return undefined
  if (!isIdentifier(value.versionId) || !isSafeFileName(value.fileName)) return undefined
  if (typeof value.kind !== 'string' || !(FRAME_MEDIA_KINDS as readonly string[]).includes(value.kind)) {
    return undefined
  }
  if (typeof value.marker !== 'string' || !SAFE_MARKER.test(value.marker)) return undefined
  return {
    versionId: value.versionId,
    fileName: value.fileName,
    kind: value.kind as FrameMediaKind,
    marker: value.marker,
  }
}

function parseMapping(value: unknown): FrameMappingContext | undefined {
  if (!isRecord(value) || !exactKeys(value, MAPPING_KEYS)) return undefined
  if (!isIdentifier(value.version)) return undefined
  if (!intInRange(value.timeBaseNumerator, 1) || !intInRange(value.timeBaseDenominator, 1)) return undefined
  if (!intInRange(value.frameIndex, 0)) return undefined
  if (!intInRange(value.frameStartPts, 0) || !intInRange(value.frameEndPts, 1)) return undefined
  if (value.frameEndPts <= value.frameStartPts) return undefined
  return {
    version: value.version,
    timeBaseNumerator: value.timeBaseNumerator,
    timeBaseDenominator: value.timeBaseDenominator,
    frameIndex: value.frameIndex,
    frameStartPts: value.frameStartPts,
    frameEndPts: value.frameEndPts,
  }
}

export function parseFrameContext(value: unknown): TaskFrameContext | undefined {
  if (!isRecord(value) || !exactKeys(value, CONTEXT_KEYS)) return undefined
  if (!intInRange(value.projectRevision, 1)) return undefined
  if (!intInRange(value.attachmentsBefore, 0, 1000)) return undefined
  const playerVersion = parsePlayerVersion(value.playerVersion)
  if (playerVersion === undefined) return undefined
  const mapping = parseMapping(value.mapping)
  if (mapping === undefined) return undefined
  return {
    projectRevision: value.projectRevision,
    playerVersion,
    mapping,
    attachmentsBefore: value.attachmentsBefore,
  }
}
