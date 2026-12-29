'use client'

import { useState } from 'react'
import { FormMessage } from '@optisensus/ui'
import { editRevisionBasePath } from '../../../../../../lib/edit-revision-client.ts'
import type { RevisionWorkspaceData } from '../../../../../../lib/edit-revision-types.ts'
import { WorkspaceLayout } from '../../../../layouts/WorkspaceLayout.tsx'
import { RevisionAnnotationsPanel } from './RevisionAnnotationsPanel.tsx'
import { RevisionHistoryPanel } from './RevisionHistoryPanel.tsx'
import { RevisionPatchPanel } from './RevisionPatchPanel.tsx'
import { useEditRevisionWorkspace } from './use-edit-revision-workspace.ts'
import styles from './edit-revision.module.css'

type WorkspaceState = ReturnType<typeof useEditRevisionWorkspace>

function RevisionSteps({ openHistory }: { openHistory: () => void }) {
  return (
    <nav aria-label="改片步骤" className={styles.steps}>
      <a href="#cy-annotate">取帧批注</a>
      <a href="#cy-preview">改片预览</a>
      <a href="#cy-versions" onClick={openHistory}>
        版本历史
      </a>
    </nav>
  )
}

type RevisionBodyProps = {
  workspaceId: string
  projectId: string
  data: RevisionWorkspaceData
  canWrite: boolean
  state: WorkspaceState
}

function RevisionWorkspaceBody({ workspaceId, projectId, data, canWrite, state }: RevisionBodyProps) {
  const [historyOpen, setHistoryOpen] = useState(true)
  const common = {
    workspaceId,
    projectId,
    data,
    canWrite,
    busy: state.busy,
    onNotice: state.setNotice,
    onError: state.setError,
  }
  const tools = {
    label: '画面与批注',
    children: (
      <RevisionAnnotationsPanel
        {...common}
        conflictPrompt={state.conflictPrompt}
        onSaveAnnotation={state.saveAnnotation}
        onRemoveSavedAttachment={(annotation, attachment) =>
          void state.removeAttachment(annotation, attachment)
        }
        onCancelConflict={() => state.setConflictPrompt(false)}
      />
    ),
  }
  const inspector = {
    label: '修订与审批记录',
    open: historyOpen,
    onOpenChange: setHistoryOpen,
    children: (
      <RevisionHistoryPanel
        data={data}
        canWrite={canWrite}
        busy={state.busy}
        onUndo={(reason) => void state.undo(reason)}
      />
    ),
  }
  return (
    <WorkspaceLayout
      variant="editor"
      label="改片方案"
      navigation={<RevisionSteps openHistory={() => setHistoryOpen(true)} />}
      toolbar={<Feedback state={state} />}
      tools={tools}
      inspector={inspector}
    >
      <RevisionPatchPanel
        {...common}
        onGenerate={state.generatePatch}
        onApply={(id, note) => void state.applyPatch(id, note)}
        onReject={(id, reason) => void state.rejectPatch(id, reason)}
      />
    </WorkspaceLayout>
  )
}

function Feedback({ state }: { state: WorkspaceState }) {
  return (
    <>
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
    </>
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
      {!state.data && <Feedback state={state} />}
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
