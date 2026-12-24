import { TemplateError } from './errors.ts'
import { parseTemplateSnapshot } from './snapshot.ts'
import type { JsonValue, TemplateKind } from './types.ts'

type RecordValue = Record<string, unknown>

export type TemplateParseResult<T> = { ok: true; value: T } | { ok: false; tampered: boolean }

export type TemplateCreatePayload = {
  kind: TemplateKind
  name: string
  snapshot: JsonValue
}

export type TemplateUpdatePayload = {
  kind: TemplateKind
  expectedVersion: number
  snapshot: JsonValue
}

export type TemplateCopyPayload = {
  kind: TemplateKind
  sourceVersion: number
  name: string
}

export type TemplateRetirePayload = {
  kind: TemplateKind
  expectedVersion: number
}

export type TemplateListQuery = {
  kind: TemplateKind
  includeRetired: boolean
}

export type TemplateReadQuery = {
  kind: TemplateKind
  version: number
  purpose: 'historical' | 'new-run'
}

const identityFields = new Set([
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
const kinds: readonly TemplateKind[] = ['workflow', 'editing-style', 'narration']

function recordOf(value: unknown): RecordValue | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as RecordValue)
    : undefined
}

function allowedRecord(value: unknown, allowed: readonly string[]): TemplateParseResult<RecordValue> {
  const record = recordOf(value)
  if (!record) return { ok: false, tampered: false }
  const extra = Object.keys(record).filter((key) => !allowed.includes(key))
  if (extra.length > 0) return { ok: false, tampered: extra.some((key) => identityFields.has(key)) }
  return { ok: true, value: record }
}

function hasControlCharacter(value: string): boolean {
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0
    if (code < 0x20 || code === 0x7f) return true
  }
  return false
}

function isName(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 200 &&
    value.trim().length > 0 &&
    !hasControlCharacter(value)
  )
}

function isVersion(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1
}

export function isTemplateKind(value: unknown): value is TemplateKind {
  return typeof value === 'string' && (kinds as readonly string[]).includes(value)
}

export function templateKind(value: unknown): TemplateKind {
  if (!isTemplateKind(value)) {
    throw new TemplateError('INVALID_TEMPLATE_INPUT', 'template kind is invalid')
  }
  return value
}

export function parseCreateTemplateBody(body: unknown): TemplateParseResult<TemplateCreatePayload> {
  const parsed = allowedRecord(body, ['kind', 'name', 'snapshot'])
  if (!parsed.ok || !isTemplateKind(parsed.value.kind) || !isName(parsed.value.name)) {
    return parsed.ok ? { ok: false, tampered: false } : parsed
  }
  return {
    ok: true,
    value: {
      kind: parsed.value.kind,
      name: parsed.value.name,
      snapshot: parseTemplateSnapshot(parsed.value.snapshot).snapshot,
    },
  }
}

export function parseUpdateTemplateBody(body: unknown): TemplateParseResult<TemplateUpdatePayload> {
  const parsed = allowedRecord(body, ['kind', 'expectedVersion', 'snapshot'])
  if (!parsed.ok || !isTemplateKind(parsed.value.kind) || !isVersion(parsed.value.expectedVersion)) {
    return parsed.ok ? { ok: false, tampered: false } : parsed
  }
  return {
    ok: true,
    value: {
      kind: parsed.value.kind,
      expectedVersion: parsed.value.expectedVersion,
      snapshot: parseTemplateSnapshot(parsed.value.snapshot).snapshot,
    },
  }
}

export function parseCopyTemplateBody(body: unknown): TemplateParseResult<TemplateCopyPayload> {
  const parsed = allowedRecord(body, ['kind', 'sourceVersion', 'name'])
  if (
    !parsed.ok ||
    !isTemplateKind(parsed.value.kind) ||
    !isVersion(parsed.value.sourceVersion) ||
    !isName(parsed.value.name)
  ) {
    return parsed.ok ? { ok: false, tampered: false } : parsed
  }
  return {
    ok: true,
    value: {
      kind: parsed.value.kind,
      sourceVersion: parsed.value.sourceVersion,
      name: parsed.value.name,
    },
  }
}

export function parseRetireTemplateBody(body: unknown): TemplateParseResult<TemplateRetirePayload> {
  const parsed = allowedRecord(body, ['kind', 'expectedVersion'])
  if (!parsed.ok || !isTemplateKind(parsed.value.kind) || !isVersion(parsed.value.expectedVersion)) {
    return parsed.ok ? { ok: false, tampered: false } : parsed
  }
  return {
    ok: true,
    value: { kind: parsed.value.kind, expectedVersion: parsed.value.expectedVersion },
  }
}

function parseBoolean(value: unknown): boolean | undefined {
  if (value === 'true' || value === true) return true
  if (value === 'false' || value === false) return false
  return undefined
}

function parsePositiveInteger(value: unknown): number | undefined {
  if (typeof value === 'number' && isVersion(value)) return value
  if (typeof value !== 'string' || !/^[1-9]\d*$/u.test(value)) return undefined
  const parsed = Number(value)
  return Number.isSafeInteger(parsed) ? parsed : undefined
}

export function parseListTemplatesQuery(value: unknown): TemplateParseResult<TemplateListQuery> {
  const parsed = allowedRecord(value ?? {}, ['kind', 'includeRetired'])
  if (!parsed.ok || !isTemplateKind(parsed.value.kind)) {
    return parsed.ok ? { ok: false, tampered: false } : parsed
  }
  const includeRetired =
    parsed.value.includeRetired === undefined ? false : parseBoolean(parsed.value.includeRetired)
  if (includeRetired === undefined) return { ok: false, tampered: false }
  return { ok: true, value: { kind: parsed.value.kind, includeRetired } }
}

export function parseReadTemplateQuery(value: unknown): TemplateParseResult<TemplateReadQuery> {
  const parsed = allowedRecord(value ?? {}, ['kind', 'version', 'purpose'])
  if (!parsed.ok || !isTemplateKind(parsed.value.kind)) {
    return parsed.ok ? { ok: false, tampered: false } : parsed
  }
  const version = parsePositiveInteger(parsed.value.version)
  const purpose = parsed.value.purpose === undefined ? 'historical' : parsed.value.purpose
  if (version === undefined || (purpose !== 'historical' && purpose !== 'new-run')) {
    return { ok: false, tampered: false }
  }
  return { ok: true, value: { kind: parsed.value.kind, version, purpose } }
}
