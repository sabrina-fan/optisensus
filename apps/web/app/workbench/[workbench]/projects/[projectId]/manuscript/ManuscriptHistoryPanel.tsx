'use client'

import type { ManuscriptRevisionSummary } from '../../../../../../lib/manuscript-types.ts'
import type { ManuscriptWorkspaceState } from './use-manuscript-workspace.ts'
import styles from './manuscript.module.css'

function summaryCounts(summary: ManuscriptRevisionSummary): string {
  return `字幕 ${summary.cueCount} 条 · 校正 ${summary.correctedCount} 条 · 人工修订 ${summary.editedCount} 条 · 标点 ${summary.punctuationIssueCount} 处 · 插图 ${summary.insertionCount} 张`
}

function HistoryItem({
  summary,
  active,
  busy,
  onSelect,
}: {
  summary: ManuscriptRevisionSummary
  active: boolean
  busy: boolean
  onSelect: (revision: number) => void
}) {
  return (
    <li
      className={active ? styles.historyItemActive : styles.historyItem}
      data-testid="manuscript-history-item"
      data-revision={summary.revision}
      data-active={String(active)}
    >
      <button
        type="button"
        className={styles.historyButton}
        disabled={busy}
        data-testid="manuscript-history-select"
        data-revision={summary.revision}
        onClick={() => onSelect(summary.revision)}
      >
        <span className={styles.historyTitle}>
          <strong>修订 {summary.revision}</strong>
          <span className={styles.hint}>
            {summary.timeline.fps} fps · {summary.timeline.frameCount} 帧
          </span>
        </span>
        <span>{summary.description}</span>
        <span className={styles.historyMeta}>{summaryCounts(summary)}</span>
        <span className={styles.historyMeta}>
          {summary.source.fileName} · {summary.source.paragraphCount} 段 · 插图 {summary.insertionCount} 张
        </span>
      </button>
    </li>
  )
}

export function ManuscriptHistoryPanel({ state }: { state: ManuscriptWorkspaceState }) {
  const manuscript = state.documents.manuscript
  if (!manuscript?.initialized) return null
  const viewedRevision = (state.documents.viewDetail ?? manuscript.active)?.revision ?? null
  return (
    <section className={styles.panel} data-testid="manuscript-history-panel">
      <div className={styles.panelHead}>
        <div>
          <p className={styles.eyebrow}>版本历史</p>
          <h2>原稿修订与旧版保留</h2>
          <p className={styles.note}>每次保存追加新修订，旧修订的段落、字幕与帧计划保持不变。</p>
        </div>
        <span className={styles.badge} data-testid="manuscript-history-count">
          {manuscript.revisions.length} 个修订
        </span>
      </div>
      <ul className={styles.historyList} data-testid="manuscript-history-list">
        {manuscript.revisions.map((summary) => (
          <HistoryItem
            key={summary.revision}
            summary={summary}
            active={summary.revision === viewedRevision}
            busy={state.busy || state.documents.viewBusy}
            onSelect={state.documents.selectRevision}
          />
        ))}
      </ul>
    </section>
  )
}
