'use client'
import { ReloadReview } from './ReloadReview.tsx'

import { FormMessage } from '@optisensus/ui'
import { modelSettingsBase } from '../../../../../../lib/model-settings-client.ts'
import {
  referenceBasePath,
  referenceVideoAssetsPath,
} from '../../../../../../lib/reference-proposal-client.ts'
import { ReferenceStudio } from './ReferenceStudio.tsx'
import type { WorkbenchDetail } from '../../../../../../lib/workbench-model.ts'
import { AssetField, ReferenceAnalyzePanel } from './ReferenceAnalyzePanel.tsx'
import { ReferenceCurrentSource } from './ReferenceCurrentSource.tsx'
import { ReferenceFramesPanel } from './ReferenceFramesPanel.tsx'
import { ReferenceLayoutPanel } from './ReferenceLayoutPanel.tsx'
import { ReferenceProposalDetail } from './ReferenceProposalDetail.tsx'
import { ReferenceProposalList } from './ReferenceProposalList.tsx'
import { useReferenceWorkspace } from './use-reference-workspace.ts'
import styles from './reference.module.css'

function WorkspaceMessages({
  state,
  canWrite,
}: {
  state: ReturnType<typeof useReferenceWorkspace>
  canWrite: boolean
}) {
  return (
    <>
      {state.loadError ? (
        <FormMessage kind="error" testId="reference-load-error">
          {state.loadError} <ReloadReview />
        </FormMessage>
      ) : null}
      {state.error ? (
        <FormMessage kind="error" testId="reference-error">
          {state.error}
        </FormMessage>
      ) : null}
      {state.notice ? (
        <FormMessage kind="success" testId="reference-notice">
          {state.notice}
        </FormMessage>
      ) : null}
      {!canWrite ? (
        <p className={styles.readonlyNote} data-testid="reference-readonly-note">
          只读模式，可浏览研究记录、关键帧与提案。
        </p>
      ) : null}
    </>
  )
}

function WorkspaceBody({
  state,
  canWrite,
}: {
  state: ReturnType<typeof useReferenceWorkspace>
  canWrite: boolean
}) {
  if (!state.overview) return null
  const busy = state.busy !== null
  const overview = state.overview
  return (
    <>
      <ReferenceCurrentSource canWrite={canWrite} overview={overview} busy={busy} onRefresh={state.refresh} />
      <div className={styles.columns}>
        <div className={styles.stack}>
          {canWrite ? (
            <ReferenceAnalyzePanel state={state} canWrite={canWrite} />
          ) : (
            state.assets.length > 1 && <AssetField state={state} busy={busy} />
          )}
          {canWrite || state.selectedAnalysis ? (
            <ReferenceFramesPanel analysis={state.selectedAnalysis} />
          ) : null}
          {overview.state.kind === 'no-reference' ? (
            <ReferenceLayoutPanel
              layouts={overview.layouts}
              busy={state.busy}
              canWrite={canWrite}
              onUse={(layoutKey) => void state.createLayout(layoutKey)}
            />
          ) : null}
        </div>
        <ReferenceProposalList
          canWrite={canWrite}
          proposals={overview.proposals}
          selectedId={state.selectedProposalId}
          busy={state.busy}
          onSelect={state.selectProposal}
        />
      </div>
      <ReferenceProposalDetail
        proposal={state.selectedProposal}
        layouts={overview.layouts}
        busy={busy}
        canWrite={canWrite}
        onSave={state.saveProposal}
        onActivate={state.activateProposal}
      />
    </>
  )
}

export function ReferenceWorkspace({
  detail,
  workspaceId,
  projectId,
  canWrite,
}: {
  detail: WorkbenchDetail
  workspaceId: string
  projectId: string
  canWrite: boolean
}) {
  const base = referenceBasePath(workspaceId, projectId)
  const assetsBase = referenceVideoAssetsPath(workspaceId, projectId)
  const modelsBase = modelSettingsBase(workspaceId, 'cy')
  const state = useReferenceWorkspace(base, assetsBase, modelsBase)
  return (
    <div className={styles.page} data-testid="reference-workspace" data-can-write={String(canWrite)}>
      <WorkspaceMessages state={state} canWrite={canWrite} />
      {state.loading && !state.overview ? (
        <p className={styles.note} data-testid="reference-loading">
          正在加载排版方案、参考片素材、模型配置与提案…
        </p>
      ) : null}
      <ReferenceStudio
        detail={detail}
        projectId={projectId}
        canWrite={canWrite}
        state={state}
        base={base}
        modelsBase={modelsBase}
        assetsBase={assetsBase}
      />
      <WorkspaceBody state={state} canWrite={canWrite} />
      {canWrite &&
      state.selectedProposal?.isActive &&
      state.selectedProposal.matchesCurrentSource &&
      (state.selectedProposal.kind === 'layouts' || state.selectedAnalysis) ? (
        <a
          className={`os-button os-button--primary ${styles.handoff}`}
          data-testid="reference-to-sample"
          href={`/workbench/cy/projects/${encodeURIComponent(projectId)}/edit-approvals?${new URLSearchParams({ workspaceId, proposalId: state.selectedProposal.proposalId, revision: String(state.selectedProposal.revision) })}`}
        >
          用「{state.selectedProposal.content.title}」选择素材并做样片
        </a>
      ) : null}
    </div>
  )
}
