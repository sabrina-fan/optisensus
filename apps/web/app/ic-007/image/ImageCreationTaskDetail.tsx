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
        <div className={styles.preview}>
          <svg viewBox="0 0 320 180" aria-hidden="true">
            <circle cx="221" cy="56" r="27" fill="currentColor" opacity=".75" />
            <path d="M0 113 77 52 132 99 168 70 255 129 320 104V180H0Z" fill="currentColor" opacity=".22" />
            <path d="M0 141Q84 98 156 125T320 89V180H0Z" fill="currentColor" opacity=".36" />
            <path d="M0 158Q89 128 182 149T320 123V180H0Z" fill="currentColor" opacity=".55" />
          </svg>
          <h2>图片预览</h2>
          <p className={styles.emptyInline}>选择一条生成记录，查看图片和创作参数。</p>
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
        <h2>任务详情</h2>
        <span className={styles.taskStatus} data-testid="image-task-status" data-status={task.status}>
          {taskStatusLabel(task.status)}
        </span>
      </div>
      <TaskDetailBody controller={controller} task={task} />
    </section>
  )
}
