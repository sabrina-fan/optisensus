'use client'

import { useState } from 'react'
import { defaultReviseSelection, editModeLabel } from '../../../../../../lib/edit-approval-model.ts'
import type {
  EditApprovalDetail,
  EditApprovalOptions,
  EditProposalOption,
  EditSnapshotOption,
} from '../../../../../../lib/edit-approval-types.ts'
import styles from './edit-approval.module.css'

function snapshotText(entry: EditSnapshotOption): string {
  return `${entry.title} · ${entry.timeline.width}×${entry.timeline.height} @ ${entry.timeline.fps}fps · ${entry.timeline.frames} 帧`
}

function proposalText(entry: EditProposalOption): string {
  const stale = entry.matchesCurrentSource ? '' : ' · 来源已失效'
  return `${editModeLabel(entry.kind)} · ${entry.title} · v${entry.revision}${stale}`
}

function ReviseSelects({
  options,
  snapshotId,
  proposalId,
  disabled,
  onSnapshot,
  onProposal,
}: {
  options: EditApprovalOptions | null
  snapshotId: string
  proposalId: string
  disabled: boolean
  onSnapshot: (value: string) => void
  onProposal: (value: string) => void
}) {
  return (
    <div className={styles.fieldGrid}>
      <label className={styles.field}>
        <span>新版动画快照</span>
        <select
          data-testid="edit-revise-snapshot-select"
          value={snapshotId}
          disabled={disabled}
          onChange={(event) => onSnapshot(event.target.value)}
        >
          {(options?.snapshots ?? []).map((entry) => (
            <option key={entry.animationSnapshotId} value={entry.animationSnapshotId}>
              {snapshotText(entry)}
            </option>
          ))}
        </select>
      </label>
      <label className={styles.field}>
        <span>新版风格提案</span>
        <select
          data-testid="edit-revise-proposal-select"
          value={proposalId}
          disabled={disabled}
          onChange={(event) => onProposal(event.target.value)}
        >
          {(options?.proposals ?? []).map((entry) => (
            <option key={entry.proposalId} value={entry.proposalId} disabled={!entry.matchesCurrentSource}>
              {proposalText(entry)}
            </option>
          ))}
        </select>
      </label>
    </div>
  )
}

export function EditReviseControls({
  detail,
  options,
  busy,
  canWrite,
  onRevise,
}: {
  detail: EditApprovalDetail
  options: EditApprovalOptions | null
  busy: string | null
  canWrite: boolean
  onRevise: (choice: { snapshotId: string; proposalId: string }) => void
}) {
  const [choice, setChoice] = useState(() => defaultReviseSelection(detail))
  const disabled = !canWrite || busy !== null
  return (
    <div className={styles.controlGroup} data-testid="edit-revise-panel">
      <h3>更换版本或提案</h3>
      <p className={styles.note}>
        更换动画快照或风格提案会递增流程版本，并将旧确认标记为失效，新样片必须重新从截图阶段确认。
      </p>
      <ReviseSelects
        options={options}
        snapshotId={choice.snapshotId}
        proposalId={choice.proposalId}
        disabled={disabled}
        onSnapshot={(snapshotId) => setChoice((current) => ({ ...current, snapshotId }))}
        onProposal={(proposalId) => setChoice((current) => ({ ...current, proposalId }))}
      />
      <div className={styles.actions}>
        <button
          type="button"
          className="os-button os-button--ghost"
          data-testid="edit-revise-button"
          disabled={disabled}
          onClick={() => onRevise(choice)}
        >
          {busy === 'revise' ? '正在更换版本…' : '应用换版'}
        </button>
        <span className={styles.hint}>当前绑定快照 {detail.animationSnapshotId.slice(0, 12)}…</span>
      </div>
    </div>
  )
}
