'use client'

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { animationBasePath, fetchAnimationSnapshots } from '../../../../../../lib/animation-client.ts'
import type { AnimationSnapshotView } from '../../../../../../lib/animation-types.ts'
import { referenceVideoAssetsPath } from '../../../../../../lib/reference-proposal-client.ts'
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

type Inputs = { assetsBase: string; snapshots: AnimationSnapshotView[] | null }
const InputsContext = createContext<Inputs>({ assetsBase: '', snapshots: null })

export function SnapshotInputs({
  workspaceId,
  projectId,
  options,
  children,
}: {
  workspaceId: string
  projectId: string
  options: EditApprovalOptions | null
  children: ReactNode
}) {
  const [snapshots, setSnapshots] = useState<AnimationSnapshotView[] | null>(null)
  useEffect(() => {
    let cancelled = false
    void fetchAnimationSnapshots(animationBasePath(workspaceId, projectId)).then(
      (rows) => {
        if (!cancelled) setSnapshots(rows)
      },
      () => {
        if (!cancelled) setSnapshots([])
      },
    )
    return () => {
      cancelled = true
    }
  }, [workspaceId, projectId, options])
  const value = useMemo(
    () => ({ assetsBase: referenceVideoAssetsPath(workspaceId, projectId), snapshots }),
    [workspaceId, projectId, snapshots],
  )
  return <InputsContext.Provider value={value}>{children}</InputsContext.Provider>
}

export function useSnapshotInput(id: string, digest: string | undefined) {
  const { assetsBase, snapshots } = useContext(InputsContext)
  const snapshot = snapshots?.find((row) => row.snapshotId === id && row.snapshotDigest === digest)
  return { assetsBase, snapshot, loading: snapshots === null }
}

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
        {!value ? <option value="">提案不可用或版本已变，请重新选择</option> : null}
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
  return { ready, asset, loading }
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

function CreateSelectionFields({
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
  binding: ReturnType<typeof useBoundSelection>
}) {
  const { asset, loading } = binding
  const assetLabel = asset
    ? `${originalMode ? '叠层动画素材' : '样片素材'} · ${asset.fileName}`
    : loading
      ? '正在核对素材…'
      : '没有匹配的素材快照，请刷新或重新选择。'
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
      <p className={styles.note} data-testid="edit-input-asset">
        {assetLabel}
      </p>
      {asset && (
        <details className={styles.note}>
          <summary>核验素材版本</summary>版本编号：{asset.versionId} · 文件摘要（SHA-256）：{asset.sha256}
        </details>
      )}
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
      <span className={styles.hint}>快照与提案将冻结到流程；后续换版或换提案会使旧确认失效。</span>
    </div>
  )
}

export function EditCreatePanel({
  options,
  busy,
  canWrite,
  onCreate,
  base,
  workspaceId,
  projectId,
}: {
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
