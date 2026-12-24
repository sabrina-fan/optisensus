'use client'

import { listFrames, listReferences } from '../../../lib/remake-client.ts'
import type { RemakeWorkspaceBindings } from './use-remake-state.ts'

async function refreshWorkspace(bindings: RemakeWorkspaceBindings): Promise<void> {
  const state = bindings.state
  if (state.busy !== null || !state.projectId) return
  const activeProjectId = state.projectId
  state.setBusy('refresh')
  try {
    const listed = await listReferences(bindings.workspaceId, activeProjectId)
    if (!listed.ok) {
      state.setReferencesError(listed.error.message)
      return
    }
    state.setReferences(listed.value)
    const currentId = state.selectedReferenceId
    const keep = listed.value.find((item) => item.id === currentId)
    if (!keep) {
      state.setSelectedReferenceId(listed.value[0]?.id ?? null)
      return
    }
    const framesListed = await listFrames(bindings.workspaceId, activeProjectId, keep.id)
    if (!framesListed.ok) {
      state.setFramesError(framesListed.error.message)
      return
    }
    state.setFrames([...framesListed.value].reverse())
  } finally {
    state.setBusy(null)
  }
}

export function useRemakeRefreshAction(bindings: RemakeWorkspaceBindings) {
  return () => refreshWorkspace(bindings)
}
