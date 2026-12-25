import { randomUUID } from 'node:crypto'
import type { BusinessModels, ConnectedBusinessClient } from '@optisensus/database'
import { JmStoreConflictError } from './jm/errors.js'
import { toJmPaceMeasurementRecord, toJmTaskMediaRecord, toJmTaskRecord } from './jm-store-records.js'
import { createTourInitialRows, createTourUpdateRows } from './jm-store-tour.js'
import { insertReleaseOutbox } from './jm-store-outbox.js'
import { jsonOrNull, requiredRow, taskTimingData, taskUpdateData, type Row } from './jm-store-task-values.js'
import type {
  JmApplyLibraryMediaInput,
  JmApplyLibraryTaskInput,
  JmCreatePaceMeasurementStoreInput,
  JmCreateTaskStoreInput,
  JmProjectScope,
  JmUpdateTaskStoreInput,
} from './jm-store-types.js'
import {
  taskMediaHolderId,
  type JmPaceMeasurementRecord,
  type JmTaskMediaRecord,
  type JmTaskRecord,
} from './jm/types.js'

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2002'
  )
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
    where: { id: input.taskId, ...input.scope, deletedAt: null },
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
    where: { id: input.taskId, ...input.scope, deletedAt: null, version: input.expectedTaskVersion },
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
    transaction.jmTask.findFirst({
      where: { id: input.taskId, ...input.scope, deletedAt: null },
    }),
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

async function createTaskTransaction(
  transaction: BusinessModels,
  input: JmCreateTaskStoreInput,
  dbNull: object,
): Promise<JmTaskRecord> {
  const created = await transaction.jmTask.create({
    data: {
      id: input.id,
      ...input.scope,
      name: input.name,
      kind: input.kind,
      script: input.script,
      scene: input.scene,
      speed: input.speed,
      budget: input.budget,
      spent: input.spent,
      segments: [...input.segments],
      ...taskTimingData(input, dbNull),
      libraryId: null,
      libraryName: null,
      materialRevision: null,
      modelProfileKey: input.modelProfileKey,
      modelConfigVersion: input.modelConfigVersion,
      modelParameters: input.modelParameters,
      createdByUserId: input.createdByUserId,
      version: 1,
      createdAt: input.now,
      updatedAt: input.now,
    },
  })
  if (input.tour) {
    await createTourInitialRows({
      transaction,
      taskId: input.id,
      scope: input.scope,
      tour: input.tour,
      now: input.now,
      dbNull,
    })
  }
  return toJmTaskRecord(created)
}

async function updateTaskTransaction(
  transaction: BusinessModels,
  input: JmUpdateTaskStoreInput,
  dbNull: object,
): Promise<JmTaskRecord> {
  const updated = await transaction.jmTask.updateMany({
    where: { id: input.taskId, ...input.scope, deletedAt: null, version: input.expectedVersion },
    data: taskUpdateData(input, dbNull),
  })
  if (updated.count !== 1) {
    const existing = await transaction.jmTask.findFirst({
      where: { id: input.taskId, ...input.scope, deletedAt: null },
      select: { id: true },
    })
    throw new JmStoreConflictError(existing ? 'task_conflict' : 'task_not_found')
  }
  if (input.tour) {
    await createTourUpdateRows({
      transaction,
      taskId: input.taskId,
      scope: input.scope,
      tour: input.tour,
      now: input.now,
      dbNull,
    })
  }
  const row = await transaction.jmTask.findFirst({
    where: { id: input.taskId, ...input.scope, deletedAt: null },
  })
  return toJmTaskRecord(requiredRow(row))
}

export function taskCreateOperations(client: ConnectedBusinessClient, dbNull: object) {
  return {
    async createTask(input: JmCreateTaskStoreInput): Promise<JmTaskRecord> {
      return client.$transaction((transaction) => createTaskTransaction(transaction, input, dbNull))
    },
    async taskById(taskId: string, scope: JmProjectScope): Promise<JmTaskRecord | null> {
      const row = await client.jmTask.findFirst({
        where: { id: taskId, ...scope, deletedAt: null },
      })
      return row ? toJmTaskRecord(row) : null
    },
    async tasksFor(scope: JmProjectScope): Promise<JmTaskRecord[]> {
      const rows = await client.jmTask.findMany({
        where: { ...scope, deletedAt: null },
        orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
      })
      return rows.map(toJmTaskRecord)
    },
    async tasksWithGenerationState(): Promise<JmTaskRecord[]> {
      const rows = await client.jmTask.findMany({
        where: { deletedAt: null, generationState: { not: dbNull } },
        orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
      })
      return rows.map(toJmTaskRecord)
    },
    async taskMediaFor(taskId: string, scope: JmProjectScope): Promise<JmTaskMediaRecord[]> {
      const rows = await client.jmTaskMedia.findMany({
        where: { taskId, ...scope },
        orderBy: [{ role: 'asc' }, { id: 'asc' }],
      })
      return rows.map(toJmTaskMediaRecord)
    },
    async taskMediaForProject(scope: JmProjectScope): Promise<JmTaskMediaRecord[]> {
      const rows = await client.jmTaskMedia.findMany({
        where: { ...scope },
        orderBy: [{ taskId: 'asc' }, { role: 'asc' }, { id: 'asc' }],
      })
      return rows.map(toJmTaskMediaRecord)
    },
  }
}

export function taskEditOperations(client: ConnectedBusinessClient, dbNull: object) {
  return {
    async updateTask(input: JmUpdateTaskStoreInput): Promise<JmTaskRecord> {
      return client.$transaction((transaction) => updateTaskTransaction(transaction, input, dbNull))
    },
    async createPaceMeasurement(input: JmCreatePaceMeasurementStoreInput): Promise<JmPaceMeasurementRecord> {
      const row = await client.jmPaceMeasurement.create({
        data: {
          id: input.id,
          taskId: input.taskId,
          ...input.scope,
          analysisId: input.analysisId,
          status: input.status,
          profileKey: input.profileKey,
          speed: input.speed,
          spokenCharacters: input.spokenCharacters,
          effectiveMs: input.effectiveMs,
          errorCode: input.errorCode,
          errorMessage: input.errorMessage,
          evidence: jsonOrNull(input.evidence, dbNull),
          createdByUserId: input.createdByUserId,
          createdAt: input.now,
        },
      })
      return toJmPaceMeasurementRecord(row)
    },
    async paceMeasurementsFor(taskId: string, scope: JmProjectScope): Promise<JmPaceMeasurementRecord[]> {
      const rows = await client.jmPaceMeasurement.findMany({
        where: { taskId, ...scope },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        take: 20,
      })
      return rows.map(toJmPaceMeasurementRecord)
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
