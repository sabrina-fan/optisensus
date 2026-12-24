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
import { useRemakeState, type RemakeWorkspaceBindings } from './use-remake-state.ts'

export type { BusyKind, StatusLine, StatusState } from './remake-workspace-model.ts'

export type RemakeWorkspaceController = ReturnType<typeof useRemakeWorkspace>

export function useRemakeWorkspace(options: {
  workspaceId: string
  workspaces: readonly RemakeWorkspaceOption[]
}) {
  const { workspaceId, workspaces } = options
  const activeWorkspace = workspaces.find((item) => item.id === workspaceId)
  const state = useRemakeState()
  useRemakeProjectsEffect(workspaceId, state)
  useRemakeReferencesEffect(workspaceId, state.projectId, state)
  useRemakeFramesEffect(workspaceId, state.projectId, state.selectedReferenceId, state)
  const canWrite = activeWorkspace?.canWrite === true && state.projectsCanWrite !== false
  const selectedReference = state.references.find((item) => item.id === state.selectedReferenceId) ?? null
  const bindings: RemakeWorkspaceBindings = { workspaceId, canWrite, state }
  const importActions = useRemakeImportActions(bindings)
  const frameActions = useRemakeFrameActions(bindings)
  const handleRefresh = useRemakeRefreshAction(bindings)
  return {
    activeWorkspace,
    canWrite,
    busy: state.busy,
    projects: state.projects,
    projectsLoading: state.projectsLoading,
    projectsError: state.projectsError,
    projectId: state.projectId,
    setProjectId: state.setProjectId,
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
    handleRefresh,
  }
}
