'use client'

import { FormMessage } from '@optisensus/ui'
import type { ManuscriptPreviewSegment } from '../../../../../../lib/manuscript-types.ts'
import type { ManuscriptWorkspaceState } from './use-manuscript-workspace.ts'
import styles from './manuscript.module.css'

function secondsText(frames: number, fps: number): string {
  const value = Math.round((frames / fps) * 1000) / 1000
  return `${value}s`
}

function segmentText(segment: ManuscriptPreviewSegment, fps: number): string {
  const start = secondsText(segment.fromFrame, fps)
  const end = secondsText(segment.toFrame, fps)
  if (segment.kind === 'source') {
    return `原片 · 第 ${segment.fromFrame}–${segment.toFrame} 帧（${start}–${end}）`
  }
  return `插图「${segment.label}」· ${segment.assetName ?? '未命名素材'} · 第 ${segment.fromFrame}–${segment.toFrame} 帧（${start}–${end}）`
}

function PreviewSegments({ segments, fps }: { segments: readonly ManuscriptPreviewSegment[]; fps: number }) {
  return (
    <ol className={styles.previewList} data-testid="manuscript-plan-segments">
      {segments.map((segment, index) => (
        <li
          key={`${index}-${segment.kind}-${segment.fromFrame}`}
          className={segment.kind === 'insertion' ? styles.segmentInsertion : styles.segment}
          data-testid="manuscript-preview-segment"
          data-kind={segment.kind}
          data-from-frame={segment.fromFrame}
          data-to-frame={segment.toFrame}
          {...(segment.kind === 'insertion'
            ? { 'data-asset-id': segment.assetId, 'data-label': segment.label }
            : {})}
        >
          {segmentText(segment, fps)}
        </li>
      ))}
    </ol>
  )
}

export function ManuscriptPlanPreview({ state }: { state: ManuscriptWorkspaceState }) {
  const plan = state.planPreview
  const timeline = state.timeline
  return (
    <section className={styles.panel} data-testid="manuscript-plan-preview">
      <div className={styles.panelHead}>
        <div>
          <p className={styles.eyebrow}>实时落点预览</p>
          <h2>原片与插图帧顺序</h2>
        </div>
        {timeline ? (
          <span className={styles.badge} data-testid="manuscript-plan-timeline">
            {timeline.fps} fps · {timeline.frameCount} 帧
          </span>
        ) : null}
      </div>
      {plan?.error ? (
        <FormMessage kind="error" testId="manuscript-plan-error">
          {plan.error}
        </FormMessage>
      ) : null}
      {plan && !plan.error ? (
        <>
          {plan.insertions.length > 0 ? (
            <div className={styles.chipRow} data-testid="manuscript-plan-hits">
              {plan.insertions.map((item) => (
                <span
                  key={item.key}
                  className={styles.frameChip}
                  data-testid="manuscript-insertion-hit"
                  data-start-frame={item.startFrame}
                  data-end-frame={item.endFrame}
                >
                  起点帧 {item.startFrame} · 结束帧 {item.endFrame} · {item.label}
                </span>
              ))}
            </div>
          ) : null}
          <PreviewSegments segments={plan.segments} fps={timeline?.fps ?? 1} />
        </>
      ) : null}
    </section>
  )
}
