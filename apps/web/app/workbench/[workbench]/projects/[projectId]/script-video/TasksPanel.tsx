'use client'

import {
  failedTasksOf,
  shortDigest,
  taskKindLabel,
  taskStatusLabel,
} from '../../../../../../lib/script-video-model.ts'
import type { ScriptTaskView } from '../../../../../../lib/script-video-types.ts'
import type { ScriptVideoWorkspaceController } from './use-script-video-workspace.ts'
import detailStyles from './script-video-detail.module.css'
import styles from './script-video.module.css'

function PromptSummary({ task }: { task: ScriptTaskView }) {
  const result = task.result
  return (
    <div className={detailStyles.taskResult} data-testid="script-video-task-prompt">
      <div className={styles.small}>
        模型 {result.modelId ?? '—'} · 渠道 {result.provider ?? '—'} · 调用{' '}
        {shortDigest(result.invocationId ?? task.invocationId, 12)}
      </div>
      <p className={detailStyles.taskPrompt}>{result.promptText}</p>
    </div>
  )
}

function AssetSummary({ task }: { task: ScriptTaskView }) {
  const result = task.result
  return (
    <div className={detailStyles.taskResult} data-testid="script-video-task-asset">
      <div className={styles.small}>
        模型 {result.modelId ?? task.profileKey} · 素材 {result.assetId} · 版本 {result.assetVersionId ?? '—'}{' '}
        · {result.width && result.height ? `${result.width}x${result.height} · ` : ''}
        {result.byteSize ? `${result.byteSize} B · ` : ''}
        sha {shortDigest(result.digest, 12)}
      </div>
    </div>
  )
}

function TaskResultSummary({ task }: { task: ScriptTaskView }) {
  if (task.kind === 'storyboard' && task.result.promptText) return <PromptSummary task={task} />
  if (task.kind === 'video' && task.result.assetId) return <AssetSummary task={task} />
  return null
}

function TaskHeader({ task }: { task: ScriptTaskView }) {
  return (
    <div className={detailStyles.taskHead}>
      <strong>
        文案 {task.itemKey} · {taskKindLabel(task.kind)}
      </strong>
      <span
        className={
          task.status === 'failed'
            ? styles.badgeDanger
            : task.status === 'succeeded'
              ? styles.badge
              : styles.badgeMuted
        }
        data-testid="script-video-task-status"
      >
        {taskStatusLabel(task.status)}
      </span>
    </div>
  )
}

function RetryTaskButton({
  task,
  busy,
  canWrite,
  onRetry,
}: {
  task: ScriptTaskView
  busy: boolean
  canWrite: boolean
  onRetry: (task: ScriptTaskView) => void
}) {
  if (task.kind === 'video' && task.status === 'pending')
    return (
      <button
        type="button"
        className={styles.buttonSmall}
        disabled={busy || !canWrite}
        data-testid="script-video-quote"
        onClick={() => onRetry(task)}
      >
        核对第 {task.itemKey} 段费用并生成
      </button>
    )
  if (task.status !== 'failed') return null
  return (
    <button
      type="button"
      className={styles.buttonSmall}
      data-testid="script-video-retry-task"
      data-kind={task.kind}
      data-item-key={task.itemKey}
      disabled={busy || !canWrite}
      onClick={() => onRetry(task)}
    >
      {task.errorCode === 'SCRIPT_VIDEO_RECEIPT_UNKNOWN' ? '查询原单' : '重试此项'}
    </button>
  )
}

function TaskItem({
  task,
  busy,
  canWrite,
  onRetry,
}: {
  task: ScriptTaskView
  busy: boolean
  canWrite: boolean
  onRetry: (task: ScriptTaskView) => void
}) {
  return (
    <li
      className={detailStyles.taskItem}
      data-testid="script-video-task-item"
      data-task-id={task.taskId}
      data-kind={task.kind}
      data-item-key={task.itemKey}
      data-status={task.status}
      data-attempt={task.attempt}
      data-profile-key={task.profileKey}
    >
      <TaskHeader task={task} />
      <div className={styles.small}>
        尝试 {task.attempt} · 模型配置 {task.profileKey}
        {task.invocationId ? ` · 调用 ${shortDigest(task.invocationId, 12)}` : ''}
      </div>
      <TaskResultSummary task={task} />
      {task.errorCode ? (
        <p className={detailStyles.taskError} data-testid="script-video-task-error">
          {task.errorCode}：{task.errorMessage ?? '任务失败'}
        </p>
      ) : null}
      <RetryTaskButton task={task} busy={busy} canWrite={canWrite} onRetry={onRetry} />
    </li>
  )
}

export function TasksPanel({
  controller,
  canWrite,
}: {
  controller: ScriptVideoWorkspaceController
  canWrite: boolean
}) {
  const detail = controller.state.detail
  if (!detail) return null
  const tasks = detail.tasks
  const failed = failedTasksOf(tasks)
  const busy = controller.state.busy !== null
  return (
    <section id="script-tasks" tabIndex={-1} className={styles.panel} data-testid="script-video-tasks">
      <div className={styles.panelHead}>
        <div>
          <h2>生成任务</h2>
          <p className={styles.small}>
            当前版本 v{detail.version.version} · {tasks.length} 项任务 · {failed.length} 项失败
          </p>
        </div>
        <button
          type="button"
          className={styles.buttonSecondary}
          data-testid="script-video-retry-all"
          disabled={busy || !canWrite || failed.length === 0}
          onClick={() => void controller.retryFailedTasks()}
        >
          重试全部失败项
        </button>
      </div>
      {tasks.length === 0 ? (
        <p className={styles.empty} data-testid="script-video-task-empty">
          {canWrite ? '当前版本未开启 AI 分镜或自动生成，可启用后保存生成任务。' : '当前版本暂无生成任务。'}
        </p>
      ) : (
        <ul className={detailStyles.taskList}>
          {tasks.map((task) => (
            <TaskItem
              key={task.taskId}
              task={task}
              busy={busy}
              canWrite={canWrite}
              onRetry={(target) => void controller.retryFailedTasks(target)}
            />
          ))}
        </ul>
      )}
    </section>
  )
}
