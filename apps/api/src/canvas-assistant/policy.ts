import { validMode } from './tool-mode.js'
import {
  parseInteraction,
  type RunAssistantPayload,
  type ModelSelection,
  type AssistantMessage,
  type Compression,
} from './run-input.js'
import { isDialogTool } from './dialog-tools.js'
import type { TurnScope } from './turn-scope.js'
import { isMediaTool } from './media.js'
import { isJsonValue, MP005_PATTERNS } from '../mp-005-contract.js'
import { isAssistantToolName, maxContextNodes } from './catalog.js'
import type { AssistantChangeStatus } from './types.ts'

type RecordValue = Record<string, unknown>

export type AssistantParseResult<T> = { ok: true; value: T } | { ok: false; tampered: boolean }

export type CreateGrantPayload = {
  allowedTools: string[]
  allowedNodeIds: string[]
  videoAnalysisVersion?: number
}
export type RevokeGrantPayload = { expectedRevision?: number }
export type { RunAssistantPayload } from './run-input.js'
export type ChangeActionPayload = { expectedVersion?: number }
export type ListChangesQuery = { status?: AssistantChangeStatus; limit: number }
export type ListAuditQuery = { action?: string; outcome?: 'ok' | 'denied' | 'error'; limit: number }

export { maxContextNodes }
const identifierPattern = /^[A-Za-z0-9._:-]{1,128}$/u
const profileKeyPattern = /^[A-Za-z0-9._:-]{1,128}$/u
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

function allowedRecord(value: unknown, allowed: readonly string[]): AssistantParseResult<RecordValue> {
  const record = recordOf(value)
  if (!record) return { ok: false, tampered: false }
  const extra = Object.keys(record).filter((key) => !allowed.includes(key))
  if (extra.length > 0) return { ok: false, tampered: extra.some((key) => identityFields.has(key)) }
  return { ok: true, value: record }
}

function exact(
  value: unknown,
  allowed: readonly string[],
  required: readonly string[] = [],
): AssistantParseResult<RecordValue> {
  const parsed = allowedRecord(value, allowed)
  if (!parsed.ok) return parsed
  if (!required.every((key) => Object.hasOwn(parsed.value, key))) return { ok: false, tampered: false }
  return parsed
}

function identifier(value: unknown): value is string {
  return typeof value === 'string' && identifierPattern.test(value)
}

function uniqueStrings(value: unknown, max: number, check: (item: string) => boolean): string[] | undefined {
  if (!Array.isArray(value) || value.length > max) return undefined
  const seen = new Set<string>()
  for (const item of value) {
    if (typeof item !== 'string' || !check(item) || seen.has(item)) return undefined
    seen.add(item)
  }
  return value as string[]
}

export function parseCreateGrantBody(body: unknown): AssistantParseResult<CreateGrantPayload> {
  const parsed = exact(body, ['allowedTools', 'allowedNodeIds', 'videoAnalysisVersion'], ['allowedTools'])
  if (!parsed.ok) return parsed
  const allowedTools = uniqueStrings(
    parsed.value.allowedTools,
    32,
    (name) => isAssistantToolName(name) || isMediaTool(name) || isDialogTool(name),
  )
  if (
    !allowedTools ||
    allowedTools.length === 0 ||
    (allowedTools.some(isMediaTool) && !allowedTools.every(isMediaTool))
  )
    return { ok: false, tampered: false }
  const rawNodes = Object.hasOwn(parsed.value, 'allowedNodeIds') ? parsed.value.allowedNodeIds : []
  const allowedNodeIds = uniqueStrings(rawNodes, maxContextNodes, identifier)
  if (!allowedNodeIds) return { ok: false, tampered: false }
  return grantSelection(parsed.value, allowedTools, allowedNodeIds)
}
function grantSelection(
  data: RecordValue,
  allowedTools: string[],
  allowedNodeIds: string[],
): AssistantParseResult<CreateGrantPayload> {
  const { videoAnalysisVersion } = data
  if (allowedTools.includes('analyze_video')) {
    if (
      !allowedNodeIds.length ||
      typeof videoAnalysisVersion !== 'number' ||
      !Number.isSafeInteger(videoAnalysisVersion) ||
      videoAnalysisVersion < 1
    )
      return { ok: false, tampered: false }
    return { ok: true, value: { allowedTools, allowedNodeIds, videoAnalysisVersion } }
  }
  if (Object.hasOwn(data, 'videoAnalysisVersion')) return { ok: false, tampered: false }
  return { ok: true, value: { allowedTools, allowedNodeIds } }
}

function optionalExpectedRevision(record: RecordValue): number | undefined | null {
  if (!Object.hasOwn(record, 'expectedRevision')) return undefined
  const value = record.expectedRevision
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) return null
  return value
}

export function parseRevokeGrantBody(body: unknown): AssistantParseResult<RevokeGrantPayload> {
  const parsed = exact(body ?? {}, ['expectedRevision'])
  if (!parsed.ok) return parsed
  const expectedRevision = optionalExpectedRevision(parsed.value)
  if (expectedRevision === null) return { ok: false, tampered: false }
  return { ok: true, value: expectedRevision === undefined ? {} : { expectedRevision } }
}

function parseMessage(value: unknown): AssistantMessage | undefined {
  const record = recordOf(value)
  if (!record) return undefined
  const allowedKeys = Object.keys(record).every((key) => key === 'role' || key === 'content')
  if (!allowedKeys) return undefined
  if (record.role !== 'user') return undefined
  if (typeof record.content !== 'string') return undefined
  if (record.content.trim().length === 0 || record.content.length > 4000) return undefined
  return { role: record.role, content: record.content }
}

// 这些字段只由服务端根据当前授权和历史回执构造。
const protocolFields = new Set([
  'toolmode',
  'responseformat',
  'tools',
  'toolchoice',
  'toolcalls',
  'messages',
  'system',
  'systemprompt',
  'instructions',
  'canvascontext',
  'functions',
  'functioncall',
  'model',
  'input',
])

function parseRunParameters(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  if (!isJsonValue(value)) return undefined
  const record = value as Record<string, unknown>
  if (Object.keys(record).some((name) => protocolFields.has(name.toLowerCase().replaceAll('_', ''))))
    return undefined
  if (JSON.stringify(record).length > 16_384) return undefined
  return record
}

function patternString(value: unknown, pattern: RegExp): string | undefined {
  return typeof value === 'string' && pattern.test(value) ? value : undefined
}

function optionalPatternString(value: unknown, pattern: RegExp): string | undefined | null {
  if (value === undefined) return undefined
  const parsed = patternString(value, pattern)
  return parsed === undefined ? null : parsed
}

function parseTurnKeys(record: RecordValue) {
  const grantId = optionalPatternString(record.grantId, identifierPattern)
  const idempotencyKey = optionalPatternString(record.idempotencyKey, profileKeyPattern)
  const previousTurnKey = optionalPatternString(record.previousTurnKey, identifierPattern)
  if (grantId === null || idempotencyKey === null || previousTurnKey === null) return undefined
  if (previousTurnKey && previousTurnKey === idempotencyKey) return undefined
  return {
    ...(grantId ? { grantId } : {}),
    ...(idempotencyKey ? { idempotencyKey } : {}),
    ...(previousTurnKey ? { previousTurnKey } : {}),
  }
}
function positive(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}
function modelSelection({ configVersion, modelId }: RecordValue): ModelSelection | undefined {
  if (!positive(configVersion) || typeof modelId !== 'string' || !MP005_PATTERNS.modelId.test(modelId))
    return undefined
  return { modelId, configVersion }
}
function consent(value: unknown): Compression | undefined {
  const parsed = exact(value, ['accepted', 'canvasVersion', 'configVersion', 'modelId'])
  if (!parsed.ok) return undefined
  const { accepted, canvasVersion } = parsed.value
  const model = modelSelection(parsed.value)
  if (accepted !== true || !positive(canvasVersion) || !model) return undefined
  return { accepted, canvasVersion, configVersion: model.configVersion, modelId: model.modelId }
}
function selectedModel(value: unknown, compression: Compression | undefined) {
  const parsed = exact(value, ['configVersion', 'modelId'])
  if (!parsed.ok) return undefined
  const model = modelSelection(parsed.value)
  if (
    compression &&
    (compression.modelId !== model?.modelId || compression.configVersion !== model.configVersion)
  )
    return undefined
  return model
}
function parseTurnScope(value: unknown): TurnScope | undefined {
  const record = recordOf(value)
  if (!record) return undefined
  const { mode, id } = record
  if (mode === 'deleteNode' || mode === 'deleteEdge') {
    return Object.keys(record).length === 2 && identifier(id) ? { mode, id } : undefined
  }
  if (Object.keys(record).length !== 1) return undefined
  return basicScope(mode)
}

function basicScope(mode: unknown): TurnScope | undefined {
  switch (mode) {
    case 'read':
    case 'edit':
    case 'selected':
    case 'all':
      return { mode }
    default:
      return undefined
  }
}

function applyTurnScope(record: RecordValue, value: RunAssistantPayload) {
  if (record.toolMode !== undefined) {
    if (!validMode(record.toolMode)) return false
    if (record.toolMode !== 'native') value.toolMode = record.toolMode
  }
  if (Object.hasOwn(record, 'turnScope')) {
    const scope = parseTurnScope(record.turnScope)
    if (
      !scope ||
      (!value.grantId && scope.mode !== 'read') ||
      (scope.mode === 'selected' && !value.selectedNodeIds?.length)
    )
      return false
    value.turnScope = scope
  }
  return true
}

function parseRunFields(record: RecordValue): RunAssistantPayload | undefined {
  if (record.purpose !== 'text.generate' || !Array.isArray(record.messages) || record.messages.length !== 1)
    return undefined
  const message = parseMessage(record.messages[0])
  const profileKey = patternString(record.profileKey, profileKeyPattern)
  const keys = parseTurnKeys(record)
  const parameters = parseRunParameters(record.parameters)
  const nodes = uniqueStrings(
    record.selectedNodeIds === undefined ? [] : record.selectedNodeIds,
    maxContextNodes,
    identifier,
  )
  if (!profileKey || !keys || !message || !parameters || !nodes) return undefined
  return {
    ...keys,
    purpose: record.purpose,
    profileKey,
    parameters,
    messages: [message],
    selectedNodeIds: nodes,
  }
}

export function parseRunAssistantBody(body: unknown): AssistantParseResult<RunAssistantPayload> {
  const parsed = exact(
    body,
    [
      'grantId',
      'purpose',
      'profileKey',
      'idempotencyKey',
      'previousTurnKey',
      'choiceAnswers',
      'approveState',
      'systemSkill',
      'compression',
      'expectedModel',
      'selectedNodeIds',
      'turnScope',
      'toolMode',
      'parameters',
      'messages',
    ],
    ['purpose', 'profileKey', 'parameters', 'messages'],
  )
  if (!parsed.ok) return parsed
  const value = parseRunFields(parsed.value)
  if (!value) return { ok: false, tampered: false }
  if (!applyTurnScope(parsed.value, value) || !parseInteraction(parsed.value, value))
    return { ok: false, tampered: false }
  if (parsed.value.systemSkill !== undefined) {
    const selection = parsed.value.systemSkill
    if (
      typeof selection !== 'string' ||
      !/^[a-f0-9]{64}$/u.test(selection) ||
      !value.grantId ||
      value.approveState !== undefined ||
      value.choiceAnswers !== undefined ||
      (value.turnScope && value.turnScope.mode !== 'read') ||
      parsed.value.compression !== undefined
    )
      return { ok: false, tampered: false }
    value.systemSkill = selection
  }
  if (parsed.value.compression !== undefined) {
    const compression = consent(parsed.value.compression)
    if (!compression || !value.idempotencyKey) return { ok: false, tampered: false }
    value.compression = compression
  }
  if (parsed.value.expectedModel !== undefined) {
    const expected = selectedModel(parsed.value.expectedModel, value.compression)
    if (!expected) return { ok: false, tampered: false }
    value.expectedModel = expected
  }
  return { ok: true, value }
}

export function parseChangeActionBody(body: unknown): AssistantParseResult<ChangeActionPayload> {
  const parsed = exact(body ?? {}, ['expectedVersion'])
  if (!parsed.ok) return parsed
  if (!Object.hasOwn(parsed.value, 'expectedVersion')) return { ok: true, value: {} }
  const value = parsed.value.expectedVersion
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    return { ok: false, tampered: false }
  }
  return { ok: true, value: { expectedVersion: value } }
}

export function parseConfirmationBody(
  body: unknown,
): AssistantParseResult<ChangeActionPayload & { adoptSuggestedTitle?: true }> {
  const parsed = exact(body ?? {}, ['expectedVersion', 'adoptSuggestedTitle'])
  if (!parsed.ok) return parsed
  const { adoptSuggestedTitle, ...fields } = parsed.value
  const action = parseChangeActionBody(fields)
  if (!action.ok || !Object.hasOwn(parsed.value, 'adoptSuggestedTitle')) return action
  if (adoptSuggestedTitle !== true) return { ok: false, tampered: false }
  return { ok: true, value: { ...action.value, adoptSuggestedTitle } }
}

function parseLimit(record: RecordValue): number | undefined {
  if (!Object.hasOwn(record, 'limit')) return 50
  const value = record.limit
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= 100) return value
  if (typeof value === 'string' && /^\d{1,3}$/u.test(value)) {
    const parsed = Number(value)
    if (parsed >= 1 && parsed <= 100) return parsed
  }
  return undefined
}

const changeStatuses: readonly AssistantChangeStatus[] = ['pending', 'applied', 'rejected', 'undone']

export function parseListChangesQuery(query: unknown): AssistantParseResult<ListChangesQuery> {
  const parsed = allowedRecord(query ?? {}, ['status', 'limit'])
  if (!parsed.ok) return parsed
  const limit = parseLimit(parsed.value)
  if (limit === undefined) return { ok: false, tampered: false }
  if (!Object.hasOwn(parsed.value, 'status')) return { ok: true, value: { limit } }
  const status = parsed.value.status
  if (typeof status !== 'string' || !(changeStatuses as readonly string[]).includes(status)) {
    return { ok: false, tampered: false }
  }
  return { ok: true, value: { status: status as AssistantChangeStatus, limit } }
}

const auditActionPattern = /^[a-z][a-z0-9._-]{0,63}$/u
const auditOutcomes = new Set(['ok', 'denied', 'error'])

function optionalAuditAction(record: RecordValue): string | undefined | null {
  if (!Object.hasOwn(record, 'action')) return undefined
  const action = record.action
  if (typeof action !== 'string' || !auditActionPattern.test(action)) return null
  return action
}

function optionalAuditOutcome(record: RecordValue): ListAuditQuery['outcome'] | null {
  if (!Object.hasOwn(record, 'outcome')) return undefined
  const outcome = record.outcome
  if (typeof outcome !== 'string' || !auditOutcomes.has(outcome)) return null
  return outcome as ListAuditQuery['outcome']
}

export function parseListAuditQuery(query: unknown): AssistantParseResult<ListAuditQuery> {
  const parsed = allowedRecord(query ?? {}, ['action', 'outcome', 'limit'])
  if (!parsed.ok) return parsed
  const limit = parseLimit(parsed.value)
  if (limit === undefined) return { ok: false, tampered: false }
  const action = optionalAuditAction(parsed.value)
  const outcome = optionalAuditOutcome(parsed.value)
  if (action === null || outcome === null) return { ok: false, tampered: false }
  return {
    ok: true,
    value: {
      limit,
      ...(action === undefined ? {} : { action }),
      ...(outcome === undefined ? {} : { outcome }),
    },
  }
}
