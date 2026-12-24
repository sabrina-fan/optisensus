'use client'

import { FormMessage } from '@optisensus/ui'
import { segmentDescription, segmentKindLabel, secondsLabel } from '../../../../../../lib/editor-model.ts'
import type { EditorPreview, EditorRevisionDetail } from '../../../../../../lib/editor-types.ts'
import { EditorPreviewStage } from './EditorPreviewStage.tsx'
import { useEditorGrants } from './use-editor-grants.ts'
import { useEditorPreview } from './use-editor-preview.ts'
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
    <div className={styles.panelHead}>
      <div>
        <p className={styles.eyebrow}>预览与核对</p>
        <h2 data-testid="editor-preview-title">
          修订 {detail.revision} · {detail.summary.description}
        </h2>
        <p className={styles.note}>
          片段计划 {detail.preview.segments.length} 段 · 字幕 {detail.preview.subtitles.length} 条 · 时长{' '}
          {secondsLabel(detail.preview.durationSeconds)} · {detail.preview.width}×{detail.preview.height} @{' '}
          {detail.preview.fps}fps
        </p>
      </div>
      <div className={styles.headActions}>
        <span className={styles.badge} data-testid="editor-preview-revision" data-revision={detail.revision}>
          修订 {detail.revision}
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
          {source.asset.name} · 版本 {source.asset.versionId} · {source.width}×{source.height} · {source.fps}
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
          {audio.preserved ? '保留原音轨' : '原音轨未保留'} · {audio.fileName} · 版本 {audio.versionId}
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

export function EditorPreviewPanel({
  assetsBase,
  detail,
  latestRevision,
  canWrite,
  busy,
  onViewLatest,
}: {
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
    <section className={styles.panel} data-testid="editor-preview-panel">
      <PreviewHeader
        detail={detail}
        latestRevision={latestRevision}
        busy={busy}
        onViewLatest={onViewLatest}
      />
      <div className={styles.previewStatus} data-testid="editor-preview-status" data-state={preview.status}>
        <span>预览代理：{preview.status}</span>
        <button
          type="button"
          className="os-button os-button--ghost"
          disabled={!canWrite || preview.busy}
          data-testid="editor-preview-ensure"
          onClick={preview.ensure}
        >
          {preview.busy ? '生成中…' : '生成或复用预览代理'}
        </button>
      </div>
      <PreviewNotices preview={preview} grants={grants} canWrite={canWrite} />
      <EditorPreviewStage detail={detail} preview={preview} grants={grants} />
      <PreviewWarnings warnings={preview.warnings} />
      <div className={styles.previewColumns}>
        <div className={styles.column}>
          <AudioAndSource detail={detail} />
        </div>
        <div className={styles.column}>
          <SegmentList preview={detail.preview} />
        </div>
      </div>
    </section>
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
