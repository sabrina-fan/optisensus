import {
  isLibraryCategory,
  isLibraryPurpose,
  type LibraryCategory,
  type LibraryPurpose,
} from './categories.ts'
import { mediaTypeOf, normalizeRelativePath, type NormalizedPath } from './path.ts'
import type { LibrarySelectionScene } from './types.ts'

export type RecordValue = Record<string, unknown>

export type LibraryParseResult<T> = { ok: true; value: T } | { ok: false; tampered: boolean }

const IDENTITY_FIELDS = new Set([
  'actorId',
  'role',
  'workspaceId',
  'ownerNamespace',
  'workspace_id',
  'owner_namespace',
  'projectId',
  'project_id',
  'workbench',
  'userId',
  'user_id',
  'clientId',
  'tenantId',
  'namespace',
  'environment',
  'createdByUserId',
  'created_by_user_id',
])

function recordOf(value: unknown): RecordValue | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as RecordValue)
    : undefined
}

function allowedRecord(value: unknown, allowed: readonly string[]): LibraryParseResult<RecordValue> {
  const record = recordOf(value)
  if (!record) return { ok: false, tampered: false }
  const extra = Object.keys(record).filter((key) => !allowed.includes(key))
  if (extra.length > 0) return { ok: false, tampered: extra.some((key) => IDENTITY_FIELDS.has(key)) }
  return { ok: true, value: record }
}

export function isLibraryItemId(value: unknown): value is string {
  return typeof value === 'string' && /^lit_[0-9a-f-]{36}$/u.test(value)
}

export function isLibraryJobId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,64}$/u.test(value)
}

function isBookId(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{16}$/u.test(value)
}

function isSha256(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{64}$/u.test(value)
}

export type LibraryListQuery = {
  bookId?: string
  purpose?: LibraryPurpose
  category?: LibraryCategory
}

function parseTextField<T extends string>(
  source: RecordValue,
  key: string,
  valid: (value: unknown) => value is T,
): LibraryParseResult<T | undefined> {
  if (!Object.hasOwn(source, key)) return { ok: true, value: undefined }
  const value = source[key]
  return typeof value === 'string' && valid(value) ? { ok: true, value } : { ok: false, tampered: false }
}

export function parseListQuery(query: unknown): LibraryParseResult<LibraryListQuery> {
  const parsed = allowedRecord(query ?? {}, ['bookId', 'purpose', 'category'])
  if (!parsed.ok) return parsed
  const source = parsed.value
  const bookId = parseTextField(source, 'bookId', isBookId)
  if (!bookId.ok) return bookId
  const purpose = parseTextField(source, 'purpose', isLibraryPurpose)
  if (!purpose.ok) return purpose
  const category = parseTextField(source, 'category', isLibraryCategory)
  if (!category.ok) return category
  const result: LibraryListQuery = {}
  if (bookId.value !== undefined) result.bookId = bookId.value
  if (purpose.value !== undefined) result.purpose = purpose.value
  if (category.value !== undefined) result.category = category.value
  return { ok: true, value: result }
}

export type LocalLibraryFile = {
  relativePath: string
  size: number
  sha256: string
  hidden: boolean
}

export function parseCompareBody(body: unknown): LibraryParseResult<{ files: LocalLibraryFile[] }> {
  const parsed = allowedRecord(body, ['files'])
  if (!parsed.ok) return parsed
  const files = parsed.value.files
  if (!Array.isArray(files) || files.length > 50_000) return { ok: false, tampered: false }
  const result: LocalLibraryFile[] = []
  for (const entry of files) {
    const item = parseLocalFile(entry)
    if (!item) return { ok: false, tampered: false }
    result.push(item)
  }
  return { ok: true, value: { files: result } }
}

function validRelativePathText(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 2048
}

function validFileSize(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function validHiddenFlag(value: unknown): value is boolean | undefined {
  return value === undefined || typeof value === 'boolean'
}

function parseLocalFile(value: unknown): LocalLibraryFile | undefined {
  const parsed = allowedRecord(value, ['relativePath', 'size', 'sha256', 'hidden'])
  if (!parsed.ok) return undefined
  const { relativePath, size, sha256, hidden } = parsed.value
  if (!validRelativePathText(relativePath)) return undefined
  if (!validFileSize(size) || !isSha256(sha256) || !validHiddenFlag(hidden)) return undefined
  return { relativePath, size, sha256, hidden: hidden === true }
}

export type UploadMetadata = {
  relativePath: NormalizedPath & { ok: true }
  kind: 'video' | 'image'
  contentType: string
  category: LibraryCategory
  purpose: LibraryPurpose
  bookId: string | null
  expectedSha256: string | null
}

export function parseUploadHeaders(record: RecordValue): LibraryParseResult<UploadMetadata> {
  const parsed = allowedRecord(record, ['path', 'category', 'purpose', 'bookId', 'expectedSha256'])
  if (!parsed.ok) return parsed
  const values = parsed.value
  if (typeof values.path !== 'string') return { ok: false, tampered: false }
  const relativePath = normalizeRelativePath(values.path)
  if (!relativePath.ok) return { ok: false, tampered: false }
  const media = mediaTypeOf(relativePath.fileName)
  if (!media) return { ok: false, tampered: false }
  if (!isLibraryCategory(values.category) || !isLibraryPurpose(values.purpose)) {
    return { ok: false, tampered: false }
  }
  const bookId = uploadBookId(values.bookId)
  if (bookId === undefined) return { ok: false, tampered: false }
  const expectedSha256 = uploadDigest(values.expectedSha256)
  if (expectedSha256 === undefined) return { ok: false, tampered: false }
  return {
    ok: true,
    value: {
      relativePath,
      kind: media.kind,
      contentType: media.contentType,
      category: values.category,
      purpose: values.purpose,
      bookId,
      expectedSha256,
    },
  }
}

function uploadBookId(value: unknown): string | null | undefined {
  if (value === undefined || value === null || value === '') return null
  return isBookId(value) ? value : undefined
}

function uploadDigest(value: unknown): string | null | undefined {
  if (value === undefined || value === null || value === '') return null
  return isSha256(value) ? value : undefined
}

export type SelectionRequest = {
  bookId: string
  fps: number
  scenes: LibrarySelectionScene[]
  batchId: string
  jobId?: string | undefined
  purpose: LibraryPurpose
}

type SelectionHead = Omit<SelectionRequest, 'scenes'>

function parseSelectionHead(record: RecordValue): SelectionHead | undefined {
  const bookId = record.bookId
  if (!isBookId(bookId)) return undefined
  const fps = parseFps(record.fps)
  if (fps === undefined) return undefined
  const batchId = parseBatchId(record.batchId)
  if (batchId === null) return undefined
  const jobId = parseJobId(record.jobId)
  if (jobId === null) return undefined
  const purpose = record.purpose === undefined ? 'footage' : record.purpose
  if (!isLibraryPurpose(purpose)) return undefined
  return {
    bookId,
    fps,
    batchId: batchId ?? '',
    ...(jobId === undefined ? {} : { jobId }),
    purpose,
  }
}

export function parseSelectionBody(body: unknown): LibraryParseResult<SelectionRequest> {
  const parsed = allowedRecord(body, ['bookId', 'fps', 'scenes', 'batchId', 'jobId', 'purpose'])
  if (!parsed.ok) return parsed
  const head = parseSelectionHead(parsed.value)
  const scenes = parseScenes(parsed.value.scenes)
  if (!head || scenes === undefined) return { ok: false, tampered: false }
  return { ok: true, value: { ...head, scenes } }
}

function parseFps(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 1 || value > 240) return undefined
  return value
}

function parseBatchId(value: unknown): string | undefined | null {
  if (value === undefined) return undefined
  if (typeof value !== 'string' || value.length > 128) return null
  return value
}

function parseJobId(value: unknown): string | undefined | null {
  if (value === undefined) return undefined
  if (!isLibraryJobId(value)) return null
  return value
}

function parseScenes(value: unknown): LibrarySelectionScene[] | undefined {
  if (!Array.isArray(value) || value.length > 200) return undefined
  const scenes: LibrarySelectionScene[] = []
  for (const [index, entry] of value.entries()) {
    const scene = parseScene(entry, index)
    if (!scene) return undefined
    scenes.push(scene)
  }
  return scenes
}

function validSceneKind(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 64
}

function optionalText(value: unknown, maxLength: number): { ok: boolean; value?: string } {
  if (value === undefined) return { ok: true }
  if (typeof value !== 'string' || value.length > maxLength) return { ok: false }
  return { ok: true, value }
}

function optionalTextList(value: unknown): { ok: boolean; value?: string[] } {
  if (value === undefined) return { ok: true }
  if (!isStringArray(value)) return { ok: false }
  return { ok: true, value }
}

function sceneRange(record: RecordValue): { ok: true; from: number; to: number } | { ok: false } {
  if (!Number.isSafeInteger(record.from) || !Number.isSafeInteger(record.to)) return { ok: false }
  const from = record.from as number
  const to = record.to as number
  if (from < 0 || to <= from) return { ok: false }
  return { ok: true, from, to }
}

function validSceneText(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 20_000
}

type SceneExtras = {
  speechText?: string
  cta?: string
  subject?: string
  explain?: readonly string[]
}

function sceneExtras(record: RecordValue): SceneExtras | undefined {
  const speech = optionalText(record.speechText, 20_000)
  if (!speech.ok) return undefined
  const cta = optionalText(record.cta, 200)
  if (!cta.ok) return undefined
  const subject = optionalText(record.subject, 500)
  if (!subject.ok) return undefined
  const explain = optionalTextList(record.explain)
  if (!explain.ok) return undefined
  return {
    ...(speech.value === undefined ? {} : { speechText: speech.value }),
    ...(cta.value === undefined ? {} : { cta: cta.value }),
    ...(subject.value === undefined ? {} : { subject: subject.value }),
    ...(explain.value === undefined ? {} : { explain: explain.value }),
  }
}

function parseScene(value: unknown, _index: number): LibrarySelectionScene | undefined {
  const parsed = allowedRecord(value, [
    'kind',
    'text',
    'speechText',
    'from',
    'to',
    'cta',
    'subject',
    'explain',
  ])
  if (!parsed.ok) return undefined
  const record = parsed.value
  if (!validSceneKind(record.kind)) return undefined
  if (!validSceneText(record.text)) return undefined
  const range = sceneRange(record)
  if (!range.ok) return undefined
  const extras = sceneExtras(record)
  if (!extras) return undefined
  return { kind: record.kind, text: record.text, from: range.from, to: range.to, ...extras }
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === 'string')
}

export function parseLeaseTtlMs(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.OPTISENSUS_LIBRARY_LEASE_MS
  if (raw === undefined) return 30_000
  const parsed = Number(raw)
  if (!Number.isFinite(parsed) || parsed < 100 || parsed > 3_600_000) return 30_000
  return Math.round(parsed)
}
