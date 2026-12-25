import { isIdentifier } from './access-policy.js'
import { MAX_ATTACHMENT_PIXELS, parseImageContentType } from './frame-image-info.js'
import { intInRange, isRecord } from './frame-studio-types.js'
import {
  MAX_ATTACHMENT_BYTES,
  MAX_FRAME_ATTACHMENTS,
  frameAttachmentLabel,
  frameAttachmentMarker,
  parseSeconds,
  type FrameAttachmentEvidence,
} from './frame-attachments.js'

const SHA256 = /^[0-9a-f]{64}$/u

function nonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 512
}

const STORED_REQUIRED = [
  'sequence',
  'seconds',
  'savedSeconds',
  'versionId',
  'marker',
  'label',
  'contentType',
  'byteSize',
  'width',
  'height',
]
const STORED_OPTIONAL = ['sha256']

function storedKeysValid(value: Record<string, unknown>): boolean {
  const allowed = [...STORED_REQUIRED, ...STORED_OPTIONAL]
  return (
    Object.keys(value).every((key) => allowed.includes(key)) &&
    STORED_REQUIRED.every((key) => Object.hasOwn(value, key))
  )
}

function validStoredSha(value: unknown): boolean {
  if (value === undefined) return true
  return typeof value === 'string' && SHA256.test(value)
}

type StoredTiming = {
  readonly sequence: number
  readonly seconds: string
  readonly savedSeconds: string
  readonly versionId: string
}

function storedTimingOf(value: Record<string, unknown>): StoredTiming | undefined {
  if (!intInRange(value.sequence, 1) || !isIdentifier(value.versionId)) return undefined
  if (!nonEmptyString(value.seconds) || !nonEmptyString(value.savedSeconds)) return undefined
  const seconds = parseSeconds(value.seconds)
  if (seconds === undefined || seconds.fixed3 === '' || seconds.fixed3 !== value.savedSeconds) {
    return undefined
  }
  return {
    sequence: value.sequence,
    seconds: value.seconds,
    savedSeconds: value.savedSeconds,
    versionId: value.versionId,
  }
}

function storedMarkingOf(
  value: Record<string, unknown>,
  timing: StoredTiming,
): { readonly marker: string; readonly label: string } | undefined {
  if (!nonEmptyString(value.label) || !nonEmptyString(value.marker)) return undefined
  if (value.marker !== frameAttachmentMarker(timing.sequence, timing.savedSeconds, timing.versionId)) {
    return undefined
  }
  const labelPrefix = frameAttachmentLabel(timing.savedSeconds, '')
  if (!value.label.startsWith(labelPrefix) || value.label.length <= labelPrefix.length) return undefined
  return { marker: value.marker, label: value.label }
}

type StoredPayload = {
  readonly contentType: string
  readonly byteSize: number
  readonly width: number
  readonly height: number
  readonly sha256?: string
}

function storedPayloadOf(value: Record<string, unknown>): StoredPayload | undefined {
  if (!nonEmptyString(value.contentType) || !parseImageContentType(value.contentType)) return undefined
  if (!intInRange(value.byteSize, 1, MAX_ATTACHMENT_BYTES)) return undefined
  if (!intInRange(value.width, 1, 65_535) || !intInRange(value.height, 1, 65_535)) return undefined
  if (value.width * value.height > MAX_ATTACHMENT_PIXELS) return undefined
  if (!validStoredSha(value.sha256)) return undefined
  return {
    contentType: value.contentType,
    byteSize: value.byteSize,
    width: value.width,
    height: value.height,
    ...(typeof value.sha256 === 'string' ? { sha256: value.sha256 } : {}),
  }
}

function storedEntry(value: unknown): FrameAttachmentEvidence | undefined {
  if (!isRecord(value) || !storedKeysValid(value)) return undefined
  const timing = storedTimingOf(value)
  if (timing === undefined) return undefined
  const marking = storedMarkingOf(value, timing)
  if (marking === undefined) return undefined
  const payload = storedPayloadOf(value)
  if (payload === undefined) return undefined
  return {
    sequence: timing.sequence,
    seconds: timing.seconds,
    savedSeconds: timing.savedSeconds,
    versionId: timing.versionId,
    marker: marking.marker,
    label: marking.label,
    contentType: payload.contentType,
    byteSize: payload.byteSize,
    width: payload.width,
    height: payload.height,
    ...(payload.sha256 === undefined ? {} : { sha256: payload.sha256 }),
  }
}

function parseStoredEntries(value: readonly unknown[]): readonly FrameAttachmentEvidence[] | undefined {
  const entries: FrameAttachmentEvidence[] = []
  for (const raw of value) {
    const parsed = storedEntry(raw)
    if (parsed === undefined) return undefined
    entries.push(parsed)
  }
  return entries
}

function sequentialSequences(entries: readonly FrameAttachmentEvidence[]): boolean {
  const seen = new Set(entries.map((entry) => entry.sequence))
  if (seen.size !== entries.length) return false
  return entries.every((entry, index) => entry.sequence === index + 1)
}

function storedStaticPrefixValid(entries: readonly FrameAttachmentEvidence[]): boolean {
  for (let index = 0; index < entries.length - 1; index += 1) {
    if (parseImageContentType(entries[index]!.contentType) === undefined) return false
  }
  return true
}

export function parseStoredAttachments(value: unknown): readonly FrameAttachmentEvidence[] | undefined {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_FRAME_ATTACHMENTS) {
    return undefined
  }
  const entries = parseStoredEntries(value)
  if (entries === undefined) return undefined
  if (!sequentialSequences(entries)) return undefined
  if (!storedStaticPrefixValid(entries)) return undefined
  const current = entries.at(-1)!
  return current.contentType.toLowerCase() === 'image/jpeg' ? entries : undefined
}
