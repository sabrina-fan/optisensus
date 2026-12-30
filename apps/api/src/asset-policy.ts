import { isAssetCategory, isAssetPurpose, isPositiveSafeInt, isSha256 } from './asset-records.js'
import { isIdentifier, type ParsedValue } from './access-policy.js'

type RecordValue = Record<string, unknown>

const identityFields = [
  'actorId',
  'role',
  'workspaceId',
  'ownerNamespace',
  'projectId',
  'workbench',
  'userId',
  'clientId',
  'tenantId',
  'namespace',
  'environment',
]

function recordOf(body: unknown): RecordValue | undefined {
  return typeof body === 'object' && body !== null && !Array.isArray(body) ? (body as RecordValue) : undefined
}

type ShapeCheck = { ok: true } | { ok: false; tampered: boolean }

function checkAllowed(record: RecordValue, allowed: readonly string[]): ShapeCheck {
  const extra = Object.keys(record).filter((key) => !allowed.includes(key))
  if (extra.length === 0) return { ok: true }
  return { ok: false, tampered: extra.some((key) => identityFields.includes(key)) }
}

function hasControlCharacter(value: string): boolean {
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0
    if (code < 0x20 || code === 0x7f) return true
  }
  return false
}

function validName(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 200 &&
    value.trim().length > 0 &&
    !hasControlCharacter(value)
  )
}

function validFileName(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 255 &&
    value.trim().length > 0 &&
    !hasControlCharacter(value)
  )
}

function validContentType(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= 127 &&
    /^[A-Za-z0-9][A-Za-z0-9.+-]*\/[A-Za-z0-9][A-Za-z0-9.+-]*$/u.test(value.trim())
  )
}

function normalizedContentType(value: string): string {
  return value.trim().toLowerCase()
}

export type UploadCreateInput = {
  fileName: string
  contentType: string
  byteSize: number
}

export function parseUploadCreateBody(body: unknown): ParsedValue<UploadCreateInput> {
  const record = recordOf(body)
  if (!record) return { ok: false, tampered: false }
  const shape = checkAllowed(record, ['fileName', 'contentType', 'byteSize'])
  if (!shape.ok) return shape
  if (
    !validFileName(record.fileName) ||
    !validContentType(record.contentType) ||
    !isPositiveSafeInt(record.byteSize)
  ) {
    return { ok: false, tampered: false }
  }
  return {
    ok: true,
    value: {
      fileName: record.fileName,
      contentType: normalizedContentType(record.contentType),
      byteSize: record.byteSize,
    },
  }
}

export type UploadCompleteInput = {
  sha256: string
  name: string
  category: string
  purpose: string
  assetId?: string
}

export function parseUploadCompleteBody(body: unknown): ParsedValue<UploadCompleteInput> {
  const record = recordOf(body)
  if (!record) return { ok: false, tampered: false }
  const shape = checkAllowed(record, ['sha256', 'name', 'category', 'purpose', 'assetId'])
  if (!shape.ok) return shape
  if (
    !isSha256(record.sha256) ||
    !validName(record.name) ||
    !isAssetCategory(record.category) ||
    !isAssetPurpose(record.purpose) ||
    (record.assetId !== undefined && !isIdentifier(record.assetId))
  ) {
    return { ok: false, tampered: false }
  }
  return {
    ok: true,
    value: {
      sha256: record.sha256,
      name: record.name,
      category: record.category,
      purpose: record.purpose,
      ...(typeof record.assetId === 'string' ? { assetId: record.assetId } : {}),
    },
  }
}

export type AssetPatchInput = {
  name?: string
  category?: string
  purpose?: string
}

function patchOf(record: RecordValue): AssetPatchInput | undefined {
  if (Object.keys(record).length === 0) return undefined
  const patch: AssetPatchInput = {}
  if (record.name !== undefined) {
    if (!validName(record.name)) return undefined
    patch.name = record.name
  }
  if (record.category !== undefined) {
    if (!isAssetCategory(record.category)) return undefined
    patch.category = record.category
  }
  if (record.purpose !== undefined) {
    if (!isAssetPurpose(record.purpose)) return undefined
    patch.purpose = record.purpose
  }
  return patch
}

export function parseAssetPatchBody(body: unknown): ParsedValue<AssetPatchInput> {
  const record = recordOf(body)
  if (!record) return { ok: false, tampered: false }
  const shape = checkAllowed(record, ['name', 'category', 'purpose'])
  if (!shape.ok) return shape
  const value = patchOf(record)
  if (!value) return { ok: false, tampered: false }
  return { ok: true, value }
}

export type SourceCanvas = { canvasId: string; version: number; nodeId: string }

export type AttachReferenceInput = {
  versionId?: string
  sourceCanvas?: SourceCanvas
}

function parseSourceCanvas(value: unknown): ParsedValue<SourceCanvas> {
  const source = recordOf(value)
  if (!source) return { ok: false, tampered: false }
  const shape = checkAllowed(source, ['canvasId', 'version', 'nodeId'])
  if (!shape.ok) return shape
  const { canvasId, version, nodeId } = source
  if (!isIdentifier(canvasId) || !isPositiveSafeInt(version) || !isIdentifier(nodeId))
    return { ok: false, tampered: false }
  return { ok: true, value: { canvasId, version, nodeId } }
}

export function parseAttachReferenceBody(body: unknown): ParsedValue<AttachReferenceInput> {
  const record = recordOf(body ?? {})
  if (!record) return { ok: false, tampered: false }
  const shape = checkAllowed(record, ['versionId', 'sourceCanvas'])
  if (!shape.ok) return shape
  const { versionId, sourceCanvas } = record
  if (versionId === undefined && sourceCanvas === undefined) return { ok: true, value: {} }
  if (!isIdentifier(versionId)) return { ok: false, tampered: false }
  if (sourceCanvas === undefined) return { ok: true, value: { versionId } }
  const source = parseSourceCanvas(sourceCanvas)
  if (!source.ok) return source
  return { ok: true, value: { versionId, sourceCanvas: source.value } }
}

export type ReplaceAssetInput = {
  candidateVersionId?: string
  candidateSha256?: string
  expectedCurrentVersionId?: string
}

function validReplaceSelection(record: RecordValue): boolean {
  const hasVersion = record.candidateVersionId !== undefined
  const hasSha = record.candidateSha256 !== undefined
  if (hasVersion === hasSha) return false
  if (hasVersion && !isIdentifier(record.candidateVersionId)) return false
  if (hasSha && !isSha256(record.candidateSha256)) return false
  return record.expectedCurrentVersionId === undefined || isIdentifier(record.expectedCurrentVersionId)
}

export function parseReplaceAssetBody(body: unknown): ParsedValue<ReplaceAssetInput> {
  const record = recordOf(body)
  if (!record) return { ok: false, tampered: false }
  const shape = checkAllowed(record, ['candidateVersionId', 'candidateSha256', 'expectedCurrentVersionId'])
  if (!shape.ok) return shape
  if (!validReplaceSelection(record)) return { ok: false, tampered: false }
  return {
    ok: true,
    value: {
      ...(typeof record.candidateVersionId === 'string'
        ? { candidateVersionId: record.candidateVersionId }
        : {}),
      ...(typeof record.candidateSha256 === 'string' ? { candidateSha256: record.candidateSha256 } : {}),
      ...(typeof record.expectedCurrentVersionId === 'string'
        ? { expectedCurrentVersionId: record.expectedCurrentVersionId }
        : {}),
    },
  }
}

export type ReadGrantInput = {
  purpose: 'preview' | 'transfer'
}

export function parseReadGrantBody(body: unknown): ParsedValue<ReadGrantInput> {
  const record = recordOf(body ?? {})
  if (!record) return { ok: false, tampered: false }
  const shape = checkAllowed(record, ['purpose'])
  if (!shape.ok) return shape
  if (record.purpose !== undefined && record.purpose !== 'preview' && record.purpose !== 'transfer') {
    return { ok: false, tampered: false }
  }
  return {
    ok: true,
    value: { purpose: record.purpose === 'transfer' ? 'transfer' : 'preview' },
  }
}
