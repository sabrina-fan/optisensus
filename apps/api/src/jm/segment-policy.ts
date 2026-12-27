import { isIdentifier } from '../access-policy.ts'
import { JmError } from './errors.ts'
import {
  hasControlCharacter,
  JM_MAX_BYTES,
  normalizedContentType,
  parseUploadCompleteBody,
  validContentType,
  type JmParsed,
} from './policy.ts'
import { checkAllowed, failure, recordOf } from './values.ts'

const VIDEO_EXTENSIONS = ['mp4', 'mov', 'webm', 'mkv'] as const
const MAX_SEGMENT_INDEX = 1999

export type SegmentUploadInput = {
  fileName: string
  contentType: string
  byteSize: number
}

export function parseSegmentIndex(raw: string): number {
  if (!/^(?:0|[1-9][0-9]{0,3})$/u.test(raw)) {
    throw new JmError('INVALID_JM_INPUT', '片段编号无效', 'invalid_jm_input')
  }
  const index = Number(raw)
  if (!Number.isSafeInteger(index) || index < 0 || index > MAX_SEGMENT_INDEX) {
    throw new JmError('INVALID_JM_INPUT', '片段编号无效', 'invalid_jm_input')
  }
  return index
}

function segmentFileName(raw: unknown): string | null {
  if (
    typeof raw !== 'string' ||
    raw.length === 0 ||
    raw.length > 255 ||
    hasControlCharacter(raw) ||
    /[\\/]/u.test(raw) ||
    raw.trim().length === 0
  ) {
    return null
  }
  const dot = raw.lastIndexOf('.')
  if (dot <= 0 || dot === raw.length - 1) return null
  const extension = raw.slice(dot + 1).toLowerCase()
  return (VIDEO_EXTENSIONS as readonly string[]).includes(extension) ? raw : null
}

function parseSegmentByteSize(raw: unknown): JmParsed<number> {
  if (typeof raw !== 'number' || !Number.isSafeInteger(raw) || raw <= 0) return failure()
  if (raw > JM_MAX_BYTES) {
    return failure(false, 'JM_UPLOAD_TOO_LARGE', '片段视频不能超过 2GB')
  }
  return { ok: true, value: raw }
}

function isSegmentContentType(contentType: string): boolean {
  return contentType.startsWith('video/') || contentType === 'application/octet-stream'
}

export function parseSegmentUploadBody(body: unknown): JmParsed<SegmentUploadInput> {
  const record = recordOf(body)
  if (!record) return failure()
  const shape = checkAllowed(record, ['fileName', 'contentType', 'byteSize'])
  if (!shape.ok) return failure(shape.tampered)
  const fileName = segmentFileName(record.fileName)
  if (fileName === null) {
    return failure(false, 'JM_UPLOAD_FORMAT_UNSUPPORTED', '片段视频格式不受支持')
  }
  if (!validContentType(record.contentType)) return failure()
  const contentType = normalizedContentType(record.contentType)
  if (!isSegmentContentType(contentType)) {
    return failure(false, 'JM_UPLOAD_FORMAT_UNSUPPORTED', '片段视频格式不受支持')
  }
  const byteSize = parseSegmentByteSize(record.byteSize)
  if (!byteSize.ok) return byteSize
  return { ok: true, value: { fileName, contentType, byteSize: byteSize.value } }
}

export function parseSegmentCompleteBody(body: unknown): JmParsed<string> {
  return parseUploadCompleteBody(body)
}

export function parseSegmentConfirmBody(body: unknown): JmParsed<string> {
  const record = recordOf(body)
  if (!record) return failure()
  const shape = checkAllowed(record, ['confirmed', 'versionId'])
  if (!shape.ok) return failure(shape.tampered)
  if (record.confirmed !== true || !isIdentifier(record.versionId)) {
    return failure(false, 'JM_REVIEW_CONFIRM_REQUIRED', '请指定试听版本并确认本段台词完整')
  }
  return { ok: true, value: record.versionId }
}

export function parseSegmentRestoreBody(body: unknown): JmParsed<string> {
  const record = recordOf(body)
  if (!record) return failure()
  const shape = checkAllowed(record, ['versionId'])
  if (!shape.ok) return failure(shape.tampered)
  if (!isIdentifier(record.versionId)) return failure()
  return { ok: true, value: record.versionId }
}

export type SegmentReadGrantInput = {
  purpose: 'preview' | 'transfer'
  versionId: string | null
}

function readGrantPurpose(value: unknown): 'preview' | 'transfer' | null {
  if (value === undefined || value === 'preview') return 'preview'
  if (value === 'transfer') return 'transfer'
  return null
}

export function parseSegmentReadGrantBody(body: unknown): JmParsed<SegmentReadGrantInput> {
  if (body === undefined) return { ok: true, value: { purpose: 'preview', versionId: null } }
  const record = recordOf(body)
  if (!record) return failure()
  const shape = checkAllowed(record, ['purpose', 'versionId'])
  if (!shape.ok) return failure(shape.tampered)
  const purpose = readGrantPurpose(record.purpose)
  if (purpose === null) return failure()
  const versionId = record.versionId
  if (versionId !== undefined && !isIdentifier(versionId)) return failure()
  return {
    ok: true,
    value: {
      purpose,
      versionId: typeof versionId === 'string' ? versionId : null,
    },
  }
}
