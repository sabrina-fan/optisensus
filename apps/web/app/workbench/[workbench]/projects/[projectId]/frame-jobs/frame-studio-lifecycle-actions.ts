'use client'

import { useEffect, useEffectEvent, useRef } from 'react'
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
import { useStudioRequestGuard } from './frame-studio-request-control.ts'
import type { StudioJobState, StudioNoticeState } from './frame-studio-workspace-state.ts'

type LifecycleActionDeps = {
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
  guard: ReturnType<typeof useStudioRequestGuard>,
): Promise<boolean> {
  if (!deps.canWrite) {
    deps.notice.setActionError({
      status: 403,
      code: 'ROLE_FORBIDDEN',
      message: '只读成员不能续签任务授权',
      network: false,
    })
    return false
  }
  const lease = guard.begin('lifecycle')
  if (!lease) return false
  deps.jobs.setLifecycleBusy('renew')
  deps.notice.setActionError(null)
  try {
    const expiresAt = authorizationExpiryIso()
    const result = await renewStudioJobAuthorization(deps.base, job.jobId, expiresAt)
    if (!guard.isCurrent(lease)) return false
    if (!result.ok) {
      deps.notice.setActionError(result.error)
      return true
    }
    const renewed = result.data.job
    applyJobUpdate(deps, renewed)
    if (deps.jobs.activeJobIdRef.current === renewed.jobId) {
      deps.notice.setNoticeSafe(renewalNotice(expiresAt, mode))
    }
    void deps.pollJob(renewed.jobId)
    return true
  } finally {
    if (guard.isCurrent(lease)) {
      deps.jobs.setLifecycleBusy(null)
      guard.finish(lease)
    }
  }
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

function cancellableJob(deps: LifecycleActionDeps): StudioJobView | null {
  const job = deps.jobs.activeJob
  if (!job) return null
  if (!deps.canWrite) {
    deps.notice.setActionError({
      status: 403,
      code: 'ROLE_FORBIDDEN',
      message: '只读成员不能取消任务',
      network: false,
    })
    return null
  }
  if (TERMINAL_STATUSES.has(job.status) || isTerminalConflict(job) || isCancelling(job)) return null
  return job
}

async function cancelTask(
  deps: LifecycleActionDeps,
  guard: ReturnType<typeof useStudioRequestGuard>,
): Promise<void> {
  const job = cancellableJob(deps)
  if (!job) return
  const lease = guard.begin('lifecycle')
  if (!lease) return
  deps.jobs.setLifecycleBusy('cancel')
  deps.notice.setActionError(null)
  try {
    const result = await cancelStudioJob(deps.base, job.jobId)
    if (!guard.isCurrent(lease)) return
    if (!result.ok) {
      deps.notice.setActionError(result.error)
      return
    }
    const updated = result.data.job
    applyJobUpdate(deps, updated)
    if (deps.jobs.activeJobIdRef.current === updated.jobId) {
      deps.notice.setNoticeSafe(cancelNotice(updated))
    }
    void deps.pollJob(updated.jobId)
  } finally {
    if (guard.isCurrent(lease)) {
      deps.jobs.setLifecycleBusy(null)
      guard.finish(lease)
    }
  }
}

async function retryFailedTask(
  deps: LifecycleActionDeps,
  guard: ReturnType<typeof useStudioRequestGuard>,
): Promise<void> {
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
  const lease = guard.begin('lifecycle')
  if (!lease) return
  deps.jobs.setLifecycleBusy('retry')
  deps.notice.setActionError(null)
  try {
    const intentKey = newStudioIntentKey()
    const result = await retryStudioJob(deps.base, job.jobId, {
      intentKey,
      authorizationExpiresAt: authorizationExpiryIso(),
    })
    if (!guard.isCurrent(lease)) return
    if (!result.ok) {
      deps.notice.setActionError(result.error)
      return
    }
    const next = result.data.job
    if (deps.jobs.activeJobIdRef.current === job.jobId) {
      deps.jobs.activeJobIdRef.current = next.jobId
      deps.jobs.setActiveJob(next)
      deps.jobs.setEvents([])
      deps.jobs.setPreview(null)
      deps.notice.setNoticeSafe(
        result.data.replayed
          ? `已按同一业务号找回手动重试新单 ${next.jobId}；原失败单 ${job.jobId} 证据保留。`
          : `已由原失败单 ${job.jobId} 手动重试生成新单 ${next.jobId}；原失败证据与预留释放记录保留。`,
      )
    }
    deps.jobs.setHistory((previous) => mergeStudioHistory(previous, next))
    void deps.pollJob(next.jobId)
  } finally {
    if (guard.isCurrent(lease)) {
      deps.jobs.setLifecycleBusy(null)
      guard.finish(lease)
    }
  }
}

function autoRenewKey(job: StudioJobView): string {
  return `${job.jobId}:${job.source.authorizationExpiresAt ?? ''}`
}

export function useStudioLifecycleActions(deps: LifecycleActionDeps) {
  const attemptedRef = useRef(new Set<string>())
  const guard = useStudioRequestGuard(`${deps.base}|${deps.canWrite}`)
  const setLifecycleBusy = deps.jobs.setLifecycleBusy
  const renewAutomatically = useEffectEvent((job: StudioJobView) => {
    void renewAuthorization(deps, job, 'auto', guard)
  })

  useEffect(() => {
    attemptedRef.current.clear()
  }, [deps.base])

  useEffect(() => {
    if (!deps.canWrite) setLifecycleBusy(null)
  }, [deps.canWrite, setLifecycleBusy])

  useEffect(() => {
    const job = deps.jobs.activeJob
    if (!job || !deps.canWrite) return
    if (!needsAuthorizationRenewal(job)) return
    if (isTerminalConflict(job)) return
    if (!canRenewJob(job) && job.status !== 'authorization_blocked') return
    const key = autoRenewKey(job)
    if (attemptedRef.current.has(key)) return
    attemptedRef.current.add(key)
    renewAutomatically(job)
  }, [deps.jobs.activeJob, deps.canWrite])

  return {
    handleRenew: () => {
      const job = deps.jobs.activeJob
      if (!job) return
      attemptedRef.current.delete(autoRenewKey(job))
      void renewAuthorization(deps, job, 'manual', guard)
    },
    handleCancel: () => void cancelTask(deps, guard),
    handleRetry: () => void retryFailedTask(deps, guard),
  }
}

export type StudioLifecycleActions = ReturnType<typeof useStudioLifecycleActions>
