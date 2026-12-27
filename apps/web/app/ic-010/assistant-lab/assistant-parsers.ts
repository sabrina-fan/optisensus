import { interactionOf } from './dialog-interaction.ts'
import type { CanvasDocument } from '../../../lib/canvas-archive-types.ts'
import { asRecord } from '../../../lib/identity-client.ts'
import type {
  AssistantAudit,
  AssistantChange,
  AssistantChangeDetail,
  AssistantGrant,
  AssistantOperation,
  AssistantPreview,
  AssistantRunResponse,
  AssistantToolResult,
} from './assistant-types.ts'

export type JsonRecord = Record<string, unknown>
export type AssistantParser<T> = (record: JsonRecord) => T | undefined

function required<T extends Record<string, unknown>>(
  fields: T,
): { [K in keyof T]: Exclude<T[K], undefined> } | undefined {
  return Object.values(fields).every((value) => value !== undefined)
    ? (fields as { [K in keyof T]: Exclude<T[K], undefined> })
    : undefined
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

function textOrNull(value: unknown): string | null | undefined {
  if (value === null) return null
  return text(value)
}

function stringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) return undefined
  return value as string[]
}

function safeInt(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) ? value : undefined
}

function intOrNull(value: unknown): number | null | undefined {
  if (value === null) return null
  return safeInt(value)
}

function parseArray<T>(value: unknown, parse: (item: unknown) => T | undefined): T[] | undefined {
  if (!Array.isArray(value)) return undefined
  const items = value.map(parse)
  return items.every((item): item is T => item !== undefined) ? (items as T[]) : undefined
}

function parseOperation(value: unknown): AssistantOperation | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const tool = text(record.tool)
  const summary = typeof record.summary === 'string' ? record.summary : undefined
  const targetIds = stringArray(record.targetIds)
  if (!tool || summary === undefined || !targetIds) return undefined
  if (record.kind !== 'read' && record.kind !== 'write') return undefined
  const suggestedProjectTitle = text(record.suggestedProjectTitle)
  return {
    tool,
    kind: record.kind,
    targetIds,
    summary,
    ...(tool === 'create_primary_script_node' && suggestedProjectTitle ? { suggestedProjectTitle } : {}),
  }
}

function parsePreview(value: unknown): AssistantPreview | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  return required({
    addedNodeIds: stringArray(record.addedNodeIds),
    updatedNodeIds: stringArray(record.updatedNodeIds),
    removedNodeIds: stringArray(record.removedNodeIds),
    addedEdgeIds: stringArray(record.addedEdgeIds),
    removedEdgeIds: stringArray(record.removedEdgeIds),
  })
}

function grantStatusOf(value: unknown): AssistantGrant['status'] | undefined {
  return value === 'active' || value === 'revoked' ? value : undefined
}

export function parseGrant(value: unknown): AssistantGrant | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  return required({
    id: text(record.id),
    canvasId: text(record.canvasId),
    allowedTools: stringArray(record.allowedTools),
    allowedNodeIds: stringArray(record.allowedNodeIds),
    status: grantStatusOf(record.status),
    revision: safeInt(record.revision),
    createdAt: text(record.createdAt),
    updatedAt: text(record.updatedAt),
    revokedAt: textOrNull(record.revokedAt),
  })
}

function changeStatusOf(value: unknown): AssistantChange['status'] | undefined {
  return value === 'pending' || value === 'applied' || value === 'rejected' || value === 'undone'
    ? value
    : undefined
}

export function parseChangeRecord(value: unknown): AssistantChange | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  return required({
    id: text(record.id),
    canvasId: text(record.canvasId),
    grantId: text(record.grantId),
    baseVersion: safeInt(record.baseVersion),
    status: changeStatusOf(record.status),
    summary: typeof record.summary === 'string' ? record.summary : undefined,
    operations: parseArray(record.operations, parseOperation),
    preview: parsePreview(record.preview),
    appliedVersion: intOrNull(record.appliedVersion),
    createdAt: text(record.createdAt),
    updatedAt: text(record.updatedAt),
    confirmedAt: textOrNull(record.confirmedAt),
    undoneAt: textOrNull(record.undoneAt),
  })
}

function documentShape(value: unknown): CanvasDocument | undefined {
  const record = asRecord(value)
  if (!record || !Array.isArray(record.nodes) || !Array.isArray(record.edges)) return undefined
  return value as CanvasDocument
}

export function parseChangeDetail(value: unknown): AssistantChangeDetail | undefined {
  const change = parseChangeRecord(value)
  const record = asRecord(value)
  if (!change || !record) return undefined
  const beforeDocument = documentShape(record.beforeDocument)
  const afterDocument = documentShape(record.afterDocument)
  if (!beforeDocument || !afterDocument) return undefined
  return { ...change, beforeDocument, afterDocument }
}

function auditOutcomeOf(value: unknown): AssistantAudit['outcome'] | undefined {
  return value === 'ok' || value === 'denied' || value === 'error' ? value : undefined
}

export function parseAudit(value: unknown): AssistantAudit | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  return required({
    id: text(record.id),
    canvasId: text(record.canvasId),
    grantId: textOrNull(record.grantId),
    changeId: textOrNull(record.changeId),
    action: text(record.action),
    outcome: auditOutcomeOf(record.outcome),
    toolName: textOrNull(record.toolName),
    reason: textOrNull(record.reason),
    details: asRecord(record.details ?? {}),
    traceId: textOrNull(record.traceId),
    createdAt: text(record.createdAt),
  })
}

function parseToolResult(value: unknown): AssistantToolResult | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const callId = text(record.callId)
  const name = text(record.name)
  if (!callId || !name || (record.kind !== 'read' && record.kind !== 'write')) return undefined
  return { callId, name, kind: record.kind, result: record.result }
}

function parseInvocationSummary(value: unknown): AssistantRunResponse['invocation'] | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const fields = required({
    invocationId: text(record.invocationId),
    status: text(record.status),
    profileKey: text(record.profileKey),
    provider: text(record.provider),
    modelId: text(record.modelId),
  })
  return fields ? { ...fields, usage: record.usage } : undefined
}

export function parseRunResponse(record: JsonRecord): AssistantRunResponse | undefined {
  let interaction
  try {
    interaction = interactionOf(record)
  } catch {
    return undefined
  }
  const reply = typeof record.reply === 'string' ? record.reply : undefined
  const change = record.change === null ? null : parseChangeRecord(record.change)
  const parsed = required({
    reply,
    invocation: parseInvocationSummary(record.invocation),
    toolResults: parseArray(record.toolResults, parseToolResult),
    change,
    canvasVersion: safeInt(record.canvasVersion),
  })
  return parsed
    ? {
        status: 'ok',
        ...parsed,
        interaction,
        contextStart: safeInt(record.contextStart) ?? 1,
        checkpointThrough: safeInt(record.checkpointThrough) ?? 0,
        summaryCount: Array.isArray(record.summaries) ? record.summaries.length : 0,
      }
    : undefined
}

export function parseList<T>(key: string, parse: (item: unknown) => T | undefined): AssistantParser<T[]> {
  return (record) => parseArray(record[key], parse)
}
