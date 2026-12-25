import type { BusinessModels, ConnectedBusinessClient } from '@optisensus/database'
import { JmStoreConflictError } from './jm/errors.js'
import { toJmEditorDraftRecord } from './jm-store-round-records.js'
import type { JmProjectScope } from './jm-store-types.js'
import type { JmCreateEditorDraftStoreInput, JmEditorDraftRecord } from './jm/round-types.js'

type Row = Record<string, unknown>

function scopeFields(scope: JmProjectScope) {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
    projectId: scope.projectId,
  }
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2002'
  )
}

async function latestDraft(
  client: Pick<BusinessModels, 'jmEditorDraft'>,
  taskId: string,
  roundKey: string,
  scope: JmProjectScope,
): Promise<JmEditorDraftRecord | null> {
  const row = await client.jmEditorDraft.findFirst({
    where: { taskId, roundKey, ...scopeFields(scope) },
    orderBy: [{ editedAt: 'desc' }, { savedAt: 'desc' }, { id: 'desc' }],
  })
  return row ? toJmEditorDraftRecord(row as Row) : null
}

async function draftByCheckpoint(
  client: Pick<BusinessModels, 'jmEditorDraft'>,
  taskId: string,
  checkpoint: string,
  scope: JmProjectScope,
): Promise<JmEditorDraftRecord | null> {
  const row = await client.jmEditorDraft.findFirst({
    where: { taskId, checkpoint, ...scopeFields(scope) },
  })
  return row ? toJmEditorDraftRecord(row as Row) : null
}

function draftCreateData(input: JmCreateEditorDraftStoreInput): Row {
  return {
    id: input.id,
    taskId: input.taskId,
    ...scopeFields(input.scope),
    roundKey: input.roundKey,
    version: input.version,
    baseline: input.baseline,
    snapshot: input.snapshot,
    pending: input.pending,
    editedAt: BigInt(input.editedAt),
    checkpoint: input.checkpoint,
    savedAt: input.savedAt,
    createdByUserId: input.createdByUserId,
    createdAt: input.now,
    updatedAt: input.now,
  }
}

export function draftStoreOperations(client: ConnectedBusinessClient) {
  return {
    draftForTask(taskId: string, roundKey: string, scope: JmProjectScope) {
      return latestDraft(client, taskId, roundKey, scope)
    },
    draftByCheckpoint(taskId: string, checkpoint: string, scope: JmProjectScope) {
      return draftByCheckpoint(client, taskId, checkpoint, scope)
    },
    async createDraft(input: JmCreateEditorDraftStoreInput): Promise<JmEditorDraftRecord> {
      try {
        const created = await client.jmEditorDraft.create({ data: draftCreateData(input) })
        return toJmEditorDraftRecord(created as Row)
      } catch (error) {
        if (!isUniqueViolation(error)) throw error
        const existing = await draftByCheckpoint(client, input.taskId, input.checkpoint, input.scope)
        if (existing) return existing
        throw new JmStoreConflictError('state_conflict')
      }
    },
  }
}
