'use client'

import type { StudioJobView } from '../../../../../../lib/frame-studio-api.ts'
import styles from './frame-studio.module.css'
import { jobStatusLabel } from './frame-studio-workspace-model.ts'

export type HistoryPanelProps = {
  canWrite: boolean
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
          {meta.displayName} · {jobStatusLabel(job)}
        </strong>
        <span className={styles.mono}>
          请求 PTS {meta.requestPts} · 附图 {meta.attachmentCount} 张
        </span>
        <details>
          <summary>任务号与版本</summary>
          <p className={styles.mono}>
            {job.jobId} · 版本 {job.source.versionId}
          </p>
        </details>
      </div>
      <button
        type="button"
        className={styles.linkButton}
        data-testid="studio-history-open"
        data-job-id={job.jobId}
        disabled={busy}
        onClick={() => onOpen(job.jobId)}
      >
        验证权限并查看
      </button>
    </li>
  )
}

export function HistoryPanel({ canWrite, jobs, activeJobId, busy, onRefresh, onOpen }: HistoryPanelProps) {
  return (
    <section id="frame-history" tabIndex={-1} className={styles.panel} data-testid="studio-history-panel">
      <div className={styles.panelHead}>
        <div>
          <h2>取帧记录</h2>
          <p className={styles.note}>
            {canWrite ? '查看历史结果不会更改当前附图。' : '只读 · 选择一条记录查看进度、用量和结果。'}
          </p>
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
