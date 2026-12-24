import type { ParsedValue } from './access-policy.ts'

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

function shapeAllowed(record: RecordValue, allowed: readonly string[]): ParsedValue<undefined> {
  const extra = Object.keys(record).filter((key) => !allowed.includes(key))
  if (extra.length === 0) return { ok: true, value: undefined }
  return { ok: false, tampered: extra.some((key) => identityFields.includes(key)) }
}

function hasControlCharacter(value: string): boolean {
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0
    if (code < 0x20 || code === 0x7f) return true
  }
  return false
}

export type PreviewMapInput = {
  readonly seconds: string | number
}

function validSeconds(value: unknown): value is string | number {
  if (typeof value === 'number') return Number.isFinite(value)
  return typeof value === 'string' && value.length > 0 && value.length <= 32 && !hasControlCharacter(value)
}

export function parsePreviewMapBody(body: unknown): ParsedValue<PreviewMapInput> {
  const record = recordOf(body)
  if (!record) return { ok: false, tampered: false }
  const shape = shapeAllowed(record, ['seconds'])
  if (!shape.ok) return shape
  if (!validSeconds(record.seconds)) return { ok: false, tampered: false }
  return { ok: true, value: { seconds: record.seconds } }
}

export function parsePreviewEmptyBody(body: unknown): ParsedValue<Record<string, never>> {
  const record = recordOf(body ?? {})
  if (!record) return { ok: false, tampered: false }
  const shape = shapeAllowed(record, [])
  if (!shape.ok) return shape
  return { ok: true, value: {} }
}

export type PreviewLeaseInput = {
  readonly leaseId?: string
}

function validLeaseId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 128
}

export function parsePreviewLeaseBody(body: unknown): ParsedValue<PreviewLeaseInput> {
  const record = recordOf(body ?? {})
  if (!record) return { ok: false, tampered: false }
  const shape = shapeAllowed(record, ['leaseId'])
  if (!shape.ok) return shape
  if (record.leaseId !== undefined && !validLeaseId(record.leaseId)) {
    return { ok: false, tampered: false }
  }
  return {
    ok: true,
    value: record.leaseId === undefined ? {} : { leaseId: record.leaseId },
  }
}
