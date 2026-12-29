'use client'

import { useCallback, useEffect, useRef } from 'react'
import type { RemakeScope, RemakeWorkspaceState } from './use-remake-state.ts'

export type RemakeWorkspaceGuards = {
  readonly isScopeCurrent: (scope: RemakeScope) => boolean
  readonly canWriteNow: () => boolean
  readonly lockWrite: () => void
  readonly confirmDraftChange: () => boolean
  readonly setReplicaDraft: (dirty: boolean) => void
}

export function useRemakeWorkspaceGuards(
  workspaceId: string,
  projectId: string,
  referenceId: string | null,
  canWrite: boolean,
  setProjectsCanWrite: RemakeWorkspaceState['setProjectsCanWrite'],
): RemakeWorkspaceGuards {
  const mountedRef = useRef(true)
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])
  const scopeRef = useRef<RemakeScope>({ workspaceId, projectId, referenceId })
  scopeRef.current = { workspaceId, projectId, referenceId }
  const canWriteRef = useRef(canWrite)
  canWriteRef.current = canWrite
  const replicaDraftRef = useRef(false)
  const isScopeCurrent = useCallback((scope: RemakeScope) => {
    if (!mountedRef.current) return false
    const current = scopeRef.current
    return (
      current.workspaceId === scope.workspaceId &&
      current.projectId === scope.projectId &&
      current.referenceId === scope.referenceId
    )
  }, [])
  const canWriteNow = useCallback(() => mountedRef.current && canWriteRef.current, [])
  const lockWrite = useCallback(() => {
    canWriteRef.current = false
    setProjectsCanWrite(false)
  }, [setProjectsCanWrite])
  const confirmDraftChange = useCallback(() => {
    return (
      !replicaDraftRef.current || window.confirm('当前有未保存的分镜或声音修改，切换后将丢失，确认继续？')
    )
  }, [])
  const setReplicaDraft = useCallback((dirty: boolean) => {
    replicaDraftRef.current = dirty
  }, [])
  return { isScopeCurrent, canWriteNow, lockWrite, confirmDraftChange, setReplicaDraft }
}
