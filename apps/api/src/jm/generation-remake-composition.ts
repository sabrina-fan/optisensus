import { classifyCompositions, type CompositionClassificationItem } from './composition-view.js'
import { activeVersionFor } from './generation-plan.js'
import type {
  RemakeCompositionRelationView,
  RemakeOtherSegmentView,
  RemakeStaleSegmentView,
} from './generation-remake-types.js'
import type { JmOperationDeps, JmProjectContext } from './ops-shared.js'
import { segmentStateForTask } from './segment-views.js'
import type { JmSegmentVersionRecord } from './segment-types.js'
import type { JmTaskRecord } from './types.js'

type SegmentState = ReturnType<typeof segmentStateForTask>
type Compositions = Awaited<ReturnType<JmOperationDeps['store']['finalCompositionsForTask']>>

function segmentIndexOf(task: JmTaskRecord, position: number): number {
  const raw = task.segments[position]?.index
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 1) return raw
  return position + 1
}

function otherSegmentOf(
  task: JmTaskRecord,
  index: number,
  versions: readonly JmSegmentVersionRecord[],
): RemakeOtherSegmentView {
  const active = activeVersionFor(versions, index)
  const segmentIndex = segmentIndexOf(task, index)
  if (active === null) {
    return {
      segmentIndex,
      activeVersionId: null,
      versionNumber: null,
      sha256: null,
      fileName: null,
      byteSize: null,
      unchanged: true,
    }
  }
  return {
    segmentIndex,
    activeVersionId: active.id,
    versionNumber: active.versionNumber,
    sha256: active.sha256,
    fileName: active.fileName,
    byteSize: active.byteSize,
    unchanged: true,
  }
}

export function otherSegmentsOf(
  task: JmTaskRecord,
  position: number,
  versions: readonly JmSegmentVersionRecord[],
): RemakeOtherSegmentView[] {
  const positions = task.segments.map((_, index) => index)
  return positions.filter((index) => index !== position).map((index) => otherSegmentOf(task, index, versions))
}

export function nextVersionNumberOf(versions: readonly JmSegmentVersionRecord[], position: number): number {
  let max = 0
  for (const version of versions) {
    const sameSegment = version.segmentIndex === position
    if (sameSegment && version.versionNumber > max) max = version.versionNumber
  }
  return max + 1
}

function staleSegmentsOf(item: CompositionClassificationItem | null): RemakeStaleSegmentView[] {
  if (item === null) return []
  return item.staleSegments.map((stale) => ({
    segmentIndex: stale.index + 1,
    composedVersionNumber: stale.composedVersionNumber,
    activeVersionNumber: stale.activeVersionNumber,
  }))
}

type ActiveSegment = {
  index: number
  versionId: string | null
  versionNumber: number | null
}

function activeSegmentsBefore(segments: SegmentState['segments']): ActiveSegment[] {
  return segments.map((segment) => ({
    index: segment.index,
    versionId: segment.activeVersionId,
    versionNumber: segment.versionNumber,
  }))
}

function activeSegmentsAfter(
  activeBefore: ActiveSegment[],
  position: number,
  nextVersionNumber: number,
): ActiveSegment[] {
  return activeBefore.map((segment) => {
    if (segment.index !== position) return segment
    return {
      index: segment.index,
      versionId: `__remake_preview_next_${position}__`,
      versionNumber: nextVersionNumber,
    }
  })
}

function findCompositionItem(
  classification: ReturnType<typeof classifyCompositions>,
  compositionId: string,
): CompositionClassificationItem | null {
  const found = classification.items.find((item) => item.compositionId === compositionId)
  return found === undefined ? null : found
}

function compositionRelationOf(input: {
  position: number
  nextVersionNumber: number
  segmentState: SegmentState
  compositions: Compositions
}): RemakeCompositionRelationView | null {
  const { position, nextVersionNumber, segmentState, compositions } = input
  if (compositions.length === 0) return null
  const latest = [...compositions].sort(
    (left, right) => right.versionNumber - left.versionNumber || left.id.localeCompare(right.id),
  )[0]
  if (!latest) return null
  const activeBefore = activeSegmentsBefore(segmentState.segments)
  const before = compositionRelationSide(compositions, activeBefore, latest.id)
  const activeAfter = activeSegmentsAfter(activeBefore, position, nextVersionNumber)
  const after = compositionRelationSide(compositions, activeAfter, latest.id)
  if (before === null || after === null) return null
  return {
    latestCompositionId: latest.id,
    latestVersionNumber: latest.versionNumber,
    latestStatus: before.status,
    latestHistoricalReason: before.historicalReason,
    latestStaleSegments: staleSegmentsOf(before),
    afterStatus: after.status,
    afterHistoricalReason: after.historicalReason,
    afterStaleSegments: staleSegmentsOf(after),
    becomesHistorical: before.status === 'current' && after.status === 'historical',
  }
}

function compositionRelationSide(
  compositions: Compositions,
  active: ActiveSegment[],
  compositionId: string,
): CompositionClassificationItem | null {
  return findCompositionItem(classifyCompositions(compositions, active), compositionId)
}

export async function resolveRemakeComposition(input: {
  deps: JmOperationDeps
  context: JmProjectContext
  task: JmTaskRecord
  position: number
  nextVersionNumber: number
  versions: readonly JmSegmentVersionRecord[]
}): Promise<RemakeCompositionRelationView | null> {
  const { deps, context, task, position, nextVersionNumber, versions } = input
  const [reviews, confirmations, compositions] = await Promise.all([
    deps.store.segmentReviewsForTask(task.id, context.scope),
    deps.store.segmentConfirmationsForTask(task.id, context.scope),
    deps.store.finalCompositionsForTask(task.id, context.scope),
  ])
  if (compositions.length === 0) return null
  const segmentState = segmentStateForTask(task, versions, reviews, confirmations)
  return compositionRelationOf({ position, nextVersionNumber, segmentState, compositions })
}
