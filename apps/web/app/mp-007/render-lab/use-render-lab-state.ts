'use client'

import { useCallback, useMemo, useState } from 'react'
import {
  defaultLabApprovals,
  injectedRemotionApprovals,
  listLabEngineAccess,
  type LabApprovals,
  type LabEngineAccess,
} from './render-lab-model.ts'

export type RenderLabApprovalMode = 'default' | 'injected'

export type RenderLabState = {
  mode: RenderLabApprovalMode
  injected: boolean
  approvals: LabApprovals
  accesses: readonly LabEngineAccess[]
  toggleInjection: () => void
}

export function useRenderLabState(): RenderLabState {
  const defaults = useMemo(() => defaultLabApprovals(), [])
  const [mode, setMode] = useState<RenderLabApprovalMode>('default')
  const approvals = useMemo(
    () => (mode === 'injected' ? injectedRemotionApprovals() : defaults),
    [defaults, mode],
  )
  const accesses = useMemo(() => listLabEngineAccess(approvals), [approvals])
  const toggleInjection = useCallback(() => {
    setMode((current) => (current === 'injected' ? 'default' : 'injected'))
  }, [])

  return {
    mode,
    injected: mode === 'injected',
    approvals,
    accesses,
    toggleInjection,
  }
}
