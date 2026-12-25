import type {
  JmBudgetRequestRecord,
  JmJsonObject,
  JmPaceMeasurementStatus,
  JmTailFrameState,
  JmTaskRecord,
  JmWorkbench,
} from './jm/types.js'

export type JmCreatePaceMeasurementStoreInput = {
  id: string
  taskId: string
  scope: {
    workspaceId: string
    ownerNamespace: string
    workbench: JmWorkbench
    projectId: string
  }
  analysisId: string | null
  status: JmPaceMeasurementStatus
  profileKey: string
  speed: number | null
  spokenCharacters: number | null
  effectiveMs: number | null
  errorCode: string | null
  errorMessage: string | null
  evidence: JmJsonObject | null
  createdByUserId: string
  now: Date
}

export type JmTailFrameReleaseItem = {
  id: string
  platformVersionId: string
  holderId: string
}

export type JmUpdateTailFrameStoreInput = {
  taskId: string
  expectedVersion: number
  scope: {
    workspaceId: string
    ownerNamespace: string
    workbench: JmWorkbench
    projectId: string
  }
  tailFrameState: JmTailFrameState
  releases: readonly JmTailFrameReleaseItem[]
  now: Date
}

export type JmTaskBudgetTx = {
  readTask(): Promise<JmTaskRecord | null>
  saveBudgetState(input: {
    budgetRequests: readonly JmBudgetRequestRecord[]
    spent: number
    budget?: number
    now: Date
  }): Promise<JmTaskRecord>
}
