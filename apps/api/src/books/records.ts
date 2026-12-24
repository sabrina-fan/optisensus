import { normalizeRotation, orientationFor } from './pdf.ts'
import { formatCnTimestamp } from './schedule.ts'
import type {
  BookDetailRecord,
  BookPageImageRecord,
  BookPageRecord,
  BookRecord,
  BookScope,
  BookSourceRecord,
  CreateBookInput,
  CreatePageImageInput,
  PageOrientation,
} from './types.ts'

export type Row = Record<string, unknown>

function fail(field: string): never {
  throw new Error(`图书记录字段 ${field} 损坏`)
}

function textField(row: Row, key: string): string {
  const value = row[key]
  if (typeof value === 'string') return value
  throw fail(key)
}

function numberField(row: Row, key: string): number {
  const value = row[key]
  const parsed = typeof value === 'number' ? value : Number(value)
  if (Number.isFinite(parsed)) return parsed
  throw fail(key)
}

function integerField(row: Row, key: string, minimum = 1): number {
  const value = numberField(row, key)
  if (!Number.isSafeInteger(value) || value < minimum) throw fail(key)
  return value
}

function booleanField(row: Row, key: string): boolean {
  const value = row[key]
  if (typeof value === 'boolean') return value
  throw fail(key)
}

function dateField(row: Row, key: string): string {
  const value = row[key]
  if (value instanceof Date && !Number.isNaN(value.getTime())) return formatCnTimestamp(value)
  if (typeof value === 'string' && !Number.isNaN(Date.parse(value))) {
    return formatCnTimestamp(new Date(value))
  }
  throw fail(key)
}

function orientationField(value: unknown): PageOrientation {
  if (value === 'portrait' || value === 'landscape' || value === 'square') return value
  throw fail('orientation')
}

function keywordsField(value: unknown): string[] {
  if (!Array.isArray(value) || !value.every((entry) => typeof entry === 'string')) {
    throw fail('keywords')
  }
  return value as string[]
}

function sourceOf(row: Row): BookSourceRecord {
  return {
    assetId: textField(row, 'sourceAssetId'),
    versionLinkId: textField(row, 'sourceVersionLinkId'),
    versionId: textField(row, 'sourceVersionId'),
    referenceId: textField(row, 'sourceReferenceId'),
    sha256: textField(row, 'sourceSha256'),
    byteSize: integerField(row, 'sourceByteSize'),
    contentType: textField(row, 'sourceContentType'),
    fileName: textField(row, 'sourceFileName'),
  }
}

export function bookRecord(row: Row): BookRecord {
  const workbench = textField(row, 'workbench')
  if (workbench !== 'cy') throw fail('workbench')
  return {
    id: textField(row, 'id'),
    workspaceId: textField(row, 'workspaceId'),
    ownerNamespace: textField(row, 'ownerNamespace'),
    workbench,
    title: textField(row, 'title'),
    originalName: textField(row, 'originalName'),
    author: textField(row, 'author'),
    version: integerField(row, 'version'),
    pageCount: integerField(row, 'pageCount'),
    coverPage: integerField(row, 'coverPage'),
    dailyEnabled: booleanField(row, 'dailyEnabled'),
    dailyTime: textField(row, 'dailyTime'),
    dailyAnchor: dateField(row, 'dailyAnchor'),
    keywords: keywordsField(row.keywords),
    stage: textField(row, 'stage'),
    busy: booleanField(row, 'busy'),
    error: textField(row, 'error'),
    source: sourceOf(row),
    createdByUserId: textField(row, 'createdByUserId'),
    createdAt: dateField(row, 'createdAt'),
    updatedAt: dateField(row, 'updatedAt'),
  }
}

function bookPageRecord(row: Row): BookPageRecord {
  const rotation = integerField(row, 'rotation', 0)
  if (![0, 90, 180, 270].includes(rotation)) throw fail('rotation')
  return {
    page: integerField(row, 'page'),
    text: textField(row, 'text'),
    rotation,
    orientation: orientationField(row.orientation),
    width: numberField(row, 'width'),
    height: numberField(row, 'height'),
  }
}

export function bookDetailRecord(bookRow: Row, pageRows: Row[]): BookDetailRecord {
  return {
    book: bookRecord(bookRow),
    pages: pageRows.map(bookPageRecord),
  }
}

function bytesOf(value: unknown): Buffer {
  if (Buffer.isBuffer(value)) return Buffer.from(value)
  if (value instanceof Uint8Array) return Buffer.from(value)
  throw fail('data')
}

export function bookPageImageRecord(row: Row): BookPageImageRecord {
  const variant = textField(row, 'variant')
  if (variant !== 'cover' && variant !== 'page') throw fail('variant')
  return {
    id: textField(row, 'id'),
    bookId: textField(row, 'bookId'),
    page: integerField(row, 'page'),
    variant,
    width: integerField(row, 'width'),
    height: integerField(row, 'height'),
    contentType: textField(row, 'contentType'),
    sha256: textField(row, 'sha256'),
    byteSize: integerField(row, 'byteSize'),
    data: bytesOf(row.data),
    createdAt: dateField(row, 'createdAt'),
  }
}

export function bookCreateRow(input: CreateBookInput): Row {
  return {
    id: input.id,
    workspaceId: input.scope.workspaceId,
    ownerNamespace: input.scope.ownerNamespace,
    workbench: input.scope.workbench,
    title: input.title,
    originalName: input.originalName,
    author: input.author,
    version: 1,
    pageCount: input.pageCount,
    coverPage: 1,
    dailyEnabled: false,
    dailyTime: '08:00',
    dailyAnchor: input.dailyAnchor,
    keywords: [...input.keywords],
    stage: 'ideas',
    busy: false,
    error: '',
    sourceAssetId: input.source.assetId,
    sourceVersionLinkId: input.source.versionLinkId,
    sourceVersionId: input.source.versionId,
    sourceReferenceId: input.source.referenceId,
    sourceSha256: input.source.sha256,
    sourceByteSize: BigInt(input.source.byteSize),
    sourceContentType: input.source.contentType,
    sourceFileName: input.source.fileName,
    createdByUserId: input.createdByUserId,
    createdAt: input.now,
    updatedAt: input.now,
  }
}

export function bookPageCreateRows(input: CreateBookInput): Row[] {
  return input.pages.map((page, index) => ({
    id: `bkp_${input.id}_${String(index + 1)}`,
    bookId: input.id,
    page: page.page,
    text: page.text,
    rotation: normalizeRotation(page.rotation),
    orientation: orientationFor(page.width, page.height),
    width: page.width,
    height: page.height,
    createdAt: input.now,
  }))
}

export function pageImageCreateRow(input: CreatePageImageInput, id: string): Row {
  const now = input.now ?? new Date()
  return {
    id,
    bookId: input.bookId,
    page: input.page,
    variant: input.variant,
    width: input.width,
    height: input.height,
    contentType: 'image/jpeg',
    sha256: input.sha256,
    byteSize: input.byteSize,
    data: new Uint8Array(input.data),
    createdAt: now,
  }
}

export function scopeWhere(scope: BookScope): Record<string, unknown> {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
  }
}
