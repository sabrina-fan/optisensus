'use client'

import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import {
  fetchPopostDetail,
  fetchPopostEngines,
  fetchPopostProjects,
  parseErrorText,
} from '../../../../../../lib/popost-client.ts'
import { draftOfDetail, requestKeyOf } from '../../../../../../lib/popost-model.ts'
import { createPopostActions, type PopostWorkspaceCore } from './popost-workspace-actions.ts'
import {
  initialWorkspaceState,
  latestInspectable,
  type PopostWorkspaceState,
} from './popost-workspace-state.ts'

async function loadPopostInitial(
  base: string,
  setState: Dispatch<SetStateAction<PopostWorkspaceState>>,
  isCancelled: () => boolean,
): Promise<void> {
  try {
    const [engines, projects] = await Promise.all([fetchPopostEngines(base), fetchPopostProjects(base)])
    if (isCancelled()) return
    const first = projects[0]
    if (!first) {
      setState((current) => ({ ...current, engines, projects, loading: false }))
      return
    }
    const detail = await fetchPopostDetail(base, first.popostId)
    if (isCancelled()) return
    setState((current) => ({
      ...current,
      engines,
      projects,
      detail,
      draft: draftOfDetail(detail),
      loading: false,
      inspectRenderId: latestInspectable(detail),
    }))
  } catch (error) {
    if (isCancelled()) return
    const { code, message } = parseErrorText(error)
    setState((current) => ({
      ...current,
      loading: false,
      error: message,
      action: { state: 'failed', label: 'load', message, code },
    }))
  }
}

function usePopostCore(base: string): PopostWorkspaceCore {
  const [state, setState] = useState<PopostWorkspaceState>(initialWorkspaceState)
  const stateRef = useRef(state)
  stateRef.current = state
  const createKey = useRef(requestKeyOf('create'))
  const previewUrlRef = useRef<string | null>(null)
  useEffect(() => {
    let cancelled = false
    void loadPopostInitial(base, setState, () => cancelled)
    return () => {
      cancelled = true
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current)
        previewUrlRef.current = null
      }
    }
  }, [base])
  async function run(label: string, task: () => Promise<string>): Promise<boolean> {
    setState((current) => ({
      ...current,
      action: { state: 'running', label, message: `正在${label}…`, code: null },
    }))
    try {
      const message = await task()
      setState((current) => ({
        ...current,
        action: { state: 'succeeded', label, message, code: null },
      }))
      return true
    } catch (error) {
      const { code, message } = parseErrorText(error)
      setState((current) => ({
        ...current,
        action: { state: 'failed', label, message, code },
      }))
      return false
    }
  }
  return { base, state, stateRef, setState, createKey, previewUrlRef, run }
}

export function usePopostWorkspace(base: string, canWrite: boolean) {
  const core = usePopostCore(base)
  const actions = createPopostActions(core)
  const busy = core.state.action.state === 'running'
  return { state: { ...core.state, busy }, actions, canWrite }
}

export type PopostWorkspaceController = ReturnType<typeof usePopostWorkspace>
