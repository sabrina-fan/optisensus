'use client'

import { FormMessage } from '@optisensus/ui'
import {
  pauseIntervalLabel,
  pauseTrimSummaryLabel,
  segmentDescription,
  segmentKindLabel,
  secondsLabel,
  subtitlePositionText,
} from '../../../../../../lib/editor-model.ts'
import type {
  EditorPauseTrimSummary,
  EditorPreview,
  EditorRevisionDetail,
  EditorSummarySubtitle,
} from '../../../../../../lib/editor-types.ts'
import { TimelineAssets, EditorTimeline, type TimelineTools } from './EditorTimeline.tsx'
import { EditorPreviewStage } from './EditorPreviewStage.tsx'
import { useEditorGrants } from './use-editor-grants.ts'
import { useEditorPreview } from './use-editor-preview.ts'
import room from './room.module.css'
import styles from './editor.module.css'

function PreviewHeader({
  detail,
  latestRevision,
  busy,
  onViewLatest,
}: {
  detail: EditorRevisionDetail
  latestRevision: number | null
  busy: boolean
  onViewLatest: () => void
}) {
  const history = latestRevision !== null && detail.revision !== latestRevision
  return (
    <div className={room.info}>
      <h2 data-testid="editor-preview-title" title={detail.summary.description}>
        修订 {detail.revision} · {detail.summary.description}
      </h2>
      <small>
        {secondsLabel(detail.preview.durationSeconds)} · {detail.preview.width}×{detail.preview.height}
      </small>
      <div className={styles.headActions}>
        <span
          className={styles.badge}
          data-current={!history}
          data-testid="editor-preview-revision"
          data-revision={detail.revision}
        >
          {history ? '历史' : '当前'}
        </span>
        {history ? (
          <button
            type="button"
            className="os-button os-button--ghost"
            disabled={busy}
            data-testid="editor-view-latest"
            onClick={onViewLatest}
          >
            回到最新修订
          </button>
        ) : null}
      </div>
    </div>
  )
}

function AudioAndSource({ detail }: { detail: EditorRevisionDetail }) {
  const { source, audio } = detail.snapshot
  return (
    <dl className={styles.inspectList}>
      <div>
        <dt>源素材</dt>
        <dd data-testid="editor-preview-source" data-asset-id={source.asset.assetId}>
          {source.asset.name} · {source.width}×{source.height} · {source.fps}
          fps · {source.frameCount} 帧
        </dd>
      </div>
      <div>
        <dt>原音轨</dt>
        <dd
          data-testid="editor-audio-track"
          data-preserved={String(audio.preserved)}
          data-asset-id={audio.assetId}
          data-version-id={audio.versionId}
        >
          {audio.preserved ? '保留原音轨' : '原音轨未保留'} · {audio.fileName}
        </dd>
      </div>
    </dl>
  )
}

function SegmentList({ preview }: { preview: EditorPreview }) {
  return (
    <div className={styles.listBlock}>
      <span className={styles.fieldLabel}>预览片段计划（按时间线顺序）</span>
      <ol className={styles.segmentList} data-testid="editor-preview-segments">
        {preview.segments.map((segment, index) => (
          <li
            key={`${segment.kind}-${segment.fromFrame}-${index}`}
            className={styles.segmentItem}
            data-testid="editor-preview-segment"
            data-kind={segment.kind}
            data-from-frame={segment.fromFrame}
            data-to-frame={segment.toFrame}
            data-asset-id={segment.asset.assetId}
          >
            <span className={styles.segmentTag} data-kind={segment.kind}>
              {segmentKindLabel(segment.kind)}
            </span>
            <span>{segmentDescription(segment)}</span>
          </li>
        ))}
      </ol>
    </div>
  )
}

function pauseSummaryOf(preview: EditorPreview): EditorPauseTrimSummary {
  if (preview.pauseTrim) return preview.pauseTrim
  return {
    enabled: false,
    appliedCutCount: 0,
    removedFrames: 0,
    sourceFrameCount: preview.frameCount,
    outputFrameCount: preview.frameCount,
    sourceDurationSeconds: preview.durationSeconds,
    outputDurationSeconds: preview.durationSeconds,
    cuts: [],
  }
}

function PausePreview({ preview }: { preview: EditorPreview }) {
  const pause = pauseSummaryOf(preview)
  return (
    <div
      className={styles.listBlock}
      data-testid="editor-preview-pause-trim"
      data-enabled={String(pause.enabled)}
    >
      <span className={styles.fieldLabel}>停顿剪辑结果</span>
      <p className={styles.pauseSummary} data-testid="editor-preview-pause-summary">
        {pauseTrimSummaryLabel(pause)}
      </p>
      {pause.enabled && pause.cuts.length === 0 ? (
        <p className={styles.emptyNote} data-testid="editor-preview-pause-waiting">
          尚无已确认的停顿剪辑点，当前修订保留全片。
        </p>
      ) : null}
      {pause.cuts.length > 0 ? (
        <ul className={styles.pauseCuts} data-testid="editor-preview-pause-cuts">
          {pause.cuts.map((cut, index) => (
            <li
              key={cut.id}
              className={styles.pauseCut}
              data-testid="editor-preview-pause-cut"
              data-id={cut.id}
              data-from-frame={cut.fromFrame}
              data-to-frame={cut.toFrame}
              data-output-from-frame={cut.outputFromFrame}
              data-output-to-frame={cut.outputToFrame}
              data-removed-frames={cut.removedFrames}
            >
              <strong>
                切点 #{index + 1} · 源 {cut.fromFrame}–{cut.toFrame} 帧 → 输出 {cut.outputFromFrame}–
                {cut.outputToFrame} 帧
              </strong>
              <span className={styles.historyMeta}>
                移除 {cut.removedFrames} 帧（
                {pauseIntervalLabel({ beginMs: cut.cutStartMs, endMs: cut.cutEndMs })}）· 静音{' '}
                {pauseIntervalLabel({ beginMs: cut.silenceStartMs, endMs: cut.silenceEndMs })} · 保留原音轨
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}

function SubtitlePositionList({
  subtitles,
}: {
  subtitles: readonly (EditorSummarySubtitle & { id: string })[]
}) {
  if (subtitles.length === 0) return null
  return (
    <div className={styles.listBlock}>
      <span className={styles.fieldLabel}>字幕位置（源帧与输出帧映射）</span>
      <ul className={styles.rows} data-testid="editor-preview-subtitles">
        {subtitles.map((subtitle) => (
          <li
            key={subtitle.id}
            className={styles.pauseCut}
            data-testid="editor-preview-subtitle-position"
            data-id={subtitle.id}
            data-from-frame={subtitle.fromFrame}
            data-to-frame={subtitle.toFrame}
            data-output-from-frame={subtitle.outputFromFrame ?? ''}
            data-output-to-frame={subtitle.outputToFrame ?? ''}
          >
            <strong>{subtitle.text}</strong>
            <span className={styles.historyMeta}>{subtitlePositionText(subtitle)}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

export function EditorPreviewPanel({
  children,
  tools,
  assetsBase,
  detail,
  latestRevision,
  canWrite,
  busy,
  onViewLatest,
}: {
  children: React.ReactNode
  tools: TimelineTools | undefined
  assetsBase: string
  detail: EditorRevisionDetail
  latestRevision: number | null
  canWrite: boolean
  busy: boolean
  onViewLatest: () => void
}) {
  const preview = useEditorPreview(assetsBase, detail, canWrite)
  const grants = useEditorGrants(assetsBase, detail)
  return (
    <div className={room.cutroom}>
      <div className={room.desk}>
        <TimelineAssets base={assetsBase} tools={tools} detail={detail} preview={preview} />
        <section className={room.monitor} data-testid="editor-preview-panel">
          <EditorPreviewStage detail={detail} preview={preview} grants={grants} />
          <div className={room.strip}>
            <PreviewHeader
              detail={detail}
              latestRevision={latestRevision}
              busy={busy}
              onViewLatest={onViewLatest}
            />
            <div className={room.proxy} data-testid="editor-preview-status" data-state={preview.status}>
              <button
                type="button"
                className="os-button os-button--ghost"
                disabled={!canWrite || preview.busy}
                data-testid="editor-preview-ensure"
                onClick={preview.ensure}
              >
                {preview.busy ? '生成中…' : preview.ready ? '刷新预览' : '生成预览'}
              </button>
            </div>
          </div>
          <PreviewNotices preview={preview} grants={grants} canWrite={canWrite} />
        </section>
        {children}
      </div>
      <EditorTimeline key={detail.revision} detail={detail} preview={preview} tools={tools} />
      <PreviewWarnings warnings={preview.warnings} />
    </div>
  )
}

function PreviewNotices({
  preview,
  grants,
  canWrite,
}: {
  preview: ReturnType<typeof useEditorPreview>
  grants: ReturnType<typeof useEditorGrants>
  canWrite: boolean
}) {
  return (
    <>
      {preview.error ? (
        <FormMessage kind="error" testId="editor-preview-error">
          {preview.error}
        </FormMessage>
      ) : null}
      {grants.error ? (
        <FormMessage kind="error" testId="editor-preview-grant-error">
          {grants.error}
        </FormMessage>
      ) : null}
      {!canWrite ? (
        <p className={styles.note} data-testid="editor-preview-readonly">
          只读权限：可查看历史修订摘要与片段计划；生成预览代理需要可写成员。
        </p>
      ) : null}
    </>
  )
}

function PreviewWarnings({ warnings }: { warnings: readonly string[] }) {
  if (warnings.length === 0) return null
  return (
    <ul className={styles.warnings} data-testid="editor-preview-warnings">
      {warnings.map((warning) => (
        <li key={warning}>{warning}</li>
      ))}
    </ul>
  )
}

export function EditorInspection({ detail }: { detail: EditorRevisionDetail }) {
  return (
    <details className={room.inspection}>
      <summary>片段计划与音轨核对 · {detail.preview.segments.length} 段</summary>
      <p>
        {detail.summary.description} · {secondsLabel(detail.preview.durationSeconds)} · {detail.preview.width}
        ×{detail.preview.height}
      </p>
      <div className={styles.previewColumns}>
        <AudioAndSource detail={detail} />
        <SegmentList preview={detail.preview} />
      </div>
      <PausePreview preview={detail.preview} />
      <SubtitlePositionList subtitles={detail.preview.subtitles} />
    </details>
  )
}
