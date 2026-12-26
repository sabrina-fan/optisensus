import { createHash } from 'node:crypto'

type RecordValue = Record<string, unknown>

export type ImageWorkflowParseResult<T> = { ok: true; value: T } | { ok: false; tampered: boolean }

export type BindingPayload = {
  readonly templateId: string
  readonly templateVersion: number
  readonly canvasId: string
  readonly nodeId: string
  readonly expectedCanvasVersion: number
}

export type RunItemPayload = {
  readonly label?: string
  readonly seriesPrompt?: string
  readonly variables: RecordValue
}

export type RunPayload = {
  readonly bindingId: string
  readonly idempotencyKey: string
  readonly items: readonly RunItemPayload[]
}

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
])

const identifierPattern = /^[A-Za-z0-9._:-]{1,128}$/u
const MAX_ITEMS = 8
const MAX_SERIES_ITEMS = 20

function recordOf(value: unknown): RecordValue | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as RecordValue)
    : undefined
}

function allowedRecord(value: unknown, allowed: readonly string[]): ImageWorkflowParseResult<RecordValue> {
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

function identifierOf(value: unknown): string | undefined {
  return typeof value === 'string' && identifierPattern.test(value) ? value : undefined
}

function versionOf(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 ? value : undefined
}

export function parseBindingBody(body: unknown): ImageWorkflowParseResult<BindingPayload> {
  const parsed = allowedRecord(body, [
    'templateId',
    'templateVersion',
    'canvasId',
    'nodeId',
    'expectedCanvasVersion',
  ])
  if (!parsed.ok) return parsed
  const templateId = identifierOf(parsed.value.templateId)
  const templateVersion = versionOf(parsed.value.templateVersion)
  const canvasId = identifierOf(parsed.value.canvasId)
  const nodeId = identifierOf(parsed.value.nodeId)
  const expectedCanvasVersion = versionOf(parsed.value.expectedCanvasVersion)
  if (
    templateId === undefined ||
    templateVersion === undefined ||
    canvasId === undefined ||
    nodeId === undefined ||
    expectedCanvasVersion === undefined
  ) {
    return { ok: false, tampered: false }
  }
  return { ok: true, value: { templateId, templateVersion, canvasId, nodeId, expectedCanvasVersion } }
}

function validLabel(value: unknown): value is string {
  return (
    typeof value === 'string' && value.length <= 60 && value.trim().length > 0 && !hasControlCharacter(value)
  )
}

function validDraft(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 4000
}

function runItemOf(value: unknown): RunItemPayload | undefined {
  const parsed = allowedRecord(value, ['label', 'variables', 'seriesPrompt'])
  if (!parsed.ok) return undefined
  const variables = recordOf(parsed.value.variables)
  if (!variables) return undefined
  const { seriesPrompt } = parsed.value
  if (seriesPrompt !== undefined && !validDraft(seriesPrompt)) return undefined
  const label = parsed.value.label
  if (label !== undefined && !validLabel(label)) return undefined
  return {
    ...(label === undefined ? {} : { label }),
    ...(seriesPrompt === undefined ? {} : { seriesPrompt }),
    variables,
  }
}

function validBatchSize(items: RunItemPayload[]) {
  if (items.every((item) => item.seriesPrompt !== undefined))
    return items.length >= 1 && items.length <= MAX_SERIES_ITEMS
  return items.length >= 2 && items.length <= MAX_ITEMS
}

export function parseRunBody(body: unknown): ImageWorkflowParseResult<RunPayload> {
  const single = Object.hasOwn(recordOf(body) ?? {}, 'item')
  const parsed = allowedRecord(body, ['bindingId', 'idempotencyKey', single ? 'item' : 'items'])
  if (!parsed.ok) return parsed
  const bindingId = identifierOf(parsed.value.bindingId)
  const idempotencyKey = identifierOf(parsed.value.idempotencyKey)
  if (bindingId === undefined || idempotencyKey === undefined) return { ok: false, tampered: false }
  if (single) {
    const item = runItemOf(parsed.value.item)
    if (!item) return { ok: false, tampered: false }
    return { ok: true, value: { bindingId, idempotencyKey, items: [item] } }
  }
  return parseBatchItems(parsed.value.items, bindingId, idempotencyKey)
}

function parseBatchItems(
  rawItems: unknown,
  bindingId: string,
  idempotencyKey: string,
): ImageWorkflowParseResult<RunPayload> {
  if (!Array.isArray(rawItems)) {
    return { ok: false, tampered: false }
  }
  if (rawItems.length < 1 || rawItems.length > MAX_SERIES_ITEMS) {
    return { ok: false, tampered: false }
  }
  const items: RunItemPayload[] = []
  for (const raw of rawItems) {
    const item = runItemOf(raw)
    if (!item) return { ok: false, tampered: false }
    items.push(item)
  }
  if (!validBatchSize(items)) return { ok: false, tampered: false }
  return { ok: true, value: { bindingId, idempotencyKey, items } }
}

export function parseActionBody(body: unknown): boolean {
  if (body === undefined) return true
  const record = recordOf(body)
  return record !== undefined && Object.keys(record).length === 0
}

function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  const record = value as RecordValue
  const keys = Object.keys(record).sort()
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonical(record[key])}`).join(',')}}`
}

export function runRequestHash(input: {
  readonly bindingId: string
  readonly items: readonly RunItemPayload[]
}): string {
  const material = {
    bindingId: input.bindingId,
    items: input.items.map((item) => ({
      label: item.label ?? null,
      ...(item.seriesPrompt === undefined ? {} : { seriesPrompt: item.seriesPrompt }),
      variables: item.variables,
    })),
  }
  return createHash('sha256').update(canonical(material)).digest('hex')
}
