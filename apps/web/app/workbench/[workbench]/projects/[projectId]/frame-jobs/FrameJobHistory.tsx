'use client'

import { useState } from 'react'
import { sourceMarkerOf } from '../../../../../../lib/frame-jobs-model.ts'
import { formatIso, statusLabel, type FrameJobView } from '../../../../../../lib/frame-jobs-types.ts'
import styles from './frame-jobs.module.css'

function RecoveryForm({ busy, onRecover }: { busy: string | null; onRecover: (query: string) => void }) {
  const [query, setQuery] = useState('')
  return (
    <form
      className={styles.recoveryForm}
      data-testid="frame-recover-form"
      onSubmit={(event) => {
        event.preventDefault()
        onRecover(query)
      }}
    >
      <label className={styles.field}>
        业务号或任务号
        <input
          data-testid="frame-recover-input"
          value={query}
          placeholder="cy-frame-… 或 tsk_…"
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>
      <button
        type="submit"
        className={styles.secondaryButton}
        data-testid="frame-recover-button"
        disabled={busy !== null || !query.trim()}
      >
        {busy === 'load' ? '查单中…' : '查找任务'}
      </button>
    </form>
  )
}

function HistoryItem({
  entry,
  activeJobId,
  disabled,
  onLoad,
}: {
  entry: FrameJobView
  activeJobId: string
  disabled: boolean
  onLoad: (jobId: string) => void
}) {
  return (
    <li>
      <button
        type="button"
        className={styles.historyItem}
        data-testid="frame-history-item"
        data-job-id={entry.jobId}
        data-intent-key={entry.intentKey}
        data-status={entry.status}
        data-version-id={entry.source.versionId}
        data-marker={entry.intentContext.playerVersion.marker}
        aria-pressed={entry.jobId === activeJobId}
        disabled={disabled}
        onClick={() => onLoad(entry.jobId)}
      >
        <span className={styles.historyTop}>
          <code>{entry.jobId}</code>
          <span className={styles.badge} data-status={entry.status}>
            {statusLabel(entry.status)}
          </span>
        </span>
        <span className={styles.mono}>
          {entry.source.versionId} · {sourceMarkerOf(entry.source.versionId)} · v
          {entry.intentContext.projectRevision}
        </span>
        <span className={styles.muted}>
          业务号 {entry.intentKey} · 进度 {entry.progress}% · 更新 {formatIso(entry.updatedAt)}
        </span>
      </button>
    </li>
  )
}

function HistoryList({
  history,
  activeJobId,
  disabled,
  onLoad,
}: {
  history: readonly FrameJobView[]
  activeJobId: string
  disabled: boolean
  onLoad: (jobId: string) => void
}) {
  if (history.length === 0) {
    return (
      <p className={styles.note} data-testid="frame-history-empty">
        当前项目暂无最近取帧任务。
      </p>
    )
  }
  return (
    <ul className={styles.historyList} data-testid="frame-history-list">
      {history.map((entry) => (
        <HistoryItem
          key={entry.jobId}
          entry={entry}
          activeJobId={activeJobId}
          disabled={disabled}
          onLoad={onLoad}
        />
      ))}
    </ul>
  )
}

export function FrameJobHistory({
  canWrite,
  history,
  activeJobId,
  busy,
  onLoad,
  onRecover,
  onRefresh,
}: {
  history: readonly FrameJobView[]
  activeJobId: string
  busy: string | null
  onLoad: (jobId: string) => void
  onRecover: (query: string) => void
  canWrite: boolean
  onRefresh: () => void
}) {
  return (
    <section className={styles.panel} data-testid="frame-history-panel">
      <div className={styles.panelHead}>
        <div>
          <h2>{canWrite ? '找回任务' : '取帧记录'}</h2>
          <p className={styles.note}>
            {canWrite
              ? '选择最近的任务，或输入编号查找。'
              : '只读 · 输入业务号或任务号查看进度与结果，也可选择下方的历史任务。'}
          </p>
        </div>
        <button
          type="button"
          className={styles.linkButton}
          data-testid="frame-history-refresh"
          disabled={busy !== null}
          onClick={onRefresh}
        >
          {busy === 'history' ? '刷新中…' : '刷新列表'}
        </button>
      </div>
      <RecoveryForm busy={busy} onRecover={onRecover} />
      {busy === 'history' && !history.length ? (
        <p role="status">正在读取取帧记录…</p>
      ) : (
        <HistoryList history={history} activeJobId={activeJobId} disabled={busy !== null} onLoad={onLoad} />
      )}
    </section>
  )
}
