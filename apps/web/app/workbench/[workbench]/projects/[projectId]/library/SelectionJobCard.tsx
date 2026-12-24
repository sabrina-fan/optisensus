'use client'

import { ActionButton } from '@optisensus/ui'
import { jobStatusLabel } from '../../../../../../lib/library-format.ts'
import type { LibraryItem, LibraryJob } from '../../../../../../lib/library-types.ts'
import styles from './library.module.css'

function statusClass(status: string): string {
  if (status === 'pending') return styles.statusPending!
  if (status === 'committed') return styles.statusCommitted!
  return styles.statusCancelled!
}

function itemPathOf(items: readonly LibraryItem[], itemId: string): string {
  const item = items.find((entry) => entry.id === itemId)
  return item ? item.relativePath : itemId
}

function ShotList({ job, items }: { job: LibraryJob; items: readonly LibraryItem[] }) {
  if (job.shots.length === 0) return <p className={styles.muted}>没有匹配到可用镜头。</p>
  return (
    <ul className={styles.shots}>
      {job.shots.map((shot) => (
        <li
          key={`${shot.scene}-${shot.itemId}`}
          data-testid="job-shot"
          data-item-id={shot.itemId}
          data-tag={shot.tag}
          data-intro={String(shot.intro)}
        >
          场景 {shot.scene + 1} · {shot.label}（{itemPathOf(items, shot.itemId)}）· 标签 {shot.tag} · 起点{' '}
          {shot.startSeconds}s · {shot.durationFrames} 帧{shot.intro ? ' · 开场' : ''}
        </li>
      ))}
    </ul>
  )
}

function JobActions({
  job,
  canWrite,
  busy,
  onCommit,
  onCancel,
}: {
  job: LibraryJob
  canWrite: boolean
  busy: boolean
  onCommit: (jobId: string) => void
  onCancel: (jobId: string) => void
}) {
  if (job.status !== 'pending' || !canWrite) return null
  return (
    <div className={styles.actions}>
      <ActionButton
        label="提交选镜"
        variant="primary"
        testId="job-commit"
        busy={busy}
        disabled={busy}
        onClick={() => onCommit(job.id)}
      />
      <ActionButton
        label="取消预留"
        variant="secondary"
        testId="job-cancel"
        busy={busy}
        disabled={busy}
        onClick={() => onCancel(job.id)}
      />
      <span className={styles.muted}>
        预留至 {job.leaseExpiresAt.replace('T', ' ').slice(0, 19)}（租约到期自动释放）
      </span>
    </div>
  )
}

export function SelectionJobCard({
  job,
  items,
  canWrite,
  busy,
  onCommit,
  onCancel,
}: {
  job: LibraryJob
  items: readonly LibraryItem[]
  canWrite: boolean
  busy: boolean
  onCommit: (jobId: string) => void
  onCancel: (jobId: string) => void
}) {
  return (
    <article
      className={styles.jobCard}
      data-testid="job-card"
      data-job-id={job.id}
      data-book-id={job.bookId}
      data-status={job.status}
    >
      <div className={styles.jobHead}>
        <span className={styles.jobId}>
          {job.id} · 图书 {job.bookId}
        </span>
        <span
          className={`${styles.status} ${statusClass(job.status)}`}
          data-testid="job-status"
          data-status={job.status}
        >
          {jobStatusLabel(job.status)}
        </span>
      </div>
      <ShotList job={job} items={items} />
      <JobActions job={job} canWrite={canWrite} busy={busy} onCommit={onCommit} onCancel={onCancel} />
    </article>
  )
}
