import type { AnimationScope } from '../animation/types.ts'

export type ProjectHistoryScope = AnimationScope

type ProjectHistoryPurpose = 'preview' | 'download'
export type ProjectHistoryReferenceState = 'active' | 'released'

export type ProjectHistoryRecord = {
  id: string
  scope: ProjectHistoryScope
  versionNo: number
  title: string
  styleName: string
  category: string
  fileName: string
  sourceEditId: string
  sourceFlowVersion: number
  sourceApprovalId: string | null
  renderId: string
  outputVersionId: string
  outputSha256: string
  outputBytes: number
  width: number
  height: number
  fps: number
  frames: number
  durationSeconds: number
  deletedAt: string | null
  deletedByUserId: string | null
  expiresAt: string | null
  restoredAt: string | null
  restoredByUserId: string | null
  purgedAt: string | null
  purgedByUserId: string | null
  createdByUserId: string
  createdAt: string
  updatedAt: string
}

export type ProjectHistoryReferenceRecord = {
  id: string
  scope: ProjectHistoryScope
  historyId: string
  holderId: string
  state: ProjectHistoryReferenceState
  createdByUserId: string
  createdAt: string
  releasedByUserId: string | null
  releasedAt: string | null
}

export type ProjectHistoryAccessGrantRecord = {
  id: string
  scope: ProjectHistoryScope
  historyId: string
  purpose: ProjectHistoryPurpose
  expiresAt: string
  revokedAt: string | null
  revokedByUserId: string | null
  revokeReason: string | null
  createdByUserId: string
  createdAt: string
}

export type ProjectHistoryListEntry = ProjectHistoryRecord & {
  activeReferenceCount: number
}

export type ProjectHistoryPurgeOutcome = {
  historyId: string
  versionNo: number
  title: string
  outcome: 'purged' | 'protected' | 'failed'
  activeReferenceCount: number
  holdId: string | null
  reason: string | null
}
