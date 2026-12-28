'use client'
import { yuan } from '../../../../../../lib/jm-cny.ts'
import { useJmCny } from './JmMoney.tsx'

import { useId, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import type { JmTaskDeletionAction, JmTaskTrashEntry } from '../../../../../../lib/narration-types.ts'
import styles from './narration.module.css'
import type { RecyclePending } from './use-narration-recycle.ts'

function traceLabel(action: JmTaskDeletionAction): string {
  if (action === 'deleted') return '删除进入回收站'
  if (action === 'restored') return '从回收站恢复'
  return '永久清理'
}

function TrashSummary({ entry }: { entry: JmTaskTrashEntry }) {
  return (
    <>
      <div className={styles.taskItemHead}>
        <strong>{entry.name}</strong>
        <span className={styles.dangerBadge}>已删除 · v{entry.version}</span>
      </div>
      <p className={styles.taskItemMeta}>
        删除时间 {entry.deletedAt} · 预算 {useJmCny() ? yuan(entry.summary.budget_cny) : entry.summary.budget}{' '}
        · 已用 {useJmCny() ? yuan(entry.summary.spent_cny) : entry.summary.spent}
      </p>
      <p className={styles.taskItemMeta}>
        文案 {entry.summary.scriptLength} 字 · 场景 {entry.summary.sceneLength} 字 · 模型{' '}
        {entry.summary.modelProfileKey ?? '未选择'} · 素材 {entry.summary.libraryName ?? '未套用'} · 人物
        {entry.summary.media.person ? '已选' : '未选'} · 音色
        {entry.summary.media.voice ? '已选' : '未选'}
      </p>
    </>
  )
}

function TrashTrace({ entry }: { entry: JmTaskTrashEntry }) {
  return (
    <ol className={styles.traceList}>
      {entry.trace.map((item, index) => (
        <li
          key={`${item.action}-${item.version}-${index}`}
          data-testid="narration-trash-trace"
          data-action={item.action}
          data-version={item.version}
        >
          {traceLabel(item.action)} · v{item.version} · {item.at}
        </li>
      ))}
    </ol>
  )
}

function TrashActions({
  entry,
  canWrite,
  busy,
  onRequestRestore,
  onRequestPurge,
}: {
  entry: JmTaskTrashEntry
  canWrite: boolean
  busy: boolean
  onRequestRestore: (entry: JmTaskTrashEntry) => void
  onRequestPurge: (entry: JmTaskTrashEntry) => void
}) {
  return (
    <div className={styles.actions}>
      <button
        className={styles.ghostButton}
        type="button"
        data-testid="narration-trash-restore"
        disabled={!canWrite || busy}
        onClick={() => onRequestRestore(entry)}
      >
        恢复
      </button>
      <button
        className={styles.dangerButton}
        type="button"
        data-testid="narration-trash-purge"
        disabled={!canWrite || busy}
        onClick={() => onRequestPurge(entry)}
      >
        永久清理
      </button>
    </div>
  )
}

function TrashEntry({
  entry,
  canWrite,
  busy,
  onRequestRestore,
  onRequestPurge,
}: {
  entry: JmTaskTrashEntry
  canWrite: boolean
  busy: boolean
  onRequestRestore: (entry: JmTaskTrashEntry) => void
  onRequestPurge: (entry: JmTaskTrashEntry) => void
}) {
  return (
    <li
      className={styles.trashEntry}
      data-testid="narration-trash-entry"
      data-task-id={entry.id}
      data-version={entry.version}
      data-deleted-at={entry.deletedAt}
    >
      <TrashSummary entry={entry} />
      <TrashTrace entry={entry} />
      <TrashActions
        entry={entry}
        canWrite={canWrite}
        busy={busy}
        onRequestRestore={onRequestRestore}
        onRequestPurge={onRequestPurge}
      />
    </li>
  )
}

function confirmCopy(pending: RecyclePending): {
  title: string
  description: string
  submitLabel: string
  taskId: string
} {
  const name = pending.kind === 'delete' ? pending.task.name : pending.entry.name
  const taskId = pending.kind === 'delete' ? pending.task.id : pending.entry.id
  if (pending.kind === 'delete') {
    return {
      title: `确认删除任务「${name}」？`,
      description: '删除后任务会从活动列表移除并进入回收站，保留文案、素材版本与操作历史，可随时恢复。',
      submitLabel: '确认删除',
      taskId,
    }
  }
  if (pending.kind === 'restore') {
    return {
      title: `确认恢复任务「${name}」？`,
      description: '恢复后任务会回到活动列表，保留删除前的文案、素材版本与历史记录。',
      submitLabel: '确认恢复',
      taskId,
    }
  }
  return {
    title: `确认永久清理任务「${name}」？`,
    description:
      '永久清理不可恢复：会删除任务数据并释放仅属于该任务的媒体引用；仍被项目或其他任务引用的媒体受引用保护，不会被提前删除。',
    submitLabel: '确认永久清理',
    taskId,
  }
}

function useConfirmFocus(pending: RecyclePending, trashButton: RefObject<HTMLButtonElement | null>) {
  const panel = useRef<HTMLElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    const origin = document.activeElement
    const section = panel.current
    if (!section) return
    section.scrollIntoView({ block: 'nearest', behavior: 'instant' })
    cancel.current?.focus({ preventScroll: true })
    return () => {
      if (document.activeElement !== document.body && !section.contains(document.activeElement)) return
      const target =
        origin instanceof HTMLButtonElement && origin.isConnected && !origin.disabled
          ? origin
          : trashButton.current
      target?.focus({ preventScroll: true })
      target?.scrollIntoView({ block: 'nearest', behavior: 'instant' })
    }
  }, [pending, trashButton])
  return { panel, cancel }
}

type ConfirmPanelProps = {
  trashButton: RefObject<HTMLButtonElement | null>
  pending: RecyclePending
  canWrite: boolean
  busy: boolean
  onConfirm: () => void
  onCancel: () => void
}

function usePurgeConfirmation(pending: RecyclePending, canWrite: boolean, busy: boolean) {
  const [acknowledged, setAcknowledged] = useState<RecyclePending | null>(null)
  const checked = acknowledged === pending && canWrite && !busy
  if (acknowledged && !checked) setAcknowledged(null)
  return {
    checked,
    disabled: !canWrite || busy || (pending.kind === 'purge' && !checked),
    change: (confirmed: boolean) => setAcknowledged(confirmed ? pending : null),
    clear: () => setAcknowledged(null),
  }
}

function PurgeAcknowledgement(props: {
  checked: boolean
  disabled: boolean
  description: string
  onChange: (confirmed: boolean) => void
}) {
  return (
    <label className={styles.selectedLine}>
      <input
        type="checkbox"
        aria-describedby={props.description}
        disabled={props.disabled}
        checked={props.checked}
        onChange={(event) => props.onChange(event.target.checked)}
      />{' '}
      确认不再恢复此任务
    </label>
  )
}

function ConfirmActions(props: {
  kind: RecyclePending['kind']
  label: string
  disabled: boolean
  busy: boolean
  cancel: RefObject<HTMLButtonElement | null>
  onConfirm: () => void
  onCancel: () => void
  clear: () => void
}) {
  return (
    <div className={styles.actions}>
      <button
        className={props.kind === 'restore' ? styles.primaryButton : styles.dangerButton}
        type="button"
        data-testid="narration-recycle-confirm-submit"
        disabled={props.disabled}
        onClick={() => {
          if (props.disabled) return
          props.clear()
          props.onConfirm()
        }}
      >
        {props.label}
      </button>
      <button
        className={styles.ghostButton}
        type="button"
        ref={props.cancel}
        data-testid="narration-recycle-confirm-cancel"
        disabled={props.busy}
        onClick={props.onCancel}
      >
        取消
      </button>
    </div>
  )
}

export function ConfirmPanel(props: ConfirmPanelProps) {
  const { pending, trashButton, canWrite, busy, onConfirm, onCancel } = props
  const purge = usePurgeConfirmation(pending, canWrite, busy)

  const copy = confirmCopy(pending)
  const { panel, cancel } = useConfirmFocus(pending, trashButton)
  const title = useId()
  const description = useId()
  return (
    <section
      ref={panel}
      role="group"
      aria-labelledby={title}
      aria-describedby={description}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !busy) {
          event.preventDefault()
          onCancel()
        }
      }}
      className={styles.confirmPanel}
      data-testid="narration-recycle-confirm"
      data-action={pending.kind}
      data-task-id={copy.taskId}
    >
      <h3 id={title}>{copy.title}</h3>
      <p id={description} className={styles.metaText}>
        {copy.description}
      </p>
      {pending.kind === 'purge' ? (
        <PurgeAcknowledgement
          checked={purge.checked}
          disabled={!canWrite || busy}
          description={description}
          onChange={purge.change}
        />
      ) : null}
      <ConfirmActions
        kind={pending.kind}
        label={copy.submitLabel}
        disabled={purge.disabled}
        busy={busy}
        cancel={cancel}
        onConfirm={onConfirm}
        onCancel={onCancel}
        clear={purge.clear}
      />
    </section>
  )
}

export function TrashPanel({
  trash,
  canWrite,
  busy,
  onRequestRestore,
  onRequestPurge,
}: {
  trash: readonly JmTaskTrashEntry[]
  canWrite: boolean
  busy: boolean
  onRequestRestore: (entry: JmTaskTrashEntry) => void
  onRequestPurge: (entry: JmTaskTrashEntry) => void
}) {
  return (
    <section className={styles.trashPanel} data-testid="narration-trash-panel">
      <div className={styles.subHead}>
        <h3>回收站</h3>
        <span className={styles.badge}>{trash.length} 项待处理</span>
      </div>
      {trash.length === 0 ? (
        <p className={styles.metaText} data-testid="narration-trash-empty">
          回收站为空，删除的任务会在此保留摘要与操作追溯。
        </p>
      ) : (
        <ul className={styles.taskList} data-testid="narration-trash-list">
          {trash.map((entry) => (
            <TrashEntry
              key={entry.id}
              entry={entry}
              canWrite={canWrite}
              busy={busy}
              onRequestRestore={onRequestRestore}
              onRequestPurge={onRequestPurge}
            />
          ))}
        </ul>
      )}
    </section>
  )
}
