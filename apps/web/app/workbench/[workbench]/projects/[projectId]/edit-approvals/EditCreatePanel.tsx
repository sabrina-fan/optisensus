'use client'

import { useEffect, useState } from 'react'
import {
  defaultCreateSelection,
  editModeLabel,
  shortEditDigest,
} from '../../../../../../lib/edit-approval-model.ts'
import type {
  CreateEditFlowInput,
  EditApprovalOptions,
  EditProposalOption,
  EditSnapshotOption,
} from '../../../../../../lib/edit-approval-types.ts'
import styles from './edit-approval.module.css'

function useCreateSelection(options: EditApprovalOptions | null) {
  const [snapshotId, setSnapshotId] = useState('')
  const [proposalId, setProposalId] = useState('')
  useEffect(() => {
    if (!options) return
    const defaults = defaultCreateSelection(options)
    setSnapshotId((current) =>
      options.snapshots.some((entry) => entry.animationSnapshotId === current)
        ? current
        : defaults.snapshotId,
    )
    setProposalId((current) => {
      const usable = options.proposals.some(
        (entry) => entry.proposalId === current && entry.matchesCurrentSource,
      )
      return usable ? current : defaults.proposalId
    })
  }, [options])
  return { snapshotId, proposalId, setSnapshotId, setProposalId }
}

function snapshotOptionText(entry: EditSnapshotOption): string {
  const timeline = entry.timeline
  return `${entry.title} · ${timeline.width}×${timeline.height} @ ${timeline.fps}fps · ${timeline.frames} 帧 · ${shortEditDigest(entry.snapshotDigest)}`
}

function proposalOptionText(entry: EditProposalOption): string {
  const active = entry.isActive ? ' · 当前启用' : ''
  const stale = entry.matchesCurrentSource ? '' : ' · 来源已失效'
  return `${editModeLabel(entry.kind)} · ${entry.title} · v${entry.revision}${active}${stale}`
}

function SnapshotSelect({
  snapshots,
  value,
  disabled,
  onChange,
}: {
  snapshots: EditSnapshotOption[]
  value: string
  disabled: boolean
  onChange: (value: string) => void
}) {
  return (
    <label className={styles.field}>
      <span>动画参数快照</span>
      <select
        data-testid="edit-options-snapshot-select"
        value={value}
        disabled={disabled || snapshots.length === 0}
        onChange={(event) => onChange(event.target.value)}
      >
        {snapshots.length === 0 ? <option value="">暂无可用快照</option> : null}
        {snapshots.map((entry) => (
          <option key={entry.animationSnapshotId} value={entry.animationSnapshotId}>
            {snapshotOptionText(entry)}
          </option>
        ))}
      </select>
    </label>
  )
}

function ProposalSelect({
  proposals,
  value,
  disabled,
  onChange,
}: {
  proposals: EditProposalOption[]
  value: string
  disabled: boolean
  onChange: (value: string) => void
}) {
  return (
    <label className={styles.field}>
      <span>风格提案</span>
      <select
        data-testid="edit-options-proposal-select"
        value={value}
        disabled={disabled || proposals.length === 0}
        onChange={(event) => onChange(event.target.value)}
      >
        {proposals.length === 0 ? <option value="">暂无可审批提案</option> : null}
        {proposals.map((entry) => (
          <option key={entry.proposalId} value={entry.proposalId} disabled={!entry.matchesCurrentSource}>
            {proposalOptionText(entry)}
          </option>
        ))}
      </select>
    </label>
  )
}

function CreateIntro() {
  return (
    <>
      <div className={styles.panelHead}>
        <div>
          <p className={styles.eyebrow}>新建审批</p>
          <h2>创建画面与样片审批流程</h2>
        </div>
        <span className={styles.badge}>分步确认</span>
      </div>
      <p className={styles.note}>
        绑定动画参数快照与当前同源风格提案，先确认画面截图生成样片，再确认样片生成可追溯成片。
      </p>
    </>
  )
}

export function EditCreatePanel({
  options,
  busy,
  canWrite,
  onCreate,
}: {
  options: EditApprovalOptions | null
  busy: string | null
  canWrite: boolean
  onCreate: (input: CreateEditFlowInput) => void
}) {
  const selection = useCreateSelection(options)
  const disabled = !canWrite || busy !== null
  const ready = selection.snapshotId.length > 0 && selection.proposalId.length > 0
  const create = () => {
    if (!ready) return
    onCreate({
      animationSnapshotId: selection.snapshotId,
      proposalId: selection.proposalId,
    })
  }
  return (
    <section className={styles.panel} data-testid="edit-create-panel">
      <CreateIntro />
      <div className={styles.fieldGrid}>
        <SnapshotSelect
          snapshots={options?.snapshots ?? []}
          value={selection.snapshotId}
          disabled={disabled}
          onChange={selection.setSnapshotId}
        />
        <ProposalSelect
          proposals={options?.proposals ?? []}
          value={selection.proposalId}
          disabled={disabled}
          onChange={selection.setProposalId}
        />
      </div>
      <div className={styles.actions}>
        <button
          type="button"
          className="os-button os-button--primary"
          data-testid="edit-create-button"
          disabled={disabled || !ready}
          onClick={create}
        >
          {busy === 'create' ? '正在创建流程…' : '创建审批流程'}
        </button>
        <span className={styles.hint}>快照与提案将冻结到流程；后续换版或换提案会使旧确认失效。</span>
      </div>
    </section>
  )
}
