'use client'

import type { JmTailFrameView } from '../../../../../../lib/narration-types.ts'
import styles from './narration.module.css'

type TailFrameSectionProps = {
  tailFrame: JmTailFrameView
  previewUrl: string | null
  disabled: boolean
  onUploadFirstSegment: (file: File) => void
  onExtractTailFrame: () => void
}

function statusLabelOf(tailFrame: JmTailFrameView): string {
  if (tailFrame.cache_ready) return '缓存有效'
  return tailFrame.source ? '待提取' : '未绑定首段'
}

function sourceSummaryOf(source: JmTailFrameView['source']): string {
  if (!source) return '请上传至少 720×1280 的首段视频，用于提取后续段复用的同尺寸 PNG 尾帧。'
  return `首段视频：${source.file_name} · ${source.width}×${source.height} · 摘要 ${source.sha256.slice(0, 12)}`
}

function TailFrameCachePreview({
  cache,
  previewUrl,
}: {
  cache: NonNullable<JmTailFrameView['cache']>
  previewUrl: string | null
}) {
  return (
    <div className={styles.tailFramePreview} data-testid="narration-tail-frame-cache">
      <p className={styles.selectedLine}>
        已缓存 PNG：{cache.width}×{cache.height} · {cache.byte_size} 字节 · PTS {cache.actual_pts}（时基{' '}
        {cache.time_base_numerator}/{cache.time_base_denominator}）· 摘要 {cache.image_sha256.slice(0, 12)}
      </p>
      {previewUrl ? (
        <img
          className={styles.tailFrameImage}
          data-testid="narration-tail-frame-image"
          src={previewUrl}
          alt={`第一段尾帧 ${cache.width}×${cache.height} PNG`}
        />
      ) : null}
    </div>
  )
}

export function NarrationTailFrameSection({
  tailFrame,
  previewUrl,
  disabled,
  onUploadFirstSegment,
  onExtractTailFrame,
}: TailFrameSectionProps) {
  const { source, cache } = tailFrame
  return (
    <div className={styles.promptSubCard} data-testid="narration-tail-frame-section">
      <div className={styles.subHead}>
        <h4>第一段同尺寸 PNG 尾帧缓存</h4>
        <span
          className={tailFrame.cache_ready ? styles.okBadge : styles.badge}
          data-testid="narration-tail-frame-status"
        >
          {statusLabelOf(tailFrame)}
        </span>
      </div>
      <p className={styles.metaText} data-testid="narration-tail-frame-source">
        {sourceSummaryOf(source)}
      </p>
      {tailFrame.invalidation_reason && !tailFrame.cache_ready ? (
        <p className={styles.noticeError} data-testid="narration-tail-frame-invalidated">
          {tailFrame.invalidation_reason}
        </p>
      ) : null}
      <p className={styles.metaText}>
        已在“复核片段”导入或更换首段？在第 1 段选择“绑定当前首段并提取尾帧”，无需重新上传。
      </p>
      <div className={styles.actions}>
        <label className={styles.ghostButton}>
          上传/更换首段视频
          <input
            type="file"
            accept="video/mp4,video/quicktime,video/webm,video/x-matroska"
            data-testid="narration-first-segment-input"
            disabled={disabled}
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file) onUploadFirstSegment(file)
            }}
          />
        </label>
        <button
          className={styles.ghostButton}
          type="button"
          data-testid="narration-extract-tail-frame"
          disabled={disabled || !source}
          onClick={onExtractTailFrame}
        >
          {tailFrame.cache_ready ? '复核/复用尾帧' : '提取首段 PNG 尾帧'}
        </button>
      </div>
      {cache ? <TailFrameCachePreview cache={cache} previewUrl={previewUrl} /> : null}
    </div>
  )
}
