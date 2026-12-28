import { isIdentifier } from '../access-policy.ts'
import { EDITOR_MAX_SUBTITLES, EDITOR_MAX_SUBTITLE_LENGTH, type SubtitleInput } from '../editor/types.ts'
import { EditorDeliveryError } from './errors.ts'
import type { ExportResolution, HandoffInput, HandoffSourceKind } from './types.ts'

type RecordValue = Record<string, unknown>

const HANDOFF_KEYS = [
  'sourceKind',
  'sourceId',
  'sourceVersion',
  'sourceTitle',
  'sourceAsset',
  'width',
  'height',
  'fps',
  'frameCount',
  'subtitles',
  'bookId',
  'projectName',
]
const HANDOFF_REQUIRED = [
  'sourceKind',
  'sourceId',
  'sourceVersion',
  'sourceTitle',
  'sourceAsset',
  'width',
  'height',
  'fps',
  'frameCount',
]
const SOURCE_ASSET_KEYS = ['assetId', 'versionId']
const SUBTITLE_KEYS = ['id', 'fromFrame', 'toFrame', 'text']
const SUBTITLE_REQUIRED = ['fromFrame', 'toFrame', 'text']
const MAX_TEXT = 200
const MAX_VERSION = 1_000_000

function invalid(): never {
  throw new EditorDeliveryError('DELIVERY_INVALID_INPUT')
}

function recordOf(value: unknown): RecordValue | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as RecordValue)
    : undefined
}

function exactRecord(value: unknown, allowed: readonly string[], required: readonly string[]): RecordValue {
  const record = recordOf(value)
  if (!record) invalid()
  const keys = Object.keys(record)
  if (keys.some((key) => !allowed.includes(key))) invalid()
  if (!required.every((key) => Object.hasOwn(record, key))) invalid()
  return record
}

function safeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value)
}

function validText(value: unknown, maxLength: number): value is string {
  if (typeof value !== 'string') return false
  const trimmed = value.trim()
  if (trimmed.length === 0 || trimmed.length > maxLength) return false
  for (const char of trimmed) {
    const code = char.codePointAt(0) ?? 0
    if (code < 0x20 || code === 0x7f) return false
  }
  return true
}

function sourceKindOf(value: unknown): HandoffSourceKind {
  return value === 'auto-edit' || value === 'book-draft' ? value : invalid()
}

function sourceIdOf(value: unknown): string {
  return typeof value === 'string' && isIdentifier(value) ? value : invalid()
}

function sourceVersionOf(value: unknown): number {
  return safeInt(value) && value >= 1 && value <= MAX_VERSION ? value : invalid()
}

function sourceAssetOf(value: unknown): { assetId: string; versionId: string } {
  const record = exactRecord(value, SOURCE_ASSET_KEYS, SOURCE_ASSET_KEYS)
  const assetId = sourceIdOf(record.assetId)
  const versionId = sourceIdOf(record.versionId)
  return { assetId, versionId }
}

function optionalIdentifier(source: RecordValue, key: string): string | undefined {
  if (!Object.hasOwn(source, key) || source[key] === undefined) return undefined
  return sourceIdOf(source[key])
}

function optionalName(source: RecordValue, key: string): string | undefined {
  if (!Object.hasOwn(source, key) || source[key] === undefined) return undefined
  if (!validText(source[key], MAX_TEXT)) invalid()
  return (source[key] as string).trim()
}

function subtitleOf(value: unknown): SubtitleInput {
  const record = exactRecord(value, SUBTITLE_KEYS, SUBTITLE_REQUIRED)
  const { fromFrame, toFrame, text } = record
  if (!safeInt(fromFrame) || !safeInt(toFrame)) invalid()
  if (typeof text !== 'string' || text.trim().length > EDITOR_MAX_SUBTITLE_LENGTH) invalid()
  const id = optionalIdentifier(record, 'id')
  return {
    fromFrame,
    toFrame,
    text,
    ...(id === undefined ? {} : { id }),
  }
}

function subtitlesOf(value: unknown): SubtitleInput[] {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length > EDITOR_MAX_SUBTITLES) invalid()
  return value.map(subtitleOf)
}

function numericFields(source: RecordValue): Pick<HandoffInput, 'width' | 'height' | 'fps' | 'frameCount'> {
  const { width, height, fps, frameCount } = source
  if (!safeInt(width) || !safeInt(height) || !safeInt(frameCount)) invalid()
  if (typeof fps !== 'number' || !Number.isFinite(fps)) invalid()
  return { width, height, fps, frameCount }
}

function bookFields(source: RecordValue, kind: HandoffSourceKind): Pick<HandoffInput, 'bookId'> {
  const bookId = optionalIdentifier(source, 'bookId')
  if (kind === 'book-draft') {
    if (bookId === undefined) invalid()
    return { bookId }
  }
  if (bookId !== undefined) invalid()
  return {}
}

export function parseHandoffBody(body: unknown): HandoffInput {
  const source = exactRecord(body, HANDOFF_KEYS, HANDOFF_REQUIRED)
  const sourceKind = sourceKindOf(source.sourceKind)
  const sourceId = sourceIdOf(source.sourceId)
  const sourceVersion = sourceVersionOf(source.sourceVersion)
  if (!validText(source.sourceTitle, MAX_TEXT)) invalid()
  const sourceTitle = (source.sourceTitle as string).trim()
  const sourceAsset = sourceAssetOf(source.sourceAsset)
  const numbers = numericFields(source)
  const subtitles = subtitlesOf(source.subtitles)
  const book = bookFields(source, sourceKind)
  const projectName = optionalName(source, 'projectName')
  return {
    sourceKind,
    sourceId,
    sourceVersion,
    sourceTitle,
    sourceAsset,
    ...numbers,
    subtitles,
    ...book,
    ...(projectName === undefined ? {} : { projectName }),
  }
}

export function parseEmptyBody(body: unknown): void {
  if (body === undefined) return
  const record = recordOf(body)
  if (!record || Object.keys(record).length > 0) invalid()
}

type ExportInput = { revision?: number; resolution?: ExportResolution; requestId?: string }

export function parseExportBody(body: unknown): ExportInput {
  if (body === undefined) return {}
  const { revision, resolution, requestId } = exactRecord(body, ['revision', 'resolution', 'requestId'], [])
  const input: ExportInput = {}
  if (requestId !== undefined) {
    if (!isIdentifier(requestId)) invalid()
    input.requestId = requestId
  }
  if (revision !== undefined) {
    if (!safeInt(revision) || revision < 0) invalid()
    input.revision = revision
  }
  if (resolution !== undefined) {
    if (resolution !== '720p' && resolution !== '1080p') invalid()
    input.resolution = resolution
  }
  return input
}
