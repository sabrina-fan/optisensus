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

function checkAllowed(
  record: RecordValue,
  allowed: readonly string[],
): { ok: true } | { ok: false; tampered: boolean } {
  const extra = Object.keys(record).filter((key) => !allowed.includes(key))
  if (extra.length === 0) return { ok: true }
  return { ok: false, tampered: extra.some((key) => identityFields.includes(key)) }
}

function hasControl(value: string, allowLineBreaks: boolean): boolean {
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0
    if (code === 0x7f) return true
    if (code < 0x20) {
      if (allowLineBreaks && (character === '\n' || character === '\r' || character === '\t')) continue
      return true
    }
  }
  return false
}

function validTitle(value: unknown): value is string {
  return (
    typeof value === 'string' && value.length <= 120 && value.trim().length > 0 && !hasControl(value, false)
  )
}

function validDraftText(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 20000 && !hasControl(value, true)
}

export type DraftReferenceInput = { assetId: string; versionId?: string }
export type DraftSaveInput = {
  title: string
  text: string
  references: DraftReferenceInput[]
}

function parseReferenceInput(value: unknown): DraftReferenceInput | undefined {
  const record = recordOf(value)
  if (!record) return undefined
  const shape = checkAllowed(record, ['assetId', 'versionId'])
  if (!shape.ok) return undefined
  if (!isIdentifier(record.assetId)) return undefined
  if (record.versionId !== undefined && !isIdentifier(record.versionId)) return undefined
  return {
    assetId: record.assetId,
    ...(typeof record.versionId === 'string' ? { versionId: record.versionId } : {}),
  }
}

function parseReferenceList(value: unknown): DraftReferenceInput[] | undefined {
  if (!Array.isArray(value) || value.length > 20) return undefined
  const seen = new Set<string>()
  const parsed: DraftReferenceInput[] = []
  for (const raw of value) {
    const entry = parseReferenceInput(raw)
    if (!entry || seen.has(entry.assetId)) return undefined
    seen.add(entry.assetId)
    parsed.push(entry)
  }
  return parsed
}

export function parseDraftSaveBody(body: unknown): ParsedValue<DraftSaveInput> {
  const record = recordOf(body)
  if (!record) return { ok: false, tampered: false }
  const shape = checkAllowed(record, ['title', 'text', 'references'])
  if (!shape.ok) return shape
  if (!validTitle(record.title) || !validDraftText(record.text)) {
    return { ok: false, tampered: false }
  }
  const references = record.references === undefined ? [] : parseReferenceList(record.references)
  if (!references) return { ok: false, tampered: false }
  return {
    ok: true,
    value: { title: record.title.trim(), text: record.text, references },
  }
}

export type DraftRenderInput = { requestKey?: string }

export function parseDraftRenderBody(body: unknown): ParsedValue<DraftRenderInput> {
  const record = recordOf(body ?? {})
  if (!record) return { ok: false, tampered: false }
  const shape = checkAllowed(record, ['requestKey'])
  if (!shape.ok) return shape
  if (
    record.requestKey !== undefined &&
    (typeof record.requestKey !== 'string' || !/^[A-Za-z0-9._:-]{1,64}$/u.test(record.requestKey))
  ) {
    return { ok: false, tampered: false }
  }
  return {
    ok: true,
    value: typeof record.requestKey === 'string' ? { requestKey: record.requestKey } : {},
  }
}

export type DraftGrantInput = { referenceId: string }

export function parseDraftGrantBody(body: unknown): ParsedValue<DraftGrantInput> {
  const record = recordOf(body)
  if (!record) return { ok: false, tampered: false }
  const shape = checkAllowed(record, ['referenceId'])
  if (!shape.ok) return shape
  if (!isIdentifier(record.referenceId)) return { ok: false, tampered: false }
  return { ok: true, value: { referenceId: record.referenceId } }
}
