'use client'

import { ActionButton } from '@optisensus/ui'
import css from './styles.module.css'
import parts from '../CatalogParts.module.css'
import {
  AUTHORIZATION_LABELS,
  bindingSourceId,
  bindingSummary,
  LIBRARY_LABELS,
  shortHash,
  type GalleryBindingSnapshot,
  type GalleryTaskItemView,
  type GalleryTaskSummaryView,
  type GalleryTaskView,
} from '../../../lib/gallery-model.ts'

function bindingAuthLabel(binding: GalleryBindingSnapshot): string | null {
  if (binding.kind === 'none') return null
  return AUTHORIZATION_LABELS[binding.authorization.status]
}

function TaskDetailItem({ item }: { item: GalleryTaskItemView }) {
  const authLabel = bindingAuthLabel(item.binding)
  return (
    <li
      className={css.taskDetailItem}
      data-testid="gallery-task-detail-item"
      data-item-key={item.itemKey}
      data-binding-kind={item.binding.kind}
      data-source-id={bindingSourceId(item.binding)}
    >
      <strong>{item.label}</strong>
      <span>{bindingSummary(item.binding)}</span>
      {authLabel ? <span className={css.authInline}>授权：{authLabel}</span> : null}
    </li>
  )
}

function TaskDetail({ task }: { task: GalleryTaskView }) {
  return (
    <div
      className={css.taskDetail}
      data-testid="gallery-task-detail"
      data-task-id={task.taskId}
      data-template-id={task.template.templateId}
      data-template-version={task.template.version}
    >
      <div className={parts.cardHead}>
        <strong className={parts.cardTitle}>{task.title}</strong>
        <span className={parts.versionChip}>固定模板版本 {task.template.version}</span>
      </div>
      <p className={css.meta} data-testid="gallery-task-detail-template">
        固定模板「{task.template.name}」· 版本 {task.template.version} · 已冻结快照
      </p>
      <p className={css.meta} data-testid="gallery-task-detail-style">
        快照风格 {task.template.style.name} · {LIBRARY_LABELS[task.template.style.library]} · 封面{' '}
        {task.template.cover.label} · 预览 {task.template.preview?.label ?? '无预览样片'}
      </p>
      <p className={css.authLine} data-testid="gallery-task-detail-auth">
        {AUTHORIZATION_LABELS[task.template.authorization.status]} · {task.template.authorization.scope} ·{' '}
        {task.template.authorization.licenseId ?? '无授权编号'}
      </p>
      <p className={css.note} data-testid="gallery-task-detail-hash">
        快照摘要 <code className={parts.code}>{shortHash(task.template.snapshotHash)}</code> · 同批{' '}
        {task.items.length} 条逐条回读
      </p>
      <ul className={css.taskDetailList} data-testid="gallery-task-detail-items">
        {task.items.map((item) => (
          <TaskDetailItem key={item.itemKey} item={item} />
        ))}
      </ul>
    </div>
  )
}

function TaskRow({
  task,
  busyKey,
  onOpen,
}: {
  task: GalleryTaskSummaryView
  busyKey: string | undefined
  onOpen: (taskId: string) => Promise<void>
}) {
  return (
    <li
      className={css.taskRow}
      data-testid="gallery-task"
      data-task-id={task.taskId}
      data-template-id={task.templateId}
      data-template-version={task.templateVersion}
    >
      <div className={css.taskRowMain}>
        <strong>{task.title}</strong>
        <span className={css.meta}>
          {task.templateName} · 版本 {task.templateVersion}
        </span>
      </div>
      <ActionButton
        label="回读任务"
        busyLabel="正在回读…"
        busy={busyKey === 'task-open'}
        size="small"
        variant="secondary"
        testId="gallery-task-open"
        disabled={busyKey !== undefined}
        onClick={() => onOpen(task.taskId)}
      />
    </li>
  )
}

export function GalleryTaskResult({
  tasks,
  selectedTask,
  busyKey,
  onOpen,
}: {
  tasks: readonly GalleryTaskSummaryView[]
  selectedTask: GalleryTaskView | undefined
  busyKey: string | undefined
  onOpen: (taskId: string) => Promise<void>
}) {
  return (
    <section className={css.section} data-testid="gallery-task-result-section">
      <div className={parts.sectionHead}>
        <div>
          <h3>任务列表与逐条回读</h3>
          <p className={parts.hint}>旧任务保留创建时的模板版本与授权快照；逐条绑定回读图鉴或历史成片。</p>
        </div>
        <span className="count-badge" data-testid="gallery-task-count">
          {tasks.length} 个任务
        </span>
      </div>
      {tasks.length === 0 ? (
        <p className={parts.empty} data-testid="gallery-tasks-empty">
          当前项目暂无风格任务。
        </p>
      ) : (
        <ul className={css.taskList} data-testid="gallery-task-list">
          {tasks.map((task) => (
            <TaskRow key={task.taskId} task={task} busyKey={busyKey} onOpen={onOpen} />
          ))}
        </ul>
      )}
      {selectedTask ? (
        <TaskDetail task={selectedTask} />
      ) : (
        <p className={parts.empty} data-testid="gallery-task-detail-placeholder">
          创建或回读任务后，可查看冻结模板版本与逐条绑定结果。
        </p>
      )}
    </section>
  )
}
