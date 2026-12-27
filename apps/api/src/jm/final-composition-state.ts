import { compositionPolicyView, type JmCompositionPolicyView } from './composition-policy.ts'
import { classifyCompositions, compositionView, type CompositionView } from './composition-view.ts'
import { segmentStateForTask, type JmSegmentReviewsState } from './segment-views.ts'
import type { JmFinalCompositionRecord } from './composition-types.ts'
import type {
  JmSegmentConfirmationRecord,
  JmSegmentReviewRecord,
  JmSegmentVersionRecord,
} from './segment-types.ts'
import type { JmTaskRecord } from './types.ts'

type FinalCompositionsSegmentView = {
  index: number
  activeVersionId: string | null
  versionNumber: number | null
  state: string
  fileName: string | null
  sha256: string | null
  byteSize: number | null
}

export type FinalCompositionsState = {
  policy: JmCompositionPolicyView
  taskId: string
  taskStatus: JmSegmentReviewsState['taskStatus']
  ready: boolean
  blockers: JmSegmentReviewsState['blockers']
  segments: FinalCompositionsSegmentView[]
  currentCompositionId: string | null
  compositions: CompositionView[]
}

function segmentOverviewOf(
  segment: JmSegmentReviewsState['segments'][number],
  versions: readonly JmSegmentVersionRecord[],
): FinalCompositionsSegmentView {
  const active = versions.find(
    (version) => version.id === segment.activeVersionId && version.segmentIndex === segment.index,
  )
  return {
    index: segment.index,
    activeVersionId: segment.activeVersionId,
    versionNumber: segment.versionNumber,
    state: segment.state,
    fileName: active?.fileName ?? null,
    sha256: active?.sha256 ?? null,
    byteSize: active?.byteSize ?? null,
  }
}

export function finalCompositionsStateView(input: {
  task: JmTaskRecord
  versions: readonly JmSegmentVersionRecord[]
  reviews: readonly JmSegmentReviewRecord[]
  confirmations: readonly JmSegmentConfirmationRecord[]
  compositions: readonly JmFinalCompositionRecord[]
}): FinalCompositionsState {
  const segmentState = segmentStateForTask(input.task, input.versions, input.reviews, input.confirmations)
  const activeSegments = segmentState.segments.map((segment) => ({
    index: segment.index,
    versionId: segment.activeVersionId,
    versionNumber: segment.versionNumber,
  }))
  const firstVersion = activeSegments.find((item) => item.index === 0)?.versionId
  const source = input.compositions
    .flatMap((item) => item.sourceSegments)
    .find((item) => item.index === 0 && item.versionId === firstVersion)
  const classified = classifyCompositions(input.compositions, activeSegments)
  const byId = new Map(input.compositions.map((record) => [record.id, record]))
  const compositions: CompositionView[] = []
  for (const item of classified.items) {
    const record = byId.get(item.compositionId)
    if (record) compositions.push(compositionView(record, item))
  }
  return {
    policy: compositionPolicyView(source?.width),
    taskId: input.task.id,
    taskStatus: segmentState.taskStatus,
    ready: segmentState.ready,
    blockers: segmentState.blockers,
    segments: segmentState.segments.map((segment) => segmentOverviewOf(segment, input.versions)),
    currentCompositionId: classified.currentCompositionId,
    compositions,
  }
}
