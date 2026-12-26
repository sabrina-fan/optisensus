'use client'

import type { ImageCreationTask } from '../../../lib/image-creation-types.ts'
import type { ImageCreationController } from './use-image-creation-workspace.ts'
import { taskStatusLabel } from './image-creation-ui-helpers.ts'
import { ImageCreationTaskControls } from './ImageCreationTaskControls.tsx'
import { ImageCreationTaskInvocation } from './ImageCreationTaskInvocation.tsx'
import { ImageCreationTaskResult } from './ImageCreationTaskResult.tsx'
import { ImageCreationTaskSnapshot } from './ImageCreationTaskSnapshot.tsx'
import { ImageCreationTaskUsage } from './ImageCreationTaskUsage.tsx'
import styles from './ImageCreation.module.css'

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
      <ImageCreationTaskSnapshot task={task} />
      <ImageCreationTaskControls
        task={task}
        canWrite={controller.canWrite}
        busy={controller.busy}
        onCollect={(item) => void controller.handleCollect(item)}
        onRecover={controller.handleRecover}
        onRetry={controller.handleRetry}
      />
      {task.status === 'succeeded' ? <ImageCreationTaskResult controller={controller} task={task} /> : null}
      <ImageCreationTaskInvocation task={task} />
      <ImageCreationTaskUsage task={task} />
    </>
  )
}

export function ImageCreationTaskDetail({ controller }: { controller: ImageCreationController }) {
  const task = controller.selectedTask
  if (!task) {
    return (
      <section className={styles.panel} data-testid="image-task-no-selection">
        <p className={styles.emptyInline}>提交生成后可在此查看请求快照、实际张数、归档与用量。</p>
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
        <h2>任务详情</h2>
        <span className={styles.taskStatus} data-testid="image-task-status" data-status={task.status}>
          {taskStatusLabel(task.status)}
        </span>
      </div>
      <TaskDetailBody controller={controller} task={task} />
    </section>
  )
}
