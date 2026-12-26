import { randomUUID } from 'node:crypto'
import { callerOf, requireReferenceTask, type JmOperationDeps, type JmProjectContext } from './ops-shared.js'
import type { AppearanceCopyInput } from './reference-input.js'
import type { JmCreateAppearanceCopyStoreInput } from './reference-types.js'
import type { JmTaskRecord } from './types.js'
import {
  acquireHolds,
  appearanceCopyRecordInput,
  appearanceCopyReferences,
  appearanceCopyTaskInput,
  assertCopyAllowed,
  copySegmentsOf,
  holdsOf,
  mediaSeedsOf,
  releaseHolds,
  selectCopyReferences,
  styleOf,
  tourCopyOf,
} from './appearance-copy-helpers.js'

export async function copyAppearance(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  input: AppearanceCopyInput,
): Promise<JmTaskRecord> {
  const task = await requireReferenceTask(deps.store, taskId, context.scope)
  assertCopyAllowed(task, input)
  const nowDate = deps.now()
  const nowIso = nowDate.toISOString()
  const caller = callerOf(context)
  const references = await deps.store.taskReferences(task.id, context.scope)
  const active = references.filter((entry) => entry.status === 'active')
  const selected = await selectCopyReferences(deps, caller, active)
  const style = styleOf(task, input)
  const newTaskId = `jmt_${randomUUID()}`
  const copySegments = copySegmentsOf({ ...task, id: newTaskId }, input, style, selected.skipped)
  const copies = appearanceCopyReferences(task, selected.copied, nowIso)
  const sourceMedia = await deps.store.taskMediaFor(task.id, context.scope)
  const media = mediaSeedsOf(sourceMedia, newTaskId)
  const acquired = await acquireHolds(deps, caller, holdsOf(copies, media))
  const changedPositions = new Set(input.segmentOutfits.map((outfit) => outfit.index - 1))
  const tour = tourCopyOf({ task, context, copySegments, newTaskId })
  const storeInput: JmCreateAppearanceCopyStoreInput = {
    task: appearanceCopyTaskInput({
      task,
      context,
      request: input,
      style,
      copySegments,
      tour,
      newTaskId,
      nowDate,
    }),
    references: copies.seeds,
    media,
    copy: appearanceCopyRecordInput({
      task,
      context,
      newTaskId,
      references: copies,
      changedPositions,
      nowDate,
    }),
  }
  try {
    const created = await deps.store.createAppearanceCopy(storeInput)
    return created.task
  } catch (error) {
    await releaseHolds(deps, caller, acquired)
    throw error
  }
}
