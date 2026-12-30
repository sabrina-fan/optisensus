'use client'

import { needsOriginalOrder, recoverableVideoTasks } from '../../../../../../lib/video-generation-tasks.ts'
import type { VideoRegistration, VideoTaskRecord } from '../../../../../../lib/video-generation-types.ts'
import { VideoTaskItem, type TaskCallbacks } from './VideoTaskItem.tsx'
import shared from './video.module.css'
import styles from './video-task.module.css'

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
        <strong>还没有生成任务</strong>
        <p className={shared.metaText}>
          {canWrite ? '确认费用后，任务会显示在这里。' : '此浏览器暂无可查看的任务。'}
        </p>
      </div>
    )
  }
  const recoverableIds = new Set(recoverableVideoTasks(tasks).map((task) => task.id))
  return (
    <ul className={styles.taskList} data-testid="video-task-list">
      {tasks.map((task, index) => (
        <VideoTaskItem
          key={task.id}
          resultId={`video-take-${index}`}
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
    <section className={shared.panel} data-testid="video-task-panel">
      <div className={shared.panelHead}>
        <div>
          <h2>任务与结果</h2>
          <p className={shared.metaText}>此浏览器 · 生成中自动更新</p>
        </div>
        {canWrite && (
          <a className={shared.editLink} href="#video-editor">
            返回编辑
          </a>
        )}
        <span className={shared.badge} data-testid="video-task-count">
          {tasks.length} 个任务
        </span>
      </div>
      {blocked && <p>即梦原单尚未确认，请先核对原单，勿重复提交或换模。</p>}
      <TaskList tasks={tasks} canWrite={canWrite} busyKey={busyKey} callbacks={callbacks} />
    </section>
  )
}
