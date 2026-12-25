import { JmError } from './errors.ts'
import { requireTask, type JmOperationDeps, type JmProjectContext } from './ops-shared.ts'
import { segmentStateForTask, type JmSegmentReviewsState } from './segment-views.ts'
import type {
  JmSegmentConfirmationRecord,
  JmSegmentReviewRecord,
  JmSegmentVersionRecord,
} from './segment-types.ts'
import type { JmTaskRecord } from './types.ts'

export type SegmentStateBundle = {
  task: JmTaskRecord
  versions: JmSegmentVersionRecord[]
  reviews: JmSegmentReviewRecord[]
  confirmations: JmSegmentConfirmationRecord[]
  state: JmSegmentReviewsState
}

export function requireSegmentIndex(task: JmTaskRecord, index: number): void {
  if (index < 0 || index >= task.segments.length) {
    throw new JmError('JM_SEGMENT_NOT_FOUND', '片段不存在或无权访问')
  }
}

export async function loadBundle(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
): Promise<SegmentStateBundle> {
  const task = await requireTask(deps.store, taskId, context.scope)
  const [versions, reviews, confirmations] = await Promise.all([
    deps.store.segmentVersionsForTask(taskId, context.scope),
    deps.store.segmentReviewsForTask(taskId, context.scope),
    deps.store.segmentConfirmationsForTask(taskId, context.scope),
  ])
  return {
    task,
    versions,
    reviews,
    confirmations,
    state: segmentStateForTask(task, versions, reviews, confirmations),
  }
}

export async function reloadState(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
): Promise<JmSegmentReviewsState> {
  return (await loadBundle(deps, context, taskId)).state
}
