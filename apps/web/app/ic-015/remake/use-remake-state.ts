import { useCallback, useRef, useState, type RefObject } from 'react'
import type { RemakeFrame, RemakeProjectOption, RemakeReference } from '../../../lib/remake-types.ts'
import { IDLE_STATUS, type BusyKind, type StatusLine } from './remake-workspace-model.ts'

function useRemakeDataState() {
  const [projects, setProjects] = useState<RemakeProjectOption[]>([])
  const [projectsCanWrite, setProjectsCanWrite] = useState<boolean | null>(null)
  const [projectsLoading, setProjectsLoading] = useState(true)
  const [projectsError, setProjectsError] = useState<string | null>(null)
  const [projectId, setProjectId] = useState('')
  const [references, setReferences] = useState<RemakeReference[]>([])
  const [referencesLoading, setReferencesLoading] = useState(false)
  const [referencesError, setReferencesError] = useState<string | null>(null)
  const [selectedReferenceId, setSelectedReferenceId] = useState<string | null>(null)
  const [frames, setFrames] = useState<RemakeFrame[]>([])
  const [framesLoading, setFramesLoading] = useState(false)
  const [framesError, setFramesError] = useState<string | null>(null)
  const [selectedFrameId, setSelectedFrameId] = useState<string | null>(null)
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const fileInputRef: RefObject<HTMLInputElement | null> = useRef<HTMLInputElement | null>(null)
  return {
    projects,
    setProjects,
    projectsCanWrite,
    setProjectsCanWrite,
    projectsLoading,
    setProjectsLoading,
    projectsError,
    setProjectsError,
    projectId,
    setProjectId,
    references,
    setReferences,
    referencesLoading,
    setReferencesLoading,
    referencesError,
    setReferencesError,
    selectedReferenceId,
    setSelectedReferenceId,
    frames,
    setFrames,
    framesLoading,
    setFramesLoading,
    framesError,
    setFramesError,
    selectedFrameId,
    setSelectedFrameId,
    selectedFile,
    setSelectedFile,
    fileInputRef,
  }
}

function useRemakeUiState() {
  const [busy, setBusy] = useState<BusyKind>(null)
  const busyRef = useRef<BusyKind>(null)
  const [importStatus, setImportStatus] = useState<StatusLine>(IDLE_STATUS)
  const [actionStatus, setActionStatus] = useState<StatusLine>(IDLE_STATUS)
  const beginBusy = useCallback((kind: Exclude<BusyKind, null>): boolean => {
    if (busyRef.current !== null) return false
    busyRef.current = kind
    setBusy(kind)
    return true
  }, [])
  const endBusy = useCallback(() => {
    busyRef.current = null
    setBusy(null)
  }, [])
  return {
    busy,
    busyRef,
    beginBusy,
    endBusy,
    importStatus,
    setImportStatus,
    actionStatus,
    setActionStatus,
  }
}

export function useRemakeState() {
  const data = useRemakeDataState()
  const ui = useRemakeUiState()
  return { ...data, ...ui }
}

export type RemakeWorkspaceState = ReturnType<typeof useRemakeState>

export function clearFrameScope(state: RemakeWorkspaceState, loading = false): void {
  state.setFrames([])
  state.setFramesError(null)
  state.setFramesLoading(loading)
  state.setSelectedFrameId(null)
  state.setActionStatus(IDLE_STATUS)
}

export type RemakeScope = {
  readonly workspaceId: string
  readonly projectId: string
  readonly referenceId: string | null
}

export type RemakeWorkspaceBindings = {
  readonly workspaceId: string
  readonly canWrite: boolean
  readonly state: RemakeWorkspaceState
  readonly scope: RemakeScope
  readonly isScopeCurrent: (scope: RemakeScope) => boolean
  readonly canWriteNow: () => boolean
  readonly confirmDraftChange: () => boolean
  readonly lockWrite: () => void
}
