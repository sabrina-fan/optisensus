import type { JmPurpose, JmWorkbench } from './types.js'

export type JmTaskDeletionState = 'deleted' | 'restored' | 'purging' | 'purged'

type JmTaskDeletionAction = 'deleted' | 'restored' | 'purged'

export type JmTaskDeletionTraceRecord = {
  action: JmTaskDeletionAction
  at: string
  actorUserId: string
  version: number
}

export type JmTaskDeletionSummary = {
  id: string
  projectId: string
  name: string
  kind: JmPurpose
  scriptLength: number
  sceneLength: number
  speed: number
  budget: number
  credit_budget: number | null
  spent: number
  version: number
  libraryId: string | null
  libraryName: string | null
  modelProfileKey: string | null
  modelConfigVersion: number | null
  media: { person: boolean; voice: boolean }
  round_number: number
  round_key: string
  createdAt: string
  updatedAt: string
}

export type JmTaskDeletionRecord = {
  id: string
  taskId: string
  workspaceId: string
  ownerNamespace: string
  workbench: JmWorkbench
  projectId: string
  state: JmTaskDeletionState
  summary: JmTaskDeletionSummary
  trace: JmTaskDeletionTraceRecord[]
  deletedAt: string
  deletedByUserId: string
  restoredAt: string | null
  restoredByUserId: string | null
  purgeStartedAt: string | null
  purgedAt: string | null
  purgedByUserId: string | null
  createdAt: string
  updatedAt: string
}
