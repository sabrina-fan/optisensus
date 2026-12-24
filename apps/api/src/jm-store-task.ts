import { randomUUID } from 'node:crypto'
import type { BusinessModels, ConnectedBusinessClient } from '@optisensus/database'
import { JmStoreConflictError } from './jm/errors.js'
import { toJmTaskMediaRecord, toJmTaskRecord } from './jm-store-records.js'
import { insertReleaseOutbox } from './jm-store-outbox.js'
import type {
  JmApplyLibraryMediaInput,
  JmApplyLibraryTaskInput,
  JmCreateTaskStoreInput,
  JmProjectScope,
} from './jm-store-types.js'
import { taskMediaHolderId, type JmTaskMediaRecord, type JmTaskRecord } from './jm/types.js'

type Row = Record<string, unknown>

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2002'
  )
}

function requiredRow(row: Row | null): Row {
  if (!row) throw new JmStoreConflictError('state_conflict')
  return row
}

async function applyMediaRows(
  transaction: BusinessModels,
  input: JmApplyLibraryTaskInput,
  existingRows: readonly Row[],
  media: JmApplyLibraryMediaInput,
): Promise<void> {
  const existing = existingRows.find((row) => row.role === media.role) ?? null
  const data = {
    sourceLibraryId: input.libraryId,
    sourceLibraryName: input.libraryName,
    sourceLibraryRevision: input.libraryRevision,
    platformVersionId: media.platformVersionId,
    holderId: taskMediaHolderId(input.taskId, media.role),
    fileName: media.fileName,
    contentType: media.contentType,
    byteSize: BigInt(media.byteSize),
    sha256: media.sha256,
    updatedAt: input.now,
  }
  if (!existing) {
    await transaction.jmTaskMedia.create({
      data: {
        id: `jmtm_${randomUUID()}`,
        taskId: input.taskId,
        ...input.scope,
        role: media.role,
        ...data,
        createdAt: input.now,
      },
    })
    return
  }
  const updated = await transaction.jmTaskMedia.updateMany({
    where: { id: String(existing.id) },
    data,
  })
  if (updated.count !== 1) throw new JmStoreConflictError('state_conflict')
  if (
    typeof existing.platformVersionId === 'string' &&
    existing.platformVersionId !== media.platformVersionId
  ) {
    await insertReleaseOutbox(transaction, {
      id: media.releaseOutboxId,
      scope: input.scope,
      platformVersionId: existing.platformVersionId,
      holderId:
        typeof existing.holderId === 'string'
          ? existing.holderId
          : taskMediaHolderId(input.taskId, media.role),
      now: input.now,
    })
  }
}

async function applyLibraryTransaction(
  transaction: BusinessModels,
  input: JmApplyLibraryTaskInput,
): Promise<{ task: JmTaskRecord; media: JmTaskMediaRecord[] }> {
  const taskRow = await transaction.jmTask.findFirst({
    where: { id: input.taskId, ...input.scope },
  })
  if (!taskRow) throw new JmStoreConflictError('task_not_found')
  if (Number(taskRow.version) !== input.expectedTaskVersion) {
    throw new JmStoreConflictError('task_conflict')
  }
  const libraryRow = await transaction.jmLibrary.findUnique({ where: { id: input.libraryId } })
  if (
    !libraryRow ||
    libraryRow.workspaceId !== input.scope.workspaceId ||
    libraryRow.ownerNamespace !== input.scope.ownerNamespace ||
    libraryRow.workbench !== input.scope.workbench
  ) {
    throw new JmStoreConflictError('library_not_found')
  }
  if (libraryRow.status !== 'active') throw new JmStoreConflictError('library_deleted')
  const updated = await transaction.jmTask.updateMany({
    where: { id: input.taskId, ...input.scope, version: input.expectedTaskVersion },
    data: {
      libraryId: input.libraryId,
      libraryName: input.libraryName,
      materialRevision: input.materialRevision,
      version: { increment: 1 },
      updatedAt: input.now,
    },
  })
  if (updated.count !== 1) throw new JmStoreConflictError('task_conflict')
  const existingRows = await transaction.jmTaskMedia.findMany({
    where: { taskId: input.taskId, ...input.scope },
  })
  for (const media of input.media) {
    await applyMediaRows(transaction, input, existingRows, media)
  }
  const [latestTask, latestMedia] = await Promise.all([
    transaction.jmTask.findUnique({ where: { id: input.taskId } }),
    transaction.jmTaskMedia.findMany({
      where: { taskId: input.taskId, ...input.scope },
      orderBy: [{ role: 'asc' }, { id: 'asc' }],
    }),
  ])
  return {
    task: toJmTaskRecord(requiredRow(latestTask)),
    media: latestMedia.map(toJmTaskMediaRecord),
  }
}

export function taskStoreOperations(client: ConnectedBusinessClient) {
  return {
    async createTask(input: JmCreateTaskStoreInput): Promise<JmTaskRecord> {
      const created = await client.jmTask.create({
        data: {
          id: input.id,
          ...input.scope,
          name: input.name,
          kind: input.kind,
          script: input.script,
          speed: input.speed,
          budget: input.budget,
          spent: input.spent,
          segments: [...input.segments],
          libraryId: null,
          libraryName: null,
          materialRevision: null,
          createdByUserId: input.createdByUserId,
          version: 1,
          createdAt: input.now,
          updatedAt: input.now,
        },
      })
      return toJmTaskRecord(created)
    },
    async taskById(taskId: string, scope: JmProjectScope): Promise<JmTaskRecord | null> {
      const row = await client.jmTask.findFirst({ where: { id: taskId, ...scope } })
      return row ? toJmTaskRecord(row) : null
    },
    async taskMediaFor(taskId: string, scope: JmProjectScope): Promise<JmTaskMediaRecord[]> {
      const rows = await client.jmTaskMedia.findMany({
        where: { taskId, ...scope },
        orderBy: [{ role: 'asc' }, { id: 'asc' }],
      })
      return rows.map(toJmTaskMediaRecord)
    },
    async applyLibraryToTask(
      input: JmApplyLibraryTaskInput,
    ): Promise<{ task: JmTaskRecord; media: JmTaskMediaRecord[] }> {
      try {
        return await client.$transaction((transaction) => applyLibraryTransaction(transaction, input))
      } catch (error) {
        if (isUniqueViolation(error)) throw new JmStoreConflictError('state_conflict')
        throw error
      }
    },
  }
}
