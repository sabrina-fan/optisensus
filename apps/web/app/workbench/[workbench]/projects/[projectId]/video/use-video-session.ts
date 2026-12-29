'use client'

import { useCallback, useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import {
  useClientActionLifecycle,
  type ClientActionRunner,
} from '../../../../../../lib/client-action-lifecycle.ts'
import { useWorkbenchSession } from '../../../../WorkbenchSessionProvider.tsx'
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
  suspended: boolean
  approvalSignal: (signal: AbortSignal) => AbortSignal
  canWriteCurrent: () => boolean
}

export function useVideoSession(
  workspaceId: string,
  projectId: string,
  canWrite: boolean,
  workbench: 'ic' | 'cy',
): VideoSession {
  const suspended = useWorkbenchSession()?.user === null
  const approvalSignal = useApprovalSignal(canWrite && !suspended)
  const [notice, setNotice] = useState<VideoNotice | null>(null)
  const scopeKey = JSON.stringify([workbench, workspaceId, projectId])
  const actionScope = JSON.stringify([workbench, workspaceId, projectId, canWrite])
  const lifecycle = useClientActionLifecycle<string, string, VideoFailureInfo>(actionScope)
  const inFlightRef = useRef(new Set<string>())
  const currentRef = useRef({ active: true, scopeKey, actionScope, canWrite })
  currentRef.current.scopeKey = scopeKey
  currentRef.current.actionScope = actionScope
  currentRef.current.canWrite = canWrite && !suspended
  useLayoutEffect(() => {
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
    suspended,
    approvalSignal,
    canWriteCurrent,
  }
}

// 复核只终止尚未获准的生成。已发出的请求仍沿原操作接收回执。
function useApprovalSignal(enabled: boolean) {
  const current = useRef<AbortController | null>(null)
  useLayoutEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    current.current = controller
    return () => {
      current.current = null
      controller.abort()
    }
  }, [enabled])
  return useCallback(
    (signal: AbortSignal) =>
      current.current ? AbortSignal.any([signal, current.current.signal]) : AbortSignal.abort(),
    [],
  )
}
