import type { EditApprovalHttpScope } from './edit-approval-http-support.js'
import { editApprovalScopeOf } from './edit-approval-http-support.js'
import { EditRevisionError } from './edit-revision/errors.js'
import type { EditPatchRecord } from './edit-revision/types.js'
import type { EditRevisionStore } from './edit-revision-store.js'

export async function claimPatchApplied(input: {
  store: EditRevisionStore
  scope: EditApprovalHttpScope
  flowId: string
  flowVersion: number
  currentRevision: number
  patch: EditPatchRecord
  snapshotId: string
  note: string | null
  now: string
}): Promise<EditPatchRecord> {
  const { store, scope, flowId, flowVersion, currentRevision, patch, snapshotId, note, now } = input
  const appliedData = {
    status: 'applied' as const,
    decisionReason: note,
    appliedRevision: currentRevision + 1,
    appliedFlowVersion: flowVersion + 1,
    appliedSnapshotId: snapshotId,
    decidedByUserId: scope.userId,
    decidedAt: now,
    updatedAt: now,
  }
  const ok = await store.updatePatchStatus({
    scope: editApprovalScopeOf(scope),
    editFlowId: flowId,
    patchId: patch.id,
    expectedStatus: 'preview',
    data: appliedData,
  })
  if (!ok) {
    throw new EditRevisionError('EDIT_REVISION_PATCH_STATE_INVALID', '补丁状态已变化，请刷新后重试')
  }
  return { ...patch, ...appliedData }
}

export async function releaseClaimedPatch(input: {
  store: EditRevisionStore
  scope: EditApprovalHttpScope
  flowId: string
  patchId: string
  now: string
}): Promise<void> {
  const { store, scope, flowId, patchId, now } = input
  await store
    .updatePatchStatus({
      scope: editApprovalScopeOf(scope),
      editFlowId: flowId,
      patchId,
      expectedStatus: 'applied',
      data: {
        status: 'superseded',
        decisionReason: '版本已更新，旧预览失效',
        appliedRevision: null,
        appliedFlowVersion: null,
        appliedSnapshotId: null,
        decidedByUserId: null,
        decidedAt: null,
        updatedAt: now,
      },
    })
    .catch(() => false)
}
