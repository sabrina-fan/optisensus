import {
  attachmentLabel,
  frameMarker,
  parseFrameMarker,
  screenshotDimensions,
} from './frame-studio-rational.ts'
import {
  normalizeGenericAttachment,
  type GenericAttachmentNormalization,
  type StudioAttachment,
  type StudioStaticImageType,
} from './frame-studio-attachment-format.ts'

export {
  jobAttachmentOf,
  normalizeGenericAttachment,
  staticSavedSecondsOf,
} from './frame-studio-attachment-format.ts'
export type {
  GenericAttachmentNormalization,
  StudioAttachment,
  StudioAttachmentKind,
  StudioStaticImageType,
} from './frame-studio-attachment-format.ts'

export const MAX_STUDIO_ATTACHMENTS = 3
export const MAX_STUDIO_ATTACHMENT_BYTES = 5_000_000
export const MAX_STUDIO_ATTACHMENT_PIXELS = 24_000_000
export const MAX_STUDIO_ATTACHMENT_SECONDS = 10_800
export const SCREENSHOT_MAX_LONG_EDGE = 1280
export const GENERIC_ATTACHMENT_MAX_LONG_EDGE = 1920
export const SCREENSHOT_JPEG_QUALITY = 0.88

export type StudioAttachmentState = {
  readonly items: readonly StudioAttachment[]
}

export type AttachmentFailureCode =
  | 'ATTACHMENT_LIMIT'
  | 'EMPTY_IMAGE'
  | 'ATTACHMENT_SIZE_INVALID'
  | 'STATIC_TYPE_UNSUPPORTED'
  | 'IMAGE_UNDECODABLE'
  | 'TOO_MANY_PIXELS'
  | 'INVALID_DIMENSIONS'
  | 'DUPLICATE_SEQUENCE'
  | 'INVALID_MARKER'
  | 'INVALID_VERSION'
  | 'SECONDS_OUT_OF_RANGE'
  | 'SCREENSHOT_DIMENSIONS_INVALID'
  | 'SCREENSHOT_SECONDS_MISMATCH'
  | 'DUPLICATE_ID'

export type AttachmentFailure = {
  readonly ok: false
  readonly code: AttachmentFailureCode
  readonly message: string
}

export const EMPTY_ATTACHMENT_STATE: StudioAttachmentState = { items: [] }

function failure(code: AttachmentFailureCode, message: string): AttachmentFailure {
  return { ok: false, code, message }
}

function hasPngMagic(bytes: Uint8Array): boolean {
  if (bytes.length < 8) return false
  const magic = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
  return magic.every((value, index) => bytes[index] === value)
}

function hasJpegMagic(bytes: Uint8Array): boolean {
  return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
}

function hasWebpMagic(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false
  const text = (start: number, end: number): string => String.fromCharCode(...bytes.subarray(start, end))
  return text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP'
}

export function sniffStaticImageType(bytes: Uint8Array): StudioStaticImageType | undefined {
  if (hasPngMagic(bytes)) return 'image/png'
  if (hasJpegMagic(bytes)) return 'image/jpeg'
  if (hasWebpMagic(bytes)) return 'image/webp'
  return undefined
}

function validStaticType(value: string): StudioStaticImageType | undefined {
  const normalized = value.toLowerCase() === 'image/jpg' ? 'image/jpeg' : value.toLowerCase()
  if (normalized === 'image/png' || normalized === 'image/jpeg' || normalized === 'image/webp') {
    return normalized
  }
  return undefined
}

export type StaticAttachmentCandidate = {
  readonly id: string
  readonly fileName: string
  readonly declaredType: string
  readonly bytes: Uint8Array
  readonly width: number
  readonly height: number
  readonly seconds: string
  readonly versionId: string
  readonly sourceFileName: string
  readonly sha256?: string
}

function staticTypeCheck(
  candidate: Omit<StaticAttachmentCandidate, 'id' | 'seconds' | 'versionId' | 'sourceFileName'>,
): { readonly ok: true; readonly contentType: StudioStaticImageType } | AttachmentFailure {
  const declared = validStaticType(candidate.declaredType)
  if (declared === undefined) {
    return failure('STATIC_TYPE_UNSUPPORTED', '仅支持静态 PNG、JPEG、WebP 图片')
  }
  const sniffed = sniffStaticImageType(candidate.bytes)
  if (sniffed === undefined) {
    return failure('STATIC_TYPE_UNSUPPORTED', '图片内容不是可识别的静态 PNG、JPEG、WebP')
  }
  if (sniffed !== declared) {
    return failure('STATIC_TYPE_UNSUPPORTED', '图片内容类型与声明不一致')
  }
  return { ok: true, contentType: sniffed }
}

function validImageDimensions(width: number, height: number): boolean {
  return (
    Number.isSafeInteger(width) &&
    Number.isSafeInteger(height) &&
    width >= 1 &&
    height >= 1 &&
    width <= 65_535 &&
    height <= 65_535
  )
}

export function validateStaticAttachmentCandidate(
  input: Omit<StaticAttachmentCandidate, 'id' | 'seconds' | 'versionId' | 'sourceFileName'>,
):
  | {
      readonly ok: true
      readonly contentType: StudioStaticImageType
      readonly normalization: GenericAttachmentNormalization
    }
  | AttachmentFailure {
  if (input.bytes.byteLength === 0) return failure('EMPTY_IMAGE', '空图片不能作为附件')
  if (input.bytes.byteLength > MAX_STUDIO_ATTACHMENT_BYTES) {
    return failure('ATTACHMENT_SIZE_INVALID', '图片超过 5,000,000 字节，不能作为附件')
  }
  const checked = staticTypeCheck(input)
  if (!checked.ok) return checked
  if (!validImageDimensions(input.width, input.height)) {
    return failure('INVALID_DIMENSIONS', '图片尺寸无效，无法解码')
  }
  if (input.width * input.height > MAX_STUDIO_ATTACHMENT_PIXELS) {
    return failure('TOO_MANY_PIXELS', '图片超过 2400 万像素上限')
  }
  return {
    ok: true,
    contentType: checked.contentType,
    normalization: normalizeGenericAttachment(input.width, input.height),
  }
}

export function validAttachmentSeconds(seconds: string): boolean {
  const match = /^(?:0|[1-9]\d*)(?:\.\d+)?$/u.exec(seconds)
  if (!match) return false
  const [whole = '0', fraction = ''] = seconds.split('.')
  if (Number(whole) > MAX_STUDIO_ATTACHMENT_SECONDS) return false
  if (Number(whole) === MAX_STUDIO_ATTACHMENT_SECONDS) {
    return fraction.split('').every((digit) => digit === '0')
  }
  return true
}

const VERSION_ID = /^[A-Za-z0-9._:-]{1,128}$/u

function sequenceFailure(
  item: StudioAttachment,
  index: number,
  seenSequences: Set<number>,
): AttachmentFailure | undefined {
  if (item.sequence < 1 || seenSequences.has(item.sequence)) {
    return failure('DUPLICATE_SEQUENCE', '附件序号必须唯一且从 1 开始')
  }
  seenSequences.add(item.sequence)
  if (item.sequence !== index + 1) {
    return failure('DUPLICATE_SEQUENCE', '附件序号必须连续从 1 递增')
  }
  return undefined
}

function itemMetadataFailure(item: StudioAttachment): AttachmentFailure | undefined {
  if (!validAttachmentSeconds(item.seconds)) {
    return failure('SECONDS_OUT_OF_RANGE', '附件时间必须在 0～10800 秒内')
  }
  if (!VERSION_ID.test(item.versionId)) {
    return failure('INVALID_VERSION', '附件版本标识不合法')
  }
  const parsed = parseFrameMarker(item.marker)
  if (
    parsed === undefined ||
    parsed.sequence !== item.sequence ||
    parsed.savedSeconds !== item.seconds ||
    parsed.versionId !== item.versionId
  ) {
    return failure('INVALID_MARKER', '附件帧标记不合法或与序号、时间、版本不一致')
  }
  return undefined
}

function itemFailure(
  item: StudioAttachment,
  index: number,
  seenIds: Set<string>,
  seenSequences: Set<number>,
): AttachmentFailure | undefined {
  if (seenIds.has(item.id)) return failure('DUPLICATE_ID', '附件标识重复')
  seenIds.add(item.id)
  return sequenceFailure(item, index, seenSequences) ?? itemMetadataFailure(item)
}

function trailingFailure(attachments: readonly StudioAttachment[]): AttachmentFailure | undefined {
  const currentCount = attachments.filter((entry) => entry.kind === 'current').length
  if (currentCount > 1) return failure('INVALID_MARKER', '当前帧附件只能有一张')
  if (currentCount > 0 && attachments.at(-1)?.kind !== 'current') {
    return failure('INVALID_MARKER', '当前帧附件必须位于末尾')
  }
  return undefined
}

export function validationFailureOf(attachments: readonly StudioAttachment[]): AttachmentFailure | undefined {
  if (attachments.length > MAX_STUDIO_ATTACHMENTS) {
    return failure('ATTACHMENT_LIMIT', '每轮最多 3 张附件')
  }
  const seenIds = new Set<string>()
  const seenSequences = new Set<number>()
  for (const [index, item] of attachments.entries()) {
    const failed = itemFailure(item, index, seenIds, seenSequences)
    if (failed !== undefined) return failed
  }
  return trailingFailure(attachments)
}

export function renumberAttachments(attachments: readonly StudioAttachment[]): StudioAttachment[] {
  return attachments.map((entry, index) => {
    const sequence = index + 1
    return {
      ...entry,
      sequence,
      marker: frameMarker(sequence, entry.seconds, entry.versionId),
      label: attachmentLabel(entry.seconds, entry.fileName),
    }
  })
}

export function addStaticAttachment(
  state: StudioAttachmentState,
  candidate: StaticAttachmentCandidate,
):
  | { readonly ok: true; readonly state: StudioAttachmentState; readonly item: StudioAttachment }
  | AttachmentFailure {
  if (state.items.length >= MAX_STUDIO_ATTACHMENTS) {
    return failure('ATTACHMENT_LIMIT', '图片已满 3 张，请先移除一张后再添加')
  }
  if (state.items.some((entry) => entry.id === candidate.id)) {
    return failure('DUPLICATE_ID', '附件标识重复')
  }
  const checked = validateStaticAttachmentCandidate(candidate)
  if (!checked.ok) return checked
  if (!validAttachmentSeconds(candidate.seconds)) {
    return failure('SECONDS_OUT_OF_RANGE', '附件时间必须在 0～10800 秒内')
  }
  const base: StudioAttachment = {
    id: candidate.id,
    kind: 'static',
    sequence: state.items.length + 1,
    seconds: candidate.seconds,
    versionId: candidate.versionId,
    fileName: candidate.sourceFileName,
    contentType: checked.contentType,
    byteSize: candidate.bytes.byteLength,
    width: candidate.width,
    height: candidate.height,
    marker: '',
    label: '',
    ...(candidate.sha256 === undefined ? {} : { sha256: candidate.sha256 }),
  }
  const existingCurrent = state.items.find((entry) => entry.kind === 'current')
  const statics = state.items.filter((entry) => entry.kind !== 'current')
  const next = renumberAttachments([
    ...statics,
    base,
    ...(existingCurrent === undefined ? [] : [existingCurrent]),
  ])
  return { ok: true, state: { items: next }, item: next.find((entry) => entry.id === candidate.id)! }
}

export type CurrentAttachmentCandidate = {
  readonly id: string
  readonly bytes: Uint8Array
  readonly width: number
  readonly height: number
  readonly savedSeconds: string
  readonly versionId: string
  readonly fileName: string
  readonly displayWidth: number
  readonly displayHeight: number
  readonly sha256?: string
}

function currentBytesFailure(candidate: CurrentAttachmentCandidate): AttachmentFailure | undefined {
  if (candidate.bytes.byteLength === 0) return failure('EMPTY_IMAGE', '当前帧截图为空，未附图')
  if (candidate.bytes.byteLength > MAX_STUDIO_ATTACHMENT_BYTES) {
    return failure('ATTACHMENT_SIZE_INVALID', '截图超过 5,000,000 字节上限')
  }
  if (!hasJpegMagic(candidate.bytes)) {
    return failure('STATIC_TYPE_UNSUPPORTED', '当前帧截图必须为 JPEG')
  }
  return undefined
}

function currentMetadataFailure(candidate: CurrentAttachmentCandidate): AttachmentFailure | undefined {
  if (!validAttachmentSeconds(candidate.savedSeconds)) {
    return failure('SECONDS_OUT_OF_RANGE', '截图时间超出 0～10800 秒')
  }
  const expected = screenshotDimensions(candidate.displayWidth, candidate.displayHeight, 0)
  if (
    candidate.width !== expected.width ||
    candidate.height !== expected.height ||
    candidate.width * candidate.height > MAX_STUDIO_ATTACHMENT_PIXELS
  ) {
    return failure('SCREENSHOT_DIMENSIONS_INVALID', `截图尺寸必须为 ${expected.width}×${expected.height}`)
  }
  if (!VERSION_ID.test(candidate.versionId)) {
    return failure('INVALID_VERSION', '附件版本标识不合法')
  }
  return undefined
}

export function addCurrentAttachment(
  state: StudioAttachmentState,
  candidate: CurrentAttachmentCandidate,
):
  | { readonly ok: true; readonly state: StudioAttachmentState; readonly item: StudioAttachment }
  | AttachmentFailure {
  const statics = state.items.filter((entry) => entry.kind !== 'current')
  if (statics.length >= MAX_STUDIO_ATTACHMENTS) {
    return failure('ATTACHMENT_LIMIT', '图片已满 3 张，请先主动移除一张后再附当前帧')
  }
  if (state.items.some((entry) => entry.id === candidate.id)) {
    return failure('DUPLICATE_ID', '附件标识重复')
  }
  const bytesFailure = currentBytesFailure(candidate)
  if (bytesFailure !== undefined) return bytesFailure
  const metadataFailure = currentMetadataFailure(candidate)
  if (metadataFailure !== undefined) return metadataFailure
  const base: StudioAttachment = {
    id: candidate.id,
    kind: 'current',
    sequence: statics.length + 1,
    seconds: candidate.savedSeconds,
    versionId: candidate.versionId,
    fileName: candidate.fileName,
    contentType: 'image/jpeg',
    byteSize: candidate.bytes.byteLength,
    width: candidate.width,
    height: candidate.height,
    marker: '',
    label: '',
    ...(candidate.sha256 === undefined ? {} : { sha256: candidate.sha256 }),
  }
  const next = renumberAttachments([...statics, base])
  const validated = validationFailureOf(next)
  if (validated) return validated
  return { ok: true, state: { items: next }, item: next.find((entry) => entry.id === candidate.id)! }
}

export function removeAttachment(
  state: StudioAttachmentState,
  attachmentId: string,
): { readonly state: StudioAttachmentState; readonly removed: StudioAttachment | null } {
  const removed = state.items.find((entry) => entry.id === attachmentId) ?? null
  if (removed === null) return { state, removed: null }
  const remaining = state.items.filter((entry) => entry.id !== attachmentId)
  return { state: { items: renumberAttachments(remaining) }, removed }
}

export function replaceAttachmentsForVersion(
  state: StudioAttachmentState,
  versionId: string,
  fileName: string,
): { readonly state: StudioAttachmentState; readonly dropped: number } {
  const kept = state.items.filter((entry) => entry.versionId === versionId)
  const dropped = state.items.length - kept.length
  if (dropped === 0) return { state, dropped: 0 }
  return {
    state: {
      items: renumberAttachments(
        kept.map((entry) => ({ ...entry, fileName, label: attachmentLabel(entry.seconds, fileName) })),
      ),
    },
    dropped,
  }
}
