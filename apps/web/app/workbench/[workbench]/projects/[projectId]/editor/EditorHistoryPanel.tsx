'use client'

import {
  formatTimestamp,
  pauseTrimSummaryLabel,
  revisionKindLabel,
  secondsLabel,
} from '../../../../../../lib/editor-model.ts'
import type { EditorRevisionSummary } from '../../../../../../lib/editor-types.ts'
import styles from './editor.module.css'

function HistoryItem({
  summary,
  active,
  busy,
  onSelect,
}: {
  summary: EditorRevisionSummary
  active: boolean
  busy: boolean
  onSelect: (revision: number) => void
}) {
  return (
    <li
      className={`${styles.historyItem} ${active ? styles.historyItemActive : ''}`}
      data-testid="editor-history-item"
      data-revision={summary.revision}
      data-active={String(active)}
    >
      <button
        type="button"
        className={styles.historyButton}
        disabled={busy}
        data-testid="editor-history-select"
        data-revision={summary.revision}
        aria-pressed={active}
        onClick={() => onSelect(summary.revision)}
      >
        <span className={styles.historyTop}>
          <strong>修订 {summary.revision}</strong>
          <span className={styles.badge}>{revisionKindLabel(summary)}</span>
        </span>
        <span className={styles.historyDescription}>{summary.description}</span>
        <span className={styles.historyMeta}>
          {summary.width}×{summary.height} · {summary.fps}fps · {summary.frameCount} 帧 ·{' '}
          {secondsLabel(summary.durationSeconds)}
        </span>
        <span className={styles.historyMeta}>
          替换 {summary.replacementCount} 处 · 字幕 {summary.subtitleCount} 条 · 原音轨{' '}
          {summary.audio.preserved ? '保留' : '未保留'}
        </span>
        {summary.pauseTrim ? (
          <span className={styles.historyMeta} data-testid="editor-history-pause">
            {pauseTrimSummaryLabel(summary.pauseTrim)}
          </span>
        ) : null}
        <span className={styles.historyTime}>{formatTimestamp(summary.createdAt)}</span>
      </button>
    </li>
  )
}

export function EditorHistoryPanel({
  revisions,
  activeRevision,
  busy,
  onSelect,
}: {
  revisions: readonly EditorRevisionSummary[]
  activeRevision: number | null
  busy: boolean
  onSelect: (revision: number) => void
}) {
  return (
    <section className={styles.panel} data-testid="editor-history-panel">
      <div className={styles.panelHead}>
        <div>
          <p className={styles.eyebrow}>版本历史</p>
          <h2>修订摘要与旧版保留</h2>
          <p className={styles.note}>每个修订保存独立快照与摘要，旧版保持只读且可继续核对预览。</p>
        </div>
        <span className={styles.badge} data-testid="editor-history-count">
          {revisions.length} 个修订
        </span>
      </div>
      <ol className={styles.historyList}>
        {revisions.map((summary) => (
          <HistoryItem
            key={summary.revision}
            summary={summary}
            active={summary.revision === activeRevision}
            busy={busy}
            onSelect={onSelect}
          />
        ))}
      </ol>
    </section>
  )
}
