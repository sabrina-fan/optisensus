import type { EditRevisionRecord } from './edit-revision/types.js'

export function appliedPatchData(revision: EditRevisionRecord, note: string | null) {
  return {
    status: 'applied' as const,
    decisionReason: note,
    appliedRevision: revision.revision,
    appliedFlowVersion: revision.flowVersion,
    appliedSnapshotId: revision.animationSnapshotId,
    decidedByUserId: revision.createdByUserId,
    decidedAt: revision.createdAt,
    updatedAt: revision.createdAt,
  }
}
