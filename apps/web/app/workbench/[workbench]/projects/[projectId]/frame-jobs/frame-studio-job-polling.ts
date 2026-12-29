'use client'

import { useEffect, useRef, type RefObject } from 'react'
import {
  listStudioEvents,
  listStudioJobs,
  reconcileStudioJob,
  type StudioJobView,
} from '../../../../../../lib/frame-studio-api.ts'
import type { StudioRequestGuard } from './frame-studio-request-control.ts'
import type { JobActionDeps } from './frame-studio-job-types.ts'
import { mergeStudioHistory, pollShouldStop } from './frame-studio-workspace-model.ts'

type PollWait = { timeout: ReturnType<typeof setTimeout>; resolve: () => void }
type PollInput = {
  readonly deps: JobActionDeps
  readonly guard: StudioRequestGuard
  readonly jobId: string
  readonly pollKey: string
  readonly pollToken: number
  readonly waits: RefObject<Map<string, PollWait>>
}

function completedNotice(jobId: string, latest: StudioJobView): string {
  if (latest.error?.code === 'TERMINAL_CONFLICT') {
    return `取帧任务 ${jobId} 终态冲突：已冻结发布与结算，保留争议记录等待核对。`
  }
  if (latest.status === 'succeeded' && latest.cancelState === 'superseded') {
    return `取帧任务 ${jobId} 已完成（成功优先，取消已覆盖）：仅结算一次，历史归原版本。`
  }
  if (latest.status === 'succeeded') return `取帧任务 ${jobId} 已完成：已验图、登记并结算；历史归原版本。`
  if (latest.status === 'cancelled') return `取帧任务 ${jobId} 已取消：预留已释放，不产生扣费。`
  if (latest.status === 'failed') return `取帧任务 ${jobId} 失败：不发布、不登记、不结算，预留已释放。`
  if (latest.status === 'authorization_blocked') {
    return `取帧任务 ${jobId} 授权失效：等待有效权限自动续签，不另发新单。`
  }
  return `取帧任务 ${jobId} 状态 ${latest.status}`
}

function waitForPoll(waits: RefObject<Map<string, PollWait>>, pollKey: string) {
  return new Promise<void>((resolve) => {
    const timeout = setTimeout(() => {
      waits.current.delete(pollKey)
      resolve()
    }, 120)
    waits.current.set(pollKey, { timeout, resolve })
  })
}

async function pollUntilTerminal(input: PollInput): Promise<StudioJobView | null> {
  const { deps, guard, jobId, pollKey, pollToken, waits } = input
  let latest: StudioJobView | null = null
  for (let attempt = 0; attempt < 120; attempt += 1) {
    if (!guard.isLatest(`poll:${jobId}`, pollToken)) break
    const result = await reconcileStudioJob(deps.base, jobId)
    if (!guard.isLatest(`poll:${jobId}`, pollToken) || !result.ok) break
    latest = result.data.job
    if (deps.jobs.activeJobIdRef.current === jobId) deps.jobs.setActiveJob(latest)
    if (pollShouldStop(latest)) break
    await waitForPoll(waits, pollKey)
  }
  return latest
}

async function finishPolledJob(input: {
  readonly deps: JobActionDeps
  readonly guard: StudioRequestGuard
  readonly jobId: string
  readonly pollToken: number
  readonly latest: StudioJobView
}): Promise<void> {
  const { deps, guard, jobId, pollToken, latest } = input
  deps.jobs.setHistory((previous) => mergeStudioHistory(previous, latest))
  const listToken = guard.next('historyList')
  const historyList = await listStudioJobs(deps.base)
  if (historyList.ok && guard.isLatest('historyList', listToken)) deps.jobs.setHistory(historyList.data)
  const ev = await listStudioEvents(deps.base, jobId)
  if (ev.ok && guard.isLatest(`poll:${jobId}`, pollToken) && deps.jobs.activeJobIdRef.current === jobId) {
    deps.jobs.setEvents(ev.data)
  }
  if (guard.isLatest(`poll:${jobId}`, pollToken) && deps.jobs.activeJobIdRef.current === jobId) {
    deps.notice.setNoticeSafe(completedNotice(jobId, latest))
  }
}

export function useStudioJobPolling(deps: JobActionDeps, guard: StudioRequestGuard) {
  const scopeKey = `${deps.base}|${deps.projectRevision}`
  const pollTokensRef = useRef(new Map<string, number>())
  const pollWaitsRef = useRef(new Map<string, PollWait>())
  useEffect(
    () => () => {
      for (const wait of pollWaitsRef.current.values()) {
        clearTimeout(wait.timeout)
        wait.resolve()
      }
      pollWaitsRef.current.clear()
    },
    [scopeKey],
  )
  return async (jobId: string): Promise<void> => {
    const pollKey = `${scopeKey}|${jobId}`
    if (pollTokensRef.current.has(pollKey)) return
    const pollToken = guard.next(`poll:${jobId}`)
    pollTokensRef.current.set(pollKey, pollToken)
    try {
      const latest = await pollUntilTerminal({
        deps,
        guard,
        jobId,
        pollKey,
        pollToken,
        waits: pollWaitsRef,
      })
      if (!latest || !guard.isLatest(`poll:${jobId}`, pollToken)) return
      await finishPolledJob({ deps, guard, jobId, pollToken, latest })
    } finally {
      if (pollTokensRef.current.get(pollKey) === pollToken) pollTokensRef.current.delete(pollKey)
    }
  }
}
