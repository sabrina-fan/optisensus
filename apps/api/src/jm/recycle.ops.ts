import type { JmTaskHoldRef, JmTaskPurgeClaim } from '../jm-store-recycle-types.js'
import { isIdentifier } from '../access-policy.js'
import { JmError } from './errors.js'
import { callerOf, type JmOperationDeps, type JmProjectContext } from './ops-shared.js'
import type { JmTaskDeletionRecord } from './recycle-types.js'
import { taskTrashEntryView, taskView, type JmPurgeResultView, type JmTaskTrashEntryView } from './views.js'

export type TaskRecycleInput = {
  expectedVersion?: number
}

const PURGE_POLL_MS = 25
const PURGE_POLL_LIMIT = 400

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function requireTaskId(taskId: string): string {
  if (!isIdentifier(taskId)) throw new JmError('JM_TASK_NOT_FOUND', '任务不存在或无权访问')
  return taskId
}

export async function listTaskTrash(
  deps: JmOperationDeps,
  context: JmProjectContext,
): Promise<JmTaskTrashEntryView[]> {
  const deletions = await deps.store.listTaskTrash(context.scope)
  return deletions.map(taskTrashEntryView)
}

export async function deleteTask(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  input: TaskRecycleInput,
): Promise<JmTaskTrashEntryView> {
  const deletion = await deps.store.deleteTask({
    taskId: requireTaskId(taskId),
    scope: context.scope,
    userId: context.userId,
    ...(input.expectedVersion === undefined ? {} : { expectedVersion: input.expectedVersion }),
    now: deps.now(),
  })
  return taskTrashEntryView(deletion)
}

export async function restoreTask(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  input: TaskRecycleInput,
) {
  const restored = await deps.store.restoreTask({
    taskId: requireTaskId(taskId),
    scope: context.scope,
    userId: context.userId,
    ...(input.expectedVersion === undefined ? {} : { expectedVersion: input.expectedVersion }),
    now: deps.now(),
  })
  return { view: taskView(restored.task, restored.media), version: restored.task.version }
}

function alreadyPurgedView(deletion: JmTaskDeletionRecord): JmPurgeResultView {
  if (deletion.purgedAt === null) throw new JmError('JM_TASK_PURGE_FAILED', '任务清理失败，请稍后重试')
  return {
    taskId: deletion.taskId,
    alreadyPurged: true,
    releasedHolds: 0,
    cleanup: null,
    purgedAt: deletion.purgedAt,
  }
}

async function waitForPurge(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
): Promise<JmPurgeResultView> {
  for (let attempt = 0; attempt < PURGE_POLL_LIMIT; attempt += 1) {
    const deletion = await deps.store.taskDeletionFor(taskId, context.scope)
    if (deletion?.state === 'purged') return alreadyPurgedView(deletion)
    if (deletion?.state !== 'purging' || deletion.purgeStartedAt === null) break
    await wait(PURGE_POLL_MS)
  }
  throw new JmError('JM_TASK_PURGE_FAILED', '任务清理失败，请稍后重试')
}

type PurgeClaim = Extract<JmTaskPurgeClaim, { kind: 'claimed' }>
type PurgeRun = {
  deps: JmOperationDeps
  context: JmProjectContext
  claim: PurgeClaim
  recover: JmTaskHoldRef[] | null
}

function purgeOwner({ claim, context, deps }: PurgeRun) {
  const { id, taskId, purgeStartedAt } = claim.deletion
  if (!purgeStartedAt) throw new JmError('JM_TASK_PURGE_FAILED', '任务清理缺少执行记录')
  return {
    taskId,
    scope: context.scope,
    deletionId: id,
    startedAt: new Date(purgeStartedAt),
    now: deps.now(),
  }
}

async function releasePurgeHolds(run: PurgeRun) {
  const { deps, context, claim } = run
  const caller = callerOf(context)
  const { holds, shared } = await deps.store.taskPurgeHolds(claim.deletion.taskId, context.scope)
  // 中断时可能已经释放了后来才被其他任务复用的上衣。先保证接手方仍受保护。
  if (claim.resumed) {
    for (const hold of shared) {
      await claim.renew()
      await deps.platform.acquireHold(caller, hold.versionId, hold.holderId)
    }
    // 上一次进程失去响应的位置未知，再次失败时须补齐全量当前引用。
    run.recover = holds.filter((hold) => !hold.releaseOnly)
  }
  for (const hold of holds) {
    await claim.renew()
    // 释放可能已生效却未收到响应。历史释放单不能重新持有。
    if (!claim.resumed && !hold.releaseOnly) run.recover?.push(hold)
    await deps.platform.releaseHold(caller, hold.versionId, hold.holderId)
  }
  return holds
}

async function rollbackPurge(run: PurgeRun) {
  const { deps, context, claim, recover } = run
  const caller = callerOf(context)
  // 接手者在读齐引用、确保持有共享缓存之前不能回退到 deleted。
  let compensated = recover !== null
  for (const hold of recover ?? []) {
    await claim.renew()
    try {
      await deps.platform.acquireHold(caller, hold.versionId, hold.holderId)
    } catch {
      compensated = false
    }
  }
  await deps.store.abortTaskPurge({ ...purgeOwner(run), compensated })
  return compensated
}

async function executeClaimedPurge(run: PurgeRun): Promise<JmPurgeResultView> {
  const { deps, context, claim } = run
  const { taskId } = claim.deletion
  try {
    const holds = await releasePurgeHolds(run)
    const finished = await deps.store.finishTaskPurge({
      ...purgeOwner(run),
      releasedHolds: holds,
      userId: context.userId,
    })
    if (finished.purgedAt === null) throw new Error('purge timestamp missing')
    return {
      taskId,
      alreadyPurged: false,
      releasedHolds: holds.length,
      cleanup: null,
      purgedAt: finished.purgedAt,
    }
  } catch {
    return reconcilePurgeFailure(run)
  }
}

async function reconcilePurgeFailure(run: PurgeRun): Promise<JmPurgeResultView> {
  const { deps, context, claim } = run
  const pending = new JmError('JM_TASK_PURGE_FAILED', '任务清理未完成，引用待核对。请按原任务重试清理')
  let compensated = false
  try {
    const current = await deps.store.taskDeletionFor(claim.deletion.taskId, context.scope)
    if (current?.state === 'purged') return alreadyPurgedView(current)
    if (
      current?.state === 'purging' &&
      current.id === claim.deletion.id &&
      current.purgeStartedAt === claim.deletion.purgeStartedAt
    ) {
      compensated = await rollbackPurge(run)
    }
  } catch {
    throw pending
  }
  if (!compensated) throw pending
  throw new JmError('JM_TASK_PURGE_FAILED', '任务清理失败，请稍后重试')
}

export async function purgeTask(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  input: TaskRecycleInput,
): Promise<JmPurgeResultView> {
  const safeTaskId = requireTaskId(taskId)
  const claim = await deps.store.claimTaskPurge({
    taskId: safeTaskId,
    scope: context.scope,
    userId: context.userId,
    ...(input.expectedVersion === undefined ? {} : { expectedVersion: input.expectedVersion }),
    now: deps.now(),
  })
  if (claim.kind === 'purged') return alreadyPurgedView(claim.deletion)
  if (claim.kind === 'purging') return waitForPurge(deps, context, safeTaskId)
  return executeClaimedPurge({ deps, context, claim, recover: claim.resumed ? null : [] })
}
