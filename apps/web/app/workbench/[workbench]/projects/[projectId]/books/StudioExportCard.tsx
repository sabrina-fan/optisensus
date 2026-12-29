'use client'

import type { CreationExportMeta } from '../../../../../../lib/book-studio-creation-client.ts'
import type { StudioExport } from '../../../../../../lib/book-studio-client.ts'
import { StudioFilmPlayback, type FilmScope } from './StudioFilmPlayback.tsx'
import { layoutLabel } from './book-studio-format.ts'
import { modeNameOf, sandboxEvidenceLines } from './studio-creation-model.ts'
import styles from './book-studio.module.css'
import previewStyles from './preview.module.css'
import statusStyles from './status.module.css'

function ExportHeader({ entry }: { entry: StudioExport }) {
  return (
    <div className={previewStyles.exportHead}>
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

type ExportWithCreation = StudioExport & { creation?: CreationExportMeta }

function MotionSummary({ creation }: { creation: CreationExportMeta }) {
  if (!creation.motionCount) return null
  return (
    <p className={styles.hint}>
      镜头效果 {creation.motionCount} 处 · {creation.motionNames?.join('、')}
      {creation.motionIds?.length ? ' · ' + creation.motionIds.join('、') : null}
    </p>
  )
}

function ExportCreation({ entry }: { entry: ExportWithCreation }) {
  const creation = entry.creation
  if (creation === undefined) return null
  const freeLines = sandboxEvidenceLines(creation.free)
  return (
    <div
      className={statusStyles.exportCreation}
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
      <MotionSummary creation={creation} />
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
        <div className={statusStyles.evidence} data-testid="book-studio-export-evidence">
          {freeLines.map((line, index) => (
            <span key={index}>{line}</span>
          ))}
        </div>
      ) : null}
    </div>
  )
}

export function StudioExportCard({ entry, scope }: { entry: StudioExport; scope: FilmScope }) {
  return (
    <article
      className={`${styles.record} ${styles.exportCard}`}
      data-testid="book-studio-export"
      data-export-id={entry.id}
      data-revision={entry.revision}
      data-option={entry.motionCheck.palette}
      data-sha256={entry.sha256}
    >
      <ExportHeader entry={entry} />
      <ExportCreation entry={entry as ExportWithCreation} />
      <StudioFilmPlayback entry={entry} scope={scope} />
    </article>
  )
}
