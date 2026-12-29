'use client'
import { useEffect, useState } from 'react'
import { useSnapshotInput, usePreview } from './SnapshotInputs.tsx'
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
import { OriginalSourcePanel } from './OriginalSourcePanel.tsx'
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
    const query = new URLSearchParams(window.location.search)
    const requested = query.get('proposalId')
    setProposalId((current) => {
      const usable = options.proposals.some(
        (entry) => entry.proposalId === current && entry.matchesCurrentSource,
      )
      if (usable) return current
      if (requested)
        return (
          options.proposals.find(
            (entry) =>
              entry.proposalId === requested &&
              entry.matchesCurrentSource &&
              String(entry.revision) === query.get('revision'),
          )?.proposalId ?? ''
        )
      return defaults.proposalId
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
        {!value ? (
          <option value="">{proposals.length ? '提案已变，请重新选择' : '暂无可用提案'}</option>
        ) : null}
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
    <div className={styles.panelHead}>
      <h2>新建审批</h2>
      <span className={styles.hint}>画面 → 样片 → 成片</span>
    </div>
  )
}

function SourceImage({ id, digest, name }: { id: string; digest: string; name: string }) {
  const image = usePreview(id, digest)
  if (image === false) return <span role="status">暂时无法预览，请检查素材授权。</span>
  return image ? <img className={styles.source} src={image.url} alt={'样片素材 · ' + name} /> : null
}

function useBoundSelection(
  options: EditApprovalOptions | null,
  selection: ReturnType<typeof useCreateSelection>,
) {
  const selected = options?.snapshots.find((row) => row.animationSnapshotId === selection.snapshotId)
  const { snapshot, loading } = useSnapshotInput(selection.snapshotId, selected?.snapshotDigest)
  const asset = snapshot?.input.asset
  const ready = Boolean(
    snapshot &&
    options?.proposals.some((row) => row.proposalId === selection.proposalId && row.matchesCurrentSource),
  )
  return { ready, asset, loading, snapshot }
}
type CreateSelection = ReturnType<typeof useCreateSelection>
type OriginalSelection = NonNullable<CreateEditFlowInput['original']>

function CreateTypeSelect({
  originalMode,
  disabled,
  onChange,
}: {
  originalMode: boolean
  disabled: boolean
  onChange: (value: boolean) => void
}) {
  return (
    <label className={styles.field}>
      <span>审批类型</span>
      <select
        disabled={disabled}
        value={originalMode ? 'original' : 'card'}
        onChange={(event) => onChange(event.target.value === 'original')}
      >
        <option value="card">静音图片卡片</option>
        <option value="original">有声原片与画面叠层</option>
      </select>
    </label>
  )
}

function sourceLabel(binding: ReturnType<typeof useBoundSelection>, originalMode: boolean) {
  const { asset, loading } = binding
  return asset
    ? `${originalMode ? '叠层动画素材' : '样片素材'} · ${asset.fileName}`
    : loading
      ? '正在核对素材…'
      : '请先在代码动画中保存带素材的快照。'
}

function CreateSelectionFields({
  preview,
  options,
  selection,
  disabled,
  originalMode,
  binding,
}: {
  options: EditApprovalOptions | null
  selection: CreateSelection
  disabled: boolean
  originalMode: boolean
  preview: boolean
  binding: ReturnType<typeof useBoundSelection>
}) {
  const { asset } = binding
  return (
    <>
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
      <div className={styles.sourceLine}>
        {preview && binding.snapshot && asset && (
          <SourceImage
            key={binding.snapshot.snapshotDigest}
            id={selection.snapshotId}
            digest={binding.snapshot.snapshotDigest}
            name={asset.fileName}
          />
        )}
        <div>
          <p className={styles.note} data-testid="edit-input-asset">
            {sourceLabel(binding, originalMode)}
          </p>
          {asset && (
            <details className={styles.note}>
              <summary>核验素材版本</summary>版本编号：{asset.versionId} · 文件摘要（SHA-256）：{asset.sha256}
            </details>
          )}
        </div>
      </div>
    </>
  )
}

function OriginalCreateSection({
  base,
  workspaceId,
  projectId,
  selection,
  busy,
  canWrite,
  onCreate,
}: {
  base: string
  workspaceId: string
  projectId: string
  selection: CreateSelection
  busy: string | null
  canWrite: boolean
  onCreate: (original: OriginalSelection) => void
}) {
  return (
    <OriginalSourcePanel
      base={base}
      workspaceId={workspaceId}
      projectId={projectId}
      animationSnapshotId={selection.snapshotId}
      proposalId={selection.proposalId}
      busy={busy}
      canWrite={canWrite}
      onCreate={onCreate}
    />
  )
}

function CardCreateAction({
  disabled,
  ready,
  busy,
  onSelect,
}: {
  disabled: boolean
  ready: boolean
  busy: string | null
  onSelect: () => void
}) {
  return (
    <div className={styles.actions}>
      <button
        type="button"
        className="os-button os-button--primary"
        data-testid="edit-create-button"
        disabled={disabled || !ready}
        onClick={onSelect}
      >
        {busy === 'create' ? '正在创建流程…' : '创建审批流程'}
      </button>
      <span className={styles.hint}>换版或更换提案后，需重新确认。</span>
    </div>
  )
}

export function EditCreatePanel({
  preview,
  options,
  busy,
  canWrite,
  onCreate,
  base,
  workspaceId,
  projectId,
}: {
  preview: boolean
  options: EditApprovalOptions | null
  busy: string | null
  canWrite: boolean
  onCreate: (input: CreateEditFlowInput) => void
  base: string
  workspaceId: string
  projectId: string
}) {
  const selection = useCreateSelection(options)
  const binding = useBoundSelection(options, selection)
  const [originalMode, setOriginalMode] = useState(false)
  const disabled = !canWrite || busy !== null
  const create = () => {
    if (binding.ready && !originalMode) {
      onCreate({ animationSnapshotId: selection.snapshotId, proposalId: selection.proposalId })
    }
  }
  const createOriginal = (original: OriginalSelection) => {
    onCreate({ animationSnapshotId: selection.snapshotId, proposalId: selection.proposalId, original })
  }
  return (
    <section className={styles.panel} data-testid="edit-create-panel">
      <CreateIntro />
      <CreateTypeSelect originalMode={originalMode} disabled={disabled} onChange={setOriginalMode} />
      <CreateSelectionFields
        preview={preview && !originalMode}
        options={options}
        selection={selection}
        disabled={disabled}
        originalMode={originalMode}
        binding={binding}
      />
      {originalMode ? (
        <OriginalCreateSection
          base={base}
          workspaceId={workspaceId}
          projectId={projectId}
          selection={selection}
          busy={busy}
          canWrite={canWrite}
          onCreate={createOriginal}
        />
      ) : (
        <CardCreateAction disabled={disabled} ready={binding.ready} busy={busy} onSelect={create} />
      )}
    </section>
  )
}
