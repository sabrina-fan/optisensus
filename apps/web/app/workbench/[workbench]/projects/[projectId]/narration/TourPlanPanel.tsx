'use client'

import { useLayoutEffect, useRef, useState } from 'react'
import { useToolOpen } from './StudioTool.tsx'
import ui from './tour-layout.module.css'
import {
  optionLabel,
  tourAreaOptions,
  tourThemeAreas,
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

type TourPlanPanelProps = {
  tour: TourEditorState
  currentTask: JmTask | null
  canWrite: boolean
  busy: boolean
  activeSegment?: number
  onSelectSegment?: (index: number) => void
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
      <TourLockNotes detail={detail} />
      <TourNoPendingNote detail={detail} />
    </>
  )
}

function outfitConflicts({ catalog, planRows }: TourEditorState) {
  return planRows.flatMap((row, index) => {
    const area = tourThemeAreas(catalog, row.theme).find((item) => item.id === row.area)
    return area?.outfits && !area.outfits.includes(row.outfit_mode) ? [index] : []
  })
}

type PlanProps = TourPlanPanelProps & { conflicts: number[] }

function actionState({ tour, busy, canWrite, currentTask, conflicts }: PlanProps) {
  const { detail } = tour
  const blocked = busy || !canWrite || currentTask?.kind !== 'tour' || !detail || tour.detailLoading
  const saveDisabled = blocked || detail.segment_count === 0 || detail.locked || conflicts.length > 0
  const optimizeDisabled = blocked || detail.pending_segments.length === 0
  return { saveDisabled, optimizeDisabled }
}

function TourPlanActions(props: PlanProps) {
  const { tour, canWrite, conflicts } = props
  const { saveDisabled, optimizeDisabled } = actionState(props)
  return (
    <>
      {conflicts.length > 0 && canWrite && !tour.detail?.locked && (
        <p role="status" className={styles.noticeError}>
          第 {conflicts.map((i) => i + 1).join('、')} 段的服装与区域不符，调整后可保存路线。
        </p>
      )}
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
      </div>
    </>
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
    <div data-testid="tour-route-plan">
      <p className={styles.selectedLine}>路线：{snapshot.route_plan.route_text}</p>
      <p className={styles.metaText}>
        风格 {snapshot.route_plan.style_title} · 产品 {snapshot.route_plan.product_title} · 停留节点{' '}
        {snapshot.route_plan.stops.join(' → ')} · 总时长 {snapshot.route_plan.total_duration} 秒
      </p>
    </div>
  )
}

function aligned({ tour, currentTask }: TourPlanPanelProps) {
  const { detail, planRows } = tour
  if (
    !currentTask ||
    currentTask.kind !== 'tour' ||
    !detail ||
    tour.detailLoading ||
    detail.task_id !== currentTask.id
  )
    return false
  const saved = currentTask.segments
  return (
    saved.length === planRows.length &&
    saved.length === detail.segment_count &&
    detail.segments.length === saved.length &&
    detail.segments.every(
      (segment, i) =>
        segment.position === i && segment.index === saved[i]?.index && segment.text === saved[i]?.text,
    )
  )
}

function Stops({
  tour,
  index,
  select,
}: {
  tour: TourEditorState
  index: number
  select: (index: number) => void
}) {
  const rail = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const node = rail.current
    const stop = node?.children[index]
    if (!node || !(stop instanceof HTMLElement)) return
    const offset = stop.offsetLeft - (node.clientWidth - stop.offsetWidth) / 2
    node.scrollLeft = offset
  }, [index])
  return (
    <div ref={rail} className={ui.stops} role="radiogroup" aria-label="选择行程段">
      {tour.planRows.map((row, i) => {
        const area = optionLabel(tourAreaOptions(tour.catalog, row.theme), row.area)
        return (
          <label key={i}>
            <input
              type="radio"
              name="tour-stop"
              aria-label={`第 ${i + 1} 段，${area}`}
              checked={i === index}
              onChange={() => select(i)}
            />
            <span>
              <b>{String(i + 1).padStart(2, '0')}</b>
              {area}
            </span>
          </label>
        )
      })}
    </div>
  )
}

function useStopNavigation(props: TourPlanPanelProps) {
  const { activeSegment, onSelectSegment, tour } = props
  const drawer = useToolOpen('tour')
  const [selection, select] = useState(0)
  const controlled = activeSegment !== undefined
  const active = controlled ? activeSegment : selection
  const choose = controlled ? onSelectSegment : select
  const navigate = drawer && (!controlled || aligned(props)) && tour.planRows[active] ? choose : undefined
  return { active, navigate }
}

function segmentInfo(detail: TourEditorState['detail'], index: number) {
  const summary = detail?.segments[index] ?? detail?.snapshot?.segments[index]
  const frozen = detail?.frozen_segments.includes(index) === true || summary?.frozen === true
  return { summary, frozen }
}

function TourPlanList(props: PlanProps) {
  const { tour, canWrite, busy, conflicts } = props
  const detail = tour.detail
  const disabled = busy || !canWrite || detail?.locked === true
  const { active, navigate } = useStopNavigation(props)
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
    <>
      {navigate && <Stops tour={tour} index={active} select={navigate} />}
      <ol className={styles.segmentList} data-testid="tour-segment-list">
        {tour.planRows.map((row, index) => {
          if (navigate && index !== active) return null
          const { summary, frozen } = segmentInfo(detail, index)
          return (
            <TourPlanSegment
              key={index}
              index={index}
              row={row}
              outfitConflict={conflicts.includes(index)}
              summary={summary}
              catalog={tour.catalog}
              settings={tour.settings}
              penultimate={index === tour.planRows.length - 2}
              frozen={frozen}
              disabled={disabled}
              onFieldChange={tour.setPlanField}
            />
          )
        })}
      </ol>
    </>
  )
}

export function TourPlanPanel(props: TourPlanPanelProps) {
  const { tour } = props
  const detail = tour.detail
  const conflicts = outfitConflicts(tour)
  const routeVersion = detail?.route_version ?? 0
  return (
    <div
      className={ui.plan}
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
      <TourPlanList conflicts={conflicts} key={props.currentTask?.id ?? 'new'} {...props} />
      <TourPlanActions conflicts={conflicts} {...props} />
      {detail && (
        <details className={ui.summary}>
          <summary>完整路线与生成状态 · {detail.segment_count} 段</summary>
          <TourPlanRoute tour={tour} />
          <TourPendingLine detail={detail} />
          <span className={styles.metaText}>
            保存会按风格、区域、动线、动作与环境声重算路线；优化只改尚未生成的片段，已生成片段与视频摘要保持原样。
          </span>
        </details>
      )}
      <TourPlanResult tour={tour} />
      {detail ? <TourHistoryPanel detail={detail} /> : null}
    </div>
  )
}
