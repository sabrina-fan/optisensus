'use client'

import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import {
  useClientActionLifecycle,
  type ClientActionRunner,
} from '../../../../../../lib/client-action-lifecycle.ts'
import type { VideoFailureInfo } from '../../../../../../lib/video-generation-tasks.ts'
import type { VideoNotice } from '../../../../../../lib/video-generation-types.ts'

export type VideoSession = {
  workbench: 'ic' | 'cy'
  workspaceId: string
  projectId: string
  canWrite: boolean
  scopeKey: string
  actionScope: string
  notice: VideoNotice | null
  busyKey: string | null
  setNotice: Dispatch<SetStateAction<VideoNotice | null>>
  run: ClientActionRunner<string, VideoFailureInfo>
  inFlightRef: { current: Set<string> }
  isActive: () => boolean
  isScopeCurrent: (expected: string) => boolean
  isCurrent: (expected: string) => boolean
  canWriteCurrent: () => boolean
}

export function useVideoSession(
  workspaceId: string,
  projectId: string,
  canWrite: boolean,
  workbench: 'ic' | 'cy',
): VideoSession {
  const [notice, setNotice] = useState<VideoNotice | null>(null)
  const scopeKey = JSON.stringify([workbench, workspaceId, projectId])
  const actionScope = JSON.stringify([workbench, workspaceId, projectId, canWrite])
  const lifecycle = useClientActionLifecycle<string, string, VideoFailureInfo>(actionScope)
  const inFlightRef = useRef(new Set<string>())
  const currentRef = useRef({ active: true, scopeKey, actionScope, canWrite })
  currentRef.current.scopeKey = scopeKey
  currentRef.current.actionScope = actionScope
  currentRef.current.canWrite = canWrite
  useEffect(() => {
    const current = currentRef.current
    current.active = true
    return () => {
      current.active = false
    }
  }, [])
  const isActive = useCallback(() => currentRef.current.active, [])
  const isScopeCurrent = useCallback(
    (expected: string) => currentRef.current.active && currentRef.current.scopeKey === expected,
    [],
  )
  const isCurrent = useCallback(
    (expected: string) => currentRef.current.active && currentRef.current.actionScope === expected,
    [],
  )
  const canWriteCurrent = useCallback(() => currentRef.current.active && currentRef.current.canWrite, [])
  return {
    workspaceId,
    workbench,
    projectId,
    canWrite,
    scopeKey,
    actionScope,
    notice,
    busyKey: lifecycle.busy ? lifecycle.activity : null,
    setNotice,
    run: lifecycle.run,
    inFlightRef,
    isActive,
    isScopeCurrent,
    isCurrent,
    canWriteCurrent,
  }
}
