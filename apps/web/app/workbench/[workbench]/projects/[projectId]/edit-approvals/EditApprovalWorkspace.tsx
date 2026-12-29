'use client'
import { useSearchParams } from 'next/navigation.js'
import { ReloadReview } from '../reference-proposals/ReloadReview.tsx'

import { useEffect, useRef } from 'react'
import { FormMessage } from '@optisensus/ui'
import { editorBasePath } from '../../../../../../lib/editor-client.ts'
import { editApprovalBasePath } from '../../../../../../lib/edit-approval-client.ts'
import {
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
import { SnapshotInputs } from './SnapshotInputs.tsx'
import { EditCreatePanel } from './EditCreatePanel.tsx'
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
          {state.loadError} <ReloadReview />
        </FormMessage>
      ) : null}
      {state.error ? (
        <FormMessage kind="error" testId="edit-error">
          {state.error}
        </FormMessage>
      ) : null}
      {state.notice ? (
        <p className={styles.notice} role="status" data-testid="edit-notice">
          {state.notice}
        </p>
      ) : null}
      {state.resume ? (
        <FormMessage kind="success" testId="edit-resume-summary">
          {resumeSummaryText(state.resume.targetStage, state.resume.performedSteps, state.resume.idempotent)}{' '}
          本次渲染 {state.resume.renderedCount} 次，流程版本 v{state.resume.flowVersion}。
        </FormMessage>
      ) : null}
      {!canWrite ? (
        <p className={styles.readonlyNote} data-testid="edit-readonly-note">
          只读模式，可查看画面、成片与确认记录。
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
        <h2 data-testid="edit-detail-title">{detail.title}</h2>
        {original?.editorRevision !== undefined && (
          <p className={styles.lockedLine} data-testid="edit-bound-revision">
            工程第 {original.editorRevision} 版 · 剪后 {editSecondsLabel(original.timeline.durationSeconds)} ·
            样片 {editSecondsLabel(original.sampleRange.startSeconds)}–
            {editSecondsLabel(original.sampleRange.endSeconds)}
          </p>
        )}
        <details className={styles.note}>
          <summary>快照与提案</summary>
          快照 {detail.animationTitle}（{shortEditDigest(detail.animationSnapshotDigest)}） · 提案{' '}
          {detail.proposalTitle}（v{detail.proposalRevision}）
        </details>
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
function Candidates({ state, detail, canWrite }: Pick<DetailProps, 'state' | 'detail' | 'canWrite'>) {
  return (
    <EditCandidatesPanel
      detail={detail}
      busy={detail.paused ? 'paused' : state.busy}
      canWrite={canWrite}
      onChooseLayout={(slot) => void state.confirmScreenshots({ slot })}
      onConfirmFrames={(frameIndices) => void state.confirmScreenshots({ frameIndices })}
    />
  )
}
function ReviewTools({ detail, canWrite, workspaceId, projectId }: Omit<DetailProps, 'state'>) {
  const params = new URLSearchParams({ workspaceId, editId: detail.editId })
  if (useSearchParams().get('studio') === '1') params.set('studio', '1')
  const revisionsHref = '/workbench/cy/projects/' + encodeURIComponent(projectId) + '/revisions?' + params
  return (
    <div className={styles.tools}>
      <a href="#edit-flows">切换流程</a>
      {canWrite && <a href="#edit-create">新建审批</a>}
      <a id="cy-selected-revisions" href={revisionsHref} data-testid="edit-open-revisions-link">
        {canWrite ? '取帧批注与改片' : '查看批注与改片记录'}
      </a>
    </div>
  )
}
function DetailBody({ state, detail, canWrite, workspaceId, projectId }: DetailProps) {
  const writable = canWrite && detail.paused !== true
  const candidates = <Candidates state={state} detail={detail} canWrite={canWrite} />
  return (
    <>
      <DetailHeader detail={detail} />
      <ReviewTools detail={detail} canWrite={canWrite} workspaceId={workspaceId} projectId={projectId} />
      {detail.stage !== 'screenshots' && <EditArtifactsPanel sample={detail.sample} final={detail.final} />}
      {detail.stage === 'screenshots' && candidates}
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
      <div className={canWrite ? styles.detailColumns : styles.stack}>
        {canWrite && (
          <div className={styles.stack}>
            <EditApprovalControls
              key={detail.editId}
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
          </div>
        )}
        <div className={styles.stack}>
          <EditPausePanel
            detail={detail}
            busy={state.busy}
            canWrite={canWrite}
            onPause={(choice) => void state.pause(choice)}
            onResume={() => void state.resumeFlow()}
          />
          <EditTracePanel detail={detail} />
        </div>
      </div>
      {detail.stage !== 'screenshots' ? (
        candidates
      ) : (
        <EditArtifactsPanel sample={detail.sample} final={detail.final} />
      )}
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
      暂无待审画面。
    </p>
  )
}

function useStageFocus(detail: EditApprovalDetail | null) {
  const panel = useRef<HTMLElement>(null)
  const stage = detail && detail.editId + ':' + detail.stage + ':' + detail.layoutRound
  const previous = useRef(stage)
  useEffect(() => {
    const changed = stage && previous.current !== stage
    previous.current = stage
    if (!changed || !panel.current) return
    const returning = new URLSearchParams(location.search).get('editId') === detail?.editId
    if (!returning && panel.current.getBoundingClientRect().top >= 0) return
    panel.current.focus({ preventScroll: true })
    panel.current.scrollIntoView({ block: 'start' })
  }, [stage, detail?.editId])
  return panel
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
  const panel = useStageFocus(state.detail)
  return (
    <section
      ref={panel}
      tabIndex={-1}
      className={state.detail ? styles.panel : styles.empty}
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
    <div className={canWrite ? styles.topGrid : styles.stack}>
      {canWrite && (
        <div id="edit-create" tabIndex={-1} className={styles.stack}>
          <EditCreatePanel
            preview={state.flows.length === 0}
            options={state.options}
            busy={state.busy}
            canWrite={canWrite}
            onCreate={(input) => void state.create(input)}
            base={editApprovalBasePath(workspaceId, projectId)}
            workspaceId={workspaceId}
            projectId={projectId}
          />
        </div>
      )}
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

function useSelectedFlow(id: string | undefined, empty: boolean) {
  const last = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (!id && !(empty && last.current)) return
    const url = new URL(location.href)
    if (last.current || url.searchParams.has('editId')) {
      if (id) url.searchParams.set('editId', id)
      else url.searchParams.delete('editId')
      if (url.href !== location.href) history.replaceState(history.state, '', url)
    }
    last.current = id
  }, [id, empty])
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
  useSelectedFlow(state.detail?.editId, state.flows.length === 0)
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
            {(canWrite || state.flows.length > 0) && (
              <DetailSection
                state={state}
                canWrite={canWrite}
                workspaceId={workspaceId}
                projectId={projectId}
              />
            )}
            <WorkspaceTop state={state} canWrite={canWrite} workspaceId={workspaceId} projectId={projectId} />
          </SnapshotInputs>
        </>
      )}
    </div>
  )
}
