'use client'

import {
  fetchStudioPreview,
  issueStudioPreviewLink,
  revokeStudioPreviewLink,
  studioPreviewUrl,
  type StudioClientError,
  type StudioPreviewLink,
} from '../../../../../../lib/frame-studio-api.ts'
import { useStudioRequestGuard } from './frame-studio-request-control.ts'
import type { PreviewView } from './frame-studio-workspace-model.ts'
import type { StudioJobState, StudioNoticeState } from './frame-studio-workspace-state.ts'

type PreviewActionDeps = {
  readonly base: string
  readonly jobs: StudioJobState
  readonly notice: StudioNoticeState
}

function previewFailure(link: StudioPreviewLink, error: StudioClientError, revokedAt: string): PreviewView {
  return {
    link,
    blobUrl: null,
    status: error.status === 0 ? null : error.status,
    error: error.message,
    errorCode: error.code ?? '',
    revokedAt,
  }
}

async function applyPreviewLink(
  deps: PreviewActionDeps,
  link: StudioPreviewLink,
  guard: ReturnType<typeof useStudioRequestGuard>,
  token: number,
  revokedAt = '',
): Promise<void> {
  const url = studioPreviewUrl(deps.base, link.jobId, link.token)
  const loaded = await fetchStudioPreview(url)
  if (!guard.isLatest('preview', token) || deps.jobs.activeJobIdRef.current !== link.jobId) return
  deps.jobs.setPreview((previous) => {
    if (previous?.blobUrl) URL.revokeObjectURL(previous.blobUrl)
    if (!loaded.ok) return previewFailure(link, loaded.error, revokedAt)
    return {
      link,
      blobUrl: URL.createObjectURL(loaded.blob),
      status: loaded.status,
      error: '',
      errorCode: '',
      revokedAt,
    }
  })
}

function markPreviewError(deps: PreviewActionDeps, error: StudioClientError): void {
  deps.jobs.setPreview((previous) => {
    if (!previous) return previous
    return {
      ...previous,
      error: error.message,
      errorCode: error.code ?? '',
      status: error.status === 0 ? null : error.status,
    }
  })
}

async function handleIssuePreview(
  deps: PreviewActionDeps,
  mode: 'issue' | 'refresh',
  guard: ReturnType<typeof useStudioRequestGuard>,
): Promise<void> {
  const activeJob = deps.jobs.activeJob
  if (!activeJob) return
  const lease = guard.begin('preview')
  if (!lease) return
  const token = lease.token
  deps.jobs.setPreviewBusy(true)
  deps.notice.setActionError(null)
  try {
    const result = await issueStudioPreviewLink(deps.base, activeJob.jobId, mode)
    if (!guard.isLatest('preview', token) || deps.jobs.activeJobIdRef.current !== activeJob.jobId) return
    if (!result.ok) {
      deps.notice.setActionError(result.error)
      markPreviewError(deps, result.error)
      return
    }
    await applyPreviewLink(deps, result.link, guard, token)
    if (!guard.isLatest('preview', token)) return
    deps.notice.setNoticeSafe(
      mode === 'refresh'
        ? `已刷新预览链接（TTL ${result.link.ttlSeconds} 秒，不重新执行）`
        : `已签发预览链接（TTL ${result.link.ttlSeconds} 秒，不重新执行）`,
    )
  } finally {
    if (guard.isCurrent(lease)) {
      deps.jobs.setPreviewBusy(false)
      guard.finish(lease)
    }
  }
}

async function handleReloadPreview(
  deps: PreviewActionDeps,
  guard: ReturnType<typeof useStudioRequestGuard>,
): Promise<void> {
  const preview = deps.jobs.preview
  if (!preview) return
  const lease = guard.begin('preview')
  if (!lease) return
  const token = lease.token
  deps.jobs.setPreviewBusy(true)
  try {
    const url = studioPreviewUrl(deps.base, preview.link.jobId, preview.link.token)
    const loaded = await fetchStudioPreview(url)
    if (!guard.isLatest('preview', token) || deps.jobs.activeJobIdRef.current !== preview.link.jobId) return
    deps.jobs.setPreview((previous) => {
      if (!previous) return previous
      if (previous.blobUrl) URL.revokeObjectURL(previous.blobUrl)
      if (loaded.ok) {
        return {
          ...previous,
          blobUrl: URL.createObjectURL(loaded.blob),
          status: loaded.status,
          error: '',
          errorCode: '',
        }
      }
      return {
        ...previous,
        blobUrl: null,
        status: loaded.error.status === 0 ? null : loaded.error.status,
        error: loaded.error.message,
        errorCode: loaded.error.code ?? '',
      }
    })
  } finally {
    if (guard.isCurrent(lease)) {
      deps.jobs.setPreviewBusy(false)
      guard.finish(lease)
    }
  }
}

async function handleRevokePreview(
  deps: PreviewActionDeps,
  guard: ReturnType<typeof useStudioRequestGuard>,
): Promise<void> {
  const activeJob = deps.jobs.activeJob
  if (!activeJob) return
  const lease = guard.begin('preview')
  if (!lease) return
  const token = lease.token
  deps.jobs.setPreviewBusy(true)
  try {
    const result = await revokeStudioPreviewLink(deps.base, activeJob.jobId)
    if (!guard.isLatest('preview', token) || deps.jobs.activeJobIdRef.current !== activeJob.jobId) return
    if (!result.ok) {
      deps.notice.setActionError(result.error)
      return
    }
    deps.jobs.setPreview((previous) => {
      if (!previous) return previous
      if (previous.blobUrl) URL.revokeObjectURL(previous.blobUrl)
      return { ...previous, blobUrl: null, revokedAt: result.data.revokedAt }
    })
    deps.notice.setNoticeSafe(`已撤销预览链接于 ${result.data.revokedAt}；过期与撤销后均不得重新取得图片`)
  } finally {
    if (guard.isCurrent(lease)) {
      deps.jobs.setPreviewBusy(false)
      guard.finish(lease)
    }
  }
}

export function useStudioPreviewActions(deps: PreviewActionDeps) {
  const guard = useStudioRequestGuard(deps.base)
  return {
    handleIssuePreview: (mode: 'issue' | 'refresh') => handleIssuePreview(deps, mode, guard),
    handleReloadPreview: () => handleReloadPreview(deps, guard),
    handleRevokePreview: () => handleRevokePreview(deps, guard),
  }
}

export type StudioPreviewActions = ReturnType<typeof useStudioPreviewActions>
