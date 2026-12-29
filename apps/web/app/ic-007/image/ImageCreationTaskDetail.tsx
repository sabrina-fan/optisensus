'use client'

import type { ImageCreationTask } from '../../../lib/image-creation-types.ts'
import type { ImageCreationController } from './use-image-creation-workspace.ts'
import { taskStatusLabel } from './image-creation-ui-helpers.ts'
import { ImageCreationTaskControls } from './ImageCreationTaskControls.tsx'
import { ImageCreationTaskInvocation } from './ImageCreationTaskInvocation.tsx'
import { ImageCreationTaskResult } from './ImageCreationTaskResult.tsx'
import { ImageCreationTaskSnapshot } from './ImageCreationTaskSnapshot.tsx'
import { ImageCreationTaskUsage } from './ImageCreationTaskUsage.tsx'
import styles from './ImageCreationTasks.module.css'

function TaskError({ task }: { task: ImageCreationTask }) {
  if (!task.error) return null
  return (
    <div className={styles.errorBanner} data-testid="image-task-error" data-code={task.error.code}>
      <strong>{task.error.code}</strong>：{task.error.message}
    </div>
  )
}

function TaskDetailBody({
  controller,
  task,
}: {
  controller: ImageCreationController
  task: ImageCreationTask
}) {
  return (
    <>
      <TaskError task={task} />
      <ImageCreationTaskControls
        task={task}
        canWrite={controller.canWrite}
        busy={controller.busy}
        onCollect={(item) => void controller.handleCollect(item)}
        onRecover={controller.handleRecover}
        onRetry={controller.handleRetry}
      />
      {task.status === 'succeeded' ? <ImageCreationTaskResult controller={controller} task={task} /> : null}
      <ImageCreationTaskUsage task={task} />
      <details className={styles.inspector}>
        <summary>生成参数与请求记录</summary>
        <ImageCreationTaskSnapshot task={task} />
        <ImageCreationTaskInvocation task={task} />
      </details>
    </>
  )
}

export function ImageCreationTaskDetail({ controller }: { controller: ImageCreationController }) {
  const task = controller.selectedTask
  if (!task) {
    return (
      <section className={styles.panel} data-testid="image-task-no-selection">
        <div
          className={styles.preview}
          data-testid={controller.tasks.length ? undefined : 'image-task-empty'}
        >
          <svg
            width="54"
            height="54"
            viewBox="0 0 48 48"
            aria-hidden="true"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <path
              d="M30 7H10a4 4 0 0 0-4 4v26a4 4 0 0 0 4 4h28a4 4 0 0 0 4-4V19M6 33l12-12 12 12 6-6 6 6M38 3v12m-6-6h12"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            <circle cx="25" cy="15" r="3" />
          </svg>
          <h2>{controller.tasks.length ? '选择一条记录查看图片' : '尚未生成图片'}</h2>
        </div>
      </section>
    )
  }
  return (
    <section
      className={styles.panel}
      data-testid="image-task-detail"
      data-task-id={task.id}
      data-status={task.status}
      data-invocation-id={task.invocationId ?? ''}
      data-replayed={String(task.replayed === true)}
    >
      <div className={styles.panelHeader}>
        <h2>当前作品</h2>
        <span className={styles.taskStatus} data-testid="image-task-status" data-status={task.status}>
          {taskStatusLabel(task.status)}
        </span>
      </div>
      <TaskDetailBody controller={controller} task={task} />
    </section>
  )
}
