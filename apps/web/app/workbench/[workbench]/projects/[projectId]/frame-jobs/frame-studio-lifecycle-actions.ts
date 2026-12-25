'use client'

import { useEffect, useRef } from 'react'
import {
  cancelStudioJob,
  renewStudioJobAuthorization,
  retryStudioJob,
  type StudioJobView,
} from '../../../../../../lib/frame-studio-api.ts'
import { authorizationExpiryIso, newStudioIntentKey } from '../../../../../../lib/frame-studio-job.ts'
import {
  canRenewJob,
  isCancelling,
  isTerminalConflict,
  mergeStudioHistory,
  needsAuthorizationRenewal,
  TERMINAL_STATUSES,
} from './frame-studio-workspace-model.ts'
import type { StudioJobState, StudioNoticeState } from './frame-studio-workspace-state.ts'

export type LifecycleActionDeps = {
  readonly base: string
  readonly canWrite: boolean
  readonly jobs: StudioJobState
  readonly notice: StudioNoticeState
  readonly pollJob: (jobId: string) => Promise<void>
}

type LifecycleMode = 'auto' | 'manual'

function applyJobUpdate(deps: LifecycleActionDeps, job: StudioJobView): void {
  if (deps.jobs.activeJobIdRef.current === job.jobId) {
    deps.jobs.setActiveJob(job)
    deps.jobs.setHistory((previous) => mergeStudioHistory(previous, job))
  }
}

function renewalNotice(expiresAt: string, mode: LifecycleMode): string {
  const source = mode === 'auto' ? '已自动续签' : '已手动续签'
  return `${source}原任务授权至 ${expiresAt}；沿用同一任务与业务号，未新建任务或重复执行。`
}

async function renewAuthorization(
  deps: LifecycleActionDeps,
  job: StudioJobView,
  mode: LifecycleMode,
): Promise<void> {
  if (!deps.canWrite) {
    deps.notice.setActionError({
      status: 403,
      code: 'ROLE_FORBIDDEN',
      message: '只读成员不能续签任务授权',
      network: false,
    })
    return
  }
  deps.jobs.setLifecycleBusy('renew')
  deps.notice.setActionError(null)
  const expiresAt = authorizationExpiryIso()
  const result = await renewStudioJobAuthorization(deps.base, job.jobId, expiresAt)
  deps.jobs.setLifecycleBusy(null)
  if (!result.ok) {
    deps.notice.setActionError(result.error)
    return
  }
  const renewed = result.data.job
  applyJobUpdate(deps, renewed)
  deps.notice.setNoticeSafe(renewalNotice(expiresAt, mode))
  void deps.pollJob(renewed.jobId)
}

function cancelNotice(updated: StudioJobView): string {
  if (updated.error?.code === 'TERMINAL_CONFLICT') {
    return '取消期间发现终态冲突：已冻结发布与结算，保留争议记录等待核对。'
  }
  if (updated.status === 'succeeded') {
    return '平台成功优先：按已完成展示，仅结算一次，取消已被覆盖。'
  }
  if (updated.status === 'cancelled') {
    return '任务已取消：预留已释放，不产生扣费；原素材与清理清单保留。'
  }
  return '取消中：已记录取消意图，等待平台权威终态确认。'
}

async function cancelTask(deps: LifecycleActionDeps): Promise<void> {
  const job = deps.jobs.activeJob
  if (!job) return
  if (!deps.canWrite) {
    deps.notice.setActionError({
      status: 403,
      code: 'ROLE_FORBIDDEN',
      message: '只读成员不能取消任务',
      network: false,
    })
    return
  }
  if (TERMINAL_STATUSES.has(job.status) || isTerminalConflict(job) || isCancelling(job)) return
  deps.jobs.setLifecycleBusy('cancel')
  deps.notice.setActionError(null)
  const result = await cancelStudioJob(deps.base, job.jobId)
  deps.jobs.setLifecycleBusy(null)
  if (!result.ok) {
    deps.notice.setActionError(result.error)
    return
  }
  const updated = result.data.job
  applyJobUpdate(deps, updated)
  deps.notice.setNoticeSafe(cancelNotice(updated))
  void deps.pollJob(updated.jobId)
}

async function retryFailedTask(deps: LifecycleActionDeps): Promise<void> {
  const job = deps.jobs.activeJob
  if (!job || job.status !== 'failed') return
  if (!deps.canWrite) {
    deps.notice.setActionError({
      status: 403,
      code: 'ROLE_FORBIDDEN',
      message: '只读成员不能手动重试失败任务',
      network: false,
    })
    return
  }
  deps.jobs.setLifecycleBusy('retry')
  deps.notice.setActionError(null)
  const intentKey = newStudioIntentKey()
  const result = await retryStudioJob(deps.base, job.jobId, {
    intentKey,
    authorizationExpiresAt: authorizationExpiryIso(),
  })
  deps.jobs.setLifecycleBusy(null)
  if (!result.ok) {
    deps.notice.setActionError(result.error)
    return
  }
  const next = result.data.job
  deps.jobs.activeJobIdRef.current = next.jobId
  deps.jobs.setActiveJob(next)
  deps.jobs.setEvents([])
  deps.jobs.setPreview(null)
  deps.jobs.setHistory((previous) => mergeStudioHistory(previous, next))
  deps.notice.setNoticeSafe(
    result.data.replayed
      ? `已按同一业务号找回手动重试新单 ${next.jobId}；原失败单 ${job.jobId} 证据保留。`
      : `已由原失败单 ${job.jobId} 手动重试生成新单 ${next.jobId}；原失败证据与预留释放记录保留。`,
  )
  void deps.pollJob(next.jobId)
}

function autoRenewKey(job: StudioJobView): string {
  return `${job.jobId}:${job.source.authorizationExpiresAt ?? ''}`
}

export function useStudioLifecycleActions(deps: LifecycleActionDeps) {
  const attemptedRef = useRef(new Set<string>())

  useEffect(() => {
    const job = deps.jobs.activeJob
    if (!job || !deps.canWrite) return
    if (!needsAuthorizationRenewal(job)) return
    if (isTerminalConflict(job)) return
    if (!canRenewJob(job) && job.status !== 'authorization_blocked') return
    const key = autoRenewKey(job)
    if (attemptedRef.current.has(key)) return
    attemptedRef.current.add(key)
    void renewAuthorization(deps, job, 'auto')
  }, [deps.jobs.activeJob, deps.canWrite])

  return {
    handleRenew: () => {
      const job = deps.jobs.activeJob
      if (!job) return
      attemptedRef.current.delete(autoRenewKey(job))
      void renewAuthorization(deps, job, 'manual')
    },
    handleCancel: () => void cancelTask(deps),
    handleRetry: () => void retryFailedTask(deps),
  }
}

export type StudioLifecycleActions = ReturnType<typeof useStudioLifecycleActions>
