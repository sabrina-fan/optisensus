import type { BusinessModels, ConnectedBusinessClient } from '@optisensus/database'
import { JmStoreConflictError } from './jm/errors.js'
import { toJmPaceMeasurementRecord, toJmTaskRecord } from './jm-store-records.js'
import { insertReleaseOutbox } from './jm-store-outbox.js'
import { taskCreateOperations, taskEditOperations } from './jm-store-task-crud.js'
import { jsonOrNull, requiredRow, taskUpdateData } from './jm-store-task-values.js'
import type {
  JmCalibrateTaskStoreInput,
  JmProjectScope,
  JmUpdateTailFrameStoreInput,
} from './jm-store-types.js'
import type { JmPaceMeasurementRecord, JmTaskRecord } from './jm/types.js'

function calibratedMeasurementData(input: JmCalibrateTaskStoreInput['measurement'], dbNull: object) {
  return {
    id: input.id,
    analysisId: input.analysisId,
    status: 'succeeded',
    profileKey: input.profileKey,
    speed: input.speed,
    spokenCharacters: input.spokenCharacters,
    effectiveMs: input.effectiveMs,
    errorCode: null,
    errorMessage: null,
    evidence: jsonOrNull(input.evidence, dbNull),
    createdByUserId: input.createdByUserId,
    createdAt: input.now,
  }
}

async function applyPaceCalibrationTransaction(
  transaction: BusinessModels,
  input: JmCalibrateTaskStoreInput,
  dbNull: object,
): Promise<{ task: JmTaskRecord; measurement: JmPaceMeasurementRecord }> {
  const updated = await transaction.jmTask.updateMany({
    where: {
      id: input.update.taskId,
      ...input.update.scope,
      deletedAt: null,
      version: input.update.expectedVersion,
    },
    data: taskUpdateData(input.update, dbNull),
  })
  if (updated.count !== 1) throw new JmStoreConflictError('task_conflict')
  const measurementRow = await transaction.jmPaceMeasurement.create({
    data: {
      ...calibratedMeasurementData(input.measurement, dbNull),
      taskId: input.update.taskId,
      ...input.update.scope,
    },
  })
  const taskRow = await transaction.jmTask.findFirst({
    where: { id: input.update.taskId, ...input.update.scope, deletedAt: null },
  })
  return {
    task: toJmTaskRecord(requiredRow(taskRow)),
    measurement: toJmPaceMeasurementRecord(measurementRow),
  }
}

async function updateTailFrameTransaction(
  transaction: BusinessModels,
  input: JmUpdateTailFrameStoreInput,
  dbNull: object,
): Promise<JmTaskRecord> {
  const updated = await transaction.jmTask.updateMany({
    where: { id: input.taskId, ...input.scope, deletedAt: null, version: input.expectedVersion },
    data: {
      tailFrameState: jsonOrNull(input.tailFrameState, dbNull),
      version: { increment: 1 },
      updatedAt: input.now,
    },
  })
  if (updated.count !== 1) {
    const existing = await transaction.jmTask.findFirst({
      where: { id: input.taskId, ...input.scope, deletedAt: null },
      select: { id: true },
    })
    throw new JmStoreConflictError(existing ? 'task_conflict' : 'task_not_found')
  }
  for (const release of input.releases) {
    await insertReleaseOutbox(transaction, {
      id: release.id,
      scope: input.scope,
      platformVersionId: release.platformVersionId,
      holderId: release.holderId,
      now: input.now,
    })
  }
  const row = await transaction.jmTask.findFirst({
    where: { id: input.taskId, ...input.scope, deletedAt: null },
  })
  return toJmTaskRecord(requiredRow(row))
}

function paceEditOperations(client: ConnectedBusinessClient, dbNull: object) {
  return {
    async updateTailFrameState(input: JmUpdateTailFrameStoreInput): Promise<JmTaskRecord> {
      return client.$transaction((transaction) => updateTailFrameTransaction(transaction, input, dbNull))
    },
    async applyPaceCalibration(
      input: JmCalibrateTaskStoreInput,
    ): Promise<{ task: JmTaskRecord; measurement: JmPaceMeasurementRecord }> {
      return client.$transaction((transaction) => applyPaceCalibrationTransaction(transaction, input, dbNull))
    },
  }
}

export function taskStoreOperations(client: ConnectedBusinessClient, dbNull: object) {
  return {
    ...taskCreateOperations(client, dbNull),
    ...taskEditOperations(client, dbNull),
    ...paceEditOperations(client, dbNull),
    async clearCreateDefault(taskId: string, scope: JmProjectScope, libraryId: string) {
      await client.jmTask.updateMany({
        where: { id: taskId, ...scope, createDefaultLibraryId: libraryId },
        data: { createDefaultLibraryId: null },
      })
    },
  }
}
