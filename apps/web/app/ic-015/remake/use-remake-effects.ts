'use client'

import { useEffect } from 'react'
import { listFrames, listReferences, listRemakeProjects } from '../../../lib/remake-client.ts'
import { IDLE_STATUS } from './remake-workspace-model.ts'
import type { RemakeWorkspaceState } from './use-remake-state.ts'

export function useRemakeProjectsEffect(workspaceId: string, state: RemakeWorkspaceState): void {
  useEffect(() => {
    let active = true
    state.setProjectsLoading(true)
    state.setProjectsError(null)
    state.setProjects([])
    state.setProjectsCanWrite(null)
    state.setProjectId('')
    async function load() {
      const result = await listRemakeProjects(workspaceId)
      if (!active) return
      state.setProjectsLoading(false)
      if (!result.ok) {
        state.setProjectsError(result.error.message)
        return
      }
      state.setProjects(result.value.projects)
      state.setProjectsCanWrite(result.value.canWrite)
      state.setProjectId(result.value.projects[0]?.id ?? '')
    }
    void load()
    return () => {
      active = false
    }
  }, [workspaceId])
}

export function useRemakeReferencesEffect(
  workspaceId: string,
  projectId: string,
  state: RemakeWorkspaceState,
): void {
  useEffect(() => {
    let active = true
    state.setReferences([])
    state.setReferencesError(null)
    state.setSelectedReferenceId(null)
    state.setFrames([])
    state.setFramesError(null)
    state.setSelectedFrameId(null)
    state.setActionStatus(IDLE_STATUS)
    state.setImportStatus(IDLE_STATUS)
    if (!projectId) {
      state.setReferencesLoading(false)
      return
    }
    const activeProjectId = projectId
    state.setReferencesLoading(true)
    async function load() {
      const result = await listReferences(workspaceId, activeProjectId)
      if (!active) return
      state.setReferencesLoading(false)
      if (!result.ok) {
        state.setReferencesError(result.error.message)
        return
      }
      state.setReferences(result.value)
      state.setSelectedReferenceId(result.value[0]?.id ?? null)
    }
    void load()
    return () => {
      active = false
    }
  }, [workspaceId, projectId])
}

export function useRemakeFramesEffect(
  workspaceId: string,
  projectId: string,
  selectedReferenceId: string | null,
  state: RemakeWorkspaceState,
): void {
  useEffect(() => {
    let active = true
    state.setFrames([])
    state.setFramesError(null)
    state.setSelectedFrameId(null)
    state.setActionStatus(IDLE_STATUS)
    if (!projectId || !selectedReferenceId) {
      state.setFramesLoading(false)
      return
    }
    const activeProjectId = projectId
    const activeReferenceId = selectedReferenceId
    state.setFramesLoading(true)
    async function load() {
      const result = await listFrames(workspaceId, activeProjectId, activeReferenceId)
      if (!active) return
      state.setFramesLoading(false)
      if (!result.ok) {
        state.setFramesError(result.error.message)
        return
      }
      state.setFrames([...result.value].reverse())
    }
    void load()
    return () => {
      active = false
    }
  }, [workspaceId, projectId, selectedReferenceId])
}
