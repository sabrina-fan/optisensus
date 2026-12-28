import { isIdentifier } from '../access-policy.ts'
import { JmError } from './errors.ts'
import { JM_MAX_WARDROBE_LENGTH } from './prompt-budget.ts'
import { normalizeShootingMode } from './prompt-rules.ts'
import {
  checkAllowed,
  failure,
  hasControlCharacter,
  isSha256Hex,
  JM_MAX_BYTES,
  normalizedContentType,
  recordOf,
  validContentType,
  type JmParsed,
} from './values.ts'
import type { JmShootingMode } from './types.ts'

const VIDEO_EXTENSIONS = ['mp4', 'mov', 'webm', 'mkv'] as const

function validExpectedVersion(raw: unknown): raw is number {
  return typeof raw === 'number' && Number.isSafeInteger(raw) && raw >= 1
}

export function parseOptionalShootingMode(
  record: Record<string, unknown>,
): JmParsed<JmShootingMode | undefined> {
  if (!Object.hasOwn(record, 'shooting_mode') || record.shooting_mode === undefined) {
    return { ok: true, value: undefined }
  }
  try {
    return { ok: true, value: normalizeShootingMode(record.shooting_mode) }
  } catch (error) {
    if (error instanceof JmError) return failure(false, error.code, error.message)
    throw error
  }
}

export function parseOptionalWardrobe(record: Record<string, unknown>): JmParsed<string | undefined> {
  if (!Object.hasOwn(record, 'wardrobe') || record.wardrobe === undefined) {
    return { ok: true, value: undefined }
  }
  if (typeof record.wardrobe !== 'string' || record.wardrobe.length > JM_MAX_WARDROBE_LENGTH) {
    return failure(false, 'INVALID_JM_INPUT', `服装描述不能超过${JM_MAX_WARDROBE_LENGTH}字`)
  }
  return { ok: true, value: record.wardrobe }
}

export type SavePromptsBodyInput = {
  expectedVersion: number
  shootingMode?: JmShootingMode
  wardrobe?: string
  edits: unknown
}

export function parseSavePromptsBody(body: unknown): JmParsed<SavePromptsBodyInput> {
  const record = recordOf(body)
  if (!record) return failure()
  const shape = checkAllowed(record, ['expectedVersion', 'shooting_mode', 'wardrobe', 'edits'])
  if (!shape.ok) return failure(shape.tampered)
  if (!validExpectedVersion(record.expectedVersion)) return failure()
  const shootingMode = parseOptionalShootingMode(record)
  if (!shootingMode.ok) return shootingMode
  const wardrobe = parseOptionalWardrobe(record)
  if (!wardrobe.ok) return wardrobe
  const edits = record.edits === undefined ? [] : record.edits
  if (!Array.isArray(edits)) return failure(false, 'INVALID_JM_INPUT', '提示词分段数据无效')
  return {
    ok: true,
    value: {
      expectedVersion: record.expectedVersion,
      ...(shootingMode.value === undefined ? {} : { shootingMode: shootingMode.value }),
      ...(wardrobe.value === undefined ? {} : { wardrobe: wardrobe.value }),
      edits,
    },
  }
}

export type FirstSegmentUploadInput = {
  fileName: string
  contentType: string
  byteSize: number
}

function parseVideoExtension(rawFileName: unknown): JmParsed<string> {
  if (
    typeof rawFileName !== 'string' ||
    rawFileName.length === 0 ||
    rawFileName.length > 255 ||
    hasControlCharacter(rawFileName) ||
    /[\\/]/u.test(rawFileName) ||
    rawFileName.trim().length === 0
  ) {
    return failure()
  }
  const dot = rawFileName.lastIndexOf('.')
  if (dot <= 0 || dot === rawFileName.length - 1) {
    return failure(false, 'JM_UPLOAD_FORMAT_UNSUPPORTED', '首段视频格式不受支持')
  }
  const extension = rawFileName.slice(dot + 1).toLowerCase()
  if (!(VIDEO_EXTENSIONS as readonly string[]).includes(extension)) {
    return failure(false, 'JM_UPLOAD_FORMAT_UNSUPPORTED', '首段视频格式不受支持')
  }
  return { ok: true, value: extension }
}

export function parseFirstSegmentUploadBody(body: unknown): JmParsed<FirstSegmentUploadInput> {
  const record = recordOf(body)
  if (!record) return failure()
  const shape = checkAllowed(record, ['fileName', 'contentType', 'byteSize'])
  if (!shape.ok) return failure(shape.tampered)
  const extension = parseVideoExtension(record.fileName)
  if (!extension.ok) return extension
  if (!validContentType(record.contentType) || typeof record.byteSize !== 'number') return failure()
  const contentType = normalizedContentType(record.contentType)
  if (!contentType.startsWith('video/')) {
    return failure(false, 'JM_UPLOAD_FORMAT_UNSUPPORTED', '首段视频格式不受支持')
  }
  if (!Number.isSafeInteger(record.byteSize) || record.byteSize <= 0) return failure()
  if (record.byteSize > JM_MAX_BYTES) {
    return failure(false, 'JM_UPLOAD_TOO_LARGE', '首段视频不能超过 2GB')
  }
  return {
    ok: true,
    value: {
      fileName: `第一段原片.${extension.value}`,
      contentType,
      byteSize: record.byteSize,
    },
  }
}

export type FirstSegmentCompleteInput = {
  expectedVersion: number
  sha256: string
} & ({ uploadId: string } | { segmentVersionId: string })

export function parseFirstSegmentCompleteBody(body: unknown): JmParsed<FirstSegmentCompleteInput> {
  const record = recordOf(body)
  if (!record) return failure()
  const active = Object.hasOwn(record, 'segmentVersionId')
  const shape = checkAllowed(record, ['expectedVersion', active ? 'segmentVersionId' : 'uploadId', 'sha256'])
  if (!shape.ok) return failure(shape.tampered)
  if (!validExpectedVersion(record.expectedVersion) || !isSha256Hex(record.sha256)) return failure()
  const id = active ? record.segmentVersionId : record.uploadId
  if (!isIdentifier(id)) return failure()
  const source = active ? { segmentVersionId: id } : { uploadId: id }
  return { ok: true, value: { expectedVersion: record.expectedVersion, sha256: record.sha256, ...source } }
}
