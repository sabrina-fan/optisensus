'use client'

import { useState } from 'react'
import studio from './studio.module.css'
import type { JmTaskSummary, JmTaskTrashEntry } from '../../../../../../lib/narration-types.ts'
import styles from './narration.module.css'
import { ConfirmPanel, TrashPanel } from './NarrationTrash.tsx'
import type { RecyclePending } from './use-narration-recycle.ts'

function TaskDeleteButton({
  taskId,
  busy,
  onDelete,
}: {
  taskId: string
  busy: boolean
  onDelete: () => void
}) {
  return (
    <button
      className={styles.dangerLink}
      type="button"
      data-testid="narration-task-delete"
      data-task-id={taskId}
      disabled={busy}
      onClick={onDelete}
    >
      删除
    </button>
  )
}

function TaskItem({
  task,
  active,
  canWrite,
  busy,
  onOpen,
  onRequestDelete,
}: {
  task: JmTaskSummary
  active: boolean
  canWrite: boolean
  busy: boolean
  onOpen: (taskId: string) => void
  onRequestDelete: (task: JmTaskSummary) => void
}) {
  return (
    <li className={styles.taskRow}>
      <button
        className={active ? styles.taskItemActive : styles.taskItem}
        type="button"
        data-testid="narration-task-item"
        data-task-id={task.id}
        data-version={task.version}
        data-kind={task.kind}
        aria-current={active ? 'true' : undefined}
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
      {canWrite ? (
        <TaskDeleteButton taskId={task.id} busy={busy} onDelete={() => onRequestDelete(task)} />
      ) : null}
    </li>
  )
}

function TaskPanelHeader({
  trashCount,
  trashOpen,
  canWrite,
  busy,
  onNew,
  onToggleTrash,
}: {
  trashCount: number
  trashOpen: boolean
  canWrite: boolean
  busy: boolean
  onNew: () => void
  onToggleTrash: () => void
}) {
  return (
    <div className={styles.panelHead}>
      <div>
        <small>DREAM · STUDIO</small>
        <h2>口播任务</h2>
      </div>
      <div className={styles.actions}>
        <button
          className={styles.ghostButton}
          type="button"
          data-testid="narration-trash-toggle"
          data-count={trashCount}
          aria-expanded={trashOpen}
          onClick={onToggleTrash}
        >
          回收站（{trashCount}）
        </button>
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
    </div>
  )
}

function TaskItems({
  tasks,
  activeTaskId,
  canWrite,
  busy,
  onOpen,
  onRequestDelete,
}: {
  tasks: readonly JmTaskSummary[]
  activeTaskId: string | null
  canWrite: boolean
  busy: boolean
  onOpen: (taskId: string) => void
  onRequestDelete: (task: JmTaskSummary) => void
}) {
  if (tasks.length === 0) {
    return (
      <p className={styles.metaText} data-testid="narration-task-empty">
        当前项目还没有口播任务草稿。
      </p>
    )
  }
  return (
    <ul className={styles.taskList} data-testid="narration-task-list">
      {tasks.map((task) => (
        <TaskItem
          key={task.id}
          task={task}
          active={activeTaskId === task.id}
          canWrite={canWrite}
          busy={busy}
          onOpen={onOpen}
          onRequestDelete={onRequestDelete}
        />
      ))}
    </ul>
  )
}

type NarrationTaskListProps = {
  tasks: readonly JmTaskSummary[]
  trash: readonly JmTaskTrashEntry[]
  activeTaskId: string | null
  canWrite: boolean
  busy: boolean
  trashOpen: boolean
  pending: RecyclePending | null
  onNew: () => void
  onOpen: (taskId: string) => void
  onToggleTrash: () => void
  onRequestDelete: (task: JmTaskSummary) => void
  onRequestRestore: (entry: JmTaskTrashEntry) => void
  onRequestPurge: (entry: JmTaskTrashEntry) => void
  onConfirm: () => void
  onCancelConfirm: () => void
}

type TaskListExtraProps = Pick<
  NarrationTaskListProps,
  | 'trash'
  | 'canWrite'
  | 'busy'
  | 'trashOpen'
  | 'pending'
  | 'onRequestRestore'
  | 'onRequestPurge'
  | 'onConfirm'
  | 'onCancelConfirm'
>

function TaskListExtra(props: TaskListExtraProps) {
  const { trash, canWrite, busy, trashOpen, pending, onRequestRestore, onRequestPurge } = props
  return (
    <>
      {!canWrite ? (
        <p className={styles.readonlyNote} data-testid="narration-readonly-note">
          当前角色只读，可查看任务与回收站，不能新建、编辑、删除、恢复、清理或发起生成。
        </p>
      ) : null}
      {trashOpen ? (
        <TrashPanel
          trash={trash}
          canWrite={canWrite}
          busy={busy}
          onRequestRestore={onRequestRestore}
          onRequestPurge={onRequestPurge}
        />
      ) : null}
      {pending ? (
        <ConfirmPanel
          pending={pending}
          canWrite={canWrite}
          busy={busy}
          onConfirm={props.onConfirm}
          onCancel={props.onCancelConfirm}
        />
      ) : null}
    </>
  )
}

export function NarrationTaskList(props: NarrationTaskListProps) {
  const [folded, setFolded] = useState(false)
  const { tasks, trash, activeTaskId, canWrite, busy, trashOpen, onNew, onOpen } = props
  return (
    <aside className={studio.sidebar} aria-label="任务侧栏" data-testid="narration-task-panel">
      <TaskPanelHeader
        trashCount={trash.length}
        trashOpen={trashOpen}
        canWrite={canWrite}
        busy={busy}
        onNew={onNew}
        onToggleTrash={props.onToggleTrash}
      />
      <div className={studio.links}>
        <button
          type="button"
          aria-controls="jm-task-list"
          aria-expanded={!folded}
          onClick={() => setFolded(!folded)}
        >
          {folded ? '展开任务' : '折叠任务'} · {tasks.length}
        </button>
        <a href="#jm-models">模型授权</a>
      </div>
      <div id="jm-task-list" hidden={folded}>
        <TaskItems
          tasks={tasks}
          activeTaskId={activeTaskId}
          canWrite={canWrite}
          busy={busy}
          onOpen={onOpen}
          onRequestDelete={props.onRequestDelete}
        />
      </div>
      <TaskListExtra
        trash={trash}
        canWrite={canWrite}
        busy={busy}
        trashOpen={trashOpen}
        pending={props.pending}
        onRequestRestore={props.onRequestRestore}
        onRequestPurge={props.onRequestPurge}
        onConfirm={props.onConfirm}
        onCancelConfirm={props.onCancelConfirm}
      />
    </aside>
  )
}
