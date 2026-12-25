'use client'

import type { StudioExport } from '../../../../../../lib/book-studio-client.ts'
import { layoutLabel } from './book-studio-format.ts'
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
      <ExportMedia entry={entry} />
      <ExportLinks entry={entry} />
    </article>
  )
}
