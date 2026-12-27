import type { BusinessModels, BusinessTransaction } from '@optisensus/database'
import { JmStoreConflictError } from './jm/errors.js'
import { toJmTaskMediaRecord, toJmTaskRecord } from './jm-store-records.js'
import type { JmProjectScope } from './jm-store-types.js'
import type { JmTaskMediaRecord, JmTaskRecord } from './jm/types.js'

export type Row = Record<string, unknown>

export async function lockRecycleTask(transaction: BusinessTransaction, taskId: string) {
  const key = `jm_recycle:${taskId}`
  await transaction.$queryRaw`VALUES (pg_advisory_xact_lock(hashtext(${key})::bigint)::text)`
}

// 两张表分次读取，先锁定本项目的任务，避免把不同删除轮次的状态拼到一起。
export async function readRecycleTarget(
  transaction: BusinessTransaction,
  { taskId, scope }: { taskId: string; scope: JmProjectScope },
) {
  await lockRecycleTask(transaction, taskId)
  const task = await transaction.jmTask.findFirst({ where: { id: taskId, ...scope } })
  const deletion = await transaction.jmTaskDeletion.findFirst({ where: { taskId, ...scope } })
  if (deletion?.state === 'purged') throw new JmStoreConflictError('task_purged')
  if (!task) throw new JmStoreConflictError('task_not_found')
  return { task, deletion }
}

export function baseScope(scope: JmProjectScope): {
  workspaceId: string
  ownerNamespace: string
  workbench: JmProjectScope['workbench']
} {
  return { workspaceId: scope.workspaceId, ownerNamespace: scope.ownerNamespace, workbench: scope.workbench }
}

const SEGMENT_BUSY_STATUSES = ['submitted', 'submitting', 'uncertain']
const TRANSCRIPTION_ACTIVE_STATUSES = ['queued', 'normalizing', 'transcribing', 'saving']
const BUDGET_ACTIVE_STATUSES = ['reserved', 'review_required']

export function requiredRow(row: Row | null): Row {
  if (!row) throw new JmStoreConflictError('state_conflict')
  return row
}

export function text(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function records(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return []
  return value.filter(
    (item): item is Record<string, unknown> =>
      typeof item === 'object' && item !== null && !Array.isArray(item),
  )
}

function hasActiveSegment(segments: unknown): boolean {
  return records(segments).some((segment) => {
    const status = segment.status
    return typeof status === 'string' && SEGMENT_BUSY_STATUSES.includes(status)
  })
}

function hasActiveBudget(requests: unknown): boolean {
  return records(requests).some((request) => {
    const status = request.status
    return typeof status === 'string' && BUDGET_ACTIVE_STATUSES.includes(status)
  })
}

export async function taskDeleteBusy(
  transaction: BusinessModels,
  taskId: string,
  scope: JmProjectScope,
  task: Row,
): Promise<boolean> {
  if (hasActiveSegment(task.segments) || hasActiveBudget(task.budgetRequests)) return true
  const [transcription, benchmark, upload, review] = await Promise.all([
    transaction.jmTranscription.findFirst({
      where: { taskId, ...scope, status: { in: TRANSCRIPTION_ACTIVE_STATUSES } },
      select: { id: true },
    }),
    transaction.jmTaskBenchmark.findFirst({
      where: { taskId, ...scope, status: 'pending' },
      select: { id: true },
    }),
    transaction.jmSegmentUpload.findFirst({
      where: { taskId, ...scope, status: 'pending' },
      select: { id: true },
    }),
    transaction.jmSegmentReview.findFirst({
      where: { taskId, ...scope, status: 'reviewing' },
      select: { id: true },
    }),
  ])
  return transcription !== null || benchmark !== null || upload !== null || review !== null
}

async function mediaOf(
  transaction: Pick<BusinessModels, 'jmTaskMedia'>,
  taskId: string,
  scope: JmProjectScope,
): Promise<JmTaskMediaRecord[]> {
  const rows = await transaction.jmTaskMedia.findMany({
    where: { taskId, ...scope },
    orderBy: [{ role: 'asc' }, { id: 'asc' }],
  })
  return rows.map(toJmTaskMediaRecord)
}

export async function createdTaskState(
  transaction: BusinessModels,
  taskId: string,
  scope: JmProjectScope,
): Promise<{ task: JmTaskRecord; media: JmTaskMediaRecord[] }> {
  const [taskRow, media] = await Promise.all([
    transaction.jmTask.findFirst({ where: { id: taskId, ...scope } }),
    mediaOf(transaction, taskId, scope),
  ])
  return { task: toJmTaskRecord(requiredRow(taskRow)), media }
}

export async function activeTaskResult(
  transaction: BusinessModels,
  taskRow: Row,
  taskId: string,
  scope: JmProjectScope,
): Promise<{ task: JmTaskRecord; media: JmTaskMediaRecord[] }> {
  return {
    task: toJmTaskRecord(taskRow),
    media: await mediaOf(transaction, taskId, scope),
  }
}

export function isTaskOwnedHolder(taskId: string, holderId: string): boolean {
  return (
    holderId.startsWith(`jm-task:${taskId}:`) ||
    holderId === `jm-task-benchmark:${taskId}` ||
    holderId.startsWith(`jm-segment:${taskId}:`)
  )
}
