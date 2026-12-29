'use client'

import { useEffect, useRef, useState } from 'react'
import {
  catalog,
  defaultVideoSeconds,
  emptyCatalog,
  initial,
  isAbortError,
  readDraft,
  saveDraft,
  videoDurationValues,
  type Catalog,
  type Draft,
  type Project,
} from '../../../../../../lib/hypit.ts'

function preferred(key: string, options: readonly { profileKey: string }[]): string {
  return options.find((profile) => profile.profileKey === key)?.profileKey ?? options[0]?.profileKey ?? ''
}

export function isPendingTask(draft: Draft): boolean {
  return Boolean(draft.task && ['pending', 'running', 'unknown', 'submitting'].includes(draft.task.status))
}

function reconciledSelection(current: Draft, items: Catalog): Partial<Draft> {
  const vision = current.run ? current.vision : preferred(current.vision, items.visionProfiles)
  const director = current.run ? current.director : preferred(current.director, items.profiles)
  const speech = current.run ? current.speech : preferred(current.speech, items.speech)
  const model = preferred(
    current.model,
    items.policies.map((policy) => policy.profile),
  )
  const policy = items.policies.find((entry) => entry.profile.profileKey === model)
  let videoSeconds = defaultVideoSeconds(policy)
  const allowedDurations = videoDurationValues(policy)
  if (
    current.model === model &&
    current.videoSeconds !== null &&
    (allowedDurations.length === 0 || allowedDurations.includes(current.videoSeconds))
  ) {
    videoSeconds = current.videoSeconds
  }
  const ratio = policy?.aspectRatios.includes(current.ratio) ? current.ratio : ''
  return { vision, director, speech, model, videoSeconds, ratio }
}

type ActiveScope = {
  id: number
  active: boolean
  canWrite: boolean
  projectId: string
  storageKey: string
  workspaceId: string
}

type DraftOperation = {
  isActive: () => boolean
  patch: (next: Partial<Draft>) => void
  read: () => Draft
  show: (message: string) => void
}

type DraftRuntime = {
  draft: Draft
  items: Catalog
  busy: boolean
  notice: string
  current: { current: Draft }
  scope: { current: ActiveScope | null }
  scopeSequence: { current: number }
  operationSequence: { current: number }
  operation: { current: number }
  busyRef: { current: boolean }
  setDraftState: (next: Draft) => void
  setItems: (next: Catalog) => void
  setBusy: (next: boolean) => void
  setNoticeState: (next: string) => void
}

type DraftCatalogRuntime = Pick<
  DraftRuntime,
  'busyRef' | 'current' | 'scope' | 'setBusy' | 'setDraftState' | 'setItems' | 'setNoticeState'
>

function isActiveScope(current: ActiveScope | null, expected: ActiveScope | null): expected is ActiveScope {
  return Boolean(expected?.active && current === expected)
}

function writeDraft(
  runtime: DraftRuntime,
  next: Draft,
  expected: ActiveScope | null = runtime.scope.current,
): boolean {
  if (!isActiveScope(runtime.scope.current, expected)) return false
  runtime.current.current = next
  runtime.setDraftState(next)
  saveDraft(expected.storageKey, next)
  return true
}

function patchDraft(runtime: DraftRuntime, next: Partial<Draft>): boolean {
  const expected = runtime.scope.current
  if (!isActiveScope(runtime.scope.current, expected)) return false
  return writeDraft(runtime, { ...runtime.current.current, ...next }, expected)
}

function updateDraft(
  runtime: DraftRuntime,
  next: (draft: Draft) => Draft,
  expected: number | null = runtime.scope.current?.id ?? null,
): boolean {
  const active = runtime.scope.current
  if (!isActiveScope(runtime.scope.current, active)) return false
  if (expected !== null && active.id !== expected) return false
  const updated = next(runtime.current.current)
  return updated === runtime.current.current || writeDraft(runtime, updated, active)
}

function showDraftNotice(
  runtime: DraftRuntime,
  message: string,
  expected: ActiveScope | null = runtime.scope.current,
): boolean {
  if (!isActiveScope(runtime.scope.current, expected)) return false
  runtime.setNoticeState(message)
  return true
}

function useDraftRuntime(): DraftRuntime {
  const [draft, set] = useState<Draft>(initial)
  const [items, update] = useState<Catalog>(emptyCatalog)
  const [busy, setBusy] = useState(true)
  const [notice, show] = useState('')
  const current = useRef(draft)
  const scope = useRef<ActiveScope | null>(null)
  const scopeSequence = useRef(0)
  const operationSequence = useRef(0)
  const operation = useRef(0)
  const busyRef = useRef(true)
  current.current = draft
  return {
    draft,
    items,
    busy,
    notice,
    current,
    scope,
    scopeSequence,
    operationSequence,
    operation,
    busyRef,
    setDraftState: set,
    setItems: update,
    setBusy,
    setNoticeState: show,
  }
}

function useDraftAction(runtime: DraftRuntime) {
  return async (
    message: string,
    task: (operation: DraftOperation) => Promise<void>,
    abortedMessage?: string,
  ) => {
    const active = runtime.scope.current
    if (!isActiveScope(runtime.scope.current, active) || runtime.busyRef.current) return false
    const token = ++runtime.operationSequence.current
    runtime.operation.current = token
    runtime.busyRef.current = true
    runtime.setBusy(true)
    runtime.setNoticeState(message)
    const isActive = () => isActiveScope(runtime.scope.current, active) && runtime.operation.current === token
    const control: DraftOperation = {
      isActive,
      patch: (next) => {
        if (isActive()) writeDraft(runtime, { ...runtime.current.current, ...next }, active)
      },
      read: () => runtime.current.current,
      show: (next) => {
        if (isActive()) runtime.setNoticeState(next)
      },
    }
    try {
      await task(control)
    } catch (error) {
      if (!isActive()) return false
      if (abortedMessage && isAbortError(error)) control.show(abortedMessage)
      else control.show(error instanceof Error ? error.message : '操作失败')
      return false
    } finally {
      if (isActiveScope(runtime.scope.current, active) && runtime.operation.current === token) {
        runtime.operation.current = 0
        runtime.busyRef.current = false
        runtime.setBusy(false)
      }
    }
    return true
  }
}

function useDraftReload(project: Project, runtime: DraftRuntime) {
  return async (isActive: () => boolean = () => true) => {
    const active = runtime.scope.current
    if (!isActiveScope(runtime.scope.current, active)) return
    const list = await catalog(project)
    if (!isActiveScope(runtime.scope.current, active) || !isActive()) return
    runtime.setItems(list)
    writeDraft(
      runtime,
      { ...runtime.current.current, ...reconciledSelection(runtime.current.current, list) },
      active,
    )
  }
}

async function loadDraftCatalog(
  project: Project,
  runtime: DraftCatalogRuntime,
  active: ActiveScope,
  stored: Draft,
) {
  try {
    const list = await catalog(project)
    if (!isActiveScope(runtime.scope.current, active)) return
    runtime.setItems(list)
    const next = { ...runtime.current.current, ...reconciledSelection(runtime.current.current, list) }
    runtime.current.current = next
    runtime.setDraftState(next)
    saveDraft(active.storageKey, next)
    runtime.setNoticeState(stored.run ? '已恢复分析请求，可继续查询' : '')
  } catch (error) {
    if (isActiveScope(runtime.scope.current, active))
      runtime.setNoticeState(error instanceof Error ? error.message : '操作失败')
  } finally {
    if (isActiveScope(runtime.scope.current, active)) {
      runtime.busyRef.current = false
      runtime.setBusy(false)
    }
  }
}

function useDraftCatalog(project: Project, runtime: DraftRuntime) {
  const { canWrite, projectId, storageKey, workspaceId } = project
  const { busyRef, current, operation, scope, scopeSequence } = runtime
  const { setBusy, setDraftState, setItems, setNoticeState } = runtime
  useEffect(() => {
    const active: ActiveScope = {
      id: ++scopeSequence.current,
      active: true,
      canWrite,
      projectId,
      storageKey,
      workspaceId,
    }
    scope.current = active
    operation.current = 0
    busyRef.current = true
    const saved = readDraft(storageKey)
    current.current = saved
    setDraftState(saved)
    setBusy(true)
    setNoticeState('载入项目素材和模型')
    const catalogRuntime = { busyRef, current, scope, setBusy, setDraftState, setItems, setNoticeState }
    void loadDraftCatalog({ canWrite, projectId, storageKey, workspaceId }, catalogRuntime, active, saved)
    return () => {
      active.active = false
      if (scope.current === active) scope.current = null
      operation.current = 0
      busyRef.current = false
    }
  }, [
    busyRef,
    canWrite,
    current,
    operation,
    projectId,
    scope,
    scopeSequence,
    setBusy,
    setDraftState,
    setItems,
    setNoticeState,
    storageKey,
    workspaceId,
  ])
}

export function useDraft(project: Project) {
  const runtime = useDraftRuntime()
  const action = useDraftAction(runtime)
  const reload = useDraftReload(project, runtime)
  useDraftCatalog(project, runtime)

  const read = () => runtime.current.current
  const captureScope = () => runtime.scope.current?.id ?? 0
  const isScopeCurrent = (expected: number) =>
    Boolean(expected && runtime.scope.current?.active && runtime.scope.current.id === expected)

  return {
    draft: runtime.draft,
    items: runtime.items,
    busy: runtime.busy,
    notice: runtime.notice,
    patch: (next: Partial<Draft>) => patchDraft(runtime, next),
    update: (next: (draft: Draft) => Draft, expected?: number | null) => updateDraft(runtime, next, expected),
    action,
    reload,
    show: (message: string) => showDraftNotice(runtime, message),
    read,
    isBusy: () => runtime.busyRef.current,
    captureScope,
    isScopeCurrent,
  }
}

export type DraftController = ReturnType<typeof useDraft>
