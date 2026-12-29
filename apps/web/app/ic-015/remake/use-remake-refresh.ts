'use client'

import { listFrames, listReferences } from '../../../lib/remake-client.ts'
import type { RemakeReference } from '../../../lib/remake-types.ts'
import { isWriteDenied } from './remake-request-control.ts'
import { clearFrameScope, type RemakeScope, type RemakeWorkspaceBindings } from './use-remake-state.ts'

async function refreshReferences(
  bindings: RemakeWorkspaceBindings,
  scope: RemakeScope,
  activeProjectId: string,
): Promise<RemakeReference | null> {
  const state = bindings.state
  const listed = await listReferences(bindings.workspaceId, activeProjectId)
  if (!bindings.isScopeCurrent(scope)) return null
  if (!listed.ok) {
    if (isWriteDenied(listed.error)) bindings.lockWrite()
    state.setReferencesError(listed.error.message)
    return null
  }
  const keep = listed.value.find((item) => item.id === scope.referenceId)
  if (!keep && scope.referenceId !== null && !bindings.confirmDraftChange()) return null
  state.setReferences(listed.value)
  if (keep) return keep
  const nextReferenceId = listed.value[0]?.id ?? null
  clearFrameScope(state, nextReferenceId !== null)
  state.setSelectedReferenceId(nextReferenceId)
  return null
}

async function refreshFrames(
  bindings: RemakeWorkspaceBindings,
  scope: RemakeScope,
  activeProjectId: string,
  keep: RemakeReference,
): Promise<void> {
  const state = bindings.state
  const framesListed = await listFrames(bindings.workspaceId, activeProjectId, keep.id)
  if (!bindings.isScopeCurrent(scope)) return
  if (!framesListed.ok) {
    if (isWriteDenied(framesListed.error)) bindings.lockWrite()
    state.setFramesError(framesListed.error.message)
    return
  }
  state.setFrames([...framesListed.value].reverse())
}

async function refreshWorkspace(bindings: RemakeWorkspaceBindings): Promise<void> {
  const state = bindings.state
  if (state.busyRef.current !== null || !state.projectId || !state.beginBusy('refresh')) return
  const scope = { ...bindings.scope }
  const activeProjectId = state.projectId
  state.setReferencesError(null)
  state.setFramesError(null)
  try {
    const keep = await refreshReferences(bindings, scope, activeProjectId)
    if (keep) await refreshFrames(bindings, scope, activeProjectId, keep)
  } catch (error) {
    if (!bindings.isScopeCurrent(scope)) return
    state.setReferencesError(error instanceof Error ? error.message : '刷新失败，请稍后重试')
  } finally {
    state.endBusy()
  }
}

export function useRemakeRefreshAction(bindings: RemakeWorkspaceBindings) {
  return () => {
    void refreshWorkspace(bindings)
  }
}
