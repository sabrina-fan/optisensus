import type { GalleryAuthorization, GalleryBindingInput } from './types.ts'
import {
  allowedRecord,
  invalid,
  isEntryKey,
  isGalleryIdentifier,
  isItemKey,
  parseAuthorization,
  positiveInteger,
  recordOf,
  queryRecord,
  textOf,
  type GalleryParseResult,
} from './policy-common.ts'

export type HistoryClipInput = {
  title: string
  version: number
  authorization: GalleryAuthorization
}

export type TaskItemInput = {
  itemKey: string
  label: string
  binding: GalleryBindingInput
}

export type CreateTaskInput = {
  title: string
  templateId: string
  templateVersion: number
  items: TaskItemInput[]
}

function parseEntryBinding(
  record: Record<string, unknown>,
  kind: 'gallery-reference' | 'gallery-style',
): GalleryBindingInput | undefined {
  const allowed = allowedRecord(record, ['kind', 'entryId'])
  if (!allowed.ok || !isEntryKey(record.entryId)) return undefined
  return { kind, entryId: record.entryId }
}

function parseClipBinding(record: Record<string, unknown>): GalleryBindingInput | undefined {
  const allowed = allowedRecord(record, ['kind', 'clipId'])
  if (!allowed.ok || !isGalleryIdentifier(record.clipId)) return undefined
  return { kind: 'history-footage', clipId: record.clipId }
}

function parseNoneBinding(record: Record<string, unknown>): GalleryBindingInput | undefined {
  const allowed = allowedRecord(record, ['kind'])
  return allowed.ok ? { kind: 'none' } : undefined
}

function parseBinding(value: unknown): GalleryBindingInput | undefined {
  const record = recordOf(value)
  if (!record) return undefined
  const kind = record.kind
  if (kind === 'gallery-reference' || kind === 'gallery-style') {
    return parseEntryBinding(record, kind)
  }
  if (kind === 'history-footage') return parseClipBinding(record)
  if (kind === 'none') return parseNoneBinding(record)
  return undefined
}

export function parseCreateHistoryClipBody(body: unknown): GalleryParseResult<HistoryClipInput> {
  const allowed = allowedRecord(body, ['title', 'version', 'authorization'])
  if (!allowed.ok) return allowed
  const title = textOf(allowed.value.title, 120)
  const version = positiveInteger(allowed.value.version)
  const authorization = parseAuthorization(allowed.value.authorization)
  if (title === undefined || version === undefined || authorization === undefined) return invalid()
  return { ok: true, value: { title, version, authorization } }
}

export function parseListHistoryQuery(query: unknown): GalleryParseResult<null> {
  const allowed = queryRecord(query, [])
  return allowed.ok ? { ok: true, value: null } : allowed
}

function parseTaskItems(value: unknown): TaskItemInput[] | undefined {
  if (!Array.isArray(value) || value.length === 0 || value.length > 32) return undefined
  const items: TaskItemInput[] = []
  const keys = new Set<string>()
  for (const raw of value) {
    const allowed = allowedRecord(raw, ['itemKey', 'label', 'binding'])
    if (!allowed.ok) return undefined
    const itemKey = allowed.value.itemKey
    const label = textOf(allowed.value.label, 120)
    const binding = parseBinding(allowed.value.binding)
    if (!isItemKey(itemKey) || label === undefined || binding === undefined) return undefined
    if (keys.has(itemKey)) return undefined
    keys.add(itemKey)
    items.push({ itemKey, label, binding })
  }
  return items
}

export function parseCreateTaskBody(body: unknown): GalleryParseResult<CreateTaskInput> {
  const allowed = allowedRecord(body, ['title', 'templateId', 'templateVersion', 'items'])
  if (!allowed.ok) return allowed
  const title = textOf(allowed.value.title, 120)
  const templateId = allowed.value.templateId
  const templateVersion = positiveInteger(allowed.value.templateVersion)
  const items = parseTaskItems(allowed.value.items)
  if (
    title === undefined ||
    !isGalleryIdentifier(templateId) ||
    templateVersion === undefined ||
    items === undefined
  ) {
    return invalid()
  }
  return { ok: true, value: { title, templateId, templateVersion, items } }
}

export function parseTaskListQuery(query: unknown): GalleryParseResult<null> {
  const allowed = queryRecord(query, [])
  return allowed.ok ? { ok: true, value: null } : allowed
}
