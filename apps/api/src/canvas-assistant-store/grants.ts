import { randomUUID } from 'node:crypto'
import type { BusinessModels, ConnectedBusinessClient } from '@optisensus/database'
import {
  AssistantError,
  assistantFail,
  type AssistantGrantRecord,
  type AssistantGrantView,
  type AssistantScope,
} from '../canvas-assistant/index.js'
import { grantRecordView, grantView, scopeWhere, type Row } from './records.js'

export type CreateGrantRecordInput = {
  scope: AssistantScope
  canvasId: string
  tokenHash: string
  allowedTools: readonly string[]
  allowedNodeIds: readonly string[]
}

export type RevokeGrantInput = {
  scope: AssistantScope
  canvasId: string
  grantId: string
  expectedRevision?: number
}

export async function createGrantRecord(
  client: ConnectedBusinessClient,
  input: CreateGrantRecordInput,
): Promise<AssistantGrantView> {
  const now = new Date()
  const row = await client.canvasAssistantGrant.create({
    data: {
      id: `cag_${randomUUID()}`,
      ...scopeWhere(input.scope),
      canvasId: input.canvasId,
      tokenHash: input.tokenHash,
      allowedTools: [...input.allowedTools],
      allowedNodeIds: [...input.allowedNodeIds],
      status: 'active',
      revision: 1,
      createdAt: now,
      updatedAt: now,
      revokedAt: null,
    },
  })
  return grantView(grantRecordView(row))
}

export async function listGrantRecords(
  client: BusinessModels,
  input: { scope: AssistantScope; canvasId: string },
): Promise<AssistantGrantView[]> {
  const rows = await client.canvasAssistantGrant.findMany({
    where: { ...scopeWhere(input.scope), canvasId: input.canvasId },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  })
  return rows.map((row) => grantView(grantRecordView(row)))
}

export async function getGrantRecord(
  client: BusinessModels,
  input: { scope: AssistantScope; canvasId: string; grantId: string },
): Promise<AssistantGrantRecord | null> {
  const row = await client.canvasAssistantGrant.findFirst({
    where: { id: input.grantId, ...scopeWhere(input.scope), canvasId: input.canvasId },
  })
  return row ? grantRecordView(row) : null
}

export async function findGrantByTokenHash(
  client: BusinessModels,
  tokenHash: string,
): Promise<AssistantGrantRecord | null> {
  const row = await client.canvasAssistantGrant.findFirst({ where: { tokenHash } })
  return row ? grantRecordView(row) : null
}

function revokedData(existing: Row, now: Date): Row {
  return {
    status: 'revoked',
    revision: Number(existing.revision) + 1,
    revokedAt: now,
    updatedAt: now,
  }
}

export async function revokeGrantRecord(
  client: ConnectedBusinessClient,
  input: RevokeGrantInput,
): Promise<AssistantGrantView> {
  return client.$transaction(async (transaction) => {
    const existing = await transaction.canvasAssistantGrant.findFirst({
      where: { id: input.grantId, ...scopeWhere(input.scope), canvasId: input.canvasId },
    })
    if (!existing) return assistantFail('ASSISTANT_GRANT_NOT_FOUND', '画布助手授权不存在或无权访问')
    if (input.expectedRevision !== undefined && existing.revision !== input.expectedRevision) {
      throw new AssistantError('ASSISTANT_GRANT_VERSION_CONFLICT', '画布助手授权版本已变化')
    }
    if (existing.status === 'revoked') return grantView(grantRecordView(existing))
    const data = revokedData(existing, new Date())
    const updated = await transaction.canvasAssistantGrant.updateMany({
      where: {
        id: input.grantId,
        ...scopeWhere(input.scope),
        canvasId: input.canvasId,
        status: 'active',
        revision: existing.revision,
      },
      data,
    })
    if (updated.count === 0) {
      throw new AssistantError('ASSISTANT_GRANT_VERSION_CONFLICT', '画布助手授权版本已变化')
    }
    return grantView(grantRecordView({ ...existing, ...data }))
  })
}
