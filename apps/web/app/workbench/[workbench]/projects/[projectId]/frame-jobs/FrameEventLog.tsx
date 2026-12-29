'use client'

import { formatIso, type FrameJobEvent } from '../../../../../../lib/frame-jobs-types.ts'
import styles from './frame-jobs.module.css'

const SUMMARY_KEYS = [
  'progress',
  'status',
  'executionStatus',
  'executionId',
  'attempt',
  'idempotencyKey',
  'reason',
  'autoResubmit',
  'retryable',
  'maxAttempts',
  'nextAttemptAt',
  'code',
  'restored',
  'authorizationState',
  'cancelRequested',
] as const

function scalar(value: unknown): string {
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value)
  }
  return '…'
}

function payloadSummary(event: FrameJobEvent): string {
  const parts: string[] = []
  for (const key of SUMMARY_KEYS) {
    if (event.payload[key] !== undefined) parts.push(`${key}=${scalar(event.payload[key])}`)
  }
  return parts.join(' · ')
}

function EventItem({ event }: { event: FrameJobEvent }) {
  return (
    <li data-testid="frame-event-item" data-seq={event.seq} data-type={event.type}>
      <span className={styles.eventSeq}>#{event.seq}</span>
      <span className={styles.mono}>{event.type}</span>
      <span className={styles.muted}>{formatIso(event.createdAt)}</span>
      {payloadSummary(event) ? <span className={styles.eventPayload}>{payloadSummary(event)}</span> : null}
    </li>
  )
}

export function FrameEventLog({ events }: { events: readonly FrameJobEvent[] }) {
  const lastSeq = events.at(-1)?.seq ?? 0
  return (
    <section className={styles.panel} data-testid="frame-event-panel">
      <div className={styles.panelHead}>
        <div>
          <h2>任务动态</h2>
          <p className={styles.note}>
            断线后自动同步 · 最新序号 #
            <span data-testid="frame-event-cursor" data-last-seq={lastSeq}>
              {lastSeq}
            </span>
          </p>
        </div>
        <span className={styles.countBadge} data-testid="frame-event-count">
          {events.length} 条
        </span>
      </div>
      {events.length === 0 ? (
        <p className={styles.note} data-testid="frame-event-empty">
          提交或找回任务后，可在这里查看进度变化。
        </p>
      ) : (
        <ol className={styles.eventList} data-testid="frame-event-list">
          {events.map((event) => (
            <EventItem key={event.seq} event={event} />
          ))}
        </ol>
      )}
    </section>
  )
}
