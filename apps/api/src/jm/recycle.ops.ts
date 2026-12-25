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
): Promise<JmPurgeResultView | null> {
  for (let attempt = 0; attempt < PURGE_POLL_LIMIT; attempt += 1) {
    const deletion = await deps.store.taskDeletionFor(taskId, context.scope)
    if (deletion?.state === 'purged') return alreadyPurgedView(deletion)
    if (deletion?.state === 'deleted') return null
    await wait(PURGE_POLL_MS)
  }
  throw new JmError('JM_TASK_PURGE_FAILED', '任务清理失败，请稍后重试')
}

async function executeClaimedPurge(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  deletion: JmTaskDeletionRecord,
): Promise<JmPurgeResultView> {
  const now = deps.now()
  try {
    const holds = await deps.store.taskPurgeHolds(taskId, context.scope)
    let releasedHolds = 0
    for (const hold of holds.holds) {
      await deps.platform.releaseHold(callerOf(context), hold.versionId, hold.holderId)
      releasedHolds += 1
    }
    const cleanup = await deps.platform.runCleanup(callerOf(context), 'all')
    const finished = await deps.store.finishTaskPurge({
      taskId,
      scope: context.scope,
      deletionId: deletion.id,
      userId: context.userId,
      now,
    })
    if (finished.purgedAt === null) throw new Error('purge timestamp missing')
    return {
      taskId,
      alreadyPurged: false,
      releasedHolds,
      cleanup,
      purgedAt: finished.purgedAt,
    }
  } catch {
    await deps.store
      .abortTaskPurge({
        taskId,
        scope: context.scope,
        deletionId: deletion.id,
        now: deps.now(),
      })
      .catch(() => undefined)
    throw new JmError('JM_TASK_PURGE_FAILED', '任务清理失败，请稍后重试')
  }
}

export async function purgeTask(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  input: TaskRecycleInput,
): Promise<JmPurgeResultView> {
  const safeTaskId = requireTaskId(taskId)
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const claim = await deps.store.claimTaskPurge({
      taskId: safeTaskId,
      scope: context.scope,
      userId: context.userId,
      ...(input.expectedVersion === undefined ? {} : { expectedVersion: input.expectedVersion }),
      now: deps.now(),
    })
    if (claim.kind === 'purged') return alreadyPurgedView(claim.deletion)
    if (claim.kind === 'purging') {
      const done = await waitForPurge(deps, context, safeTaskId)
      if (done) return done
      continue
    }
    return executeClaimedPurge(deps, context, safeTaskId, claim.deletion)
  }
  throw new JmError('JM_TASK_PURGE_FAILED', '任务清理失败，请稍后重试')
}
