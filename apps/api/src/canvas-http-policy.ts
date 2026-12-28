import type { CanvasErrorCode } from './canvas/index.js'
import { parsePreflightBody } from './imports/index.ts'
import { trimInterval } from './mp-003-validation-common.ts'

type RecordValue = Record<string, unknown>

export type CanvasParseResult<T> = { ok: true; value: T } | { ok: false; tampered: boolean }

export type CreateCanvasPayload = { name: unknown; document?: unknown }
export type RenameCanvasPayload = { expectedVersion: unknown; name: unknown }
type CanvasPersonalImportPayload = {
  nodeId: string
  entryId: string
  requestId: string
}
export type SaveCanvasDocumentPayload = {
  expectedVersion: unknown
  document: unknown
  imports?: CanvasPersonalImportPayload[]
}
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

const personalImportKeys = new Set(['nodeId', 'entryId', 'requestId'])
const canvasNodeIdPattern = /^[A-Za-z0-9._:-]{1,128}$/u
const entryIdPattern = /^[A-Za-z0-9][A-Za-z0-9_-]{0,100}$/u

function parsePersonalImport(value: unknown): CanvasPersonalImportPayload | undefined {
  const record = recordOf(value)
  if (!record || Object.keys(record).some((key) => !personalImportKeys.has(key))) return undefined
  const { nodeId, entryId, requestId } = record
  if (typeof nodeId !== 'string' || !canvasNodeIdPattern.test(nodeId)) return undefined
  if (typeof entryId !== 'string' || !entryIdPattern.test(entryId)) return undefined
  if (typeof requestId !== 'string' || !requestUuid.test(requestId)) return undefined
  return { nodeId, entryId, requestId }
}

function parsePersonalImports(value: unknown): CanvasPersonalImportPayload[] | undefined {
  if (!Array.isArray(value) || value.length > 64) return undefined
  const nodeIds = new Set<string>()
  const requestIds = new Set<string>()
  const imports: CanvasPersonalImportPayload[] = []
  for (const item of value) {
    const parsed = parsePersonalImport(item)
    if (!parsed || nodeIds.has(parsed.nodeId) || requestIds.has(parsed.requestId)) return undefined
    nodeIds.add(parsed.nodeId)
    requestIds.add(parsed.requestId)
    imports.push(parsed)
  }
  return imports
}

export function parseSaveCanvasDocumentBody(body: unknown): CanvasParseResult<SaveCanvasDocumentPayload> {
  const parsed = optionalFields<RecordValue>(
    body as RecordValue,
    ['expectedVersion', 'document', 'imports'],
    ['expectedVersion', 'document'],
  )
  if (!parsed.ok) return parsed
  const value: SaveCanvasDocumentPayload = {
    expectedVersion: parsed.value.expectedVersion,
    document: parsed.value.document,
  }
  if (Object.hasOwn(parsed.value, 'imports')) {
    const imports = parsePersonalImports(parsed.value.imports)
    if (!imports) return { ok: false, tampered: false }
    value.imports = imports
  }
  return { ok: true, value }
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

type DeriveBase = { expectedVersion: number; sourceNodeId: string; requestId: string }
export type CanvasDeriveRequest = DeriveBase &
  (
    | { operation: 'audio-extract' }
    | { operation: 'video-trim' | 'audio-trim'; startMs: number; endMs: number }
  )

const requestUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u

function deriveBase(record: RecordValue): DeriveBase | undefined {
  const { expectedVersion, sourceNodeId, requestId } = record
  if (typeof expectedVersion !== 'number' || !Number.isSafeInteger(expectedVersion) || expectedVersion < 1)
    return
  if (typeof sourceNodeId !== 'string' || !/^[A-Za-z0-9._:-]{1,128}$/u.test(sourceNodeId)) return
  if (typeof requestId !== 'string' || !requestUuid.test(requestId)) return
  return { expectedVersion, sourceNodeId, requestId }
}

export function parseCanvasDeriveBody(body: unknown): CanvasParseResult<CanvasDeriveRequest> {
  const parsed = allowedRecord(body, [
    'expectedVersion',
    'sourceNodeId',
    'requestId',
    'operation',
    'startMs',
    'endMs',
  ])
  if (!parsed.ok) return parsed
  const invalid = { ok: false, tampered: false } as const
  const base = deriveBase(parsed.value)
  if (!base) return invalid
  const { operation, startMs, endMs } = parsed.value
  if (operation === 'audio-extract') {
    if (['startMs', 'endMs'].some((key) => Object.hasOwn(parsed.value, key))) return invalid
    return { ok: true, value: { ...base, operation } }
  }
  if (operation !== 'video-trim' && operation !== 'audio-trim') return invalid
  const interval = trimInterval(startMs, endMs)
  if (!interval) return invalid
  return { ok: true, value: { ...base, operation, ...interval } }
}

export const canvasFailureByCode: Readonly<Record<CanvasErrorCode, { status: number; message: string }>> = {
  INVALID_CANVAS_INPUT: { status: 400, message: '请求参数不合法' },
  CANVAS_WORKBENCH_FORBIDDEN: { status: 403, message: '画布仅属于 IC 工作台' },
  INVALID_CANVAS_DOCUMENT: { status: 400, message: '画布文档不合法' },
  INVALID_CANVAS_PACKAGE: { status: 400, message: '画布包不合法' },
  CANVAS_PROJECT_NOT_FOUND: { status: 404, message: '画布项目不存在或无权访问' },
  CANVAS_VERSION_CONFLICT: { status: 412, message: '画布项目版本已变化' },
}
