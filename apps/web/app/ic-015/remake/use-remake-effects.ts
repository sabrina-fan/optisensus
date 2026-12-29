'use client'

import { useEffect, useRef } from 'react'
import { listFrames, listReferences, listRemakeProjects } from '../../../lib/remake-client.ts'
import { isWriteDenied } from './remake-request-control.ts'
import { IDLE_STATUS } from './remake-workspace-model.ts'
import type { RemakeWorkspaceState } from './use-remake-state.ts'

export function useRemakeProjectsEffect(workspaceId: string, state: RemakeWorkspaceState): void {
  const { setProjectId, setProjects, setProjectsCanWrite, setProjectsError, setProjectsLoading } = state
  useEffect(() => {
    let active = true
    setProjectsLoading(true)
    setProjectsError(null)
    setProjects([])
    setProjectsCanWrite(null)
    setProjectId('')
    async function load() {
      const result = await listRemakeProjects(workspaceId)
      if (!active) return
      setProjectsLoading(false)
      if (!result.ok) {
        setProjectsCanWrite(false)
        setProjectsError(result.error.message)
        return
      }
      setProjects(result.value.projects)
      setProjectsCanWrite(result.value.canWrite)
      setProjectId(result.value.projects[0]?.id ?? '')
    }
    void load()
    return () => {
      active = false
    }
  }, [setProjectId, setProjects, setProjectsCanWrite, setProjectsError, setProjectsLoading, workspaceId])
}

function resetReferenceData(state: RemakeWorkspaceState): void {
  state.setReferences([])
  state.setReferencesError(null)
  state.setSelectedReferenceId(null)
  state.setFrames([])
  state.setFramesError(null)
  state.setFramesLoading(false)
  state.setSelectedFrameId(null)
  state.setActionStatus(IDLE_STATUS)
  state.setImportStatus(IDLE_STATUS)
  state.setSelectedFile(null)
  if (state.fileInputRef.current) state.fileInputRef.current.value = ''
}

async function loadReferences(
  workspaceId: string,
  projectId: string,
  state: RemakeWorkspaceState,
  lockWrite: () => void,
  isActive: () => boolean,
): Promise<void> {
  const result = await listReferences(workspaceId, projectId)
  if (!isActive()) return
  state.setReferencesLoading(false)
  if (!result.ok) {
    if (isWriteDenied(result.error)) lockWrite()
    state.setReferencesError(result.error.message)
    return
  }
  state.setReferences(result.value)
  state.setSelectedReferenceId(result.value[0]?.id ?? null)
}

export function useRemakeReferencesEffect(
  workspaceId: string,
  projectId: string,
  state: RemakeWorkspaceState,
  lockWrite: () => void,
): void {
  const stateRef = useRef(state)
  stateRef.current = state
  useEffect(() => {
    let active = true
    const current = stateRef.current
    resetReferenceData(current)
    if (!projectId) {
      current.setReferencesLoading(false)
      return
    }
    current.setReferencesLoading(true)
    void loadReferences(workspaceId, projectId, current, lockWrite, () => active)
    return () => {
      active = false
    }
  }, [lockWrite, projectId, workspaceId])
}

export function useRemakeFramesEffect(
  workspaceId: string,
  projectId: string,
  selectedReferenceId: string | null,
  state: RemakeWorkspaceState,
  lockWrite: () => void,
): void {
  const { setActionStatus, setFrames, setFramesError, setFramesLoading, setSelectedFrameId } = state
  useEffect(() => {
    let active = true
    setFrames([])
    setFramesError(null)
    setSelectedFrameId(null)
    setActionStatus(IDLE_STATUS)
    if (!projectId || !selectedReferenceId) {
      setFramesLoading(false)
      return
    }
    const activeProjectId = projectId
    const activeReferenceId = selectedReferenceId
    setFramesLoading(true)
    async function load() {
      const result = await listFrames(workspaceId, activeProjectId, activeReferenceId)
      if (!active) return
      setFramesLoading(false)
      if (!result.ok) {
        if (isWriteDenied(result.error)) lockWrite()
        setFramesError(result.error.message)
        return
      }
      setFrames([...result.value].reverse())
    }
    void load()
    return () => {
      active = false
    }
  }, [
    lockWrite,
    projectId,
    selectedReferenceId,
    setActionStatus,
    setFrames,
    setFramesError,
    setFramesLoading,
    setSelectedFrameId,
    workspaceId,
  ])
}
