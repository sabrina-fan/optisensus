import type { BusinessModels } from '@optisensus/database'
import { JmStoreConflictError } from './jm/errors.js'
import { storedSegments } from './jm/segments.js'
import type { JmProjectScope } from './jm-store-types.js'
import type { JmCompleteSegmentUploadStoreInput } from './jm-store-types.js'
import { numberValue, scopeFields, type Row } from './jm-store-segment-records.js'
import type { JmSegment } from './jm/types.js'

export async function segmentsForSegment(
  transaction: BusinessModels,
  taskId: string,
  scope: JmProjectScope,
  segmentIndex: number,
): Promise<JmSegment[]> {
  const task = await transaction.jmTask.findFirst({
    where: { id: taskId, ...scopeFields(scope), deletedAt: null },
  })
  if (!task) throw new JmStoreConflictError('task_not_found')
  const segments = storedSegments(task.segments)
  if (segmentIndex < 0 || segmentIndex >= segments.length) {
    throw new JmStoreConflictError('segment_not_found')
  }
  return segments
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
