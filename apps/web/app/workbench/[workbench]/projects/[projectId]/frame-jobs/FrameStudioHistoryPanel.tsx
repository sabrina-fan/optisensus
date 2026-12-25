'use client'

import type { StudioJobView } from '../../../../../../lib/frame-studio-api.ts'
import styles from './frame-studio.module.css'
import { statusLabel } from './frame-studio-workspace-model.ts'

export type HistoryPanelProps = {
  jobs: readonly StudioJobView[]
  activeJobId: string
  busy: boolean
  onRefresh: () => void
  onOpen: (jobId: string) => void
}

type HistoryMeta = {
  readonly fileName: string
  readonly displayName: string
  readonly requestPts: string
  readonly attachmentCount: number
}

function historyFileName(job: StudioJobView): string {
  const sourceName = job.source.fileName
  if (sourceName !== undefined) return sourceName
  return job.intentContext.playerVersion?.fileName ?? ''
}

function historyMetaOf(job: StudioJobView): HistoryMeta {
  const fileName = historyFileName(job)
  const point = job.intentContext.requestPoint
  return {
    fileName,
    displayName: fileName === '' ? '—' : fileName,
    requestPts: point === undefined ? '—' : String(point.pts),
    attachmentCount: job.intentContext.attachments?.length ?? 0,
  }
}

function HistoryItem({
  job,
  activeJobId,
  busy,
  onOpen,
  meta,
}: {
  job: StudioJobView
  activeJobId: string
  busy: boolean
  onOpen: (jobId: string) => void
  meta: HistoryMeta
}) {
  const itemClass = job.jobId === activeJobId ? styles.historyItemActive : styles.historyItem
  return (
    <li
      className={itemClass}
      data-testid="studio-history-item"
      data-job-id={job.jobId}
      data-status={job.status}
      data-version-id={job.source.versionId}
      data-file-name={meta.fileName}
      data-request-pts={meta.requestPts === '—' ? '' : meta.requestPts}
      data-attachment-count={meta.attachmentCount}
    >
      <div>
        <strong>
          {job.jobId} · {statusLabel(job.status)}
        </strong>
        <span className={styles.mono}>
          版本 {job.source.versionId} · {meta.displayName} · 请求 {meta.requestPts} · 附{' '}
          {meta.attachmentCount} 张
        </span>
      </div>
      <button
        type="button"
        className={styles.linkButton}
        data-testid="studio-history-open"
        data-job-id={job.jobId}
        disabled={busy}
        onClick={() => onOpen(job.jobId)}
      >
        打开原单并重新鉴权
      </button>
    </li>
  )
}

export function HistoryPanel({ jobs, activeJobId, busy, onRefresh, onOpen }: HistoryPanelProps) {
  return (
    <section className={styles.panel} data-testid="studio-history-panel">
      <div className={styles.panelHead}>
        <div>
          <p className={styles.eyebrow}>历史原单</p>
          <h2>按版本保留历史结果与重新鉴权入口</h2>
          <p className={styles.note}>历史结果只归原版本原单，不贴入换片后的当前编辑上下文。</p>
        </div>
        <button
          type="button"
          className={styles.secondaryButton}
          data-testid="studio-history-refresh"
          disabled={busy}
          onClick={onRefresh}
        >
          刷新历史
        </button>
      </div>
      <ul className={styles.historyList}>
        {jobs.map((job) => (
          <HistoryItem
            key={job.jobId}
            job={job}
            activeJobId={activeJobId}
            busy={busy}
            onOpen={onOpen}
            meta={historyMetaOf(job)}
          />
        ))}
        {jobs.length === 0 ? (
          <li className={styles.note} data-testid="studio-history-empty">
            尚无历史取帧任务
          </li>
        ) : null}
      </ul>
    </section>
  )
}
