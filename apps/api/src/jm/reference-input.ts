import { JmError } from './errors.js'
import { hasControlCharacter, JM_MAX_BYTES, normalizedContentType, validContentType } from './policy.js'
import {
  normalizeReferenceRole,
  referenceContentTypeAllowed,
  type CropRegion,
  type JmReferenceRole,
  type TrimRange,
} from './reference-policy.js'
import { checkAllowed, failure, JM_MAX_SCENE_LENGTH, recordOf, type JmParsed } from './values.js'
import { parseOptionalShootingMode, parseOptionalWardrobe } from './prompt-policy.js'
import type { JmShootingMode } from './types.js'

const MAX_VERSION_ID_LENGTH = 200
const versionIdPattern = /^[A-Za-z0-9._:-]+$/u

function parseVersionId(raw: unknown): JmParsed<string> {
  if (
    typeof raw !== 'string' ||
    raw.length === 0 ||
    raw.length > MAX_VERSION_ID_LENGTH ||
    !versionIdPattern.test(raw)
  ) {
    return failure()
  }
  return { ok: true, value: raw }
}

function parseExpectedVersion(raw: unknown): JmParsed<number> {
  if (typeof raw !== 'number' || !Number.isSafeInteger(raw) || raw < 1) return failure()
  return { ok: true, value: raw }
}

function parseBodyRecord(body: unknown, allowed: readonly string[]): JmParsed<Record<string, unknown>> {
  const record = recordOf(body)
  if (!record) return failure()
  const shape = checkAllowed(record, allowed)
  if (!shape.ok) return failure(shape.tampered)
  return { ok: true, value: record }
}

export function parseReferenceRole(raw: string): JmReferenceRole {
  const role = normalizeReferenceRole(raw)
  if (!role) {
    throw new JmError(
      'JM_REFERENCE_ROLE_INVALID',
      '参考素材角色仅支持人物、产品、场地、服装或场景选款图',
      'invalid_jm_input',
    )
  }
  return role
}

function parseCrop(raw: unknown): JmParsed<CropRegion> {
  const record = recordOf(raw)
  if (!record) return failure()
  const shape = checkAllowed(record, ['x', 'y', 'width', 'height'])
  if (!shape.ok) return failure(shape.tampered)
  const values = [record.x, record.y, record.width, record.height]
  if (values.some((value) => typeof value !== 'number' || !Number.isInteger(value))) {
    return failure()
  }
  return {
    ok: true,
    value: {
      x: record.x as number,
      y: record.y as number,
      width: record.width as number,
      height: record.height as number,
    },
  }
}

function parseTrim(raw: unknown): JmParsed<TrimRange> {
  const record = recordOf(raw)
  if (!record) return failure()
  const shape = checkAllowed(record, ['start', 'duration'])
  if (!shape.ok) return failure(shape.tampered)
  const start = record.start ?? 0
  const duration = record.duration
  if (typeof start !== 'number' || !Number.isFinite(start) || start < 0) return failure()
  if (typeof duration !== 'number' || !Number.isFinite(duration) || duration <= 0) return failure()
  return { ok: true, value: { start, duration } }
}

function parseOptionalCrop(raw: unknown): JmParsed<CropRegion | null> {
  if (raw === undefined || raw === null) return { ok: true, value: null }
  return parseCrop(raw)
}

function parseOptionalTrim(raw: unknown): JmParsed<TrimRange | null> {
  if (raw === undefined || raw === null) return { ok: true, value: null }
  return parseTrim(raw)
}

function parseOptionalRegionFields(record: Record<string, unknown>, allowed: string[]): JmParsed<true> {
  const shape = checkAllowed(record, allowed)
  if (!shape.ok) return failure(shape.tampered)
  return { ok: true, value: true }
}

export type ReferenceUploadCreateInput = {
  fileName: string
  contentType: string
  byteSize: number
}

function parseUploadFileName(raw: unknown): JmParsed<string> {
  if (
    typeof raw !== 'string' ||
    raw.length === 0 ||
    raw.length > 255 ||
    raw.trim().length === 0 ||
    hasControlCharacter(raw) ||
    /[\\/]/u.test(raw)
  ) {
    return failure(false, 'JM_UPLOAD_FORMAT_UNSUPPORTED', '参考媒体文件名无效')
  }
  return { ok: true, value: raw }
}

function parseUploadContentType(role: JmReferenceRole, raw: unknown): JmParsed<string> {
  if (!validContentType(raw)) return failure()
  const contentType = normalizedContentType(raw)
  if (!referenceContentTypeAllowed(role, contentType)) {
    return failure(false, 'JM_UPLOAD_FORMAT_UNSUPPORTED', '参考媒体格式不受支持')
  }
  return { ok: true, value: contentType }
}

function parseUploadByteSize(raw: unknown): JmParsed<number> {
  if (typeof raw !== 'number' || !Number.isSafeInteger(raw) || raw <= 0) return failure()
  if (raw > JM_MAX_BYTES) {
    return failure(false, 'JM_UPLOAD_TOO_LARGE', '参考媒体不能超过 2GB')
  }
  return { ok: true, value: raw }
}

export function parseReferenceUploadCreateBody(
  role: JmReferenceRole,
  body: unknown,
): JmParsed<ReferenceUploadCreateInput> {
  const parsed = parseBodyRecord(body, ['fileName', 'contentType', 'byteSize'])
  if (!parsed.ok) return parsed
  const record = parsed.value
  const fileName = parseUploadFileName(record.fileName)
  if (!fileName.ok) return fileName
  const contentType = parseUploadContentType(role, record.contentType)
  if (!contentType.ok) return contentType
  const byteSize = parseUploadByteSize(record.byteSize)
  if (!byteSize.ok) return byteSize
  return {
    ok: true,
    value: { fileName: fileName.value, contentType: contentType.value, byteSize: byteSize.value },
  }
}

export type ReferenceCompleteInput = {
  expectedVersion: number
  sha256: string
  crop: CropRegion | null
  trim: TrimRange | null
}

function parseSha256(raw: unknown): JmParsed<string> {
  if (typeof raw !== 'string' || !/^[0-9a-f]{64}$/u.test(raw)) return failure()
  return { ok: true, value: raw }
}

export function parseReferenceCompleteBody(body: unknown): JmParsed<ReferenceCompleteInput> {
  const parsed = parseBodyRecord(body, ['expectedVersion', 'sha256', 'crop', 'trim'])
  if (!parsed.ok) return parsed
  const record = parsed.value
  const expectedVersion = parseExpectedVersion(record.expectedVersion)
  if (!expectedVersion.ok) return expectedVersion
  const sha256 = parseSha256(record.sha256)
  if (!sha256.ok) return sha256
  const crop = parseOptionalCrop(record.crop)
  if (!crop.ok) return crop
  const trim = parseOptionalTrim(record.trim)
  if (!trim.ok) return trim
  return {
    ok: true,
    value: {
      expectedVersion: expectedVersion.value,
      sha256: sha256.value,
      crop: crop.value,
      trim: trim.value,
    },
  }
}

export type ReferenceAttachInput = {
  expectedVersion: number
  platformVersionId: string
  crop: CropRegion | null
  trim: TrimRange | null
}

export function parseReferenceAttachBody(body: unknown): JmParsed<ReferenceAttachInput> {
  const parsed = parseBodyRecord(body, ['expectedVersion', 'platformVersionId', 'crop', 'trim'])
  if (!parsed.ok) return parsed
  const record = parsed.value
  const expectedVersion = parseExpectedVersion(record.expectedVersion)
  if (!expectedVersion.ok) return expectedVersion
  const platformVersionId = parseVersionId(record.platformVersionId)
  if (!platformVersionId.ok) return platformVersionId
  const crop = parseOptionalCrop(record.crop)
  if (!crop.ok) return crop
  const trim = parseOptionalTrim(record.trim)
  if (!trim.ok) return trim
  return {
    ok: true,
    value: {
      expectedVersion: expectedVersion.value,
      platformVersionId: platformVersionId.value,
      crop: crop.value,
      trim: trim.value,
    },
  }
}

export type ReferenceRemoveInput = { expectedVersion: number }

export function parseReferenceRemoveBody(body: unknown): JmParsed<ReferenceRemoveInput> {
  const parsed = parseBodyRecord(body, ['expectedVersion'])
  if (!parsed.ok) return parsed
  const expectedVersion = parseExpectedVersion(parsed.value.expectedVersion)
  if (!expectedVersion.ok) return expectedVersion
  return { ok: true, value: { expectedVersion: expectedVersion.value } }
}

export type ReferenceReadGrantInput = { purpose: 'preview' | 'transfer' }

export function parseReferenceReadGrantBody(body: unknown): JmParsed<ReferenceReadGrantInput> {
  if (body === undefined) return { ok: true, value: { purpose: 'preview' } }
  const parsed = parseBodyRecord(body, ['purpose'])
  if (!parsed.ok) return parsed
  const purpose = parsed.value.purpose
  if (purpose === undefined || purpose === 'preview') {
    return { ok: true, value: { purpose: 'preview' } }
  }
  if (purpose === 'transfer') return { ok: true, value: { purpose: 'transfer' } }
  return failure()
}

export type WardrobeExtractInput = {
  expectedVersion: number
  crop: CropRegion | null
}

export function parseWardrobeExtractBody(body: unknown): JmParsed<WardrobeExtractInput> {
  const parsed = parseBodyRecord(body, ['expectedVersion', 'crop'])
  if (!parsed.ok) return parsed
  const record = parsed.value
  const expectedVersion = parseExpectedVersion(record.expectedVersion)
  if (!expectedVersion.ok) return expectedVersion
  const crop = parseOptionalCrop(record.crop)
  if (!crop.ok) return crop
  return { ok: true, value: { expectedVersion: expectedVersion.value, crop: crop.value } }
}

type AppearanceSegmentOutfit = {
  index: number
  outfitMode: string
  outfitCustom: string
}

export type AppearanceCopyInput = {
  expectedVersion: number
  name: string | null
  segmentOutfits: AppearanceSegmentOutfit[]
  wardrobe?: string
  scene?: string
  shootingMode?: JmShootingMode
}

const outfitModes = new Set(['base', 'custom', 'pool'])

function copyInvalid(message: string): JmParseFailureResult {
  return { ok: false, tampered: false, code: 'JM_APPEARANCE_COPY_INVALID', message }
}

type JmParseFailureResult = {
  ok: false
  tampered: false
  code: 'JM_APPEARANCE_COPY_INVALID'
  message: string
}

function parseCopyName(raw: unknown): JmParsed<string | null> {
  if (raw === undefined || raw === null) return { ok: true, value: null }
  if (typeof raw !== 'string') {
    return copyInvalid('换装副本名称不能为空，且不超过 80 个字符')
  }
  const trimmed = raw.trim()
  if (hasControlCharacter(raw) || trimmed.length === 0 || trimmed.length > 80) {
    return copyInvalid('换装副本名称不能为空，且不超过 80 个字符')
  }
  return { ok: true, value: trimmed }
}

function parseOutfitIndex(raw: unknown, seen: Set<number>): JmParsed<number> {
  if (typeof raw !== 'number' || !Number.isSafeInteger(raw) || raw < 1) {
    return copyInvalid('换装分段编号无效')
  }
  if (seen.has(raw)) return copyInvalid('换装分段编号不能重复')
  return { ok: true, value: raw }
}

function parseOutfitMode(raw: unknown): JmParsed<string> {
  if (typeof raw !== 'string' || !outfitModes.has(raw)) {
    return copyInvalid('换装分段服装模式不合法')
  }
  return { ok: true, value: raw }
}

function parseOutfitCustom(raw: unknown): JmParsed<string> {
  if (raw !== undefined && raw !== null && typeof raw !== 'string') {
    return copyInvalid('换装分段服装描述不合法')
  }
  const custom = typeof raw === 'string' ? raw.trim() : ''
  if (hasControlCharacter(custom)) return copyInvalid('换装分段服装描述不合法')
  return { ok: true, value: custom }
}

function validateCustomOutfit(mode: string, custom: string): JmParsed<string> {
  if (mode === 'custom' && (custom.length === 0 || custom.length > 1000)) {
    return copyInvalid('自定义服装须填写1至1000字')
  }
  return { ok: true, value: custom }
}

function parseSegmentOutfitEntry(raw: unknown, seen: Set<number>): JmParsed<AppearanceSegmentOutfit> {
  const entry = recordOf(raw)
  if (!entry) return copyInvalid('换装分段设置不合法')
  const entryShape = parseOptionalRegionFields(entry, ['index', 'outfitMode', 'outfitCustom'])
  if (!entryShape.ok) return failure(entryShape.tampered)
  const index = parseOutfitIndex(entry.index, seen)
  if (!index.ok) return index
  seen.add(index.value)
  const outfitMode = parseOutfitMode(entry.outfitMode)
  if (!outfitMode.ok) return outfitMode
  const outfitCustom = parseOutfitCustom(entry.outfitCustom)
  if (!outfitCustom.ok) return outfitCustom
  const checkedCustom = validateCustomOutfit(outfitMode.value, outfitCustom.value)
  if (!checkedCustom.ok) return checkedCustom
  return {
    ok: true,
    value: { index: index.value, outfitMode: outfitMode.value, outfitCustom: checkedCustom.value },
  }
}

function parseSegmentOutfits(raw: unknown): JmParsed<AppearanceSegmentOutfit[]> {
  const outfits: AppearanceSegmentOutfit[] = []
  if (raw === undefined || raw === null) return { ok: true, value: outfits }
  if (!Array.isArray(raw)) return copyInvalid('换装分段设置不合法')
  const seen = new Set<number>()
  for (const item of raw) {
    const parsed = parseSegmentOutfitEntry(item, seen)
    if (!parsed.ok) return parsed
    outfits.push(parsed.value)
  }
  outfits.sort((left, right) => left.index - right.index)
  return { ok: true, value: outfits }
}

function parseCopyScene(raw: unknown): JmParsed<string | undefined> {
  if (raw === undefined) return { ok: true, value: undefined }
  if (typeof raw !== 'string' || raw.length > JM_MAX_SCENE_LENGTH || hasControlCharacter(raw)) {
    return copyInvalid('换装场景描述不合法')
  }
  return { ok: true, value: raw }
}

function parseCopyStyleFields(record: Record<string, unknown>): JmParsed<{
  scene?: string
  wardrobe?: string
  shootingMode?: JmShootingMode
}> {
  const wardrobe = parseOptionalWardrobe(record)
  if (!wardrobe.ok) return copyInvalid('换装服装描述不合法')
  const scene = parseCopyScene(record.scene)
  if (!scene.ok) return scene
  const shootingMode = parseOptionalShootingMode(record)
  if (!shootingMode.ok) return copyInvalid('换装拍摄机位不合法')
  const value: { scene?: string; wardrobe?: string; shootingMode?: JmShootingMode } = {}
  if (wardrobe.value !== undefined) value.wardrobe = wardrobe.value
  if (scene.value !== undefined) value.scene = scene.value
  if (shootingMode.value !== undefined) value.shootingMode = shootingMode.value
  return { ok: true, value }
}

export function parseAppearanceCopyBody(body: unknown): JmParsed<AppearanceCopyInput> {
  const parsed = parseBodyRecord(body, [
    'expectedVersion',
    'name',
    'segmentOutfits',
    'wardrobe',
    'scene',
    'shooting_mode',
  ])
  if (!parsed.ok) return parsed
  const record = parsed.value
  const expectedVersion = parseExpectedVersion(record.expectedVersion)
  if (!expectedVersion.ok) return expectedVersion
  const name = parseCopyName(record.name)
  if (!name.ok) return name
  const segmentOutfits = parseSegmentOutfits(record.segmentOutfits)
  if (!segmentOutfits.ok) return segmentOutfits
  const style = parseCopyStyleFields(record)
  if (!style.ok) return style
  return {
    ok: true,
    value: {
      expectedVersion: expectedVersion.value,
      name: name.value,
      segmentOutfits: segmentOutfits.value,
      ...style.value,
    },
  }
}
