export type CreationBatchMode = 'smart' | 'random' | 'pick' | 'follow' | 'free'

export type CreationBatchEnrollView = {
  status: 'skipped' | 'enrolled' | 'failed'
  projectId: string | null
  handoffId: string | null
  note: string | null
  reused: boolean
}

export type CreationBatchItemView = {
  index: number
  draftId: string
  mode: CreationBatchMode
  status: 'pending' | 'running' | 'completed' | 'failed' | 'awaiting-confirmation'
  runId: string | null
  styleId: string | null
  layoutOption: 0 | 1 | 2 | null
  exportId: string | null
  plan: Record<string, unknown> | null
  request: Record<string, unknown>
  errorCode: string | null
  errorMessage: string | null
  stage: string | null
  attempts: number
  enroll: CreationBatchEnrollView | null
  startedAt: string | null
  finishedAt: string | null
}

export type CreationBatchSummaryView = {
  total: number
  completed: number
  failed: number
  awaitingConfirmation: number
  pending: number
  running: number
  enrolled: number
  enrollFailed: number
  retried: number
  elapsedMs: number
  updatedAt: string
  concurrency: {
    maxParallel: number
    peakActive: number
    peakQueued: number
    peakReservedBytes: number
    diskBudgetBytes: number
  }
  cas: Record<string, number> | null
}

export type CreationBatchView = {
  id: string
  bookId: string
  status: 'running' | 'awaiting-confirmation' | 'completed' | 'partial' | 'failed'
  enroll: boolean
  requestDigest: string
  items: CreationBatchItemView[]
  summary: CreationBatchSummaryView
  createdByUserId: string
  createdAt: string
  updatedAt: string
  version: number
}

export type CreationBatchStatusView = {
  scheduler: Record<string, number>
  cas: Record<string, number>
  workRoot: string
  workTempFiles: number
}
