import { createHash } from 'node:crypto'
import { referenceHolderId, type ReferenceRecord, type VersionLinkRecord } from './asset-records.js'
import { BookError } from './books/errors.js'
import type { BookSourceRecord } from './books/types.js'

export const SOURCE_CONTENT_TYPE = 'application/pdf'

export function sha256Hex(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

export function normalizedContentType(value: string): string {
  return value.split(';', 1)[0]!.trim().toLowerCase()
}

export function sourceMismatch(): never {
  throw new BookError('BOOK_SOURCE_VERSION_MISMATCH', '书籍引用的 PDF 版本不可用或与登记版本不一致。')
}

export function sourceUnavailable(): never {
  throw new BookError('BOOK_SOURCE_UNAVAILABLE', '无法读取书籍源 PDF，请稍后重试。')
}

export function appendQuery(url: string, name: string, value: string): string {
  const separator = url.includes('?') ? '&' : '?'
  return `${url}${separator}${name}=${encodeURIComponent(value)}`
}

export function splitParts(bytes: Buffer, partSize: number): Buffer[] {
  const parts: Buffer[] = []
  for (let offset = 0; offset < bytes.length; offset += partSize) {
    parts.push(bytes.subarray(offset, offset + partSize))
  }
  return parts
}

export function referenceMatches(reference: ReferenceRecord | null, source: BookSourceRecord): boolean {
  if (reference === null) return false
  if (reference.id !== source.referenceId) return false
  if (reference.versionLinkId !== source.versionLinkId) return false
  if (reference.platformVersionId !== source.versionId) return false
  if (reference.holderId !== referenceHolderId(source.referenceId)) return false
  return reference.state === 'active'
}

export function linkMatches(link: VersionLinkRecord | undefined, source: BookSourceRecord): boolean {
  if (link === undefined) return false
  if (link.platformVersionId !== source.versionId) return false
  if (link.sha256 !== source.sha256) return false
  if (link.byteSize !== source.byteSize) return false
  if (link.fileName !== source.fileName) return false
  return normalizedContentType(link.contentType) === normalizedContentType(source.contentType)
}
