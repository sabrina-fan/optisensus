'use client'

import { useLayerVideo, layerAttributes, type LayerItem } from './use-layer-video.ts'
import { activeReplacementsAt, activeSubtitleAt } from '../../../../../../lib/editor-model.ts'
import type { EditorRevisionDetail } from '../../../../../../lib/editor-types.ts'
import type { useEditorGrants } from './use-editor-grants.ts'
import type { useEditorPreview } from './use-editor-preview.ts'
import { PreviewScreen } from './PreviewScreen.tsx'
import styles from './editor-preview.module.css'

type GrantState = ReturnType<typeof useEditorGrants>

function stageStyle(width: number, height: number): { aspectRatio: string; maxWidth: string } {
  return {
    aspectRatio: `${width} / ${height}`,
    maxWidth: `min(100%, calc(100cqh * ${width} / ${height}))`,
  }
}

function ReplacementOverlay({
  item,
  frame,
  urlOf,
}: {
  item: LayerItem
  frame: number
  urlOf: GrantState['urlOf']
}) {
  const { replacement } = item
  const video = useLayerVideo(replacement, frame, item.fps)
  const url = urlOf(replacement.asset.assetId, replacement.asset.versionId)
  return (
    <div
      className={styles.overlay}
      {...layerAttributes(item.layer, replacement)}
      data-testid="editor-preview-overlay"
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
            data-source-in={replacement.sourceIn ?? ''}
            data-source-frames={replacement.sourceFrames ?? ''}
            data-end-mode={replacement.endMode ?? ''}
            muted
            {...video}
            playsInline
            data-testid="editor-preview-replacement-video"
          />
        )
      ) : (
        <span className={styles.overlayPending} data-testid="editor-preview-overlay-pending">
          正在加载替换素材…
        </span>
      )}
      {item.badge && <ReplacementBadge replacement={replacement} />}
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
  preview: ReturnType<typeof useEditorPreview>
  grants: GrantState
}) {
  const { width, height } = detail.preview
  return (
    <PreviewScreen ready={preview.ready}>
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
              controlsList="nofullscreen"
              playsInline
              preload="metadata"
              onLoadedMetadata={preview.onLoadedMetadata}
              onTimeUpdate={(event) => preview.onTimeUpdate(event.currentTarget.currentTime)}
            />
            {orderedLayers(detail, preview.currentFrame).map((item) => (
              <ReplacementOverlay
                key={item.key}
                item={item}
                frame={preview.currentFrame}
                urlOf={grants.urlOf}
              />
            ))}
            <SubtitleOverlay detail={detail} frame={preview.currentFrame} />
          </>
        ) : (
          <div className={styles.stageEmpty} data-testid="editor-preview-placeholder">
            {preview.status === 'pending' ? '代理生成中，请稍后重试。' : '尚未生成预览代理。'}
          </div>
        )}
      </div>
    </PreviewScreen>
  )
}

function orderedLayers(detail: EditorRevisionDetail, frame: number) {
  const layerByKey = new Map(
    (detail.layers ?? []).map((layer) => [`${layer.nodeId}/${layer.instance}`, layer] as const),
  )
  const replacements = activeReplacementsAt(detail.snapshot, frame).sort(
    (left, right) =>
      (layerByKey.get(`${left.nodeId}/${left.instance}`)?.zIndex ?? 0) -
      (layerByKey.get(`${right.nodeId}/${right.instance}`)?.zIndex ?? 0),
  )
  return replacements.map((replacement) => {
    const layer = layerByKey.get(`${replacement.nodeId}/${replacement.instance}`)
    if (!layer) throw new Error('未知图层，无法预览')
    return {
      layer,
      replacement,
      fps: detail.snapshot.source.fps,
      badge: replacements.length === 1 && layer.zIndex === 0,
      key: `${layer.zIndex}:${replacement.asset.versionId}:${replacement.fromFrame}`,
    }
  })
}

function ReplacementBadge({ replacement }: Pick<LayerItem, 'replacement'>) {
  return (
    <span className={styles.overlayBadge}>
      替换 {replacement.fromFrame}-{replacement.toFrame} 帧 · {replacement.asset.name}
    </span>
  )
}
