import type { ParsedValue } from '../access-policy.ts'
import { hasControlChars, isSha256Hex } from './util.ts'
import { MAX_ARCHIVE_BASE64_CHARS, MAX_ARCHIVE_BYTES } from './zip.ts'

const BASE64_PATTERN = /^[A-Za-z0-9+/]*={0,2}$/u
const IDENTIFIER_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/u

const IDENTITY_FIELDS = new Set([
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
])

type PreflightRequestInput = {
  archive: Buffer
  archiveSha256?: string
  fileName: string
  includeAccountData: boolean
}

type ConfirmRequestInput = {
  preflightId: string
  archive: Buffer
  archiveSha256?: string
}

type RecordBody = Record<string, unknown>

type AllowedBody = { ok: true; record: RecordBody } | { ok: false; tampered: boolean }

function recordBody(body: unknown): RecordBody | null {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return null
  return body as RecordBody
}

function allowedBody(body: unknown, required: readonly string[], optional: readonly string[]): AllowedBody {
  const record = recordBody(body)
  if (record === null) return { ok: false, tampered: false }
  const allowed = new Set([...required, ...optional])
  const extra = Object.keys(record).filter((key) => !allowed.has(key))
  if (extra.length > 0) {
    return { ok: false, tampered: extra.some((key) => IDENTITY_FIELDS.has(key)) }
  }
  if (!required.every((key) => Object.hasOwn(record, key))) return { ok: false, tampered: false }
  return { ok: true, record }
}

function fail(tampered = false): ParsedValue<never> {
  return { ok: false, tampered }
}

function decodeArchiveBase64(value: unknown): Buffer | null {
  if (typeof value !== 'string' || value.length === 0) return null
  if (value.length > MAX_ARCHIVE_BASE64_CHARS || value.length % 4 !== 0) return null
  if (!BASE64_PATTERN.test(value)) return null
  const buffer = Buffer.from(value, 'base64')
  if (buffer.length === 0 || buffer.length > MAX_ARCHIVE_BYTES) return null
  if (buffer.toString('base64') !== value) return null
  return buffer
}

function validFileName(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const trimmed = value.trim()
  if (trimmed.length === 0 || trimmed.length > 255 || trimmed !== value) return false
  if (hasControlChars(value)) return false
  return !value.includes('/') && !value.includes('\\') && value !== '.' && value !== '..'
}

function optionalSha(body: RecordBody, key: 'archiveSha256'): { ok: true; value?: string } | { ok: false } {
  if (!Object.hasOwn(body, key)) return { ok: true }
  const value = body[key]
  if (typeof value !== 'string' || !isSha256Hex(value)) return { ok: false }
  return { ok: true, value }
}

export function parsePreflightBody(body: unknown): ParsedValue<PreflightRequestInput> {
  const allowed = allowedBody(body, ['archiveBase64'], ['archiveSha256', 'fileName', 'includeAccountData'])
  if (!allowed.ok) return fail(allowed.tampered)
  const { record } = allowed
  const archive = decodeArchiveBase64(record.archiveBase64)
  if (archive === null) return fail()
  const sha = optionalSha(record, 'archiveSha256')
  if (!sha.ok) return fail()
  let fileName = 'archive.zip'
  if (Object.hasOwn(record, 'fileName')) {
    if (!validFileName(record.fileName)) return fail()
    fileName = record.fileName
  }
  let includeAccountData = false
  if (Object.hasOwn(record, 'includeAccountData')) {
    if (typeof record.includeAccountData !== 'boolean') return fail()
    includeAccountData = record.includeAccountData
  }
  return {
    ok: true,
    value: {
      archive,
      ...(sha.value === undefined ? {} : { archiveSha256: sha.value }),
      fileName,
      includeAccountData,
    },
  }
}

export function parseConfirmBody(body: unknown): ParsedValue<ConfirmRequestInput> {
  const allowed = allowedBody(body, ['preflightId', 'archiveBase64'], ['archiveSha256'])
  if (!allowed.ok) return fail(allowed.tampered)
  const { record } = allowed
  const preflightId = record.preflightId
  if (typeof preflightId !== 'string' || !IDENTIFIER_PATTERN.test(preflightId)) return fail()
  const archive = decodeArchiveBase64(record.archiveBase64)
  if (archive === null) return fail()
  const sha = optionalSha(record, 'archiveSha256')
  if (!sha.ok) return fail()
  return {
    ok: true,
    value: {
      preflightId,
      archive,
      ...(sha.value === undefined ? {} : { archiveSha256: sha.value }),
    },
  }
}
