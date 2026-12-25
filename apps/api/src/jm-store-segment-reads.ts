import type { ConnectedBusinessClient } from '@optisensus/database'
import {
  scopeFields,
  toJmSegmentConfirmationRecord,
  toJmSegmentReviewRecord,
  toJmSegmentUploadRecord,
  toJmSegmentVersionRecord,
  type Row,
} from './jm-store-segment-records.js'
import type { JmCreateSegmentUploadStoreInput, JmProjectScope } from './jm-store-types.js'

export function listSegmentOperations(client: ConnectedBusinessClient) {
  return {
    async segmentUploadById(uploadId: string, taskId: string, scope: JmProjectScope) {
      const row = await client.jmSegmentUpload.findFirst({
        where: { id: uploadId, taskId, ...scopeFields(scope) },
      })
      return row ? toJmSegmentUploadRecord(row as Row) : null
    },
    async createSegmentUpload(input: JmCreateSegmentUploadStoreInput) {
      const created = await client.jmSegmentUpload.create({
        data: {
          id: input.id,
          taskId: input.taskId,
          ...scopeFields(input.scope),
          segmentIndex: input.segmentIndex,
          fileName: input.fileName,
          contentType: input.contentType,
          byteSize: BigInt(input.byteSize),
          status: 'pending',
          versionId: null,
          createdByUserId: input.createdByUserId,
          createdAt: input.now,
          updatedAt: input.now,
        },
      })
      return toJmSegmentUploadRecord(created as Row)
    },
    async segmentVersionsForTask(taskId: string, scope: JmProjectScope) {
      const rows = await client.jmSegmentVersion.findMany({
        where: { taskId, ...scopeFields(scope) },
        orderBy: [{ segmentIndex: 'asc' }, { versionNumber: 'asc' }, { id: 'asc' }],
      })
      return rows.map((row) => toJmSegmentVersionRecord(row as Row))
    },
    async segmentReviewsForTask(taskId: string, scope: JmProjectScope) {
      const rows = await client.jmSegmentReview.findMany({
        where: { taskId, ...scopeFields(scope) },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      })
      return rows.map((row) => toJmSegmentReviewRecord(row as Row))
    },
    async segmentConfirmationsForTask(taskId: string, scope: JmProjectScope) {
      const rows = await client.jmSegmentConfirmation.findMany({
        where: { taskId, ...scopeFields(scope) },
        orderBy: [{ confirmedAt: 'asc' }, { id: 'asc' }],
      })
      return rows.map((row) => toJmSegmentConfirmationRecord(row as Row))
    },
  }
}
