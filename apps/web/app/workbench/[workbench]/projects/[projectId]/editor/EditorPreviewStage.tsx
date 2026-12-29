'use client'

import { activeReplacementAt, activeSubtitleAt } from '../../../../../../lib/editor-model.ts'
import type { EditorRevisionDetail } from '../../../../../../lib/editor-types.ts'
import type { useEditorGrants } from './use-editor-grants.ts'
import type { useEditorPreview } from './use-editor-preview.ts'
import room from './room.module.css'
import styles from './editor-preview.module.css'

type PreviewState = ReturnType<typeof useEditorPreview>
type GrantState = ReturnType<typeof useEditorGrants>

function stageStyle(width: number, height: number): { aspectRatio: string; maxWidth: string } {
  return {
    aspectRatio: `${width} / ${height}`,
    maxWidth: `min(100%, calc(100cqh * ${width} / ${height}))`,
  }
}

function ReplacementOverlay({
  detail,
  frame,
  urlOf,
}: {
  detail: EditorRevisionDetail
  frame: number
  urlOf: GrantState['urlOf']
}) {
  const replacement = activeReplacementAt(detail.snapshot, frame)
  if (!replacement) return null
  const url = urlOf(replacement.asset.assetId, replacement.asset.versionId)
  return (
    <div
      className={styles.overlay}
      data-testid="editor-preview-overlay"
      data-asset-id={replacement.asset.assetId}
      data-from-frame={replacement.fromFrame}
      data-to-frame={replacement.toFrame}
    >
      {url ? (
        replacement.asset.kind === 'image' ? (
          <img
            className={styles.overlayMedia}
            src={url}
            alt={`替换素材 ${replacement.asset.name}`}
            data-testid="editor-preview-replacement-image"
          />
        ) : (
          <video
            className={styles.overlayMedia}
            src={url}
            muted
            autoPlay
            loop
            playsInline
            data-testid="editor-preview-replacement-video"
          />
        )
      ) : (
        <span className={styles.overlayPending} data-testid="editor-preview-overlay-pending">
          正在加载替换素材…
        </span>
      )}
      <span className={styles.overlayBadge}>
        替换 {replacement.fromFrame}-{replacement.toFrame} 帧 · {replacement.asset.name}
      </span>
    </div>
  )
}

function SubtitleOverlay({ detail, frame }: { detail: EditorRevisionDetail; frame: number }) {
  const subtitle = activeSubtitleAt(detail.snapshot, frame)
  if (!subtitle) return null
  return (
    <div
      className={styles.subtitleOverlay}
      data-testid="editor-preview-subtitle"
      data-from-frame={subtitle.fromFrame}
      data-to-frame={subtitle.toFrame}
    >
      {subtitle.text}
    </div>
  )
}

export function EditorPreviewStage({
  detail,
  preview,
  grants,
}: {
  detail: EditorRevisionDetail
  preview: PreviewState
  grants: GrantState
}) {
  const { width, height } = detail.preview
  return (
    <div className={room.screen}>
      <div
        className={styles.stage}
        style={stageStyle(width, height)}
        data-testid="editor-preview-stage"
        data-tall={width / height <= 0.6}
        data-frame={preview.currentFrame}
        data-revision={detail.revision}
      >
        {preview.ready ? (
          <>
            <video
              ref={preview.videoRef}
              className={styles.video}
              data-testid="editor-preview-video"
              data-src={preview.playbackUrl}
              data-metadata={preview.metadataReady ? 'true' : 'false'}
              src={preview.playbackUrl}
              controls
              playsInline
              preload="metadata"
              onLoadedMetadata={preview.onLoadedMetadata}
              onTimeUpdate={(event) => preview.onTimeUpdate(event.currentTarget.currentTime)}
            />
            <ReplacementOverlay detail={detail} frame={preview.currentFrame} urlOf={grants.urlOf} />
            <SubtitleOverlay detail={detail} frame={preview.currentFrame} />
          </>
        ) : (
          <div className={styles.stageEmpty} data-testid="editor-preview-placeholder">
            {preview.status === 'pending' ? '代理生成中，请稍后重试。' : '尚未生成预览代理。'}
          </div>
        )}
      </div>
    </div>
  )
}
