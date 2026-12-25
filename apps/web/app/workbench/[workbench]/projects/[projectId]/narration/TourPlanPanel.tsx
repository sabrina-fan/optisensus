'use client'

import {
  TOUR_LOCKED_MESSAGE,
  TOUR_NO_PENDING_MESSAGE,
  segmentNumbers,
  tourResultText,
} from '../../../../../../lib/narration-tour-form.ts'
import type { JmTask } from '../../../../../../lib/narration-types.ts'
import { TourHistoryPanel } from './TourHistoryPanel.tsx'
import { TourPlanSegment } from './TourPlanSegment.tsx'
import type { TourEditorState } from './use-tour-state.ts'
import styles from './narration.module.css'

export type TourPlanPanelProps = {
  tour: TourEditorState
  currentTask: JmTask | null
  canWrite: boolean
  busy: boolean
}

function TourReadonlyNote({ canWrite }: { canWrite: boolean }) {
  if (canWrite) return null
  return (
    <p className={styles.readonlyNote} data-testid="tour-readonly-note">
      当前角色只读，可查看带看路线、片段摘要、版本与操作历史，不能编辑或优化。
    </p>
  )
}

function TourUnsavedNote({ isTourTask }: { isTourTask: boolean }) {
  if (isTourTask) return null
  return (
    <p className={styles.metaText} data-testid="tour-plan-unsaved">
      先保存场景带看草稿并完成均衡分段，再编排和保存带看路线。
    </p>
  )
}

function TourDetailNotes({ tour }: { tour: TourEditorState }) {
  return (
    <>
      {tour.detailLoading ? (
        <p className={styles.metaText} data-testid="tour-detail-loading">
          正在读取带看路线与操作历史…
        </p>
      ) : null}
      {tour.detailError ? (
        <p className={styles.noticeError} data-testid="tour-detail-error">
          {tour.detailError}
        </p>
      ) : null}
    </>
  )
}

function TourPendingLine({ detail }: { detail: TourEditorState['detail'] }) {
  if (!detail) {
    return (
      <p className={styles.metaText} data-testid="tour-pending-summary">
        尚未读取到带看分段与生成状态。
      </p>
    )
  }
  return (
    <p
      className={styles.selectedLine}
      data-testid="tour-pending-summary"
      data-pending={detail.pending_segments.join(',')}
      data-frozen={detail.frozen_segments.join(',')}
    >
      待生成：{segmentNumbers(detail.pending_segments)}；已生成：
      {segmentNumbers(detail.frozen_segments)}
    </p>
  )
}

function TourLockNotes({ detail }: { detail: TourEditorState['detail'] }) {
  if (!detail?.locked) return null
  const hint =
    detail.pending_segments.length > 0
      ? '已生成片段保持原样，仍可仅优化尚未生成的片段。'
      : '全部分段已生成，路线与场景设置已锁定。'
  return (
    <>
      <p className={styles.readonlyNote} data-testid="tour-lock-note">
        {TOUR_LOCKED_MESSAGE}
      </p>
      <p className={styles.metaText} data-testid="tour-lock-hint">
        {hint}
      </p>
    </>
  )
}

function TourNoPendingNote({ detail }: { detail: TourEditorState['detail'] }) {
  if (!detail || detail.segment_count === 0) return null
  if (detail.pending_segments.length > 0) return null
  return (
    <p className={styles.readonlyNote} data-testid="tour-no-pending-note">
      {TOUR_NO_PENDING_MESSAGE}
    </p>
  )
}

function TourPlanStatus({
  tour,
  currentTask,
  canWrite,
}: Pick<TourPlanPanelProps, 'tour' | 'currentTask' | 'canWrite'>) {
  const detail = tour.detail
  const isTourTask = currentTask?.kind === 'tour'
  return (
    <>
      <TourReadonlyNote canWrite={canWrite} />
      <TourUnsavedNote isTourTask={isTourTask} />
      <TourDetailNotes tour={tour} />
      <TourPendingLine detail={detail} />
      <TourLockNotes detail={detail} />
      <TourNoPendingNote detail={detail} />
    </>
  )
}

function tourSaveDisabled(
  tour: TourEditorState,
  currentTask: JmTask | null,
  canWrite: boolean,
  busy: boolean,
): boolean {
  if (busy || !canWrite) return true
  if (currentTask?.kind !== 'tour') return true
  const detail = tour.detail
  if (!detail || tour.detailLoading) return true
  return detail.segment_count === 0 || detail.locked
}

function tourOptimizeDisabled(
  tour: TourEditorState,
  currentTask: JmTask | null,
  canWrite: boolean,
  busy: boolean,
): boolean {
  if (busy || !canWrite) return true
  if (currentTask?.kind !== 'tour') return true
  const detail = tour.detail
  if (!detail || tour.detailLoading) return true
  return detail.pending_segments.length === 0
}

function TourPlanActions({ tour, currentTask, canWrite, busy }: TourPlanPanelProps) {
  const saveDisabled = tourSaveDisabled(tour, currentTask, canWrite, busy)
  const optimizeDisabled = tourOptimizeDisabled(tour, currentTask, canWrite, busy)
  return (
    <div className={styles.actions}>
      <button
        className={styles.primaryButton}
        type="button"
        data-testid="tour-plan-save"
        disabled={saveDisabled}
        onClick={tour.savePlan}
      >
        保存带看路线
      </button>
      <button
        className={styles.ghostButton}
        type="button"
        data-testid="tour-optimize-pending"
        disabled={optimizeDisabled}
        onClick={tour.optimize}
      >
        仅优化未生成片段
      </button>
      <span className={styles.metaText}>
        保存会按风格、区域、动线、动作与环境声重算路线；优化只改尚未生成的片段，已生成片段与视频摘要保持原样。
      </span>
    </div>
  )
}

function TourPlanResult({ tour }: { tour: TourEditorState }) {
  const result = tour.lastResult
  if (!result) return null
  const pacing = result.pacing
  const pacingText =
    pacing && (pacing.note.trim().length > 0 || pacing.warning.trim().length > 0)
      ? ` · ${pacing.note}${pacing.warning && pacing.warning !== pacing.note ? ` ${pacing.warning}` : ''}`
      : ''
  return (
    <p
      className={styles.selectedLine}
      data-testid="tour-last-result"
      data-kind={result.kind}
      data-updated={result.updated.join(',')}
      data-unchanged={result.unchanged.join(',')}
    >
      最近操作：{tourResultText(result.kind, result.updated, result.unchanged)}
      {pacingText}
    </p>
  )
}

function TourPlanRoute({ tour }: { tour: TourEditorState }) {
  const snapshot = tour.detail?.snapshot
  if (!snapshot) return null
  return (
    <div className={styles.paceProfile} data-testid="tour-route-plan">
      <p className={styles.selectedLine}>路线：{snapshot.route_plan.route_text}</p>
      <p className={styles.metaText}>
        风格 {snapshot.route_plan.style_title} · 产品 {snapshot.route_plan.product_title} · 停留节点{' '}
        {snapshot.route_plan.stops.join(' → ')} · 总时长 {snapshot.route_plan.total_duration} 秒
      </p>
    </div>
  )
}

function TourPlanList({ tour, canWrite, busy }: TourPlanPanelProps) {
  const detail = tour.detail
  const disabled = busy || !canWrite || detail?.locked === true
  if (tour.planRows.length === 0) {
    return (
      <p className={styles.metaText} data-testid="tour-segment-empty">
        {detail
          ? '当前任务还没有分段；先保存文案并点击“均衡分段”，再编排带看路线。'
          : '保存带看草稿并完成分段后，可在这里逐段编排区域、动线、动作与声音。'}
      </p>
    )
  }
  return (
    <ol className={styles.segmentList} data-testid="tour-segment-list">
      {tour.planRows.map((row, index) => {
        const summary = detail?.segments[index] ?? detail?.snapshot?.segments[index]
        const frozen = detail?.frozen_segments.includes(index) === true || summary?.frozen === true
        return (
          <TourPlanSegment
            key={index}
            index={index}
            row={row}
            summary={summary}
            catalog={tour.catalog}
            settings={detail?.settings ?? null}
            frozen={frozen}
            disabled={disabled}
            onFieldChange={tour.setPlanField}
          />
        )
      })}
    </ol>
  )
}

export function TourPlanPanel(props: TourPlanPanelProps) {
  const { tour } = props
  const detail = tour.detail
  const routeVersion = detail?.route_version ?? 0
  return (
    <div
      className={styles.sectionBlock}
      data-testid="tour-plan-panel"
      data-locked={String(detail?.locked === true)}
      data-can-write={String(props.canWrite)}
      data-route-version={routeVersion}
    >
      <div className={styles.subHead}>
        <h3>场景带看路线与局部优化</h3>
        <span className={styles.badge} data-testid="tour-route-version">
          {detail ? `路线 v${routeVersion}` : '未规划'}
        </span>
      </div>
      <TourPlanStatus tour={tour} currentTask={props.currentTask} canWrite={props.canWrite} />
      <TourPlanRoute tour={tour} />
      <TourPlanActions {...props} />
      <TourPlanResult tour={tour} />
      <TourPlanList {...props} />
      {detail ? <TourHistoryPanel detail={detail} /> : null}
    </div>
  )
}
