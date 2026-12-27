'use client'

import type { CreationExportMeta } from '../../../../../../lib/book-studio-creation-client.ts'
import type { StudioExport } from '../../../../../../lib/book-studio-client.ts'
import { layoutLabel } from './book-studio-format.ts'
import { modeNameOf, sandboxEvidenceLines } from './studio-creation-model.ts'
import styles from './book-studio.module.css'

function ExportHeader({ entry }: { entry: StudioExport }) {
  return (
    <div className={styles.exportHead}>
      <div>
        <strong>{entry.file}</strong>
        <p className={styles.hint}>
          修订 v{entry.revision} · {layoutLabel(entry.motionCheck.palette)} · {entry.duration.toFixed(1)} 秒 ·{' '}
          {entry.frames} 帧 · {entry.width}×{entry.height} · {entry.fps} fps · 场景 {entry.motionCheck.scenes}
          （动作 {entry.motionCheck.unique} 种）
        </p>
      </div>
    </div>
  )
}

function ExportMedia({ entry }: { entry: StudioExport }) {
  if (!entry.playbackUrl) return <p className={styles.note}>成片地址暂不可用</p>
  return (
    <video
      className={styles.film}
      data-testid="book-studio-film"
      data-revision={entry.revision}
      data-option={entry.motionCheck.palette}
      src={entry.playbackUrl}
      controls
      playsInline
      preload="metadata"
    />
  )
}

function ExportLinks({ entry }: { entry: StudioExport }) {
  return (
    <div className={styles.exportLinks}>
      {entry.playbackUrl ? (
        <a
          className={styles.link}
          data-testid="book-studio-film-link"
          href={entry.playbackUrl}
          target="_blank"
          rel="noreferrer"
        >
          打开成片
        </a>
      ) : null}
      {entry.srtUrl ? (
        <a
          className={styles.link}
          data-testid="book-studio-srt-link"
          href={entry.srtUrl}
          download={entry.srt}
        >
          下载字幕 {entry.srt}
        </a>
      ) : null}
      {entry.projectUrl ? (
        <a
          className={styles.link}
          data-testid="book-studio-project-link"
          href={entry.projectUrl}
          download={entry.project}
        >
          下载工程 {entry.project}
        </a>
      ) : null}
    </div>
  )
}

type ExportWithCreation = StudioExport & { creation?: CreationExportMeta }

function ExportCreation({ entry }: { entry: ExportWithCreation }) {
  const creation = entry.creation
  if (creation === undefined) return null
  const freeLines = sandboxEvidenceLines(creation.free)
  return (
    <div
      className={styles.exportCreation}
      data-testid="book-studio-export-creation"
      data-run-id={creation.runId}
      data-mode={creation.mode}
      data-style-id={creation.styleId}
      data-layout={creation.layout}
      data-seed={creation.seed}
    >
      <strong>
        创作模式：{modeNameOf(creation.mode)} · {creation.styleId} {creation.styleName}
      </strong>
      <p className={styles.hint}>
        版式 {creation.layout} {creation.layoutName} · 随机种子 {creation.seed} · 切镜节奏{' '}
        {creation.rhythm.length} 段
      </p>
      {creation.motionCount ? (
        <p className={styles.hint}>
          镜头效果 {creation.motionCount} 处 · {creation.motionNames?.join('、')}
        </p>
      ) : null}
      <p className={styles.hint}>匹配原因：{creation.reason}</p>
      {creation.brief ? <p className={styles.hint}>自由创作要求：{creation.brief}</p> : null}
      {creation.batchId ? (
        <p className={styles.hint} data-testid="book-studio-export-batch">
          批量：{creation.batchId} · 第 {creation.batchIndex ?? '-'} 条
        </p>
      ) : null}
      {creation.source ? (
        <p className={styles.hint} data-testid="book-studio-export-source">
          延续源：{creation.source.exportId} · {creation.source.styleId} {creation.source.styleName} ·{' '}
          {creation.source.layoutName} · 节奏 {creation.source.rhythm.length} 段
        </p>
      ) : null}
      {freeLines.length > 0 ? (
        <div className={styles.exportEvidence} data-testid="book-studio-export-evidence">
          {freeLines.map((line, index) => (
            <span key={index}>{line}</span>
          ))}
        </div>
      ) : null}
    </div>
  )
}

export function StudioExportCard({ entry }: { entry: StudioExport }) {
  return (
    <article
      className={styles.exportCard}
      data-testid="book-studio-export"
      data-export-id={entry.id}
      data-revision={entry.revision}
      data-option={entry.motionCheck.palette}
      data-sha256={entry.sha256}
    >
      <ExportHeader entry={entry} />
      <ExportCreation entry={entry as ExportWithCreation} />
      <ExportMedia entry={entry} />
      <ExportLinks entry={entry} />
    </article>
  )
}
