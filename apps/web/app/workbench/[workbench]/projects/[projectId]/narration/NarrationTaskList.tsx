'use client'

import { useMemo, useRef, type KeyboardEvent, type RefObject } from 'react'
import { ResizablePanel } from '@optisensus/ui'
import studio from './rail.module.css'
import type { JmTaskSummary, JmTaskTrashEntry } from '../../../../../../lib/narration-types.ts'
import styles from './narration.module.css'
import { ConfirmPanel, TrashPanel } from './NarrationTrash.tsx'
import type { RecyclePending } from './use-narration-recycle.ts'

function TaskDeleteButton({
  task,
  busy,
  onDelete,
}: {
  task: JmTaskSummary
  busy: boolean
  onDelete: () => void
}) {
  return (
    <button
      className={studio.remove}
      aria-label={'删除任务 ' + task.name + '，任务 ID ' + task.id}
      title="移入回收站"
      type="button"
      data-testid="narration-task-delete"
      data-task-id={task.id}
      disabled={busy}
      onClick={onDelete}
    >
      <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
        <path
          d="M2 4h12M6 4V2h4v2M4 5l1 9h6l1-9M7 7v5m2-5v5"
          stroke="currentColor"
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  )
}

function TaskItem({
  code,
  task,
  active,
  canWrite,
  busy,
  onOpen,
  onRequestDelete,
}: {
  code: string
  task: JmTaskSummary
  active: boolean
  canWrite: boolean
  busy: boolean
  onOpen: (taskId: string) => void
  onRequestDelete: (task: JmTaskSummary) => void
}) {
  return (
    <li className={studio.row}>
      <button
        className={studio.item}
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
        <span className={studio.info}>
          <strong>{task.name}</strong>
          <span>
            {task.kind === 'tour' ? '场景带看' : '连续口播'} · v{task.version}{' '}
            <bdi aria-hidden="true" className={studio.code}>
              #{code}
            </bdi>
            <span className={studio.sr}>任务 ID {task.id}</span>
          </span>
        </span>
        <span className={studio.sr}>
          {task.modelProfileKey ?? '未选择模型'}
          {task.modelConfigVersion === null ? '' : ` · 配置 v${task.modelConfigVersion}`}
        </span>
        <span className={studio.sr}>
          {task.libraryName ?? '未套用素材'}
          {' · '}
          人物{task.media.person ? '已选' : '未选'}
          {' · '}
          音色{task.media.voice ? '已选' : '未选'}
        </span>
      </button>
      {canWrite ? <TaskDeleteButton task={task} busy={busy} onDelete={() => onRequestDelete(task)} /> : null}
    </li>
  )
}

function TaskPanelHeader({ canWrite, busy, onNew, tasks }: NarrationTaskListProps) {
  return (
    <>
      <header className={studio.title}>
        <h1>即梦工作台</h1>
      </header>
      <div hidden={!canWrite} className={studio.creation}>
        {(['narration', 'tour'] as const).map((kind) => (
          <button
            key={kind}
            className={studio.create}
            type="button"
            data-testid={kind === 'tour' ? 'narration-tour-new' : 'narration-task-new'}
            disabled={busy || !canWrite}
            onClick={() => onNew(kind)}
          >
            <span aria-hidden="true">＋</span>
            {kind === 'tour' ? '新建带看' : '新建口播'}
          </button>
        ))}
      </div>
      <div className={studio.count}>
        全部任务 <span>{tasks.length}</span>
      </div>
    </>
  )
}

type TrashFocus = { trashButton: RefObject<HTMLButtonElement | null> }

function TaskTools({
  canWrite,
  activeTaskId,
  children,
  trash,
  trashOpen,
  onToggleTrash,
  trashButton,
}: NarrationTaskListProps & TrashFocus) {
  return (
    <footer className={studio.tools}>
      {children}
      <button
        type="button"
        ref={trashButton}
        data-testid="narration-trash-toggle"
        data-count={trash.length}
        aria-expanded={trashOpen}
        onClick={onToggleTrash}
      >
        回收站（{trash.length}）
      </button>
      <a href="#jm-models">模型授权</a>
      {(canWrite || activeTaskId) && <a href="#jm-settings">作品设置</a>}
    </footer>
  )
}

function TaskItems({
  codes,
  tasks,
  activeTaskId,
  canWrite,
  busy,
  onOpen,
  onRequestDelete,
}: {
  codes: ReadonlyMap<string, string>
  tasks: readonly JmTaskSummary[]
  activeTaskId: string | null
  canWrite: boolean
  busy: boolean
  onOpen: (taskId: string) => void
  onRequestDelete: (task: JmTaskSummary) => void
}) {
  if (tasks.length === 0) {
    return (
      <p className={studio.empty} data-testid="narration-task-empty">
        暂无任务
      </p>
    )
  }
  return (
    <ul className={studio.list} data-testid="narration-task-list">
      {tasks.map((task) => (
        <TaskItem
          key={task.id}
          code={codes.get(task.id) ?? task.id}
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
  projectNavigation?: React.ReactNode
  children: React.ReactNode
  tasks: readonly JmTaskSummary[]
  trash: readonly JmTaskTrashEntry[]
  activeTaskId: string | null
  canWrite: boolean
  busy: boolean
  trashOpen: boolean
  pending: RecyclePending | null
  onNew: (kind: 'tour' | 'narration') => void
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
  | 'activeTaskId'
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

function TaskListExtra(props: TaskListExtraProps & TrashFocus) {
  const { trash, canWrite, busy, trashOpen, pending, onRequestRestore, onRequestPurge } = props
  return (
    <>
      {!canWrite ? (
        <p className={styles.readonlyNote} data-testid="narration-readonly-note">
          只读成员可查看任务与回收站。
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
          key={pending.kind === 'purge' ? props.activeTaskId : null}
          pending={pending}
          trashButton={props.trashButton}
          canWrite={canWrite}
          busy={busy}
          onConfirm={props.onConfirm}
          onCancel={props.onCancelConfirm}
        />
      ) : null}
    </>
  )
}

function taskCodes(tasks: readonly JmTaskSummary[]) {
  const codes = new Map<string, string>()
  const seen = new Map<string, string>()
  for (const { id } of tasks) {
    const suffix = id.slice(-6)
    const other = seen.get(suffix)
    if (other) codes.set(other, other)
    codes.set(id, other ? id : suffix)
    seen.set(suffix, id)
  }
  return codes
}

function shouldIgnoreEscape({ target, currentTarget }: KeyboardEvent<HTMLDivElement>) {
  return (
    !(target instanceof HTMLElement) ||
    !currentTarget.contains(target) ||
    target.isContentEditable ||
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    (target instanceof HTMLButtonElement && target.disabled)
  )
}

function listKeyboard(
  { pending, trashOpen, onToggleTrash }: NarrationTaskListProps,
  trashButton: TrashFocus['trashButton'],
) {
  return (event: KeyboardEvent<HTMLDivElement>, collapse: () => void) => {
    if (
      event.key !== 'Escape' ||
      event.defaultPrevented ||
      event.nativeEvent.isComposing ||
      event.nativeEvent.keyCode === 229 ||
      event.repeat ||
      shouldIgnoreEscape(event)
    )
      return
    event.preventDefault()
    event.stopPropagation()
    if (pending) return
    if (trashOpen) {
      onToggleTrash()
      trashButton.current?.focus()
    } else collapse()
  }
}

export function NarrationTaskList(props: NarrationTaskListProps) {
  const trashButton = useRef<HTMLButtonElement>(null)
  const { tasks, trash, activeTaskId, canWrite, busy, trashOpen, onOpen, pending } = props
  const codes = useMemo(() => taskCodes(tasks), [tasks])
  const confirmation = useMemo(() => {
    if (pending?.kind !== 'delete') return pending
    const { task } = pending
    return { ...pending, task: { ...task, name: task.name + ' #' + (codes.get(task.id) ?? task.id) } }
  }, [pending, codes])
  return (
    <ResizablePanel
      onContentKeyDown={listKeyboard(props, trashButton)}
      title="任务侧栏"
      defaultWidth={252}
      minWidth={205}
      maxWidth={330}
    >
      <aside className={studio.sidebar} data-testid="narration-task-panel">
        {props.projectNavigation}
        <TaskPanelHeader {...props} />
        <div className={studio.scroll}>
          <TaskItems
            codes={codes}
            tasks={tasks}
            activeTaskId={activeTaskId}
            canWrite={canWrite}
            busy={busy}
            onOpen={onOpen}
            onRequestDelete={props.onRequestDelete}
          />
        </div>
        <TaskTools {...props} trashButton={trashButton} />
        <div className={studio.extra}>
          <TaskListExtra
            activeTaskId={activeTaskId}
            trashButton={trashButton}
            trash={trash}
            canWrite={canWrite}
            busy={busy}
            trashOpen={trashOpen}
            pending={confirmation}
            onRequestRestore={props.onRequestRestore}
            onRequestPurge={props.onRequestPurge}
            onConfirm={props.onConfirm}
            onCancelConfirm={props.onCancelConfirm}
          />
        </div>
      </aside>
    </ResizablePanel>
  )
}
