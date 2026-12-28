'use client'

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
    <section className={styles.panel} data-testid="edit-flow-list">
      <div className={styles.panelHead}>
        <div>
          <p className={styles.eyebrow}>审批流程</p>
          <h2>流程列表</h2>
        </div>
        <span className={styles.badge} data-testid="edit-flow-count">
          {flows.length} 个流程
        </span>
      </div>
      {flows.length === 0 ? (
        <p className={styles.note} data-testid="edit-list-empty">
          暂无审批流程。选择可用动画快照与同源风格提案后创建第一份审批。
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
