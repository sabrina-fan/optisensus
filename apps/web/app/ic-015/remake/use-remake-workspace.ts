'use client'

import type { RemakeWorkspaceOption } from '../../../lib/remake-types.ts'
import {
  useRemakeFramesEffect,
  useRemakeProjectsEffect,
  useRemakeReferencesEffect,
} from './use-remake-effects.ts'
import { useRemakeFrameActions } from './use-remake-frame-actions.ts'
import { useRemakeImportActions } from './use-remake-import-actions.ts'
import { useRemakeRefreshAction } from './use-remake-refresh.ts'
import { useRemakeWorkspaceGuards, type RemakeWorkspaceGuards } from './use-remake-workspace-guards.ts'
import { IDLE_STATUS } from './remake-workspace-model.ts'
import {
  clearFrameScope,
  useRemakeState,
  type RemakeWorkspaceBindings,
  type RemakeWorkspaceState,
} from './use-remake-state.ts'

export type RemakeWorkspaceController = ReturnType<typeof useRemakeWorkspace>

function resetProjectScope(state: RemakeWorkspaceState): void {
  state.setReferences([])
  state.setReferencesError(null)
  state.setReferencesLoading(true)
  state.setSelectedReferenceId(null)
  clearFrameScope(state)
  state.setActionStatus(IDLE_STATUS)
  state.setImportStatus(IDLE_STATUS)
  state.setSelectedFile(null)
  if (state.fileInputRef.current) state.fileInputRef.current.value = ''
}

type WorkspaceActions = {
  setProjectId: (nextProjectId: string) => void
  handleWorkspaceChange: (nextWorkspaceId: string) => void
  importActions: ReturnType<typeof useRemakeImportActions>
  frameActions: ReturnType<typeof useRemakeFrameActions>
  handleRefresh: () => void
}

function buildWorkspaceView(input: {
  activeWorkspace: RemakeWorkspaceOption | undefined
  canWrite: boolean
  state: RemakeWorkspaceState
  guards: RemakeWorkspaceGuards
  actions: WorkspaceActions
}) {
  const { activeWorkspace, canWrite, state, guards, actions } = input
  const { importActions, frameActions } = actions
  const selectedReference = state.references.find((item) => item.id === state.selectedReferenceId) ?? null
  return {
    activeWorkspace,
    canWrite,
    busy: state.busy,
    projects: state.projects,
    projectsLoading: state.projectsLoading,
    projectsError: state.projectsError,
    projectId: state.projectId,
    setProjectId: actions.setProjectId,
    handleWorkspaceChange: actions.handleWorkspaceChange,
    setReplicaDraft: guards.setReplicaDraft,
    lockWrite: guards.lockWrite,
    references: state.references,
    referencesLoading: state.referencesLoading,
    referencesError: state.referencesError,
    selectedReferenceId: state.selectedReferenceId,
    selectedReference,
    frames: state.frames,
    framesLoading: state.framesLoading,
    framesError: state.framesError,
    selectedFrameId: state.selectedFrameId,
    selectedFile: state.selectedFile,
    importStatus: state.importStatus,
    actionStatus: state.actionStatus,
    fileInputRef: state.fileInputRef,
    handleFileChange: importActions.handleFileChange,
    handleImport: importActions.handleImport,
    handleSelectReference: importActions.handleSelectReference,
    handleExtract: frameActions.handleExtract,
    handleReconcile: frameActions.handleReconcile,
    handleRefresh: actions.handleRefresh,
  }
}

export function useRemakeWorkspace(options: {
  workspaceId: string
  workspaces: readonly RemakeWorkspaceOption[]
  onWorkspaceChange: (workspaceId: string) => void
}) {
  const { workspaceId, workspaces, onWorkspaceChange } = options
  const activeWorkspace = workspaces.find((item) => item.id === workspaceId)
  const state = useRemakeState()
  const canWrite = activeWorkspace?.canWrite === true && state.projectsCanWrite === true
  const guards = useRemakeWorkspaceGuards(
    workspaceId,
    state.projectId,
    state.selectedReferenceId,
    canWrite,
    state.setProjectsCanWrite,
  )
  const { isScopeCurrent, canWriteNow, lockWrite, confirmDraftChange } = guards
  useRemakeProjectsEffect(workspaceId, state)
  useRemakeReferencesEffect(workspaceId, state.projectId, state, lockWrite)
  useRemakeFramesEffect(workspaceId, state.projectId, state.selectedReferenceId, state, lockWrite)
  const bindings: RemakeWorkspaceBindings = {
    workspaceId,
    canWrite,
    state,
    scope: { workspaceId, projectId: state.projectId, referenceId: state.selectedReferenceId },
    isScopeCurrent,
    canWriteNow,
    confirmDraftChange,
    lockWrite,
  }
  const importActions = useRemakeImportActions(bindings)
  const frameActions = useRemakeFrameActions(bindings)
  const handleRefresh = useRemakeRefreshAction(bindings)
  function setProjectId(nextProjectId: string) {
    if (nextProjectId === state.projectId || state.busyRef.current !== null || !confirmDraftChange()) {
      return
    }
    resetProjectScope(state)
    state.setProjectId(nextProjectId)
  }
  function handleWorkspaceChange(nextWorkspaceId: string) {
    if (nextWorkspaceId === workspaceId || state.busyRef.current !== null || !confirmDraftChange()) {
      return
    }
    onWorkspaceChange(nextWorkspaceId)
  }
  return buildWorkspaceView({
    activeWorkspace,
    canWrite,
    state,
    guards,
    actions: { setProjectId, handleWorkspaceChange, importActions, frameActions, handleRefresh },
  })
}
