import type { SqlExecutor, ConnectedBusinessClient } from '@optisensus/database'
import { findBatch } from './book-creation-batch-store.js'
import type { StudioState } from './books/studio.js'
import type { ProjectHistoryHttpScope } from './project-history-context.service.js'
import { taskConflict, missingTask } from './project-history-tasks.js'

function checkRender(row: Record<string, unknown>) {
  const render = row.render as { stage?: string; invocationId?: string; leaseUntil?: number } | null
  if ((render?.stage === 'model-pending' && render.invocationId) || Number(render?.leaseUntil) > Date.now())
    taskConflict('创作正在执行或等待模型回执。')
}
export function checkRevision(action: string, revision: number | null, saved: unknown) {
  if (action === 'reopen' && (revision === null || revision !== saved))
    taskConflict('原稿已失效或版本已更新，无法重开。')
}
export async function idle(
  tx: SqlExecutor,
  client: ConnectedBusinessClient,
  scope: ProjectHistoryHttpScope,
  bookId: string,
  row: Record<string, unknown>,
) {
  checkRender(row)
  if (typeof row.batchId !== 'string') return
  const [lock] = (
    await tx('SELECT pg_try_advisory_xact_lock(hashtextextended($1,807)) AS idle', [row.batchId])
  ).rows
  if (!lock?.idle) taskConflict('批次正在处理。')
  const batch = await findBatch(client, scope, bookId, row.batchId)
  if (
    !batch ||
    batch.status === 'running' ||
    (batch.summary.lease?.expiresAt ?? 0) > Date.now() ||
    batch.items.some((item) => item.status === 'pending' || item.status === 'running')
  )
    taskConflict('批次仍在执行。')
}

export function draftRevision(studio: StudioState | undefined, s: ProjectHistoryHttpScope, draftId: string) {
  const draft = studio?.drafts.find((item) => item.id === draftId)
  if (draft?.referenceProjectId && draft.referenceProjectId !== s.projectId) missingTask()
  return draft?.revision ?? null
}
