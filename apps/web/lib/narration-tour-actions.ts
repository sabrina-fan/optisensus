import {
  fetchTourDetail,
  fetchTourHistory,
  optimizeTourPending,
  saveTourPlan,
  type SaveTourPlanInput,
} from './narration-tour-client.ts'
import { segmentNumbers } from './narration-tour-form.ts'
import type { TourWriteResult } from './narration-tour-results.ts'
import type { JmTourDetail, JmTourHistory, TourPacingSummary } from './narration-tour-types.ts'

function sameList(left: readonly number[], right: readonly number[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index])
}

function assertVersionReadBack(
  expected: TourWriteResult,
  detail: JmTourDetail,
  history: JmTourHistory,
): void {
  const routeVersion = expected.tour.route_version
  if (detail.route_version !== routeVersion) {
    throw new Error('带看路线回读版本不一致，请刷新后重试')
  }
  if (history.route_version !== routeVersion) {
    throw new Error('带看路线回读版本不一致，请刷新后重试')
  }
}

function assertHistoryReadBack(expected: TourWriteResult, history: JmTourHistory): void {
  const latest = history.operations[0]
  if (!latest) throw new Error('带看操作历史回读不一致，请刷新后重试')
  if (!sameList(latest.updated_segments, expected.updatedSegments)) {
    throw new Error('带看操作历史回读不一致，请刷新后重试')
  }
  if (!sameList(latest.unchanged_segments, expected.unchangedSegments)) {
    throw new Error('带看操作历史回读不一致，请刷新后重试')
  }
}

function assertSnapshotReadBack(
  expected: TourWriteResult,
  detail: JmTourDetail,
  history: JmTourHistory,
): void {
  const digest = expected.tour.snapshot?.digest
  if (!digest) return
  if (history.operations[0]?.after_snapshot?.digest !== digest) {
    throw new Error('带看路线快照回读不一致，请刷新后重试')
  }
  if (detail.snapshot?.digest !== digest) {
    throw new Error('带看路线快照回读不一致，请刷新后重试')
  }
}

export function assertTourReadBack(
  expected: TourWriteResult,
  detail: JmTourDetail,
  history: JmTourHistory,
): void {
  assertVersionReadBack(expected, detail, history)
  assertHistoryReadBack(expected, history)
  assertSnapshotReadBack(expected, detail, history)
}

async function readBackTour(
  workspaceId: string,
  projectId: string,
  taskId: string,
  result: TourWriteResult,
): Promise<TourWriteResult> {
  const [detailResult, history] = await Promise.all([
    fetchTourDetail(workspaceId, projectId, taskId),
    fetchTourHistory(workspaceId, projectId, taskId),
  ])
  assertTourReadBack(result, detailResult.tour, history)
  return { ...result, task: detailResult.task, tour: detailResult.tour }
}

export async function saveTourAndReadBack(
  workspaceId: string,
  projectId: string,
  taskId: string,
  input: SaveTourPlanInput,
): Promise<TourWriteResult> {
  const result = await saveTourPlan(workspaceId, projectId, taskId, input)
  return readBackTour(workspaceId, projectId, taskId, result)
}

export async function optimizeTourAndReadBack(
  workspaceId: string,
  projectId: string,
  taskId: string,
  expectedVersion: number,
): Promise<TourWriteResult> {
  const result = await optimizeTourPending(workspaceId, projectId, taskId, expectedVersion)
  return readBackTour(workspaceId, projectId, taskId, result)
}

export type TourNoticeKind = 'save_plan' | 'optimize_pending'

export function tourSuccessNotice(
  kind: TourNoticeKind,
  result: TourWriteResult,
  pacing: TourPacingSummary | null = result.pacing,
): string {
  const head =
    kind === 'save_plan'
      ? `带看路线已保存（v${result.task.version}）`
      : `仅优化未生成段完成（v${result.task.version}）`
  const detail = `更新 ${segmentNumbers(result.updatedSegments)}；保持原样 ${segmentNumbers(result.unchangedSegments)}；已回读核对`
  const warning = pacing?.warning.trim() ?? ''
  return warning.length > 0 ? `${head}：${detail}（${warning}）` : `${head}：${detail}`
}
