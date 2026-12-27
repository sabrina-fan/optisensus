import { parsePreflightBody } from './imports/index.ts'

type RecordValue = Record<string, unknown>

export type CanvasParseResult<T> = { ok: true; value: T } | { ok: false; tampered: boolean }

export type CreateCanvasPayload = { name: unknown; document?: unknown }
export type RenameCanvasPayload = { expectedVersion: unknown; name: unknown }
export type SaveCanvasDocumentPayload = { expectedVersion: unknown; document: unknown }
export type CopyCanvasPayload = { expectedVersion: unknown; name: unknown }
export type DeleteCanvasPayload = { expectedVersion: unknown }
export type ImportCanvasPackagePayload = { package: unknown; mediaDigests?: unknown }
export type ExportCanvasPackagePayload = { projectIds?: unknown; exportedAt?: unknown }
export type ImportCanvasArchivePayload = {
  archive: Buffer
  archiveSha256?: string
  fileName: string
}
export type ListCanvasesQuery = { includeDeleted: boolean }
export type CaptureCanvasFramePayload = {
  expectedVersion: unknown
  sourceNodeId: unknown
  frame: unknown
  currentTime?: unknown
  previewTimeSeconds?: unknown
}

const identityFields = new Set([
  'actorId',
  'role',
  'workspaceId',
  'ownerNamespace',
  'workspace_id',
  'owner_namespace',
  'projectId',
  'workbench',
  'userId',
  'user_id',
  'clientId',
  'tenantId',
  'namespace',
  'environment',
])

function recordOf(value: unknown): RecordValue | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as RecordValue)
    : undefined
}

function allowedRecord(value: unknown, allowed: readonly string[]): CanvasParseResult<RecordValue> {
  const record = recordOf(value)
  if (!record) return { ok: false, tampered: false }
  const extra = Object.keys(record).filter((key) => !allowed.includes(key))
  if (extra.length > 0) return { ok: false, tampered: extra.some((key) => identityFields.has(key)) }
  return { ok: true, value: record }
}

function optionalFields<T extends RecordValue>(
  record: RecordValue,
  allowed: readonly string[],
  required: readonly string[] = [],
): CanvasParseResult<T> {
  const parsed = allowedRecord(record, allowed)
  if (!parsed.ok) return parsed
  if (!required.every((key) => Object.hasOwn(parsed.value, key))) {
    return { ok: false, tampered: false }
  }
  return { ok: true, value: parsed.value as T }
}

export function parseCreateCanvasBody(body: unknown): CanvasParseResult<CreateCanvasPayload> {
  const parsed = allowedRecord(body, ['name', 'document'])
  if (!parsed.ok) return parsed
  const value: CreateCanvasPayload = { name: parsed.value.name }
  if (Object.hasOwn(parsed.value, 'document')) value.document = parsed.value.document
  return { ok: true, value }
}

export function parseRenameCanvasBody(body: unknown): CanvasParseResult<RenameCanvasPayload> {
  return optionalFields<RenameCanvasPayload>(body as RecordValue, ['expectedVersion', 'name'])
}

export function parseSaveCanvasDocumentBody(body: unknown): CanvasParseResult<SaveCanvasDocumentPayload> {
  return optionalFields<SaveCanvasDocumentPayload>(body as RecordValue, ['expectedVersion', 'document'])
}

export function parseCopyCanvasBody(body: unknown): CanvasParseResult<CopyCanvasPayload> {
  return optionalFields<CopyCanvasPayload>(body as RecordValue, ['expectedVersion', 'name'])
}

export function parseDeleteCanvasBody(body: unknown): CanvasParseResult<DeleteCanvasPayload> {
  return optionalFields<DeleteCanvasPayload>(body as RecordValue, ['expectedVersion'])
}

export function parseImportCanvasPackageBody(body: unknown): CanvasParseResult<ImportCanvasPackagePayload> {
  const parsed = optionalFields<ImportCanvasPackagePayload>(
    body as RecordValue,
    ['package', 'mediaDigests'],
    ['package'],
  )
  if (!parsed.ok) return parsed
  const value: ImportCanvasPackagePayload = { package: parsed.value.package }
  if (Object.hasOwn(parsed.value, 'mediaDigests')) value.mediaDigests = parsed.value.mediaDigests
  return { ok: true, value }
}

export function parseExportCanvasPackageBody(body: unknown): CanvasParseResult<ExportCanvasPackagePayload> {
  const parsed = allowedRecord(body ?? {}, ['projectIds', 'exportedAt'])
  if (!parsed.ok) return parsed
  const value: ExportCanvasPackagePayload = {}
  if (Object.hasOwn(parsed.value, 'projectIds')) value.projectIds = parsed.value.projectIds
  if (Object.hasOwn(parsed.value, 'exportedAt')) value.exportedAt = parsed.value.exportedAt
  return { ok: true, value }
}

function parseBoolean(value: unknown): boolean | undefined {
  if (value === true || value === 'true') return true
  if (value === false || value === 'false') return false
  return undefined
}

export function parseImportCanvasArchiveBody(body: unknown): CanvasParseResult<ImportCanvasArchivePayload> {
  const parsed = parsePreflightBody(body)
  if (!parsed.ok) return parsed
  const value: ImportCanvasArchivePayload = {
    archive: parsed.value.archive,
    fileName: parsed.value.fileName,
  }
  if (parsed.value.archiveSha256 !== undefined) value.archiveSha256 = parsed.value.archiveSha256
  return { ok: true, value }
}

export function parseCaptureCanvasFrameBody(body: unknown): CanvasParseResult<CaptureCanvasFramePayload> {
  const parsed = optionalFields<RecordValue>(
    body as RecordValue,
    ['expectedVersion', 'sourceNodeId', 'frame', 'currentTime', 'previewTimeSeconds'],
    ['expectedVersion', 'sourceNodeId', 'frame'],
  )
  if (!parsed.ok) return parsed
  const value: CaptureCanvasFramePayload = {
    expectedVersion: parsed.value.expectedVersion,
    sourceNodeId: parsed.value.sourceNodeId,
    frame: parsed.value.frame,
  }
  if (Object.hasOwn(parsed.value, 'currentTime')) value.currentTime = parsed.value.currentTime
  if (Object.hasOwn(parsed.value, 'previewTimeSeconds')) {
    value.previewTimeSeconds = parsed.value.previewTimeSeconds
  }
  return { ok: true, value }
}

export function parseListCanvasesQuery(query: unknown): CanvasParseResult<ListCanvasesQuery> {
  const parsed = allowedRecord(query ?? {}, ['includeDeleted'])
  if (!parsed.ok) return parsed
  const includeDeleted =
    parsed.value.includeDeleted === undefined ? false : parseBoolean(parsed.value.includeDeleted)
  if (includeDeleted === undefined) return { ok: false, tampered: false }
  return { ok: true, value: { includeDeleted } }
}

export function parseMediaPreviewQuery(
  query: unknown,
): CanvasParseResult<{ version: number; nodeId: string }> {
  const parsed = allowedRecord(query, ['version', 'nodeId'])
  if (!parsed.ok) return parsed
  const { version, nodeId } = parsed.value
  if (
    typeof version !== 'string' ||
    !/^[1-9]\d{0,15}$/u.test(version) ||
    !Number.isSafeInteger(Number(version)) ||
    typeof nodeId !== 'string' ||
    !/^[A-Za-z0-9._:-]{1,128}$/u.test(nodeId)
  )
    return { ok: false, tampered: false }
  return { ok: true, value: { version: Number(version), nodeId } }
}
