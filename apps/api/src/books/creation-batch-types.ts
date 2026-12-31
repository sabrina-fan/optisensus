import type { CreationMode } from './creation-types.ts'

export type BatchStatus = 'running' | 'awaiting-confirmation' | 'completed' | 'partial' | 'failed'

type BatchItemStatus = 'cancelled' | 'pending' | 'running' | 'completed' | 'failed' | 'awaiting-confirmation'

export type BatchEnrollView = {
  status: 'skipped' | 'enrolled' | 'failed'
  projectId: string | null
  handoffId: string | null
  note: string | null
  reused: boolean
}

export type BatchItemRecord = {
  index: number
  draftId: string
  mode: CreationMode
  status: BatchItemStatus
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
  enroll: BatchEnrollView | null
  startedAt: string | null
  finishedAt: string | null
}

export type BatchConcurrencySummary = {
  maxParallel: number
  peakActive: number
  peakQueued: number
  peakReservedBytes: number
  diskBudgetBytes: number
}

export type BatchCasSummary = Record<string, number>

export type BatchLease = {
  token: string
  hostname: string
  pid: number
  expiresAt: number
}

export type BatchSummary = {
  requestedConcurrency?: number
  lease?: BatchLease
  total: number
  completed: number
  failed: number
  awaitingConfirmation: number
  cancelled: number
  pending: number
  running: number
  enrolled: number
  enrollFailed: number
  retried: number
  elapsedMs: number
  updatedAt: string
  concurrency: BatchConcurrencySummary
  cas: BatchCasSummary | null
}

export type CreationBatchRecord = {
  id: string
  bookId: string
  workspaceId: string
  ownerNamespace: string
  workbench: 'cy'
  status: BatchStatus
  enroll: boolean
  requestDigest: string
  items: BatchItemRecord[]
  summary: BatchSummary
  createdByUserId: string
  createdAt: Date
  updatedAt: Date
  version: number
}

export type CreationBatchPatch = Partial<Pick<CreationBatchRecord, 'status' | 'items' | 'summary'>>

export type CreationBatchCreateInput = Omit<CreationBatchRecord, 'createdAt' | 'updatedAt' | 'version'>

export function emptySummary(total: number, now: string): BatchSummary {
  return {
    total,
    completed: 0,
    failed: 0,
    awaitingConfirmation: 0,
    cancelled: 0,
    pending: total,
    running: 0,
    enrolled: 0,
    enrollFailed: 0,
    retried: 0,
    elapsedMs: 0,
    updatedAt: now,
    concurrency: {
      maxParallel: 0,
      peakActive: 0,
      peakQueued: 0,
      peakReservedBytes: 0,
      diskBudgetBytes: 0,
    },
    cas: null,
  }
}

function countStatus(items: readonly BatchItemRecord[]): Record<BatchItemStatus, number> {
  const counts: Record<BatchItemStatus, number> = {
    cancelled: 0,
    pending: 0,
    running: 0,
    completed: 0,
    failed: 0,
    'awaiting-confirmation': 0,
  }
  for (const item of items) counts[item.status] += 1
  return counts
}

function enrollCounts(items: readonly BatchItemRecord[]): { enrolled: number; enrollFailed: number } {
  let enrolled = 0
  let enrollFailed = 0
  for (const item of items) {
    if (item.enroll?.status === 'enrolled') enrolled += 1
    if (item.enroll?.status === 'failed') enrollFailed += 1
  }
  return { enrolled, enrollFailed }
}

export function statusOfItems(items: readonly BatchItemRecord[]): BatchStatus {
  const counts = countStatus(items)
  if (counts.running > 0 || counts.pending > 0) return 'running'
  if (counts['awaiting-confirmation'] > 0) return 'awaiting-confirmation'
  if (counts.cancelled > 0) return 'partial'
  if (counts.failed === 0) return 'completed'
  return counts.completed > 0 ? 'partial' : 'failed'
}

export function summariseBatch(input: {
  items: readonly BatchItemRecord[]
  previous: BatchSummary
  createdAt: string
  now: Date
  concurrency?: BatchConcurrencySummary
  cas?: BatchCasSummary | null
}): BatchSummary {
  const counts = countStatus(input.items)
  const enrolled = enrollCounts(input.items)
  const finished = input.items.every((item) => item.finishedAt !== null || item.status === 'completed')
  const elapsedMs = finished
    ? Math.max(0, input.now.getTime() - new Date(input.createdAt).getTime())
    : Math.max(0, input.now.getTime() - new Date(input.createdAt).getTime())
  return {
    ...(input.previous.requestedConcurrency !== undefined && {
      requestedConcurrency: input.previous.requestedConcurrency,
    }),
    ...(input.previous.lease && { lease: input.previous.lease }),
    total: input.items.length,
    completed: counts.completed,
    failed: counts.failed,
    awaitingConfirmation: counts['awaiting-confirmation'],
    cancelled: counts.cancelled,
    pending: counts.pending,
    running: counts.running,
    enrolled: enrolled.enrolled,
    enrollFailed: enrolled.enrollFailed,
    retried: input.previous.retried,
    elapsedMs,
    updatedAt: input.now.toISOString(),
    concurrency: input.concurrency ?? input.previous.concurrency,
    cas: input.cas === undefined ? input.previous.cas : input.cas,
  }
}

export function effectiveConcurrency(summary: BatchSummary, maximum: number) {
  return Math.min(summary.requestedConcurrency ?? maximum, maximum)
}

export function batchView(
  batch: CreationBatchRecord,
  maximum: number,
  active: readonly { runId: string; status: string }[] = [],
): Record<string, unknown> {
  const summary = { ...batch.summary }
  delete summary.lease
  return {
    id: batch.id,
    bookId: batch.bookId,
    status: batch.status,
    enroll: batch.enroll,
    requestDigest: batch.requestDigest,
    items: batch.items.map((item) => ({
      ...item,
      execution: active.find((job) => job.runId === item.runId)?.status ?? null,
      enroll: item.enroll === null ? null : { ...item.enroll },
    })),
    summary: {
      ...summary,
      cancelled: summary.cancelled ?? 0,
      effectiveConcurrency: effectiveConcurrency(summary, maximum),
      concurrency: { ...batch.summary.concurrency },
      cas: batch.summary.cas === null ? null : { ...batch.summary.cas },
    },
    createdByUserId: batch.createdByUserId,
    createdAt: batch.createdAt.toISOString(),
    updatedAt: batch.updatedAt.toISOString(),
    version: batch.version,
  }
}

export function isBatchStatus(value: unknown): value is BatchStatus {
  return (
    value === 'running' ||
    value === 'awaiting-confirmation' ||
    value === 'completed' ||
    value === 'partial' ||
    value === 'failed'
  )
}
