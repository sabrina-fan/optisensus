'use client'

import { useState } from 'react'
import { canRevoke, canSubmitSample, editStageLabel } from '../../../../../../lib/edit-approval-model.ts'
import type {
  EditApprovalDetail,
  EditRevisionChoice,
  EditApprovalOptions,
} from '../../../../../../lib/edit-approval-types.ts'
import { EditReviseControls } from './EditReviseControls.tsx'
import styles from './edit-approval.module.css'

function StageButtons({
  detail,
  busy,
  canWrite,
  onConfirmSample,
  onRechoose,
}: {
  detail: EditApprovalDetail
  busy: string | null
  canWrite: boolean
  onConfirmSample: () => void
  onRechoose: () => void
}) {
  const disabled = !canWrite || busy !== null
  return (
    <div className={styles.actions}>
      <button
        type="button"
        className="os-button os-button--primary"
        data-testid="edit-approve-sample-button"
        disabled={disabled || !canSubmitSample(detail)}
        onClick={onConfirmSample}
      >
        {busy === 'sample' ? '正在生成成片…' : '确认样片并生成成片'}
      </button>
      <button
        type="button"
        className="os-button os-button--ghost"
        data-testid="edit-rechoose-button"
        disabled={disabled || detail.stage !== 'screenshots'}
        onClick={onRechoose}
      >
        {busy === 'rechoose'
          ? '正在更换候选…'
          : detail.screenshotMode === 'reference'
            ? '换一组参考帧'
            : '换三套'}
      </button>
    </div>
  )
}

function ReasonActions({
  detail,
  reason,
  busy,
  canWrite,
  onReject,
  onRevoke,
}: {
  detail: EditApprovalDetail
  reason: string
  busy: string | null
  canWrite: boolean
  onReject: (reason: string) => void
  onRevoke: (reason: string) => void
}) {
  const disabled = !canWrite || busy !== null
  return (
    <div className={styles.actions}>
      <button
        type="button"
        className="os-button os-button--ghost"
        data-testid="edit-reject-button"
        disabled={disabled || detail.stage === 'final'}
        onClick={() => onReject(reason)}
      >
        {busy === 'reject' ? '正在退回…' : '退回当前阶段'}
      </button>
      <button
        type="button"
        className="os-button os-button--ghost"
        data-testid="edit-revoke-button"
        disabled={disabled || !canRevoke(detail)}
        onClick={() => onRevoke(reason)}
      >
        {busy === 'revoke' ? '正在撤销…' : '撤销确认'}
      </button>
    </div>
  )
}

function ReasonInput({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <label className={styles.field}>
      <span>退回或撤销原因</span>
      <textarea
        data-testid="edit-reason-input"
        rows={2}
        value={value}
        placeholder="退回或撤销确认时必须填写原因"
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  )
}

type Props = {
  detail: EditApprovalDetail
  options: EditApprovalOptions | null
  busy: string | null
  canWrite: boolean
  onConfirmSample: () => void
  onReject: (reason: string) => void
  onRechoose: () => void
  onRevoke: (reason: string) => void
  editorBase: string
  onRevise: (choice: EditRevisionChoice) => void
}

export function EditApprovalControls({
  detail,
  options,
  busy,
  canWrite,
  onConfirmSample,
  onReject,
  onRechoose,
  onRevoke,
  onRevise,
  editorBase,
}: Props) {
  const [reason, setReason] = useState('')
  return (
    <section className={styles.panel} data-testid="edit-controls-panel">
      <div className={styles.panelHead}>
        <div>
          <p className={styles.eyebrow}>审批操作</p>
          <h2>阶段确认与变更</h2>
        </div>
        <span className={styles.badge} data-testid="edit-current-version">
          v{detail.version} · {editStageLabel(detail.stage)}
        </span>
      </div>
      <StageButtons
        detail={detail}
        busy={busy}
        canWrite={canWrite}
        onConfirmSample={onConfirmSample}
        onRechoose={onRechoose}
      />
      <ReasonInput value={reason} onChange={setReason} />
      <ReasonActions
        detail={detail}
        reason={reason}
        busy={busy}
        canWrite={canWrite}
        onReject={onReject}
        onRevoke={onRevoke}
      />
      <EditReviseControls
        editorBase={editorBase}
        key={`${detail.editId}:${detail.version}`}
        detail={detail}
        options={options}
        busy={busy}
        canWrite={canWrite}
        onRevise={onRevise}
      />
    </section>
  )
}
