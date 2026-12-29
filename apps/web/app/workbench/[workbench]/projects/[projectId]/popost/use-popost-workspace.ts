'use client'

import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import {
  PopostApiError,
  fetchPlaybackBlob,
  fetchPopostDetail,
  fetchPopostEngines,
  fetchPopostProjects,
  parseErrorText,
} from '../../../../../../lib/popost-client.ts'
import { draftOfDetail, requestKeyOf } from '../../../../../../lib/popost-model.ts'
import type { PopostRender } from '../../../../../../lib/popost-types.ts'
import { pendingPopostDraft } from '../../../../../../lib/hypit-popost-handoff.ts'
import { authorizeTransfer, TransferAccessError, type Transfer } from './handoff-access.ts'
import {
  createPopostActions,
  type PopostOperation,
  type PopostWorkspaceCore,
} from './popost-workspace-actions.ts'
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

function failureState(current: PopostWorkspaceState, error: unknown, label: string): PopostWorkspaceState {
  const { code, message } = parseErrorText(error)
  const transferDenied = error instanceof TransferAccessError
  const accessDenied =
    transferDenied || (error instanceof PopostApiError && [401, 403].includes(error.status))
  return {
    ...(transferDenied ? { ...initialWorkspaceState(), loading: false, error: message } : current),
    mutedChoice: accessDenied ? null : current.mutedChoice,
    action: { state: 'failed', label, message, code },
  }
}

function usePopostStore() {
  const [state, setState] = useState<PopostWorkspaceState>(initialWorkspaceState)
  const stateRef = useRef(state)
  const createKey = useRef(requestKeyOf('create'))
  const mounted = useRef(false)
  const scope = useRef(0)
  const operation = useRef(0)
  const operationSequence = useRef(0)

  const commit = useCallback(
    (
      update: SetStateAction<PopostWorkspaceState>,
      expectedScope = scope.current,
      expectedOperation: number | null = null,
    ): boolean => {
      if (!mounted.current || expectedScope !== scope.current) return false
      if (expectedOperation !== null && operation.current !== expectedOperation) return false
      const previous = stateRef.current
      const next = typeof update === 'function' ? update(previous) : update
      if (next === previous) return false
      stateRef.current = next
      setState(next)
      return true
    },
    [],
  )

  return {
    state,
    stateRef,
    createKey,
    mounted,
    scope,
    operation,
    operationSequence,
    commit,
  }
}

type PopostStore = ReturnType<typeof usePopostStore>
type PopostPreviewStore = Pick<PopostStore, 'commit' | 'mounted' | 'scope'>

function revokePreviewUrl(urlRef: { current: string | null }, sequence: { current: number }): void {
  sequence.current += 1
  if (!urlRef.current) return
  URL.revokeObjectURL(urlRef.current)
  urlRef.current = null
}

function commitPreviewBlob(input: {
  blobUrl: string
  expectedScope: number
  sequence: number
  isActive: () => boolean
  previewUrlRef: { current: string | null }
  previewSequence: { current: number }
  store: PopostPreviewStore
}): void {
  const { blobUrl, expectedScope, sequence, isActive, previewUrlRef, previewSequence, store } = input
  if (
    !isActive() ||
    !store.mounted.current ||
    store.scope.current !== expectedScope ||
    previewSequence.current !== sequence
  ) {
    URL.revokeObjectURL(blobUrl)
    return
  }
  const previous = previewUrlRef.current
  previewUrlRef.current = blobUrl
  store.commit((current) => ({ ...current, previewUrl: blobUrl }), expectedScope)
  if (previous && previous !== blobUrl) URL.revokeObjectURL(previous)
}

function usePopostPreview(
  commit: PopostStore['commit'],
  mounted: PopostStore['mounted'],
  scope: PopostStore['scope'],
) {
  const previewUrlRef = useRef<string | null>(null)
  const previewSequence = useRef(0)

  const revokePreview = useCallback(() => {
    revokePreviewUrl(previewUrlRef, previewSequence)
  }, [])

  const clearPreview = useCallback(() => {
    revokePreview()
    commit((current) => (current.previewUrl ? { ...current, previewUrl: null } : current))
  }, [commit, revokePreview])

  const loadPreview = useCallback(
    async (render: PopostRender, isActive: () => boolean) => {
      const url = render.playback?.url
      if (!url) return
      const expectedScope = scope.current
      const sequence = ++previewSequence.current
      try {
        const blobUrl = await fetchPlaybackBlob(url)
        commitPreviewBlob({
          blobUrl,
          expectedScope,
          sequence,
          isActive,
          previewUrlRef,
          previewSequence,
          store: { commit, mounted, scope },
        })
      } catch {
        // 预览读取失败保留占位，不阻断渲染记录核对。
      }
    },
    [commit, mounted, scope],
  )

  return { revokePreview, clearPreview, loadPreview }
}

function usePopostInitialLoad(
  base: string,
  transfer: Transfer | null,
  store: PopostStore,
  revokePreview: () => void,
) {
  const { commit, mounted, operation, scope } = store

  useEffect(() => {
    const expectedScope = ++scope.current
    mounted.current = true
    const cancelled = () => !mounted.current || scope.current !== expectedScope
    void loadPopostInitial(base, transfer, (update) => commit(update, expectedScope), cancelled)
    return () => {
      if (!cancelled()) {
        mounted.current = false
        scope.current += 1
      }
      operation.current = 0
      revokePreview()
    }
  }, [base, commit, mounted, operation, revokePreview, scope, transfer])
}

function usePopostRunner(base: string, transfer: Transfer | null, store: PopostStore) {
  const { stateRef, mounted, scope, operation, operationSequence, commit } = store
  async function run(label: string, task: (current: PopostOperation) => Promise<string>): Promise<boolean> {
    if (!mounted.current || operation.current !== 0) return false
    const expectedScope = scope.current
    const token = ++operationSequence.current
    operation.current = token
    commit(
      (current) => ({
        ...current,
        action: { state: 'running', label, message: `正在${label}…`, code: null },
      }),
      expectedScope,
      token,
    )
    const active: PopostOperation = {
      isActive: () => mounted.current && scope.current === expectedScope && operation.current === token,
      read: () => stateRef.current,
      setState: (update) => commit(update, expectedScope, token),
    }
    try {
      const pending = stateRef.current.transfer
      if (transfer && pending) await authorizeTransfer(transfer, pending.version)
      if (!active.isActive()) return false
      const message = await task(active)
      if (!active.isActive()) return false
      active.setState((current) => ({
        ...current,
        action: { state: 'succeeded', label, message, code: null },
      }))
      return true
    } catch (error) {
      if (!active.isActive()) return false
      active.setState((current) => failureState(current, error, label))
      return false
    } finally {
      if (operation.current === token) operation.current = 0
    }
  }

  return run
}

function usePopostCore(base: string, transfer: Transfer | null): PopostWorkspaceCore {
  const store = usePopostStore()
  const { state, stateRef, createKey, commit, mounted, scope } = store
  const { revokePreview, clearPreview, loadPreview } = usePopostPreview(commit, mounted, scope)
  usePopostInitialLoad(base, transfer, store, revokePreview)
  const run = usePopostRunner(base, transfer, store)

  return {
    base,
    state,
    read: () => stateRef.current,
    setState: (update) => commit(update),
    createRequestKey: () => createKey.current,
    resetCreateRequestKey: () => {
      createKey.current = requestKeyOf('create')
    },
    clearPreview,
    loadPreview,
    run,
  }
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
