'use client'

import type { ImageCreationTask } from '../../../lib/image-creation-types.ts'
import type { ImageCreationController } from './use-image-creation-workspace.ts'
import { formatTaskTime, shortPrompt, taskStatusLabel } from './image-creation-ui-helpers.ts'
import styles from './ImageCreation.module.css'

function TaskItem({
  task,
  selected,
  onSelect,
}: {
  task: ImageCreationTask
  selected: boolean
  onSelect: (id: string) => void
}) {
  return (
    <button
      type="button"
      className={selected ? styles.taskItemSelected : styles.taskItem}
      data-testid="image-task-item"
      data-task-id={task.id}
      data-status={task.status}
      data-selected={String(selected)}
      aria-pressed={selected}
      onClick={() => onSelect(task.id)}
    >
      <span className={styles.taskPrompt}>
        {task.snapshot.split ? `第 ${task.snapshot.split.index}/${task.snapshot.split.total} 张 · ` : null}
        {shortPrompt(task.snapshot.prompt)}
      </span>
      <span className={styles.taskMeta}>
        <span className={styles.taskStatus} data-status={task.status}>
          {taskStatusLabel(task.status)}
        </span>
        <span>
          {task.snapshot.aspectRatio} · {task.snapshot.count} 张 · 参考 {task.snapshot.references.length} 张
        </span>
        <span>{formatTaskTime(task.createdAt)}</span>
      </span>
    </button>
  )
}

export function ImageCreationTaskList({ controller }: { controller: ImageCreationController }) {
  const { tasks, selectedTask, setSelectedTaskId } = controller
  return (
    <section className={styles.panel} data-testid="image-task-list">
      <div className={styles.panelHeader}>
        <h2>生成历史与恢复</h2>
        <span className={styles.toolbarTag}>{tasks.length} 条</span>
      </div>
      {tasks.length === 0 ? (
        <p className={styles.emptyInline} data-testid="image-task-empty">
          尚无生成任务。提交后在此保留请求快照、实际张数核对、归档与用量，刷新页面仍可恢复。
        </p>
      ) : (
        <div className={styles.taskList}>
          {tasks.map((task) => (
            <TaskItem
              key={task.id}
              task={task}
              selected={selectedTask?.id === task.id}
              onSelect={setSelectedTaskId}
            />
          ))}
        </div>
      )}
    </section>
  )
}
