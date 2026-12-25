import { isIdentifier } from './access-policy.ts'
import { canonicalJson, sha256Hex, type MediaTime } from './mp-003-contract.ts'
import {
  contentTypeOf,
  MAX_ATTACHMENT_PIXELS,
  parseImageContentType,
  type ImageFormat,
} from './frame-image-info.ts'

export const MAX_FRAME_ATTACHMENTS = 3
export const MAX_ATTACHMENT_BYTES = 5_000_000
export const SCREENSHOT_MAX_LONG_EDGE = 1280
export const GENERIC_ATTACHMENT_MAX_LONG_EDGE = 1920
export const SCREENSHOT_JPEG_QUALITY_RATIO = 0.88
export const SCREENSHOT_JPEG_QUALITY_PERCENT = 88
export const MAX_ATTACHMENT_SECONDS = 10_800
const SHA256 = /^[0-9a-f]{64}$/u
const SECONDS_TEXT = /^(?:0|[1-9]\d*)(?:\.\d+)?$/u
const MARKER =
  /^\[cy-frame seq=([1-9]\d*) seconds=(0|[1-9]\d{0,4})\.(\d{3}) version=([A-Za-z0-9._:-]{1,128})\]$/u
const ATTACHMENT_KEYS = ['sequence', 'seconds', 'versionId', 'contentType', 'byteSize', 'width', 'height']
const ATTACHMENT_OPTIONAL = ['marker', 'sha256']

export type FrameAttachmentInput = {
  readonly sequence: number
  readonly seconds: string
  readonly versionId: string
  readonly contentType: string
  readonly byteSize: number
  readonly width: number
  readonly height: number
  readonly sha256?: string
  readonly marker?: string
}

export type FrameAttachmentEvidence = {
  readonly sequence: number
  readonly seconds: string
  readonly savedSeconds: string
  readonly versionId: string
  readonly marker: string
  readonly label: string
  readonly contentType: string
  readonly byteSize: number
  readonly width: number
  readonly height: number
  readonly sha256?: string
}

export type AttachmentFailure =
  | 'INVALID_ATTACHMENTS'
  | 'DUPLICATE_SEQUENCE'
  | 'INVALID_MARKER'
  | 'INVALID_VERSION'
  | 'SECONDS_OUT_OF_RANGE'
  | 'ATTACHMENT_LIMIT'
  | 'STATIC_TYPE_UNSUPPORTED'
  | 'ATTACHMENT_SIZE_INVALID'
  | 'TOO_MANY_PIXELS'
  | 'SCREENSHOT_DIMENSIONS_INVALID'
  | 'SCREENSHOT_SECONDS_MISMATCH'

export type AttachmentResult =
  | { readonly ok: true; readonly attachments: readonly FrameAttachmentEvidence[] }
  | { readonly ok: false; readonly code: AttachmentFailure }

function fail(code: AttachmentFailure): AttachmentResult {
  return { ok: false, code }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function intInRange(value: unknown, min: number, max = Number.MAX_SAFE_INTEGER): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max
}

function exactKeys(value: Record<string, unknown>): boolean {
  const allowed = [...ATTACHMENT_KEYS, ...ATTACHMENT_OPTIONAL]
  return (
    Object.keys(value).every((key) => allowed.includes(key)) &&
    ATTACHMENT_KEYS.every((key) => Object.hasOwn(value, key))
  )
}

export function parseSeconds(
  text: unknown,
): { rational: { n: bigint; d: bigint }; fixed3: string } | undefined {
  if (typeof text !== 'string' || !SECONDS_TEXT.test(text) || text.length > 20) return undefined
  const [whole = '0', frac = ''] = text.split('.')
  const digits = `${whole}${frac}`
  const scale = 10n ** BigInt(frac.length)
  const n = BigInt(digits)
  const d = scale
  const compare = n * 1000n - BigInt(MAX_ATTACHMENT_SECONDS) * d
  if (compare > 0) return { rational: { n, d }, fixed3: '' }
  const thousandths = (n * 1000n) / d
  const remainder = (n * 1000n) % d
  const rounded = remainder * 2n >= d ? thousandths + 1n : thousandths
  const whole3 = rounded / 1000n
  const frac3 = (rounded % 1000n).toString().padStart(3, '0')
  return { rational: { n, d }, fixed3: `${whole3}.${frac3}` }
}

function formatDecimal2(fixed3: string): string {
  const [whole = '0', frac = '000'] = fixed3.split('.')
  const hundredths = Number(frac.slice(0, 2))
  const third = frac[2] ?? '0'
  const rounded = third >= '5' ? hundredths + 1 : hundredths
  const carry = rounded >= 100 ? 1 : 0
  const shown = rounded % 100
  return `${Number(whole) + carry}.${String(shown).padStart(2, '0')}`
}

export function frameAttachmentLabel(savedSeconds: string, fileName: string): string {
  return `${formatDecimal2(savedSeconds)}s · ${fileName}`
}

export function frameAttachmentMarker(sequence: number, savedSeconds: string, versionId: string): string {
  return `[cy-frame seq=${sequence} seconds=${savedSeconds} version=${versionId}]`
}

export type ParsedFrameMarker = {
  readonly sequence: number
  readonly savedSeconds: string
  readonly versionId: string
}

export function parseFrameMarker(marker: string): ParsedFrameMarker | undefined {
  const match = MARKER.exec(marker)
  if (match === null) return undefined
  const sequence = Number(match[1])
  const whole = Number(match[2])
  const savedSeconds = `${match[2]}.${match[3]}`
  const versionId = match[4]!
  if (!Number.isSafeInteger(sequence) || sequence < 1 || whole > MAX_ATTACHMENT_SECONDS) return undefined
  if (whole === MAX_ATTACHMENT_SECONDS && match[3] !== '000') return undefined
  if (!isIdentifier(versionId)) return undefined
  return { sequence, savedSeconds, versionId }
}

export function scaledDimensions(
  width: number,
  height: number,
  maxLongEdge: number,
): { width: number; height: number } {
  const longEdge = Math.max(width, height)
  if (longEdge <= maxLongEdge) return { width, height }
  const roundHalfUp = (value: number): number => Math.max(1, Math.floor(value + 0.5))
  if (width >= height) {
    return { width: maxLongEdge, height: roundHalfUp((height * maxLongEdge) / width) }
  }
  return { width: roundHalfUp((width * maxLongEdge) / height), height: maxLongEdge }
}

export function screenshotDimensions(width: number, height: number): { width: number; height: number } {
  return scaledDimensions(width, height, SCREENSHOT_MAX_LONG_EDGE)
}

export function genericAttachmentDimensions(
  width: number,
  height: number,
): { width: number; height: number } {
  return scaledDimensions(width, height, GENERIC_ATTACHMENT_MAX_LONG_EDGE)
}

type EntryPayload = {
  readonly contentType: string
  readonly byteSize: number
  readonly width: number
  readonly height: number
}

function entryMetaFailure(value: Record<string, unknown>): AttachmentFailure | undefined {
  if (!intInRange(value.sequence, 1)) return 'DUPLICATE_SEQUENCE'
  if (!isIdentifier(value.versionId)) return 'INVALID_VERSION'
  if (value.marker !== undefined && typeof value.marker !== 'string') return 'INVALID_MARKER'
  const badSha =
    value.sha256 !== undefined && (typeof value.sha256 !== 'string' || !SHA256.test(value.sha256))
  if (badSha) return 'INVALID_ATTACHMENTS'
  return undefined
}

function parseEntryPayload(
  value: Record<string, unknown>,
):
  | { readonly ok: true; readonly payload: EntryPayload }
  | { readonly ok: false; readonly code: AttachmentFailure } {
  if (typeof value.contentType !== 'string') return { ok: false, code: 'INVALID_ATTACHMENTS' }
  if (!parseImageContentType(value.contentType)) return { ok: false, code: 'STATIC_TYPE_UNSUPPORTED' }
  if (!intInRange(value.byteSize, 1, MAX_ATTACHMENT_BYTES)) {
    return { ok: false, code: 'ATTACHMENT_SIZE_INVALID' }
  }
  if (!intInRange(value.width, 1, 65_535) || !intInRange(value.height, 1, 65_535)) {
    return { ok: false, code: 'INVALID_ATTACHMENTS' }
  }
  if (value.width * value.height > MAX_ATTACHMENT_PIXELS) return { ok: false, code: 'TOO_MANY_PIXELS' }
  return {
    ok: true,
    payload: {
      contentType: value.contentType,
      byteSize: value.byteSize,
      width: value.width,
      height: value.height,
    },
  }
}

function parseInputEntry(
  value: unknown,
): { ok: true; entry: FrameAttachmentInput; savedSeconds: string } | { ok: false; code: AttachmentFailure } {
  if (!isRecord(value) || !exactKeys(value)) return { ok: false, code: 'INVALID_ATTACHMENTS' }
  const metaFailure = entryMetaFailure(value)
  if (metaFailure !== undefined) return { ok: false, code: metaFailure }
  const seconds = parseSeconds(value.seconds)
  if (seconds === undefined) return { ok: false, code: 'INVALID_ATTACHMENTS' }
  if (seconds.fixed3 === '') return { ok: false, code: 'SECONDS_OUT_OF_RANGE' }
  const payload = parseEntryPayload(value)
  if (!payload.ok) return payload
  return {
    ok: true,
    savedSeconds: seconds.fixed3,
    entry: {
      sequence: value.sequence as number,
      seconds: value.seconds as string,
      versionId: value.versionId as string,
      contentType: payload.payload.contentType,
      byteSize: payload.payload.byteSize,
      width: payload.payload.width,
      height: payload.payload.height,
      ...(value.sha256 === undefined ? {} : { sha256: value.sha256 as string }),
      ...(value.marker === undefined ? {} : { marker: value.marker as string }),
    },
  }
}

function validateMarkerOf(entry: FrameAttachmentInput, savedSeconds: string): AttachmentFailure | undefined {
  const expected = frameAttachmentMarker(entry.sequence, savedSeconds, entry.versionId)
  if (entry.marker !== undefined && entry.marker !== expected) return 'INVALID_MARKER'
  return undefined
}

function validateStaticOf(entry: FrameAttachmentInput): AttachmentFailure | undefined {
  if (parseImageContentType(entry.contentType) === undefined) return 'STATIC_TYPE_UNSUPPORTED'
  return undefined
}

export function framePointSavedSeconds(point: MediaTime): string {
  const numerator = BigInt(point.pts) * BigInt(point.timeBaseNumerator) * 1000n
  const denominator = BigInt(point.timeBaseDenominator)
  const whole = numerator / denominator
  const remainder = numerator % denominator
  const rounded = remainder * 2n >= denominator ? whole + 1n : whole
  return `${rounded / 1000n}.${String(rounded % 1000n).padStart(3, '0')}`
}

function validateCurrentOf(
  entry: FrameAttachmentInput,
  savedSeconds: string,
  context: { versionId: string; requestPoint: MediaTime; sourceWidth?: number; sourceHeight?: number },
): AttachmentFailure | undefined {
  if (entry.contentType.toLowerCase() !== 'image/jpeg') return 'STATIC_TYPE_UNSUPPORTED'
  if (entry.versionId !== context.versionId) return 'INVALID_VERSION'
  const pointSaved = framePointSavedSeconds(context.requestPoint)
  if (savedSeconds !== pointSaved) return 'SCREENSHOT_SECONDS_MISMATCH'
  if (context.sourceWidth !== undefined && context.sourceHeight !== undefined) {
    const expected = screenshotDimensions(context.sourceWidth, context.sourceHeight)
    if (entry.width !== expected.width || entry.height !== expected.height) {
      return 'SCREENSHOT_DIMENSIONS_INVALID'
    }
  }
  return undefined
}

function uniqueSequences(entries: readonly { entry: FrameAttachmentInput }[]): boolean {
  const seen = new Set<number>()
  for (const { entry } of entries) {
    if (seen.has(entry.sequence)) return false
    seen.add(entry.sequence)
  }
  for (let index = 1; index <= entries.length; index += 1) {
    if (!seen.has(index)) return false
  }
  return true
}

function evidenceOf(
  entry: FrameAttachmentInput,
  savedSeconds: string,
  fileName: string,
): FrameAttachmentEvidence {
  const contentType = entry.contentType.toLowerCase() === 'image/jpg' ? 'image/jpeg' : entry.contentType
  return {
    sequence: entry.sequence,
    seconds: entry.seconds,
    savedSeconds,
    versionId: entry.versionId,
    marker: frameAttachmentMarker(entry.sequence, savedSeconds, entry.versionId),
    label: frameAttachmentLabel(savedSeconds, fileName),
    contentType,
    byteSize: entry.byteSize,
    width: entry.width,
    height: entry.height,
    ...(entry.sha256 === undefined ? {} : { sha256: entry.sha256 }),
  }
}

type ParsedEntry = { readonly entry: FrameAttachmentInput; readonly savedSeconds: string }

type AttachmentContext = {
  versionId: string
  fileName: string
  requestPoint: MediaTime
  sourceWidth?: number
  sourceHeight?: number
}

function parseEntries(
  value: readonly unknown[],
):
  | { readonly ok: true; readonly items: readonly ParsedEntry[] }
  | { readonly ok: false; readonly code: AttachmentFailure } {
  const items: ParsedEntry[] = []
  for (const raw of value) {
    const item = parseInputEntry(raw)
    if (!item.ok) return { ok: false, code: item.code }
    items.push({ entry: item.entry, savedSeconds: item.savedSeconds })
  }
  return { ok: true, items }
}

function entryFailureOf(
  item: ParsedEntry,
  current: boolean,
  context: AttachmentContext,
): AttachmentFailure | undefined {
  const markerFailure = validateMarkerOf(item.entry, item.savedSeconds)
  if (markerFailure !== undefined) return markerFailure
  return current ? validateCurrentOf(item.entry, item.savedSeconds, context) : validateStaticOf(item.entry)
}

export function parseFrameAttachments(value: unknown, context: AttachmentContext): AttachmentResult {
  if (!Array.isArray(value) || value.length === 0) return fail('INVALID_ATTACHMENTS')
  if (value.length > MAX_FRAME_ATTACHMENTS) return fail('ATTACHMENT_LIMIT')
  const parsed = parseEntries(value)
  if (!parsed.ok) return fail(parsed.code)
  if (!uniqueSequences(parsed.items)) return fail('DUPLICATE_SEQUENCE')
  for (const [index, item] of parsed.items.entries()) {
    const failure = entryFailureOf(item, index === parsed.items.length - 1, context)
    if (failure !== undefined) return fail(failure)
  }
  return {
    ok: true,
    attachments: parsed.items.map((item) => evidenceOf(item.entry, item.savedSeconds, context.fileName)),
  }
}

export function attachmentDigest(attachments: readonly FrameAttachmentEvidence[]): string {
  return sha256Hex(
    canonicalJson(
      attachments.map((entry) => ({
        sequence: entry.sequence,
        seconds: entry.seconds,
        savedSeconds: entry.savedSeconds,
        versionId: entry.versionId,
        marker: entry.marker,
        contentType: entry.contentType,
        byteSize: entry.byteSize,
        width: entry.width,
        height: entry.height,
        ...(entry.sha256 === undefined ? {} : { sha256: entry.sha256 }),
      })),
    ),
  )
}

export function normalizedContentType(format: ImageFormat): string {
  return contentTypeOf(format)
}

export function secondsInputValid(value: string): boolean {
  return SECONDS_TEXT.test(value) && parseSeconds(value)?.fixed3 !== ''
}
