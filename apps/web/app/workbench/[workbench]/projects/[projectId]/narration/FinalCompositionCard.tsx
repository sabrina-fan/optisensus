'use client'

import type {
  JmFinalCompositionSource,
  JmFinalCompositionStaleSegment,
  JmFinalCompositionView,
} from '../../../../../../lib/jm-final-types.ts'
import type { FinalCompositionPreview } from './use-final-composition.ts'
import styles from './final-composition.module.css'

type FinalCompositionCardProps = {
  composition: JmFinalCompositionView
  action: string | null
  preview: FinalCompositionPreview | null
  onPreview: () => void
  onDownload: () => void
}

function badgeClassOf(composition: JmFinalCompositionView): string | undefined {
  return composition.isCurrent ? styles.badgeOk : styles.badgeMuted
}

function CardBadges({ composition }: { composition: JmFinalCompositionView }) {
  return (
    <span className={styles.badges}>
      <span
        className={badgeClassOf(composition)}
        data-testid="final-composition-status"
        data-status={composition.status}
      >
        {composition.statusLabel}
      </span>
      {composition.historicalReasonLabel ? (
        <span className={styles.badgeWarning} data-testid="final-composition-reason">
          {composition.historicalReasonLabel}
        </span>
      ) : null}
    </span>
  )
}

function CardHead({ composition }: { composition: JmFinalCompositionView }) {
  return (
    <div className={styles.cardHead}>
      <div>
        <h3 data-testid="final-composition-title">成片 v{composition.versionNumber}</h3>
        <p className={styles.metaText}>合成时间：{composition.createdAt}</p>
      </div>
      <CardBadges composition={composition} />
    </div>
  )
}

function staleLine(stale: JmFinalCompositionStaleSegment): string {
  const active = stale.activeVersionNumber === null ? '无' : `v${stale.activeVersionNumber}`
  return `第${stale.index + 1}段：成片使用 v${stale.composedVersionNumber}（当前 ${active}）`
}

function StaleSegments({ composition }: { composition: JmFinalCompositionView }) {
  if (composition.staleSegments.length === 0) return null
  return (
    <div className={styles.staleBox} data-testid="final-stale-segments">
      <span>成片所依据的片段已变化，当前不再是最新成片：</span>
      <ul>
        {composition.staleSegments.map((stale) => (
          <li key={stale.index} data-testid={`final-stale-segment-${stale.index}`}>
            {staleLine(stale)}
          </li>
        ))}
      </ul>
    </div>
  )
}

function OutputLines({ composition }: { composition: JmFinalCompositionView }) {
  const output = composition.output
  return (
    <div data-testid="final-composition-output">
      <p className={styles.detailLine}>文件：{output.fileName}</p>
      <p className={styles.detailLine}>
        总时长 {output.durationSeconds.toFixed(1)} 秒 · {output.frameCount} 帧 · {output.width}×
        {output.height} · {output.fps}fps · {output.videoCodec}/{output.pixelFormat} · {output.audioCodec}{' '}
        {output.audioSampleRate}Hz/{output.audioChannels} 声道
      </p>
    </div>
  )
}

function sourceLine(source: JmFinalCompositionSource): string {
  return `第${source.index + 1}段 来源 v${source.versionNumber}（${source.fileName} · ${source.durationSeconds.toFixed(1)} 秒）`
}

function SourceList({ composition }: { composition: JmFinalCompositionView }) {
  return (
    <ul className={styles.subList} data-testid="final-source-list">
      {composition.sourceSegments.map((source) => (
        <li key={source.index} data-testid={`final-source-segment-${source.index}`}>
          {sourceLine(source)}
        </li>
      ))}
    </ul>
  )
}

function AssetArchiveLines({ composition }: { composition: JmFinalCompositionView }) {
  const { asset, archive, license } = composition
  return (
    <>
      <p className={styles.detailLine} data-testid="final-asset-info">
        项目资产：{asset.name}（{asset.category} / {asset.purpose}）
      </p>
      <p className={styles.detailLine} data-testid="final-archive-info">
        归档：{archive.archiveKey} · {archive.archiveDate} · 状态 {archive.status}
      </p>
      <p className={styles.detailLine} data-testid="final-license-info">
        许可：{license.watermarkMode === 'preserve' ? '已确认素材使用授权 · 保留原片标识' : license.provider}{' '}
        · 官方无水印{license.officialWatermarkFree ? '已确认' : '未确认'} · delogo 擦除
        {license.watermarkErase ? '已启用' : '未启用'}
      </p>
    </>
  )
}

function CardActions({
  composition,
  action,
  onPreview,
  onDownload,
}: {
  composition: JmFinalCompositionView
  action: string | null
  onPreview: () => void
  onDownload: () => void
}) {
  const busy = action !== null
  return (
    <div className={styles.actionRow}>
      <button
        className={styles.ghostButton}
        type="button"
        data-testid={`final-preview-button-${composition.compositionId}`}
        disabled={busy}
        onClick={onPreview}
      >
        {action === `preview-${composition.compositionId}`
          ? '正在获取预览…'
          : `预览成片 v${composition.versionNumber}`}
      </button>
      <button
        className={styles.smallButton}
        type="button"
        data-testid={`final-download-button-${composition.compositionId}`}
        disabled={busy}
        onClick={onDownload}
      >
        {action === `download-${composition.compositionId}`
          ? '正在准备下载…'
          : `下载成片 v${composition.versionNumber}`}
      </button>
    </div>
  )
}

export function PreviewPlayer({
  composition,
  preview,
}: {
  composition: JmFinalCompositionView
  preview: FinalCompositionPreview | null
}) {
  if (!preview || preview.compositionId !== composition.compositionId) return null
  return (
    <video
      className={styles.player}
      data-testid="final-preview-player"
      data-composition-id={composition.compositionId}
      data-version-id={preview.versionId}
      controls
      src={preview.url}
    />
  )
}

export function FinalCompositionCard(props: FinalCompositionCardProps) {
  const { composition } = props
  return (
    <article
      className={composition.isCurrent ? styles.compositionCard : styles.compositionCardHistorical}
      data-testid="final-composition-card"
      data-composition-id={composition.compositionId}
      data-status={composition.status}
      data-version-number={String(composition.versionNumber)}
      data-current={composition.isCurrent ? 'true' : 'false'}
    >
      <CardHead composition={composition} />
      <StaleSegments composition={composition} />
      <OutputLines composition={composition} />
      <SourceList composition={composition} />
      <AssetArchiveLines composition={composition} />
      <CardActions
        composition={composition}
        action={props.action}
        onPreview={props.onPreview}
        onDownload={props.onDownload}
      />
      <PreviewPlayer composition={composition} preview={props.preview} />
    </article>
  )
}
