'use client'

import { FormMessage } from '@optisensus/ui'
import { editorBasePath } from '../../../../../../lib/editor-client.ts'
import { editApprovalBasePath } from '../../../../../../lib/edit-approval-client.ts'
import {
  editModeLabel,
  editSecondsLabel,
  editStageLabel,
  resumeSummaryText,
  shortEditDigest,
} from '../../../../../../lib/edit-approval-model.ts'
import type { EditApprovalDetail } from '../../../../../../lib/edit-approval-types.ts'
import { EditApprovalControls } from './EditApprovalControls.tsx'
import { EditArtifactsPanel } from './EditArtifactsPanel.tsx'
import { LayoutDisplay } from './LayoutDisplay.tsx'
import { EditCandidatesPanel } from './EditCandidatesPanel.tsx'
import { EditCreatePanel, SnapshotInputs } from './EditCreatePanel.tsx'
import { EditFlowList } from './EditFlowList.tsx'
import { EditPausePanel } from './EditPausePanel.tsx'
import { EditTracePanel } from './EditTracePanel.tsx'
import { useEditApprovalWorkspace } from './use-edit-approval-workspace.ts'
import styles from './edit-approval.module.css'

function WorkspaceMessages({
  state,
  canWrite,
}: {
  state: ReturnType<typeof useEditApprovalWorkspace>
  canWrite: boolean
}) {
  return (
    <>
      {state.loadError ? (
        <FormMessage kind="error" testId="edit-load-error">
          {state.loadError}
        </FormMessage>
      ) : null}
      {state.error ? (
        <FormMessage kind="error" testId="edit-error">
          {state.error}
        </FormMessage>
      ) : null}
      {state.notice ? (
        <FormMessage kind="success" testId="edit-notice">
          {state.notice}
        </FormMessage>
      ) : null}
      {state.resume ? (
        <FormMessage kind="success" testId="edit-resume-summary">
          {resumeSummaryText(state.resume.targetStage, state.resume.performedSteps, state.resume.idempotent)}{' '}
          本次渲染 {state.resume.renderedCount} 次，流程版本 v{state.resume.flowVersion}。
        </FormMessage>
      ) : null}
      {!canWrite ? (
        <p className={styles.readonlyNote} data-testid="edit-readonly-note">
          当前账号为只读成员：可查看候选画面、锁定快照、样片、成片与确认追溯，不能确认、退回、换三套、换版或撤销。
        </p>
      ) : null}
    </>
  )
}

function DetailHeader({ detail }: { detail: EditApprovalDetail }) {
  const original = detail.binding.original
  return (
    <div className={styles.detailHead}>
      <div>
        <p className={styles.eyebrow}>
          {editModeLabel(detail.screenshotMode)} · {editStageLabel(detail.stage)}
        </p>
        <h2 data-testid="edit-detail-title">{detail.title}</h2>
        {original?.editorRevision !== undefined && (
          <p className={styles.lockedLine} data-testid="edit-bound-revision">
            工程第 {original.editorRevision} 版 · 剪后 {editSecondsLabel(original.timeline.durationSeconds)} ·
            样片 {editSecondsLabel(original.sampleRange.startSeconds)}–
            {editSecondsLabel(original.sampleRange.endSeconds)}
          </p>
        )}
        <p className={styles.note}>
          快照 {detail.animationTitle}（{shortEditDigest(detail.animationSnapshotDigest)}） · 提案{' '}
          {detail.proposalTitle}（v{detail.proposalRevision}） · 流程 v{detail.version}
        </p>
      </div>
      <span className={styles.badge} data-testid="edit-detail-stage" data-stage={detail.stage}>
        {editStageLabel(detail.stage)} · v{detail.version}
      </span>
    </div>
  )
}

type DetailProps = {
  state: ReturnType<typeof useEditApprovalWorkspace>
  detail: EditApprovalDetail
  canWrite: boolean
  workspaceId: string
  projectId: string
}
function DetailBody({ state, detail, canWrite, workspaceId, projectId }: DetailProps) {
  const revisionsHref = `/workbench/cy/projects/${encodeURIComponent(projectId)}/revisions?workspaceId=${encodeURIComponent(workspaceId)}&editId=${encodeURIComponent(detail.editId)}`
  const writable = canWrite && detail.paused !== true
  return (
    <>
      <DetailHeader detail={detail} />
      <p className={styles.note}>
        <a className="os-button os-button--ghost" href={revisionsHref} data-testid="edit-open-revisions-link">
          取帧批注与改片
        </a>
      </p>
      <div className={styles.detailColumns}>
        <div className={styles.stack}>
          {writable && detail.stage === 'screenshots' && (
            <LayoutDisplay
              key={detail.editId + ':' + detail.version}
              detail={detail}
              workspaceId={workspaceId}
              projectId={projectId}
              refresh={state.refresh}
              busy={!!state.busy}
            />
          )}
          <EditCandidatesPanel
            detail={detail}
            busy={state.busy}
            canWrite={writable}
            onChooseLayout={(slot) => void state.confirmScreenshots({ slot })}
            onConfirmFrames={(frameIndices) => void state.confirmScreenshots({ frameIndices })}
          />
          <EditArtifactsPanel sample={detail.sample} final={detail.final} />
        </div>
        <div className={styles.stack}>
          <EditPausePanel
            detail={detail}
            busy={state.busy}
            canWrite={canWrite}
            onPause={(choice) => void state.pause(choice)}
            onResume={() => void state.resumeFlow()}
          />
          <EditApprovalControls
            editorBase={editorBasePath(workspaceId, projectId)}
            detail={detail}
            options={state.options}
            busy={state.busy}
            canWrite={writable}
            onConfirmSample={() => void state.confirmSample()}
            onReject={(reason) => void state.reject(reason)}
            onRechoose={() => void state.rechoose()}
            onRevoke={(reason) => void state.revoke(reason)}
            onRevise={(choice) => void state.revise(choice)}
          />
          <EditTracePanel detail={detail} />
        </div>
      </div>
    </>
  )
}

type DetailContentProps = {
  state: ReturnType<typeof useEditApprovalWorkspace>
  canWrite: boolean
  workspaceId: string
  projectId: string
}

function DetailContent({ state, canWrite, workspaceId, projectId }: DetailContentProps) {
  if (state.detail) {
    return (
      <DetailBody
        state={state}
        detail={state.detail}
        canWrite={canWrite}
        workspaceId={workspaceId}
        projectId={projectId}
      />
    )
  }
  if (state.detailLoading) {
    return (
      <p className={styles.note} data-testid="edit-detail-loading">
        正在加载审批详情、候选画面与播放授权…
      </p>
    )
  }
  return (
    <p className={styles.note} data-testid="edit-detail-empty">
      选择左侧审批流程或创建一个新流程，查看候选画面、锁定快照、样片、成片与确认追溯。
    </p>
  )
}

function DetailSection({
  state,
  canWrite,
  workspaceId,
  projectId,
}: {
  state: ReturnType<typeof useEditApprovalWorkspace>
  canWrite: boolean
  workspaceId: string
  projectId: string
}) {
  return (
    <section
      className={styles.panel}
      data-testid="edit-detail"
      data-edit-id={state.detail?.editId ?? ''}
      data-stage={state.detail?.stage ?? ''}
      data-version={state.detail ? String(state.detail.version) : ''}
      data-mode={state.detail?.screenshotMode ?? ''}
      data-paused={String(state.detail?.paused === true)}
    >
      <DetailContent state={state} canWrite={canWrite} workspaceId={workspaceId} projectId={projectId} />
    </section>
  )
}

function WorkspaceTop({
  state,
  canWrite,
  workspaceId,
  projectId,
}: {
  state: ReturnType<typeof useEditApprovalWorkspace>
  canWrite: boolean
  workspaceId: string
  projectId: string
}) {
  return (
    <div className={styles.topGrid}>
      <div className={styles.stack}>
        <EditCreatePanel
          options={state.options}
          busy={state.busy}
          canWrite={canWrite}
          onCreate={(input) => void state.create(input)}
          base={editApprovalBasePath(workspaceId, projectId)}
          workspaceId={workspaceId}
          projectId={projectId}
        />
      </div>
      <EditFlowList
        flows={state.flows}
        selectedId={state.selectedId}
        busy={state.detailLoading ? 'detail' : state.busy}
        onRemove={canWrite ? state.remove : undefined}
        onSelect={state.select}
      />
    </div>
  )
}

export function EditApprovalWorkspace({
  workspaceId,
  projectId,
  canWrite,
}: {
  workspaceId: string
  projectId: string
  canWrite: boolean
}) {
  const base = editApprovalBasePath(workspaceId, projectId)
  const state = useEditApprovalWorkspace(base)
  return (
    <div className={styles.page} data-testid="edit-approvals-workspace" data-can-write={String(canWrite)}>
      <WorkspaceMessages state={state} canWrite={canWrite} />
      {state.loading && !state.options ? (
        <p className={styles.note} data-testid="edit-approvals-loading">
          正在加载可用快照、同源提案与审批流程…
        </p>
      ) : (
        <>
          <SnapshotInputs key={base} workspaceId={workspaceId} projectId={projectId} options={state.options}>
            <WorkspaceTop state={state} canWrite={canWrite} workspaceId={workspaceId} projectId={projectId} />
            <DetailSection
              state={state}
              canWrite={canWrite}
              workspaceId={workspaceId}
              projectId={projectId}
            />
          </SnapshotInputs>
        </>
      )}
    </div>
  )
}
