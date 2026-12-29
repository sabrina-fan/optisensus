'use client'
import { FrameUsageSummary } from './FrameUsageSummary.tsx'

import {
  formatIso,
  statusDescription,
  statusLabel,
  type FrameJobErrorInfo,
  type FrameJobView,
} from '../../../../../../lib/frame-jobs-types.ts'
import {
  OutputSection,
  ReconciliationSection,
  SourceAndTimingSection,
  UsageSection,
} from './FrameJobDetails.tsx'
import type { FrameStreamStatus } from './useFrameJobsController.ts'
import styles from './frame-jobs.module.css'

const STREAM_LABELS: Readonly<Record<FrameStreamStatus, string>> = {
  idle: '未连接',
  connecting: '连接中',
  open: '实时连接中',
  reconnecting: '正在重连并同步进度',
  ended: '已同步完成',
  error: '同步中断，请刷新进度',
}

function streamLabel(status: FrameStreamStatus): string {
  return STREAM_LABELS[status]
}

function errorCodeText(error: FrameJobErrorInfo): string {
  return error?.code ? `代码 ${error.code}` : ''
}

function errorRetryText(error: FrameJobErrorInfo): string {
  if (!error || error.retryable === undefined) return ''
  return error.retryable ? '可有限退避重试' : '不再自动重试'
}

function errorAttemptsText(error: FrameJobErrorInfo): string {
  if (!error || error.lookupAttempts === undefined) return ''
  return `查单尝试 ${error.lookupAttempts}/${error.maxLookupAttempts ?? '?'}`
}

function errorViaText(error: FrameJobErrorInfo): string {
  if (!error?.lookupVia) return ''
  return `查单方式 ${error.lookupVia === 'execution' ? '按执行号' : '按业务号'}`
}

function errorNextText(error: FrameJobErrorInfo): string {
  return error?.nextLookupAt ? `下次尝试 ${formatIso(error.nextLookupAt)}` : ''
}

function ErrorDetails({ error }: { error: FrameJobErrorInfo }) {
  if (!error) return null
  const parts = [
    errorCodeText(error),
    errorRetryText(error),
    errorAttemptsText(error),
    errorViaText(error),
    errorNextText(error),
  ].filter((part) => part.length > 0)
  return (
    <p className={styles.errorBox} data-testid="frame-job-error" data-code={error.code ?? ''}>
      {parts.join(' · ') || '任务存在未归类错误'}
    </p>
  )
}

function StatusHeader({ job, replayed }: { job: FrameJobView; replayed: boolean }) {
  return (
    <div className={styles.jobHead}>
      <div>
        <p className={styles.eyebrow}>当前取帧任务</p>
        <h2>
          <span data-testid="frame-job-status" data-status={job.status}>
            {statusLabel(job.status)}
          </span>
          {replayed ? (
            <span className={styles.badge} data-testid="frame-replayed-notice">
              原单重放 · 未新建
            </span>
          ) : null}
        </h2>
        <p className={styles.note}>{statusDescription(job.status)}</p>
      </div>
      <span
        className={styles.progressBadge}
        role="progressbar"
        aria-label="取帧进度"
        aria-valuenow={job.progress}
        data-testid="frame-progress"
        data-progress={job.progress}
      >
        {job.progress}%
      </span>
    </div>
  )
}

function JobIdentity({ job }: { job: FrameJobView }) {
  return (
    <dl className={styles.meta} data-testid="frame-job-identity">
      <div>
        <dt>任务号</dt>
        <dd>
          <code data-testid="frame-job-id">{job.jobId}</code>
        </dd>
      </div>
      <div>
        <dt>业务号</dt>
        <dd>
          <code data-testid="frame-intent-key">{job.intentKey}</code>
        </dd>
      </div>
      <div>
        <dt>执行号</dt>
        <dd>
          <code data-testid="frame-execution-id">{job.executionId ?? '未关联（未受理或未知）'}</code>
        </dd>
      </div>
    </dl>
  )
}

function ExecutionDetails({ job }: { job: FrameJobView }) {
  return (
    <dl className={styles.meta}>
      <div>
        <dt>任务状态</dt>
        <dd>
          {job.status}
          {job.executionStatus ? ` · 平台 ${job.executionStatus}` : ''} · 尝试 {job.attempts} 次
        </dd>
      </div>
      <div>
        <dt>创建 / 更新 / 终态</dt>
        <dd>
          {formatIso(job.createdAt)} / {formatIso(job.updatedAt)} / {formatIso(job.terminalAt)}
        </dd>
      </div>
      <div>
        <dt>用量编号</dt>
        <dd>
          <code data-testid="frame-job-usage-id">{job.usageId ?? '无'}</code>
        </dd>
      </div>
    </dl>
  )
}

function PendingVerification({ job, canWrite }: { job: FrameJobView; canWrite: boolean }) {
  if (job.status !== 'awaiting_verification' && job.status !== 'dispatching') return null
  return (
    <div className={styles.reviewBox} data-testid="frame-awaiting-verification">
      <strong>待核对</strong>
      <p>
        未确认平台是否已受理或执行。系统不会因 404、超时或进程重启另发新单。
        {canWrite ? '请稍后点击“查单 / 刷新进度”，或按同一业务号恢复原单。' : '请稍后查看原单进度。'}
      </p>
    </div>
  )
}

function StreamState({ status, error }: { status: FrameStreamStatus; error: string }) {
  return (
    <div className={styles.streamRow}>
      <span className={styles.badge} data-testid="frame-sse-status" data-status={status}>
        {streamLabel(status)}
      </span>
      {error ? (
        <span className={styles.warning} data-testid="frame-sse-error">
          {error}
        </span>
      ) : null}
    </div>
  )
}

function JobActions({
  busy,
  canWrite,
  onReconcile,
}: {
  busy: string | null
  canWrite: boolean
  onReconcile: () => void
}) {
  return (
    <div className={styles.actionsRow}>
      {canWrite && (
        <button
          type="button"
          className={styles.secondaryButton}
          data-testid="frame-reconcile"
          disabled={busy !== null}
          onClick={onReconcile}
        >
          {busy === 'reconcile' ? '查单中…' : '查单 / 刷新进度'}
        </button>
      )}
      {!canWrite ? <span className={styles.note}>只读 · 可核对本单结果与任务动态。</span> : null}
    </div>
  )
}

export function FrameJobCard({
  job,
  replayed,
  streamStatus,
  streamError,
  busy,
  canWrite,
  onReconcile,
}: {
  job: FrameJobView | null
  replayed: boolean
  streamStatus: FrameStreamStatus
  streamError: string
  busy: string | null
  canWrite: boolean
  onReconcile: () => void
}) {
  if (!job) return null
  return (
    <article
      className={styles.panel}
      data-testid="frame-job-card"
      data-job-id={job.jobId}
      data-intent-key={job.intentKey}
      data-status={job.status}
      data-progress={job.progress}
      data-replayed={String(replayed)}
    >
      <StatusHeader job={job} replayed={replayed} />
      <progress aria-hidden="true" value={job.progress} max={100} />
      <div className={styles.jobTools}>
        <JobActions busy={busy} canWrite={canWrite} onReconcile={onReconcile} />
        <StreamState status={streamStatus} error={streamError} />
      </div>
      <PendingVerification job={job} canWrite={canWrite} />
      <ErrorDetails error={job.error} />
      <OutputSection job={job} />
      <FrameUsageSummary status={job.status} reservations={job.budget.reservations} />
      <JobIdentity job={job} />
      <div className={styles.disclosures}>
        <details className={styles.parameters}>
          <summary>来源版本与时间映射</summary>
          <SourceAndTimingSection job={job} />
        </details>
        <details className={styles.parameters}>
          <summary>执行记录与用量</summary>
          <ExecutionDetails job={job} />
          <UsageSection job={job} />
        </details>
        <details className={styles.parameters}>
          <summary>查看对账明细</summary>
          <ReconciliationSection job={job} />
        </details>
      </div>
    </article>
  )
}
