'use client'

import { CloseTask } from '../history/RecentTasks.tsx'
import { CyTaskRemoval } from '../CyTaskRemoval.tsx'
import { editModeLabel, editStageLabel, shortEditDigest } from '../../../../../../lib/edit-approval-model.ts'
import type { EditApprovalSummary } from '../../../../../../lib/edit-approval-types.ts'
import styles from './edit-approval.module.css'

function FlowItem({
  flow,
  selected,
  disabled,
  onSelect,
  onRemove,
}: {
  flow: EditApprovalSummary
  selected: boolean
  disabled: boolean
  onSelect: (editId: string) => void
  onRemove: ((flow: EditApprovalSummary) => Promise<void>) | undefined
}) {
  return (
    <li>
      <button
        type="button"
        className={selected ? styles.listItemActive : styles.listItem}
        data-testid="edit-list-item"
        aria-pressed={selected}
        data-edit-id={flow.editId}
        data-stage={flow.stage}
        data-version={String(flow.version)}
        data-mode={flow.screenshotMode}
        disabled={disabled}
        onClick={() => onSelect(flow.editId)}
      >
        <span className={styles.listTitle}>{flow.title}</span>
        <span className={styles.tags}>
          <span className={flow.stage === 'final' ? styles.tagDone : styles.tag}>
            {editStageLabel(flow.stage)}
          </span>
          <span className={styles.tag}>v{flow.version}</span>
          <span className={styles.tag}>#{flow.editId.slice(-8)}</span>
        </span>
        <span className={styles.listMeta}>
          {editModeLabel(flow.screenshotMode)} · {flow.animationTitle} · 提案 v{flow.proposalRevision}
        </span>
        <span className={styles.listMeta}>
          样片 {shortEditDigest(flow.sampleOutputSha256)} · 成片 {shortEditDigest(flow.finalOutputSha256)}
        </span>
      </button>
      {onRemove && (
        <CloseTask
          disabled={disabled}
          task={{ id: flow.editId, kind: 'edit', updatedAt: flow.updatedAt, version: flow.version }}
        />
      )}
      {onRemove && (
        <CyTaskRemoval
          key={flow.version}
          label={flow.title + ' · #' + flow.editId.slice(-8)}
          disabled={disabled}
          onRemove={() => onRemove(flow)}
        />
      )}
    </li>
  )
}

export function EditFlowList({
  flows,
  selectedId,
  busy,
  onSelect,
  onRemove,
}: {
  flows: EditApprovalSummary[]
  selectedId: string | null
  busy: string | null
  onSelect: (editId: string) => void
  onRemove: ((flow: EditApprovalSummary) => Promise<void>) | undefined
}) {
  return (
    <section
      onKeyDown={(event) => {
        // 原生弹窗自行处理 Escape，避免同时收起外层流程列表。
        if (event.key === 'Escape' && event.target instanceof Element && event.target.closest('dialog'))
          event.stopPropagation()
      }}
      id="edit-flows"
      tabIndex={-1}
      className={styles.panel}
      data-testid="edit-flow-list"
    >
      <div className={styles.panelHead}>
        <div>
          <h2>流程列表</h2>
        </div>
        <span className={styles.badge} data-testid="edit-flow-count">
          {flows.length} 个流程
        </span>
      </div>
      {flows.length === 0 ? (
        <p className={styles.note} data-testid="edit-list-empty">
          {onRemove ? '新建审批后，流程会出现在这里。' : '这个项目还没有审批流程。'}
        </p>
      ) : (
        <ul className={styles.list}>
          {flows.map((flow) => (
            <FlowItem
              key={flow.editId}
              flow={flow}
              selected={flow.editId === selectedId}
              disabled={busy !== null}
              onRemove={onRemove}
              onSelect={onSelect}
            />
          ))}
        </ul>
      )}
    </section>
  )
}
