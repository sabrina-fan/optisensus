import type { JmTaskDeletionRecord } from './jm/recycle-types.js'
import type { JmWorkbench } from './jm/types.js'

type RecycleScope = {
  workspaceId: string
  ownerNamespace: string
  workbench: JmWorkbench
  projectId: string
}

export type JmDeleteTaskStoreInput = {
  taskId: string
  scope: RecycleScope
  userId: string
  expectedVersion?: number
  now: Date
}

export type JmRestoreTaskStoreInput = {
  taskId: string
  scope: RecycleScope
  userId: string
  expectedVersion?: number
  now: Date
}

export type JmClaimTaskPurgeInput = {
  taskId: string
  scope: RecycleScope
  userId: string
  expectedVersion?: number
  now: Date
}

export type JmTaskPurgeClaim =
  | { kind: 'claimed'; deletion: JmTaskDeletionRecord }
  | { kind: 'purged'; deletion: JmTaskDeletionRecord }
  | { kind: 'purging'; deletion: JmTaskDeletionRecord }

export type JmTaskHoldRef = {
  releaseOnly?: true
  versionId: string
  holderId: string
}

export type JmTaskPurgeHolds = {
  holds: JmTaskHoldRef[]
  outboxIds: string[]
}

export type JmFinishTaskPurgeInput = {
  releasedHolds: readonly JmTaskHoldRef[]
  taskId: string
  scope: RecycleScope
  deletionId: string
  userId: string
  now: Date
}

export type JmAbortTaskPurgeInput = {
  taskId: string
  scope: RecycleScope
  deletionId: string
  now: Date
}
