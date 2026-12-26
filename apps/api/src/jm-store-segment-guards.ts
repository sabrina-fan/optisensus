import type { JmGenerationState } from './jm/generation-types.js'
import type { BusinessModels } from '@optisensus/database'
import { JmStoreConflictError } from './jm/errors.js'
import { storedSegments } from './jm/segments.js'
import type { JmProjectScope } from './jm-store-types.js'
import type { JmCompleteSegmentUploadStoreInput } from './jm-store-types.js'
import { numberValue, requiredRow, scopeFields, type Row } from './jm-store-segment-records.js'
import type { JmSegment } from './jm/types.js'

export async function taskSegmentsForSegment(
  transaction: BusinessModels,
  taskId: string,
  scope: JmProjectScope,
  segmentIndex: number,
): Promise<{ task: Row; segments: JmSegment[] }> {
  const task = await transaction.jmTask.findFirst({
    where: { id: taskId, ...scopeFields(scope), deletedAt: null },
  })
  if (!task) throw new JmStoreConflictError('task_not_found')
  const segments = storedSegments(task.segments)
  if (segmentIndex < 0 || segmentIndex >= segments.length) {
    throw new JmStoreConflictError('segment_not_found')
  }
  return { task: task as Row, segments }
}

export async function segmentsForSegment(
  transaction: BusinessModels,
  taskId: string,
  scope: JmProjectScope,
  segmentIndex: number,
): Promise<JmSegment[]> {
  return (await taskSegmentsForSegment(transaction, taskId, scope, segmentIndex)).segments
}

export async function pendingUploadOf(
  transaction: BusinessModels,
  input: JmCompleteSegmentUploadStoreInput,
): Promise<Row> {
  const upload = await transaction.jmSegmentUpload.findFirst({
    where: {
      id: input.uploadId,
      taskId: input.taskId,
      segmentIndex: input.segmentIndex,
      ...scopeFields(input.scope),
    },
  })
  if (!upload) throw new JmStoreConflictError('segment_upload_not_found')
  if (upload.status !== 'pending') throw new JmStoreConflictError('segment_upload_not_pending')
  return upload as Row
}

export async function nextSegmentVersionNumber(
  transaction: BusinessModels,
  input: Pick<JmCompleteSegmentUploadStoreInput, 'taskId' | 'scope' | 'segmentIndex'>,
): Promise<number> {
  const latest = await transaction.jmSegmentVersion.findFirst({
    where: {
      taskId: input.taskId,
      segmentIndex: input.segmentIndex,
      ...scopeFields(input.scope),
    },
    orderBy: [{ versionNumber: 'desc' }],
  })
  return latest ? numberValue(latest as Row, 'versionNumber') + 1 : 1
}

export async function deactivateSegmentVersions(
  transaction: BusinessModels,
  taskId: string,
  segmentIndex: number,
  scope: JmProjectScope,
  now: Date,
): Promise<void> {
  await transaction.jmSegmentVersion.updateMany({
    where: {
      taskId,
      segmentIndex,
      isActive: true,
      ...scopeFields(scope),
    },
    data: { isActive: false, updatedAt: now },
  })
}

export async function updateTaskSegments(
  transaction: BusinessModels,
  input: { taskId: string; scope: JmProjectScope; now: Date },
  task: Row,
  segments: JmSegment[],
  generationState?: JmGenerationState,
): Promise<Row> {
  const updated = await transaction.jmTask.updateMany({
    where: {
      id: input.taskId,
      ...scopeFields(input.scope),
      deletedAt: null,
      version: numberValue(task, 'version'),
    },
    data: {
      segments,
      ...(generationState ? { generationState } : {}),
      version: { increment: 1 },
      updatedAt: input.now,
    },
  })
  if (updated.count !== 1) throw new JmStoreConflictError('task_conflict')
  const latest = await transaction.jmTask.findFirst({
    where: { id: input.taskId, deletedAt: null },
  })
  return requiredRow(latest as Row | null)
}
