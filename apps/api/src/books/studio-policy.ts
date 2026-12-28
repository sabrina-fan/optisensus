export type StudioParseResult<T> = { ok: true; value: T } | { ok: false; tampered: boolean }

type RecordValue = Record<string, unknown>

const identityFields = new Set([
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

const KEY_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/u
const HEX_ID_PATTERN = /^[0-9a-f]{16}$/u

function recordOf(value: unknown): RecordValue | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as RecordValue)
    : undefined
}

function allowedRecord(value: unknown, allowed: readonly string[]): StudioParseResult<RecordValue> {
  const record = recordOf(value)
  if (!record) return { ok: false, tampered: false }
  const extra = Object.keys(record).filter((key) => !allowed.includes(key))
  if (extra.length > 0) return { ok: false, tampered: extra.some((key) => identityFields.has(key)) }
  return { ok: true, value: record }
}

export function isStudioIdeaId(value: unknown): value is string {
  return typeof value === 'string' && HEX_ID_PATTERN.test(value)
}

export function isStudioDraftId(value: unknown): value is string {
  return typeof value === 'string' && HEX_ID_PATTERN.test(value)
}

function nonNegativeInt(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined
}

export type StudioIdeasBody = {
  mode: 'local' | 'ai'
  researchRun?: string
  profileKey?: string
  idempotencyKey?: string
}

function optionalKey(record: RecordValue, key: string): { ok: true; value?: string } | { ok: false } {
  if (!Object.hasOwn(record, key)) return { ok: true }
  const value = record[key]
  if (typeof value !== 'string' || !KEY_PATTERN.test(value)) return { ok: false }
  return { ok: true, value }
}

function ideaSelection(record: RecordValue): Pick<StudioIdeasBody, 'mode' | 'researchRun'> | undefined {
  const { mode = 'local', researchRun } = record
  if (mode !== 'local' && mode !== 'ai') return undefined
  if (researchRun === undefined) return { mode }
  if (mode !== 'ai' || typeof researchRun !== 'string' || !HEX_ID_PATTERN.test(researchRun)) return undefined
  return { mode, researchRun }
}

function ideaProfile(record: RecordValue): ReturnType<typeof optionalKey> {
  if (!Object.hasOwn(record, 'profileFallback')) return optionalKey(record, 'profileKey')
  // 网页的旧默认值不代表单次指定，按省略档案处理，由业务层读取本台最新选择。
  if (record.mode !== 'ai' || record.profileFallback !== true || record.profileKey !== 'book-ideas-default')
    return { ok: false }
  return { ok: true }
}

export function parseStudioIdeasBody(body: unknown): StudioParseResult<StudioIdeasBody> {
  const parsed = allowedRecord(body, [
    'mode',
    'profileKey',
    'profileFallback',
    'idempotencyKey',
    'researchRun',
  ])
  if (!parsed.ok) return parsed
  const record = parsed.value
  const selection = ideaSelection(record)
  if (!selection) return { ok: false, tampered: false }
  const profileKey = ideaProfile(record)
  if (!profileKey.ok) return { ok: false, tampered: false }
  const idempotencyKey = optionalKey(record, 'idempotencyKey')
  if (!idempotencyKey.ok) return { ok: false, tampered: false }
  return {
    ok: true,
    value: {
      ...selection,
      ...(profileKey.value === undefined ? {} : { profileKey: profileKey.value }),
      ...(idempotencyKey.value === undefined ? {} : { idempotencyKey: idempotencyKey.value }),
    },
  }
}

export function parseStudioSelectBody(
  body: unknown,
  ideaId: string,
): StudioParseResult<Record<string, never>> {
  const parsed = allowedRecord(body, ['idea'])
  if (!parsed.ok) return parsed
  if (Object.hasOwn(parsed.value, 'idea') && parsed.value.idea !== ideaId) {
    return { ok: false, tampered: false }
  }
  return { ok: true, value: {} }
}

export type StudioDraftPatchBody = {
  revision: number
  fields: RecordValue
}

const DRAFT_PATCH_KEYS = [
  'revision',
  'script',
  'category',
  'title',
  'audio',
  'referenceVideo',
  'styleIds',
  'gallery',
] as const

export function parseStudioDraftPatch(body: unknown): StudioParseResult<StudioDraftPatchBody> {
  const parsed = allowedRecord(body, DRAFT_PATCH_KEYS)
  if (!parsed.ok) return parsed
  const revision = nonNegativeInt(parsed.value.revision)
  if (revision === undefined) return { ok: false, tampered: false }
  const fields: RecordValue = {}
  for (const key of DRAFT_PATCH_KEYS) {
    if (key === 'revision') continue
    if (Object.hasOwn(parsed.value, key)) fields[key] = parsed.value[key]
  }
  return { ok: true, value: { revision, fields } }
}

export function parseStudioAudioQuery(query: unknown): StudioParseResult<{ revision: number }> {
  const parsed = allowedRecord(query ?? {}, ['revision'])
  if (!parsed.ok) return parsed
  const raw = parsed.value.revision
  if (typeof raw !== 'string' || !/^\d+$/u.test(raw)) return { ok: false, tampered: false }
  const revision = Number(raw)
  if (!Number.isSafeInteger(revision)) return { ok: false, tampered: false }
  return { ok: true, value: { revision } }
}

export function parseStudioApproveBody(
  body: unknown,
): StudioParseResult<{ revision: number; option: unknown }> {
  const parsed = allowedRecord(body, ['revision', 'option'])
  if (!parsed.ok) return parsed
  const revision = nonNegativeInt(parsed.value.revision)
  if (revision === undefined) return { ok: false, tampered: false }
  return { ok: true, value: { revision, option: parsed.value.option } }
}

export function parseStudioEmptyBody(body: unknown): StudioParseResult<Record<string, never>> {
  if (body === undefined) return { ok: true, value: {} }
  const parsed = allowedRecord(body, [])
  if (!parsed.ok) return parsed
  return { ok: true, value: {} }
}

export function parseStudioFileName(header: string | undefined, fallback = 'speech.wav'): string {
  const raw = header?.trim() ?? ''
  if (raw.length === 0) return fallback
  let decoded = raw
  try {
    decoded = decodeURIComponent(raw)
  } catch {
    decoded = raw
  }
  const cleaned = Array.from(decoded)
    .filter((character) => {
      const code = character.codePointAt(0) ?? 0
      return code >= 0x20 && code !== 0x7f
    })
    .join('')
  const base = cleaned.split(/[\\/]/u).at(-1)?.trim() ?? ''
  if (base.length === 0) return fallback
  return base.length <= 255 ? base : base.slice(base.length - 255)
}
