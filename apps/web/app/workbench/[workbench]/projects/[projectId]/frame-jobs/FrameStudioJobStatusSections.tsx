'use client'

import type { StudioJobView } from '../../../../../../lib/frame-studio-api.ts'
import styles from './frame-studio.module.css'
import {
  canRenewJob,
  cancelBadgeText,
  isCancelling,
  isTerminalConflict,
  jobStatusDescription,
  jobStatusLabel,
  TERMINAL_STATUSES,
} from './frame-studio-workspace-model.ts'

const AUTH_LABELS: Readonly<Record<string, string>> = {
  active: '有效',
  expired: '已过期',
  revoked: '已撤销',
}

function authorizationSummary(job: StudioJobView): string {
  const state = job.source.authorizationState ?? 'unknown'
  const label = AUTH_LABELS[state] ?? state
  return `${label}（${state}） · 到期 ${job.source.authorizationExpiresAt ?? '—'}`
}

function retrySuffix(retryable: boolean | undefined): string {
  if (retryable === false) return ' · 不再自动重试'
  if (retryable === true) return ' · 可按规则重试'
  return ''
}

function errorSuffix(job: StudioJobView): string {
  if (!job.error) return ''
  const settlement = job.error.settlement ? ` · 结算 ${job.error.settlement}` : ''
  return `${retrySuffix(job.error.retryable)}${settlement}`
}

function StatusHeading({ job }: { job: StudioJobView }) {
  const title = jobStatusLabel(job)
  const badge = cancelBadgeText(job)
  const prefix = title + ' · '
  return (
    <>
      <h2
        aria-live="polite"
        data-testid="studio-job-status"
        data-status={job.status}
        data-cancel-state={job.cancelState ?? ''}
        data-cancel-requested={String(job.cancelRequested)}
      >
        {title}
      </h2>
      {badge ? (
        <span
          role="status"
          className={styles.badge}
          data-testid="studio-job-cancel-badge"
          data-cancel-state={job.cancelState ?? ''}
        >
          {badge.startsWith(prefix) ? badge.slice(prefix.length) : badge}
        </span>
      ) : null}
    </>
  )
}

function MetaLine({ job }: { job: StudioJobView }) {
  return (
    <p className={styles.mono} data-testid="studio-job-meta">
      任务 {job.jobId} · 修订 v{job.intentContext.projectRevision ?? '—'} · 版本 {job.source.versionId} · 执行{' '}
      {job.executionId ?? '—'} · 用量 {job.usageId ?? '—'}
    </p>
  )
}

function AuthorizationLine({ job }: { job: StudioJobView }) {
  return (
    <p
      className={styles.mono}
      data-testid="studio-job-authorization"
      data-state={job.source.authorizationState ?? ''}
      data-expires-at={job.source.authorizationExpiresAt ?? ''}
    >
      素材授权：{authorizationSummary(job)}
    </p>
  )
}

function JobErrorLine({ job }: { job: StudioJobView }) {
  if (!job.error) return null
  return (
    <p
      className={styles.errorText}
      role="alert"
      data-testid="studio-job-error"
      data-code={job.error.code ?? ''}
      data-retryable={String(job.error.retryable ?? '')}
    >
      失败依据：{job.error.code ?? 'UNKNOWN'}
      {errorSuffix(job)} · {job.error.message ?? '无更多说明'}
    </p>
  )
}

export function JobHeader({ job }: { job: StudioJobView }) {
  return (
    <>
      <div className={styles.panelHead}>
        <div>
          <p className={styles.eyebrow}>任务与结果</p>
          <StatusHeading job={job} />
        </div>
        <span
          className={styles.badge}
          data-testid="studio-job-progress"
          role="progressbar"
          aria-label="取帧进度"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={job.progress}
        >
          进度 {job.progress}%
        </span>
      </div>
      <progress aria-hidden="true" value={job.progress} max={100} />
      <p role="status" className={styles.note} data-testid="studio-job-status-desc">
        {jobStatusDescription(job)}
      </p>
      <details>
        <summary>任务与用量编号</summary>
        <MetaLine job={job} />
      </details>
      <AuthorizationLine job={job} />
      <JobErrorLine job={job} />
    </>
  )
}

function renewVisibleFor(job: StudioJobView, canWrite: boolean): boolean {
  return canWrite && canRenewJob(job)
}

function cancelVisibleFor(job: StudioJobView, canWrite: boolean): boolean {
  return canWrite && !TERMINAL_STATUSES.has(job.status) && !isTerminalConflict(job)
}

function retryVisibleFor(job: StudioJobView, canWrite: boolean): boolean {
  return canWrite && job.status === 'failed'
}

function RenewButton({
  visible,
  busy,
  onRenew,
}: {
  visible: boolean
  busy: 'renew' | 'cancel' | 'retry' | null
  onRenew: () => void
}) {
  if (!visible) return null
  return (
    <button
      type="button"
      className={styles.secondaryButton}
      data-testid="studio-job-renew"
      disabled={busy !== null}
      onClick={onRenew}
    >
      {busy === 'renew' ? '续签中…' : '续签当前授权（同单）'}
    </button>
  )
}

function CancelButton({
  visible,
  busy,
  cancelling,
  onCancel,
}: {
  visible: boolean
  busy: 'renew' | 'cancel' | 'retry' | null
  cancelling: boolean
  onCancel: () => void
}) {
  if (!visible) return null
  return (
    <button
      type="button"
      className={styles.secondaryButton}
      data-testid="studio-job-cancel"
      disabled={busy !== null || cancelling}
      onClick={onCancel}
    >
      {busy === 'cancel' || cancelling ? '取消中…' : '取消任务'}
    </button>
  )
}

function RetryButton({
  visible,
  busy,
  onRetry,
}: {
  visible: boolean
  busy: 'renew' | 'cancel' | 'retry' | null
  onRetry: () => void
}) {
  if (!visible) return null
  return (
    <button
      type="button"
      className={styles.primaryButton}
      data-testid="studio-job-retry"
      disabled={busy !== null}
      onClick={onRetry}
    >
      {busy === 'retry' ? '重试中…' : '新建任务重试'}
    </button>
  )
}

function terminalNoteText(job: StudioJobView, frozen: boolean): string {
  if (job.status === 'succeeded') {
    return '任务已完成，查看结果不会重复执行或扣费。'
  }
  if (job.status === 'cancelled') {
    return '已取消，预留已释放，不产生扣费。'
  }
  if (frozen) return '终态冲突已冻结发布与结算，等待核对。'
  return '暂无可用操作，进度会自动更新。'
}

function LifecycleNotes({
  job,
  canWrite,
  frozen,
  hasButtons,
}: {
  job: StudioJobView
  canWrite: boolean
  frozen: boolean
  hasButtons: boolean
}) {
  return (
    <>
      {!canWrite ? (
        <p className={styles.note} data-testid="studio-job-readonly-note">
          只读成员可查看本单与事件、预览原图，不能续签、取消或重试。
        </p>
      ) : null}
      {frozen ? (
        <p className={styles.warning} data-testid="studio-job-frozen-note">
          终态冲突已冻结：不发布、不登记、不结算；保留争议记录等待核对。
        </p>
      ) : null}
      {job.status === 'failed' ? (
        <p className={styles.note} data-testid="studio-job-retry-note">
          仅发起人可重试。重试会创建新任务，原任务的失败记录会保留。
        </p>
      ) : null}
      {hasButtons ? null : (
        <p className={styles.note} data-testid="studio-job-terminal-note">
          {terminalNoteText(job, frozen)}
        </p>
      )}
    </>
  )
}

export type LifecycleActionsProps = {
  readonly job: StudioJobView
  readonly canWrite: boolean
  readonly busy: 'renew' | 'cancel' | 'retry' | null
  readonly onRenew: () => void
  readonly onCancel: () => void
  readonly onRetry: () => void
}

export function LifecycleActions(props: LifecycleActionsProps) {
  const { job, canWrite, busy, onRenew, onCancel, onRetry } = props
  const frozen = isTerminalConflict(job)
  const renewVisible = renewVisibleFor(job, canWrite)
  const cancelVisible = cancelVisibleFor(job, canWrite)
  const retryVisible = retryVisibleFor(job, canWrite)
  const hasButtons = renewVisible || cancelVisible || retryVisible
  return (
    <div className={styles.lifecycleBox} data-testid="studio-job-lifecycle">
      <div className={styles.buttonRow}>
        <RenewButton visible={renewVisible} busy={busy} onRenew={onRenew} />
        <CancelButton
          visible={cancelVisible}
          busy={busy}
          cancelling={isCancelling(job)}
          onCancel={onCancel}
        />
        <RetryButton visible={retryVisible} busy={busy} onRetry={onRetry} />
      </div>
      <LifecycleNotes job={job} canWrite={canWrite} frozen={frozen} hasButtons={hasButtons} />
    </div>
  )
}
