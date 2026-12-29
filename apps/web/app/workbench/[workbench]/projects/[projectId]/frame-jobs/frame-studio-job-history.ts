'use client'

import { useRef, type RefObject } from 'react'
import { getStudioJob, listStudioEvents, listStudioJobs } from '../../../../../../lib/frame-studio-api.ts'
import type { StudioRequestGuard } from './frame-studio-request-control.ts'
import type { JobActionDeps } from './frame-studio-job-types.ts'

type RefreshRef = { scopeKey: string; token: number } | null
type OpenRef = { scopeKey: string; jobId: string; token: number } | null
type HistoryRefs = {
  readonly busyToken: RefObject<number>
  readonly refresh: RefObject<RefreshRef>
  readonly open: RefObject<OpenRef>
}

function endHistoryBusy(
  deps: JobActionDeps,
  guard: StudioRequestGuard,
  refs: HistoryRefs,
  token: number,
): void {
  if (refs.busyToken.current !== token || !guard.isLatest('historyOp', token)) return
  refs.busyToken.current = 0
  deps.jobs.setHistoryBusy(false)
}

function sameRefresh(refresh: RefreshRef, scopeKey: string, guard: StudioRequestGuard): boolean {
  return refresh?.scopeKey === scopeKey && guard.isLatest('historyOp', refresh.token)
}

function sameOpen(open: OpenRef, scopeKey: string, jobId: string, guard: StudioRequestGuard): boolean {
  return open?.scopeKey === scopeKey && open.jobId === jobId && guard.isLatest('historyOp', open.token)
}

function openIsCurrent(open: OpenRef, scopeKey: string, token: number, guard: StudioRequestGuard): boolean {
  return open?.scopeKey === scopeKey && open.token === token && guard.isLatest('historyOp', token)
}

async function refreshHistoryFlow(input: {
  readonly deps: JobActionDeps
  readonly guard: StudioRequestGuard
  readonly refs: HistoryRefs
  readonly scopeKey: string
}): Promise<void> {
  const { deps, guard, refs, scopeKey } = input
  if (sameRefresh(refs.refresh.current, scopeKey, guard)) return
  const token = guard.next('historyOp')
  refs.refresh.current = { scopeKey, token }
  refs.busyToken.current = token
  deps.jobs.setHistoryBusy(true)
  try {
    const result = await listStudioJobs(deps.base)
    if (!guard.isLatest('historyOp', token)) return
    if (result.ok) deps.jobs.setHistory(result.data)
    else deps.notice.setActionError(result.error)
  } finally {
    if (refs.refresh.current?.scopeKey === scopeKey && refs.refresh.current.token === token) {
      refs.refresh.current = null
    }
    endHistoryBusy(deps, guard, refs, token)
  }
}

async function finishOpenHistory(input: {
  readonly deps: JobActionDeps
  readonly guard: StudioRequestGuard
  readonly refs: HistoryRefs
  readonly scopeKey: string
  readonly jobId: string
  readonly token: number
}): Promise<void> {
  const { deps, guard, refs, scopeKey, jobId, token } = input
  const ev = await listStudioEvents(deps.base, jobId)
  if (!openIsCurrent(refs.open.current, scopeKey, token, guard)) return
  deps.jobs.setEvents(ev.ok ? ev.data : [])
  deps.notice.setNoticeSafe(`已按原单权限打开历史任务 ${jobId}；当前播放版本与附图不被历史结果覆盖。`)
}

async function openHistoryFlow(input: {
  readonly deps: JobActionDeps
  readonly guard: StudioRequestGuard
  readonly refs: HistoryRefs
  readonly scopeKey: string
  readonly jobId: string
}): Promise<void> {
  const { deps, guard, refs, scopeKey, jobId } = input
  if (sameOpen(refs.open.current, scopeKey, jobId, guard)) return
  const token = guard.next('historyOp')
  refs.open.current = { scopeKey, jobId, token }
  refs.busyToken.current = token
  deps.jobs.setHistoryBusy(true)
  try {
    const result = await getStudioJob(deps.base, jobId)
    if (!openIsCurrent(refs.open.current, scopeKey, token, guard)) return
    if (!result.ok) {
      deps.notice.setActionError(result.error)
      return
    }
    deps.jobs.activeJobIdRef.current = jobId
    deps.jobs.setActiveJob(result.data.job)
    deps.jobs.setPreview(null)
    await finishOpenHistory({ deps, guard, refs, scopeKey, jobId, token })
  } finally {
    endHistoryBusy(deps, guard, refs, token)
    if (refs.open.current?.scopeKey === scopeKey && refs.open.current.token === token) {
      refs.open.current = null
    }
  }
}

export function useStudioJobHistory(deps: JobActionDeps, guard: StudioRequestGuard, scopeKey: string) {
  const busyTokenRef = useRef(0)
  const refreshRef = useRef<RefreshRef>(null)
  const openRef = useRef<OpenRef>(null)
  const refs = { busyToken: busyTokenRef, refresh: refreshRef, open: openRef }
  return {
    refreshHistory: () => refreshHistoryFlow({ deps, guard, refs, scopeKey }),
    handleOpenHistory: (jobId: string) => openHistoryFlow({ deps, guard, refs, scopeKey, jobId }),
  }
}
