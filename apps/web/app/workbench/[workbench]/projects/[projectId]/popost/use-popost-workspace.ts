'use client'

import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import {
  PopostApiError,
  fetchPopostDetail,
  fetchPopostEngines,
  fetchPopostProjects,
  parseErrorText,
} from '../../../../../../lib/popost-client.ts'
import { draftOfDetail, requestKeyOf } from '../../../../../../lib/popost-model.ts'
import { pendingPopostDraft } from '../../../../../../lib/hypit-popost-handoff.ts'
import { authorizeTransfer, TransferAccessError, type Transfer } from './handoff-access.ts'
import { createPopostActions, type PopostWorkspaceCore } from './popost-workspace-actions.ts'
import {
  initialWorkspaceState,
  latestInspectable,
  type PopostWorkspaceState,
} from './popost-workspace-state.ts'

async function loadPopostInitial(
  base: string,
  transfer: Transfer | null,
  setState: Dispatch<SetStateAction<PopostWorkspaceState>>,
  isCancelled: () => boolean,
): Promise<void> {
  try {
    const [engines, projects] = await Promise.all([fetchPopostEngines(base), fetchPopostProjects(base)])
    if (isCancelled()) return
    const handoff = transfer ? await loadTransfer(transfer, isCancelled) : null
    if (isCancelled()) return
    if (handoff) {
      setState((current) => ({
        ...current,
        engines,
        projects,
        detail: null,
        transfer: handoff.pending,
        draft: handoff.pending.draft,
        loading: false,
        inspectRenderId: null,
        action: loadHandoffAction(handoff.name),
      }))
      return
    }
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

async function loadTransfer(scope: Transfer, cancelled: () => boolean) {
  let pending
  try {
    pending = pendingPopostDraft(window.sessionStorage, scope)
  } catch {
    throw new Error('无法读取本地交接草稿，请检查浏览器存储。')
  }
  if (!pending) return null
  const name = await authorizeTransfer(scope, pending.version)
  if (cancelled()) return null
  try {
    pending.accept()
  } catch {
    throw new Error('无法保存本地交接草稿，交接仍保留。请检查浏览器存储后重新加载。')
  }
  return { pending, name }
}

function loadHandoffAction(name: string): PopostWorkspaceState['action'] {
  const source = name ? `，参考视频 ${name}` : ''
  return {
    state: 'succeeded',
    label: '载入 Hypit 方案',
    message: `已带入 Hypit 方案${source}，尚未保存为工程`,
    code: null,
  }
}

function usePopostCore(base: string, transfer: Transfer | null): PopostWorkspaceCore {
  const [state, setState] = useState<PopostWorkspaceState>(initialWorkspaceState)
  const stateRef = useRef(state)
  stateRef.current = state
  const createKey = useRef(requestKeyOf('create'))
  const mounted = useRef(false)
  const previewUrlRef = useRef<string | null>(null)
  useEffect(() => {
    mounted.current = true
    let cancelled = false
    void loadPopostInitial(base, transfer, setState, () => cancelled)
    return () => {
      cancelled = true
      mounted.current = false
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current)
        previewUrlRef.current = null
      }
    }
  }, [base, transfer])
  async function run(label: string, task: () => Promise<string>): Promise<boolean> {
    setState((current) => ({
      ...current,
      action: { state: 'running', label, message: `正在${label}…`, code: null },
    }))
    try {
      const active = stateRef.current.transfer
      if (transfer && active) await authorizeTransfer(transfer, active.version)
      if (!mounted.current) return false
      const message = await task()
      setState((current) => ({
        ...current,
        action: { state: 'succeeded', label, message, code: null },
      }))
      return true
    } catch (error) {
      const { code, message } = parseErrorText(error)
      setState((current) => ({
        ...(error instanceof TransferAccessError
          ? { ...initialWorkspaceState(), loading: false, error: message }
          : current),
        mutedChoice:
          error instanceof TransferAccessError ||
          (error instanceof PopostApiError && [401, 403].includes(error.status))
            ? null
            : current.mutedChoice,
        action: { state: 'failed', label, message, code },
      }))
      return false
    }
  }
  return { base, state, stateRef, setState, createKey, previewUrlRef, run }
}

// 交接页面可能在另一标签页退出后从后台或往返缓存重新出现。
function useTransferVisibility(
  scope: Transfer | null,
  active: PopostWorkspaceState['transfer'],
  base: string,
) {
  const [checking, setChecking] = useState(false)
  useEffect(() => {
    if (!scope || !active) return
    let sequence = 0
    const update = () => {
      const token = ++sequence
      setChecking(true)
      if (document.hidden) return
      const verified = active.version
        ? authorizeTransfer(scope, active.version)
        : fetchPopostProjects(base).then(() => authorizeTransfer(scope))
      void verified.then(
        () => {
          if (sequence === token) setChecking(false)
        },
        () => {
          if (sequence === token) window.location.reload()
        },
      )
    }
    const resume = (event: PageTransitionEvent) => {
      if (event.persisted) update()
    }
    document.addEventListener('visibilitychange', update)
    window.addEventListener('pageshow', resume)
    if (document.hidden) update()
    return () => {
      sequence++
      document.removeEventListener('visibilitychange', update)
      window.removeEventListener('pageshow', resume)
    }
  }, [scope, active, base])
  return !!active && checking
}

export function usePopostWorkspace(
  base: string,
  canWrite: boolean,
  transfer: Transfer | null,
  uploading = false,
) {
  const core = usePopostCore(base, transfer)
  const actions = createPopostActions(core)
  const { state, setState } = core
  useEffect(() => {
    if (!canWrite) setState((current) => (current.mutedChoice ? { ...current, mutedChoice: null } : current))
  }, [canWrite, setState])
  const active = state.detail ? null : state.transfer
  const checking = useTransferVisibility(transfer, active, base)
  useEffect(() => {
    if (!active) return
    try {
      active.persist(state.draft)
    } catch {
      setState((prev) => ({ ...prev, error: '本地草稿更新失败，请手动创建工程保存修改。' }))
    }
  }, [active, state.draft, setState])
  function discard() {
    if (!active || !window.confirm('丢弃本次交接和未保存的编排？')) return
    try {
      active.clear()
    } catch {
      setState((prev) => ({ ...prev, error: '本地草稿删除失败，请重试。' }))
      return
    }
    const url = new URL(window.location.href)
    url.searchParams.delete('from')
    url.searchParams.delete('handoff')
    window.location.replace(url)
  }
  const busy = uploading || core.state.action.state === 'running'
  return { state: { ...core.state, busy, loading: state.loading || checking }, actions, canWrite, discard }
}

export type PopostWorkspaceController = ReturnType<typeof usePopostWorkspace>
