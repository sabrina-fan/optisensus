'use client'

import {
  fetchStudioPreview,
  issueStudioPreviewLink,
  revokeStudioPreviewLink,
  studioPreviewUrl,
  type StudioClientError,
  type StudioPreviewLink,
} from '../../../../../../lib/frame-studio-api.ts'
import type { PreviewView } from './frame-studio-workspace-model.ts'
import type { StudioJobState, StudioNoticeState } from './frame-studio-workspace-state.ts'

export type PreviewActionDeps = {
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

export async function applyPreviewLink(
  deps: PreviewActionDeps,
  link: StudioPreviewLink,
  revokedAt = '',
): Promise<void> {
  const url = studioPreviewUrl(deps.base, link.jobId, link.token)
  const loaded = await fetchStudioPreview(url)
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

export async function handleIssuePreview(deps: PreviewActionDeps, mode: 'issue' | 'refresh'): Promise<void> {
  const activeJob = deps.jobs.activeJob
  if (!activeJob) return
  deps.jobs.setPreviewBusy(true)
  deps.notice.setActionError(null)
  const result = await issueStudioPreviewLink(deps.base, activeJob.jobId, mode)
  deps.jobs.setPreviewBusy(false)
  if (!result.ok) {
    deps.notice.setActionError(result.error)
    markPreviewError(deps, result.error)
    return
  }
  await applyPreviewLink(deps, result.link)
  deps.notice.setNoticeSafe(
    mode === 'refresh'
      ? `已刷新预览链接（TTL ${result.link.ttlSeconds} 秒，不重新执行）`
      : `已签发预览链接（TTL ${result.link.ttlSeconds} 秒，不重新执行）`,
  )
}

export async function handleReloadPreview(deps: PreviewActionDeps): Promise<void> {
  const preview = deps.jobs.preview
  if (!preview) return
  deps.jobs.setPreviewBusy(true)
  const url = studioPreviewUrl(deps.base, preview.link.jobId, preview.link.token)
  const loaded = await fetchStudioPreview(url)
  deps.jobs.setPreviewBusy(false)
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
}

export async function handleRevokePreview(deps: PreviewActionDeps): Promise<void> {
  const activeJob = deps.jobs.activeJob
  if (!activeJob) return
  deps.jobs.setPreviewBusy(true)
  const result = await revokeStudioPreviewLink(deps.base, activeJob.jobId)
  deps.jobs.setPreviewBusy(false)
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
}

export function useStudioPreviewActions(deps: PreviewActionDeps) {
  return {
    handleIssuePreview: (mode: 'issue' | 'refresh') => handleIssuePreview(deps, mode),
    handleReloadPreview: () => handleReloadPreview(deps),
    handleRevokePreview: () => handleRevokePreview(deps),
  }
}

export type StudioPreviewActions = ReturnType<typeof useStudioPreviewActions>
