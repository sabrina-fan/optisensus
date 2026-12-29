'use client'

import { VideoFeeLine } from '../../../../../../lib/VideoOrderHistory.tsx'
import {
  jimengIssue,
  needsOriginalOrder,
  recoverableVideoTasks,
} from '../../../../../../lib/video-generation-tasks.ts'
import {
  VIDEO_REFERENCE_ROLE_LABELS,
  VIDEO_TASK_STATUS_LABELS,
  type VideoRegistration,
  type VideoTaskRecord,
} from '../../../../../../lib/video-generation-types.ts'
import { RegisteredResult } from './VideoTaskResultParts.tsx'
import styles from './video.module.css'

type TaskCallbacks = {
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
  if (status === 'succeeded') return styles.okBadge
  if (status === 'failed' || status === 'cancelled') return styles.dangerBadge
  if (status === 'recovering') return styles.warnBadge
  return styles.badge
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
        <span className={styles.replayBadge} data-testid="video-task-replayed">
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
      className={task.fee.estimate === null || task.fee.overBudget ? styles.readonlyNote : styles.taskDetail}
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
          调用 <code>{invocation.invocationId}</code> · 状态 {invocation.status} · 模型配置 v
          {invocation.configVersion} · {task.request.kind} · {task.request.aspectRatio}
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
        className={styles.primaryButton}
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
      className={styles.ghostButton}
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
      className={styles.ghostButton}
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

function VideoTaskItem({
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
      {task.registered.length > 0 ? (
        <ul className={styles.resultList} data-testid="video-result-list">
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
    </li>
  )
}

function TaskList({
  tasks,
  canWrite,
  busyKey,
  callbacks,
}: {
  tasks: readonly VideoTaskRecord[]
  canWrite: boolean
  busyKey: string | null
  callbacks: TaskCallbacks
}) {
  if (tasks.length === 0) {
    return (
      <div className={styles.empty} data-testid="video-task-empty">
        <svg aria-hidden="true" viewBox="0 0 480 220" fill="none">
          <circle cx="335" cy="82" r="36" fill="currentColor" opacity=".48" />
          <path fill="currentColor" opacity=".14" d="M0 147Q72 126 130 94T232 85T369 123L480 104V220H0Z" />
          <path fill="currentColor" opacity=".28" d="M0 164C94 130 196 179 282 131S386 120 480 76V220H0Z" />
          <path fill="currentColor" opacity=".38" d="M0 118C95 122 162 202 265 172S402 143 480 188V220H0Z" />
          <path
            stroke="currentColor"
            strokeWidth="2"
            d="M20 44V20H44M436 20H460V44M20 176V200H44M436 200H460V176M232 110H248M240 102V118"
          />
        </svg>
        <strong>还没有生成任务</strong>
        <p className={styles.metaText}>
          {canWrite ? '确认费用后，任务会显示在这里。' : '此浏览器暂无可查看的任务。'}
        </p>
      </div>
    )
  }
  const recoverableIds = new Set(recoverableVideoTasks(tasks).map((task) => task.id))
  return (
    <ul className={styles.taskList} data-testid="video-task-list">
      {tasks.map((task) => (
        <VideoTaskItem
          key={task.id}
          task={task}
          recoverable={recoverableIds.has(task.id)}
          canWrite={canWrite}
          busyKey={busyKey}
          callbacks={callbacks}
        />
      ))}
    </ul>
  )
}

export function VideoTaskPanel({
  tasks,
  canWrite,
  busyKey,
  onRecover,
  onRetry,
  onCollect,
  onPlay,
  onDownload,
}: {
  tasks: readonly VideoTaskRecord[]
  canWrite: boolean
  busyKey: string | null
  onRecover: (task: VideoTaskRecord) => void
  onRetry: (task: VideoTaskRecord) => void
  onCollect: (task: VideoTaskRecord) => void
  onPlay: (task: VideoTaskRecord, registration: VideoRegistration) => void
  onDownload: (registration: VideoRegistration) => void
}) {
  const blocked = tasks.some(needsOriginalOrder)
  const callbacks: TaskCallbacks = { onRecover, onRetry, onCollect, onPlay, onDownload, blocked }
  return (
    <section className={styles.panel} data-testid="video-task-panel">
      <div className={styles.panelHead}>
        <div>
          <h2>任务与结果</h2>
          <p className={styles.metaText}>此浏览器 · 生成中自动更新</p>
        </div>
        <span className={styles.badge} data-testid="video-task-count">
          {tasks.length} 个任务
        </span>
      </div>
      {blocked && <p>即梦原单尚未确认，请先核对原单，勿重复提交或换模。</p>}
      <TaskList tasks={tasks} canWrite={canWrite} busyKey={busyKey} callbacks={callbacks} />
    </section>
  )
}

function taskStatusLabel(task: VideoTaskRecord) {
  const code = task.invocation && jimengIssue(task.invocation)?.code
  if (code === 'JIMENG_UNKNOWN') return '待人工确认'
  if (code === 'JIMENG_NEED_LOGIN') return '等待登录'
  if (code === 'JIMENG_VIDEO_UNAVAILABLE') return '等待归档'
  return VIDEO_TASK_STATUS_LABELS[task.status]
}
