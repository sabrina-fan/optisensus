import { isIdentifier } from '../access-policy.ts'
import { JmError, type JmErrorCode } from './errors.ts'
import { parseSegments } from './segments.ts'
import {
  JM_MEDIA_ROLES,
  JM_PURPOSES,
  type JmAllowedProjects,
  type JmAuthorization,
  type JmMediaRole,
  type JmPurpose,
  type JmSegment,
} from './types.ts'

type RecordValue = Record<string, unknown>

export const JM_DEFAULT_NAME = '新的人物与音色'
export const JM_MAX_NAME_LENGTH = 80
export const JM_MAX_BYTES = 2 * 1024 * 1024 * 1024
const JM_MAX_SCRIPT_LENGTH = 200_000
const personExtensions = ['mp4', 'mov', 'webm', 'mkv'] as const
const voiceExtensions = ['mp4', 'mov', 'webm', 'mkv', 'mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac'] as const
const identityFields = [
  'actorId',
  'role',
  'workspaceId',
  'ownerNamespace',
  'workbench',
  'userId',
  'clientId',
  'tenantId',
  'namespace',
  'environment',
]
const isoTimePattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/u

type JmParseFailure = {
  ok: false
  tampered: boolean
  code?: JmErrorCode
  message?: string
}

export type JmParsed<T> = { ok: true; value: T } | JmParseFailure

function failure(tampered = false, code?: JmErrorCode, message?: string): JmParseFailure {
  return {
    ok: false,
    tampered,
    ...(code === undefined ? {} : { code }),
    ...(message === undefined ? {} : { message }),
  }
}

export function parseJm<T>(parsed: JmParsed<T>): T {
  if (parsed.ok) return parsed.value
  throw new JmError(
    parsed.code ?? 'INVALID_JM_INPUT',
    parsed.message ?? '请求参数不合法',
    parsed.tampered ? 'identity_tampering' : 'invalid_jm_input',
  )
}

function recordOf(body: unknown): RecordValue | undefined {
  return typeof body === 'object' && body !== null && !Array.isArray(body) ? (body as RecordValue) : undefined
}

type ShapeCheck = { ok: true } | { ok: false; tampered: boolean }

function checkAllowed(record: RecordValue, allowed: readonly string[]): ShapeCheck {
  const extra = Object.keys(record).filter((key) => !allowed.includes(key))
  if (extra.length === 0) return { ok: true }
  return { ok: false, tampered: extra.some((key) => identityFields.includes(key)) }
}

export function hasControlCharacter(value: string): boolean {
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0
    if (code < 0x20 || code === 0x7f) return true
  }
  return false
}

export function isMediaRole(value: unknown): value is JmMediaRole {
  return typeof value === 'string' && (JM_MEDIA_ROLES as readonly string[]).includes(value)
}

export function isJmPurpose(value: unknown): value is JmPurpose {
  return typeof value === 'string' && (JM_PURPOSES as readonly string[]).includes(value)
}

export function normalizedContentType(value: string): string {
  return value.trim().toLowerCase()
}

export function validContentType(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= 127 &&
    /^[A-Za-z0-9][A-Za-z0-9.+-]*\/[A-Za-z0-9][A-Za-z0-9.+-]*$/u.test(value.trim())
  )
}

export function isSha256Hex(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{64}$/u.test(value)
}

function normalizeCreateName(raw: unknown): JmParsed<string> {
  if (raw === undefined || raw === null) return { ok: true, value: JM_DEFAULT_NAME }
  if (typeof raw !== 'string' || hasControlCharacter(raw)) return failure()
  const trimmed = raw.trim()
  if (trimmed.length === 0) return { ok: true, value: JM_DEFAULT_NAME }
  return { ok: true, value: trimmed.slice(0, JM_MAX_NAME_LENGTH) }
}

function parseAllowedProjects(raw: unknown): JmParsed<JmAllowedProjects> {
  if (raw === 'all') return { ok: true, value: 'all' }
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 100) return failure()
  const ids: string[] = []
  for (const item of raw) {
    if (!isIdentifier(item)) return failure()
    if (!ids.includes(item)) ids.push(item)
  }
  return { ok: true, value: ids }
}

function parseValidUntil(raw: unknown): JmParsed<string | null> {
  if (raw === undefined || raw === null) return { ok: true, value: null }
  if (typeof raw !== 'string' || !isoTimePattern.test(raw)) return failure()
  const time = Date.parse(raw)
  if (!Number.isFinite(time)) return failure()
  return { ok: true, value: new Date(time).toISOString() }
}

function parseAuthorization(raw: unknown): JmParsed<JmAuthorization> {
  const record = recordOf(raw)
  if (!record) return failure()
  const shape = checkAllowed(record, ['allowedProjects', 'externalTransmission', 'validUntil'])
  if (!shape.ok) return failure(shape.tampered)
  if (record.allowedProjects === undefined || typeof record.externalTransmission !== 'boolean') {
    return failure()
  }
  const allowedProjects = parseAllowedProjects(record.allowedProjects)
  if (!allowedProjects.ok) return allowedProjects
  const validUntil = parseValidUntil(record.validUntil)
  if (!validUntil.ok) return validUntil
  return {
    ok: true,
    value: {
      allowedProjects: allowedProjects.value,
      externalTransmission: record.externalTransmission,
      validUntil: validUntil.value,
    },
  }
}

export function storedAuthorization(value: unknown): JmAuthorization {
  const parsed = parseAuthorization(value)
  if (!parsed.ok) throw new Error('JM 素材授权记录损坏')
  return parsed.value
}

export type CreateLibraryInput = {
  name: string
  purpose: JmPurpose
  authorization: JmAuthorization
}

export function parseCreateLibraryBody(body: unknown): JmParsed<CreateLibraryInput> {
  const record = recordOf(body)
  if (!record) return failure()
  const shape = checkAllowed(record, ['name', 'purpose', 'authorization'])
  if (!shape.ok) return failure(shape.tampered)
  const name = normalizeCreateName(record.name)
  if (!name.ok) return name
  if (!isJmPurpose(record.purpose)) return failure()
  const authorization = parseAuthorization(record.authorization)
  if (!authorization.ok) return authorization
  return {
    ok: true,
    value: { name: name.value, purpose: record.purpose, authorization: authorization.value },
  }
}

export function parseRenameLibraryBody(body: unknown): JmParsed<string> {
  const record = recordOf(body)
  if (!record) return failure()
  const shape = checkAllowed(record, ['name'])
  if (!shape.ok) return failure(shape.tampered)
  if (typeof record.name !== 'string' || hasControlCharacter(record.name)) return failure()
  const trimmed = record.name.trim()
  if (trimmed.length === 0) {
    return failure(false, 'JM_NAME_REQUIRED', '请输入素材名称')
  }
  return { ok: true, value: trimmed.slice(0, JM_MAX_NAME_LENGTH) }
}

export function parseSetDefaultBody(body: unknown): JmParsed<string | null> {
  const record = recordOf(body)
  if (!record) return failure()
  const shape = checkAllowed(record, ['libraryId'])
  if (!shape.ok) return failure(shape.tampered)
  if (!Object.hasOwn(record, 'libraryId')) return failure()
  const value = record.libraryId
  if (value === null || value === '') return { ok: true, value: null }
  if (!isIdentifier(value)) return failure()
  return { ok: true, value }
}

export function parseDeleteLibraryBody(body: unknown): JmParsed<true> {
  const record = body === undefined ? {} : recordOf(body)
  if (!record) return failure()
  const shape = checkAllowed(record, ['confirmed'])
  if (!shape.ok) return failure(shape.tampered)
  if (record.confirmed !== true) {
    return failure(false, 'JM_DELETE_CONFIRM_REQUIRED', '请先确认要删除的素材名称')
  }
  return { ok: true, value: true }
}

export function parseEmptyBody(body: unknown): JmParsed<Record<string, never>> {
  if (body === undefined) return { ok: true, value: {} }
  const record = recordOf(body)
  if (!record) return failure()
  const shape = checkAllowed(record, [])
  if (!shape.ok) return failure(shape.tampered)
  return { ok: true, value: {} }
}

export function canonicalMediaName(role: JmMediaRole, extension: string): string {
  return role === 'person' ? `人物参考.${extension}` : `音色参考.${extension}`
}

function allowedExtensions(role: JmMediaRole): readonly string[] {
  return role === 'person' ? personExtensions : voiceExtensions
}

function parseMediaExtension(role: JmMediaRole, rawFileName: unknown): JmParsed<string> {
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
    return failure(false, 'JM_UPLOAD_FORMAT_UNSUPPORTED', '素材格式不受支持')
  }
  const extension = rawFileName.slice(dot + 1).toLowerCase()
  if (!allowedExtensions(role).includes(extension)) {
    return failure(false, 'JM_UPLOAD_FORMAT_UNSUPPORTED', '素材格式不受支持')
  }
  return { ok: true, value: extension }
}

export type CreateUploadInput = {
  role: JmMediaRole
  fileName: string
  contentType: string
  byteSize: number
  extension: string
}

export function parseCreateUploadBody(body: unknown): JmParsed<CreateUploadInput> {
  const record = recordOf(body)
  if (!record) return failure()
  const shape = checkAllowed(record, ['role', 'fileName', 'contentType', 'byteSize'])
  if (!shape.ok) return failure(shape.tampered)
  if (!isMediaRole(record.role)) {
    return failure(false, 'JM_UPLOAD_ROLE_INVALID', '素材角色仅支持人物或音色')
  }
  const extension = parseMediaExtension(record.role, record.fileName)
  if (!extension.ok) return extension
  if (!validContentType(record.contentType) || typeof record.byteSize !== 'number') {
    return failure()
  }
  if (!Number.isSafeInteger(record.byteSize) || record.byteSize <= 0) return failure()
  if (record.byteSize > JM_MAX_BYTES) {
    return failure(false, 'JM_UPLOAD_TOO_LARGE', '素材文件不能超过 2GB')
  }
  return {
    ok: true,
    value: {
      role: record.role,
      fileName: canonicalMediaName(record.role, extension.value),
      contentType: normalizedContentType(record.contentType),
      byteSize: record.byteSize,
      extension: extension.value,
    },
  }
}

export function parseUploadCompleteBody(body: unknown): JmParsed<string> {
  const record = recordOf(body)
  if (!record) return failure()
  const shape = checkAllowed(record, ['sha256'])
  if (!shape.ok) return failure(shape.tampered)
  if (!isSha256Hex(record.sha256)) return failure()
  return { ok: true, value: record.sha256 }
}

export function parseReadGrantBody(body: unknown): JmParsed<'preview' | 'transfer'> {
  if (body === undefined) return { ok: true, value: 'preview' }
  const record = recordOf(body)
  if (!record) return failure()
  const shape = checkAllowed(record, ['purpose'])
  if (!shape.ok) return failure(shape.tampered)
  if (record.purpose === undefined || record.purpose === 'preview') {
    return { ok: true, value: 'preview' }
  }
  if (record.purpose === 'transfer') return { ok: true, value: 'transfer' }
  return failure()
}

export type CreateTaskInput = {
  name: string
  kind: JmPurpose
  script: string
  speed: number
  budget: number
  spent: number
  segments: JmSegment[]
}

function validTaskName(raw: unknown): raw is string {
  return (
    typeof raw === 'string' &&
    !hasControlCharacter(raw) &&
    raw.trim().length > 0 &&
    raw.trim().length <= JM_MAX_NAME_LENGTH
  )
}

function validNumber(raw: unknown, minimum: number): raw is number {
  return typeof raw === 'number' && Number.isFinite(raw) && raw >= minimum
}

function validScript(raw: unknown): raw is string {
  return typeof raw === 'string' && raw.length <= JM_MAX_SCRIPT_LENGTH
}

function validSpent(raw: unknown): raw is number {
  return typeof raw === 'number' && Number.isFinite(raw) && raw >= 0
}

function validTaskBodyBasics(record: RecordValue): boolean {
  return (
    validTaskName(record.name) &&
    isJmPurpose(record.kind) &&
    validScript(record.script) &&
    validNumber(record.speed, Number.MIN_VALUE) &&
    validNumber(record.budget, 0) &&
    (record.spent === undefined || validSpent(record.spent))
  )
}

export function parseCreateTaskBody(body: unknown): JmParsed<CreateTaskInput> {
  const record = recordOf(body)
  if (!record) return failure()
  const shape = checkAllowed(record, ['name', 'kind', 'script', 'speed', 'budget', 'segments', 'spent'])
  if (!shape.ok) return failure(shape.tampered)
  if (!validTaskBodyBasics(record)) return failure()
  const segments = parseSegments(record.segments)
  if (!segments.ok) return segments
  return {
    ok: true,
    value: {
      name: (record.name as string).trim(),
      kind: record.kind as JmPurpose,
      script: record.script as string,
      speed: record.speed as number,
      budget: record.budget as number,
      spent: record.spent === undefined ? 0 : (record.spent as number),
      segments: segments.value,
    },
  }
}

export function parseApplyLibraryBody(body: unknown): JmParsed<string> {
  const record = recordOf(body)
  if (!record) return failure()
  const shape = checkAllowed(record, ['libraryId'])
  if (!shape.ok) return failure(shape.tampered)
  if (!isIdentifier(record.libraryId)) return failure()
  return { ok: true, value: record.libraryId }
}

export function assertTransferAllowed(authorization: JmAuthorization, nowMs: number): void {
  if (authorization.validUntil !== null && nowMs >= Date.parse(authorization.validUntil)) {
    throw new JmError('JM_AUTHORIZATION_EXPIRED', '素材授权已过期')
  }
  if (!authorization.externalTransmission) {
    throw new JmError('JM_AUTHORIZATION_DENIED', '素材授权范围不允许外发')
  }
}

export function evaluateAuthorization(
  library: { purpose: JmPurpose; authorization: JmAuthorization },
  target: { kind: JmPurpose; projectId: string; nowMs: number },
): void {
  if (library.purpose !== target.kind) {
    throw new JmError('JM_PURPOSE_MISMATCH', '素材用途与目标任务不一致')
  }
  assertTransferAllowed(library.authorization, target.nowMs)
  const allowed = library.authorization.allowedProjects
  if (allowed !== 'all' && !allowed.includes(target.projectId)) {
    throw new JmError('JM_AUTHORIZATION_DENIED', '素材授权范围不包含当前项目')
  }
}
