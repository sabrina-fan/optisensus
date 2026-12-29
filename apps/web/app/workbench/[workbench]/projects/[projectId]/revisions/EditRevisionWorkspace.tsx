'use client'

import { FormMessage } from '@optisensus/ui'
import { editRevisionBasePath } from '../../../../../../lib/edit-revision-client.ts'
import type { RevisionWorkspaceData } from '../../../../../../lib/edit-revision-types.ts'
import { RevisionAnnotationsPanel } from './RevisionAnnotationsPanel.tsx'
import { RevisionHistoryPanel } from './RevisionHistoryPanel.tsx'
import { RevisionPatchPanel } from './RevisionPatchPanel.tsx'
import { useEditRevisionWorkspace } from './use-edit-revision-workspace.ts'
import styles from './edit-revision.module.css'

type WorkspaceState = ReturnType<typeof useEditRevisionWorkspace>

function RevisionWorkspaceBody({
  workspaceId,
  projectId,
  data,
  canWrite,
  state,
}: {
  workspaceId: string
  projectId: string
  data: RevisionWorkspaceData
  canWrite: boolean
  state: WorkspaceState
}) {
  return (
    <div className={styles.grid}>
      <div className={styles.stack}>
        <RevisionAnnotationsPanel
          workspaceId={workspaceId}
          projectId={projectId}
          data={data}
          canWrite={canWrite}
          busy={state.busy}
          conflictPrompt={state.conflictPrompt}
          onSaveAnnotation={(input) => state.saveAnnotation(input)}
          onRemoveSavedAttachment={(annId, attId) => void state.removeAttachment(annId, attId)}
          onCancelConflict={() => state.setConflictPrompt(false)}
          onNotice={state.setNotice}
          onError={state.setError}
        />
        <RevisionPatchPanel
          workspaceId={workspaceId}
          projectId={projectId}
          data={data}
          canWrite={canWrite}
          busy={state.busy}
          onGenerate={(input) => state.generatePatch(input)}
          onApply={(patchId, note) => void state.applyPatch(patchId, note)}
          onReject={(patchId, reason) => void state.rejectPatch(patchId, reason)}
          onNotice={state.setNotice}
          onError={state.setError}
        />
      </div>
      <RevisionHistoryPanel
        data={data}
        canWrite={canWrite}
        busy={state.busy}
        onUndo={(reason) => void state.undo(reason)}
      />
    </div>
  )
}

export function EditRevisionWorkspace({
  workspaceId,
  projectId,
  editId,
  canWrite,
}: {
  workspaceId: string
  projectId: string
  editId: string
  canWrite: boolean
}) {
  const base = editRevisionBasePath(workspaceId, projectId, editId)
  const state = useEditRevisionWorkspace(base)
  return (
    <div className={styles.page} data-testid="rev-workspace" data-can-write={String(canWrite)}>
      {state.data && (
        <nav aria-label="改片步骤" className={styles.steps}>
          <a href="#cy-annotate">取帧批注</a>
          <a href="#cy-preview">改片预览</a>
          <a href="#cy-versions">版本历史</a>
        </nav>
      )}
      {state.error ? (
        <FormMessage kind="error" testId="rev-error">
          {state.error}
        </FormMessage>
      ) : null}
      {state.notice ? (
        <FormMessage kind="success" testId="rev-notice">
          {state.notice}
        </FormMessage>
      ) : null}
      {state.error && !state.data && !state.loading && (
        <div>
          <button
            type="button"
            className="os-button os-button--secondary"
            onClick={() => window.location.reload()}
          >
            重新加载改片
          </button>
        </div>
      )}
      {state.loading && !state.data ? (
        <p className={styles.note} data-testid="rev-loading">
          正在加载批注与版本记录…
        </p>
      ) : state.data ? (
        <RevisionWorkspaceBody
          workspaceId={workspaceId}
          projectId={projectId}
          data={state.data}
          canWrite={canWrite}
          state={state}
        />
      ) : null}
    </div>
  )
}
