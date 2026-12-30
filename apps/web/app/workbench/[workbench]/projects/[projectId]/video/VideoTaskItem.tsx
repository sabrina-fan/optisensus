'use client'

import { VideoFeeLine } from '../../../../../../lib/VideoOrderHistory.tsx'
import { jimengIssue } from '../../../../../../lib/video-generation-tasks.ts'
import {
  VIDEO_REFERENCE_ROLE_LABELS,
  VIDEO_TASK_STATUS_LABELS,
  type VideoRegistration,
  type VideoTaskRecord,
} from '../../../../../../lib/video-generation-types.ts'
import { RegisteredResult } from './VideoTaskResultParts.tsx'
import shared from './video.module.css'
import styles from './video-task.module.css'

export type TaskCallbacks = {
  blocked: boolean
  onRecover: (task: VideoTaskRecord) => void
  onRetry: (task: VideoTaskRecord) => void
  onCollect: (task: VideoTaskRecord) => void
  onPlay: (task: VideoTaskRecord, registration: VideoRegistration) => void
  onDownload: (registration: VideoRegistration) => void
}

function promptSummary(task: VideoTaskRecord): string {
  const prompt = task.request.parameters.prompt
  if (typeof prompt === 'string' && prompt.trim().length > 0) return prompt.trim()
  return '（未提供提示词）'
}

function statusToneClass(status: VideoTaskRecord['status']): string | undefined {
  if (status === 'succeeded') return shared.okBadge
  if (status === 'failed' || status === 'cancelled') return shared.dangerBadge
  if (status === 'recovering') return shared.warnBadge
  return shared.badge
}

function TaskStatusLine({ task }: { task: VideoTaskRecord }) {
  return (
    <div className={styles.taskMetaLine}>
      <span
        className={statusToneClass(task.status)}
        data-testid="video-task-status"
        data-status={task.status}
      >
        {taskStatusLabel(task)}
      </span>
      <span>{task.profileDisplayName}</span>
      <span>
        视频 · {task.request.count} 个{task.request.resolution && ' · ' + task.request.resolution}
        {task.request.aspectRatio &&
          ' · ' + (task.request.aspectRatio === 'adaptive' ? '自适应' : task.request.aspectRatio)}
      </span>
      {task.request.references && task.request.references.length > 0 ? (
        <span>
          参考 {task.request.references.length} 项 ·{' '}
          {task.request.references.map((ref) => VIDEO_REFERENCE_ROLE_LABELS[ref.role]).join(' → ')}
        </span>
      ) : null}
      {task.replayed ? (
        <span className={shared.replayBadge} data-testid="video-task-replayed">
          回执重放 · 未重复扣费
        </span>
      ) : null}
    </div>
  )
}

function TaskFee({ task }: { task: VideoTaskRecord }) {
  if (!task.fee) return null
  return (
    <p
      className={task.fee.estimate === null || task.fee.overBudget ? shared.readonlyNote : styles.taskDetail}
    >
      <VideoFeeLine fee={task.fee} />
    </p>
  )
}

function smallCharge(task: VideoTaskRecord) {
  const gross = task.fee?.gross
  return task.invocation?.usage && gross != null && gross < 10000 ? gross : null
}

function TaskInvocationDetails({ task }: { task: VideoTaskRecord }) {
  const invocation = task.invocation
  if (invocation === null)
    return (
      <details className={styles.taskDetail}>
        <summary>请求详情</summary>
        {task.request.kind} · {task.request.aspectRatio}
      </details>
    )
  const usage = invocation.usage
  const gross = smallCharge(task)
  return (
    <div className={styles.taskDetailLines} data-testid="video-task-usage">
      <details className={styles.taskDetail}>
        <summary>调用详情</summary>
        <p data-testid="video-task-invocation">
          调用 <code className={shared.codeText}>{invocation.invocationId}</code> · 状态 {invocation.status} ·
          模型配置 v{invocation.configVersion} · {task.request.kind} · {task.request.aspectRatio}
        </p>
        {usage && (
          <p>
            用量：输入 {usage.inputTokens ?? '—'} / 输出 {usage.outputTokens ?? '—'} / 合计{' '}
            {usage.totalTokens ?? '—'} tokens
          </p>
        )}
      </details>
      {!usage && <p className={styles.taskDetail}>用量：等待完成后结算</p>}
      {gross != null && <span>实扣 {gross} 微元</span>}
    </div>
  )
}

function TaskErrorBlock({ task }: { task: VideoTaskRecord }) {
  if (task.error === null) return null
  return (
    <div className={styles.taskError} data-testid="video-task-error">
      {task.error.message}
      <details>
        <summary>错误代码</summary>
        <code>{task.error.code}</code>
      </details>
    </div>
  )
}

function RecoverAction({
  task,
  busyKey,
  canWrite,
  onRecover,
}: {
  task: VideoTaskRecord
  busyKey: string | null
  canWrite: boolean
  onRecover: (task: VideoTaskRecord) => void
}) {
  const busy = busyKey !== null
  return (
    <>
      <button
        type="button"
        className={shared.primaryButton}
        data-testid="video-task-recover"
        disabled={!canWrite || busy}
        onClick={() => onRecover(task)}
      >
        {busyKey === `task:${task.id}:recover` ? '恢复提交中…' : '恢复原任务'}
      </button>
      <span className={styles.taskHint}>沿用原任务编号恢复，不会重复扣费。</span>
    </>
  )
}

function CollectAction({
  task,
  busyKey,
  onCollect,
}: {
  task: VideoTaskRecord
  busyKey: string | null
  onCollect: (task: VideoTaskRecord) => void
}) {
  const busy = busyKey !== null
  return (
    <button
      type="button"
      className={shared.ghostButton}
      data-testid="video-task-collect"
      disabled={busy}
      onClick={() => onCollect(task)}
    >
      {busyKey === `task:${task.id}:collect` ? '查询中…' : '查询进度'}
    </button>
  )
}

function RetryAction({
  task,
  busyKey,
  canWrite,
  onRetry,
}: {
  task: VideoTaskRecord
  busyKey: string | null
  canWrite: boolean
  onRetry: (task: VideoTaskRecord) => void
}) {
  const busy = busyKey !== null
  return (
    <button
      type="button"
      className={shared.ghostButton}
      data-testid="video-task-retry"
      disabled={!canWrite || busy}
      onClick={() => onRetry(task)}
    >
      {busyKey === `task:${task.id}:retry` ? '重新提交中…' : '重新生成（新任务）'}
    </button>
  )
}

function hasPendingInvocation(task: VideoTaskRecord): boolean {
  return task.status === 'pending' && task.invocation !== null && task.invocation.invocationId.length > 0
}

function retryable(task: VideoTaskRecord): boolean {
  if (task.invocation && jimengIssue(task.invocation)) return false
  return task.status === 'failed' || task.status === 'cancelled'
}

function TaskActions({
  task,
  recoverable,
  canWrite,
  busyKey,
  onRecover,
  onRetry,
  onCollect,
}: {
  task: VideoTaskRecord
  recoverable: boolean
  canWrite: boolean
  busyKey: string | null
  onRecover: (task: VideoTaskRecord) => void
  onRetry: ((task: VideoTaskRecord) => void) | undefined
  onCollect: (task: VideoTaskRecord) => void
}) {
  const canCollect = hasPendingInvocation(task)
  const canRetry = onRetry && retryable(task)
  if (!recoverable && !canCollect && !canRetry) return null
  return (
    <div className={styles.taskActions}>
      {recoverable ? (
        <RecoverAction task={task} busyKey={busyKey} canWrite={canWrite} onRecover={onRecover} />
      ) : null}
      {canCollect ? <CollectAction task={task} busyKey={busyKey} onCollect={onCollect} /> : null}
      {canRetry ? <RetryAction task={task} busyKey={busyKey} canWrite={canWrite} onRetry={onRetry} /> : null}
    </div>
  )
}

export function VideoTaskItem({
  resultId,
  task,
  recoverable,
  canWrite,
  busyKey,
  callbacks,
}: {
  task: VideoTaskRecord
  recoverable: boolean
  canWrite: boolean
  busyKey: string | null
  resultId: string
  callbacks: TaskCallbacks
}) {
  return (
    <li
      className={styles.taskItem}
      data-testid="video-task-item"
      data-task-id={task.id}
      data-status={task.status}
      data-idempotency-key={task.idempotencyKey}
      data-invocation-id={task.invocation?.invocationId ?? ''}
    >
      <div className={styles.taskHead}>
        <strong className={styles.taskPrompt}>{promptSummary(task)}</strong>
        <span className={styles.taskTime}>{task.updatedAt.replace('T', ' ').slice(0, 19)}</span>
      </div>
      <TaskStatusLine task={task} />
      {task.registered.length > 0 ? (
        <ul id={resultId} tabIndex={-1} className={styles.resultList} data-testid="video-result-list">
          {task.registered.map((registration) => (
            <RegisteredResult
              key={`${registration.assetId}:${registration.version.versionId}`}
              task={task}
              registration={registration}
              busyKey={busyKey}
              onPlay={callbacks.onPlay}
              onDownload={callbacks.onDownload}
            />
          ))}
        </ul>
      ) : null}
      <TaskFee task={task} />
      <TaskInvocationDetails task={task} />
      <TaskErrorBlock task={task} />
      <TaskActions
        task={task}
        recoverable={recoverable}
        canWrite={canWrite}
        busyKey={busyKey}
        onRecover={callbacks.onRecover}
        onRetry={callbacks.blocked ? undefined : callbacks.onRetry}
        onCollect={callbacks.onCollect}
      />
    </li>
  )
}

function taskStatusLabel(task: VideoTaskRecord) {
  const code = task.invocation && jimengIssue(task.invocation)?.code
  if (code === 'JIMENG_UNKNOWN') return '待人工确认'
  if (code === 'JIMENG_NEED_LOGIN') return '等待登录'
  if (code === 'JIMENG_VIDEO_UNAVAILABLE') return '等待归档'
  return VIDEO_TASK_STATUS_LABELS[task.status]
}
