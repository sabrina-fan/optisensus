import { randomUUID } from 'node:crypto'
import type { BusinessModels } from '@optisensus/database'
import type { AssistantAuditView, AssistantScope } from '../canvas-assistant/index.js'
import { auditView, scopeWhere } from './records.js'

export type AppendAuditInput = {
  id?: string
  scope: AssistantScope
  canvasId: string
  grantId?: string
  changeId?: string
  action: string
  outcome: 'ok' | 'denied' | 'error'
  toolName?: string
  reason?: string
  details: Record<string, unknown>
  traceId?: string
}

export async function appendAuditRecord(client: BusinessModels, input: AppendAuditInput): Promise<void> {
  await client.canvasAssistantAudit.create({
    data: {
      id: input.id ?? `aud_${randomUUID()}`,
      ...scopeWhere(input.scope),
      canvasId: input.canvasId,
      grantId: input.grantId ?? null,
      changeId: input.changeId ?? null,
      action: input.action,
      outcome: input.outcome,
      toolName: input.toolName ?? null,
      reason: input.reason ?? null,
      details: input.details,
      traceId: input.traceId ?? null,
      createdAt: new Date(),
    },
  })
}

export async function listAuditRecords(
  client: BusinessModels,
  input: {
    scope: AssistantScope
    canvasId: string
    action?: string
    outcome?: 'ok' | 'denied' | 'error'
    limit: number
  },
): Promise<AssistantAuditView[]> {
  const rows = await client.canvasAssistantAudit.findMany({
    where: {
      ...scopeWhere(input.scope),
      canvasId: input.canvasId,
      ...(input.action === undefined ? {} : { action: input.action }),
      ...(input.outcome === undefined ? {} : { outcome: input.outcome }),
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: input.limit,
  })
  return rows.map(auditView)
}
