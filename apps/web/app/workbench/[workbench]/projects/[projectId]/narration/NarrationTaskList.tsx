'use client'

import type { JmTaskSummary } from '../../../../../../lib/narration-types.ts'
import styles from './narration.module.css'

function TaskItem({
  task,
  active,
  busy,
  onOpen,
}: {
  task: JmTaskSummary
  active: boolean
  busy: boolean
  onOpen: (taskId: string) => void
}) {
  return (
    <li>
      <button
        className={active ? styles.taskItemActive : styles.taskItem}
        type="button"
        data-testid="narration-task-item"
        data-task-id={task.id}
        data-version={task.version}
        data-kind={task.kind}
        data-active={String(active)}
        disabled={busy}
        onClick={() => onOpen(task.id)}
      >
        <span className={styles.taskItemHead}>
          <strong>{task.name}</strong>
          <span className={styles.taskItemHead}>
            {task.kind === 'tour' ? <span className={styles.okBadge}>场景带看</span> : null}
            <span className={styles.badge}>v{task.version}</span>
          </span>
        </span>
        <span className={styles.taskItemMeta}>
          {task.modelProfileKey ?? '未选择模型'}
          {task.modelConfigVersion === null ? '' : ` · 配置 v${task.modelConfigVersion}`}
        </span>
        <span className={styles.taskItemMeta}>
          {task.libraryName ?? '未套用素材'}
          {' · '}
          人物{task.media.person ? '已选' : '未选'}
          {' · '}
          音色{task.media.voice ? '已选' : '未选'}
        </span>
      </button>
    </li>
  )
}

export function NarrationTaskList({
  tasks,
  activeTaskId,
  canWrite,
  busy,
  onNew,
  onOpen,
}: {
  tasks: readonly JmTaskSummary[]
  activeTaskId: string | null
  canWrite: boolean
  busy: boolean
  onNew: () => void
  onOpen: (taskId: string) => void
}) {
  return (
    <section className={styles.panel} data-testid="narration-task-panel">
      <div className={styles.panelHead}>
        <div>
          <h2>口播任务</h2>
          <p className={styles.metaText}>点击任务可重开草稿并核对版本、人物、音色、文案、场景与模型参数。</p>
        </div>
        <button
          className={styles.primaryButton}
          type="button"
          data-testid="narration-task-new"
          disabled={busy || !canWrite}
          onClick={onNew}
        >
          新建口播任务
        </button>
      </div>
      {!canWrite ? (
        <p className={styles.readonlyNote} data-testid="narration-readonly-note">
          当前角色只读，可查看任务与模型状态，不能新建、编辑或发起生成。
        </p>
      ) : null}
      {tasks.length === 0 ? (
        <p className={styles.metaText} data-testid="narration-task-empty">
          当前项目还没有口播任务草稿。
        </p>
      ) : (
        <ul className={styles.taskList} data-testid="narration-task-list">
          {tasks.map((task) => (
            <TaskItem
              key={task.id}
              task={task}
              active={activeTaskId === task.id}
              busy={busy}
              onOpen={onOpen}
            />
          ))}
        </ul>
      )}
    </section>
  )
}
