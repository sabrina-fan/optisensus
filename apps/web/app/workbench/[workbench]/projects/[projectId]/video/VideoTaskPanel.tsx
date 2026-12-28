'use client'

import { videoFeeText } from '../../../../../../lib/video-price.ts'
import { recoverableVideoTasks } from '../../../../../../lib/video-generation-tasks.ts'
import {
  VIDEO_REFERENCE_ROLE_LABELS,
  VIDEO_TASK_STATUS_LABELS,
  type VideoRegistration,
  type VideoTaskRecord,
} from '../../../../../../lib/video-generation-types.ts'
import { PreviewPanel, RegisteredResult } from './VideoTaskResultParts.tsx'
import type { VideoPreview } from './video-workspace-types.ts'
import styles from './video.module.css'

type TaskCallbacks = {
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
        {VIDEO_TASK_STATUS_LABELS[task.status]}
      </span>
      <span>{task.profileDisplayName}</span>
      <span>
        {task.request.kind} · {task.request.count} 个
        {task.request.resolution && ' · ' + task.request.resolution}
        {task.request.aspectRatio ? ` · ${task.request.aspectRatio}` : ''}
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

function TaskInvocationDetails({ task }: { task: VideoTaskRecord }) {
  const invocation = task.invocation
  if (invocation === null) return null
  const usage = invocation.usage
  return (
    <div className={styles.taskDetailLines}>
      <p className={styles.taskDetail} data-testid="video-task-invocation">
        调用 <code>{invocation.invocationId}</code> · 状态 {invocation.status} · 模型配置 v
        {invocation.configVersion}
      </p>
      {task.fee && <p className={styles.taskDetail}>{videoFeeText(task.fee)}</p>}
      {usage ? (
        <div className={styles.taskDetail} data-testid="video-task-usage">
          用量：输入 {usage.inputTokens ?? '—'} / 输出 {usage.outputTokens ?? '—'} / 合计{' '}
          {usage.totalTokens ?? '—'} tokens
          {task.fee?.gross != null && task.fee.gross < 10000 && <> · 实扣 {task.fee.gross} 微元</>}
        </div>
      ) : (
        <p className={styles.taskDetail} data-testid="video-task-usage">
          用量：等待完成后结算
        </p>
      )}
    </div>
  )
}

function TaskErrorBlock({ task }: { task: VideoTaskRecord }) {
  if (task.error === null) return null
  return (
    <p className={styles.taskError} data-testid="video-task-error">
      <code>{task.error.code}</code> · {task.error.message}
    </p>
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
        {busyKey === `task:${task.id}:recover` ? '恢复提交中…' : '恢复提交（同幂等键）'}
      </button>
      <span className={styles.taskHint}>
        回执丢失或服务暂不可用时可恢复，沿用同一幂等键，不会重复提交与扣费。
      </span>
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
      {busyKey === `task:${task.id}:retry` ? '重新提交中…' : '新幂等键重试'}
    </button>
  )
}

function hasPendingInvocation(task: VideoTaskRecord): boolean {
  return task.status === 'pending' && task.invocation !== null && task.invocation.invocationId.length > 0
}

function retryable(task: VideoTaskRecord): boolean {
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
  onRetry: (task: VideoTaskRecord) => void
  onCollect: (task: VideoTaskRecord) => void
}) {
  const canCollect = hasPendingInvocation(task)
  const canRetry = retryable(task)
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
      <TaskInvocationDetails task={task} />
      <TaskErrorBlock task={task} />
      <TaskActions
        task={task}
        recoverable={recoverable}
        canWrite={canWrite}
        busyKey={busyKey}
        onRecover={callbacks.onRecover}
        onRetry={callbacks.onRetry}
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
      <p className={styles.metaText} data-testid="video-task-empty">
        当前项目还没有视频生成任务。
      </p>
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
  preview,
  onRecover,
  onRetry,
  onCollect,
  onPlay,
  onDownload,
  onClosePreview,
}: {
  tasks: readonly VideoTaskRecord[]
  canWrite: boolean
  busyKey: string | null
  preview: VideoPreview | null
  onRecover: (task: VideoTaskRecord) => void
  onRetry: (task: VideoTaskRecord) => void
  onCollect: (task: VideoTaskRecord) => void
  onPlay: (task: VideoTaskRecord, registration: VideoRegistration) => void
  onDownload: (registration: VideoRegistration) => void
  onClosePreview: () => void
}) {
  const callbacks: TaskCallbacks = { onRecover, onRetry, onCollect, onPlay, onDownload }
  return (
    <section className={styles.panel} data-testid="video-task-panel">
      <div className={styles.panelHead}>
        <div>
          <h2>生成任务与归档结果</h2>
          <p className={styles.metaText}>
            任务保存在当前浏览器并持久化幂等键；进行中任务定时自动查单，也可手动查询、恢复提交或用新幂等键重试。
          </p>
        </div>
        <span className={styles.badge} data-testid="video-task-count">
          {tasks.length} 个任务
        </span>
      </div>
      {preview ? <PreviewPanel preview={preview} onClose={onClosePreview} /> : null}
      <TaskList tasks={tasks} canWrite={canWrite} busyKey={busyKey} callbacks={callbacks} />
    </section>
  )
}
