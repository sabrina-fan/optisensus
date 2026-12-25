'use client'

import {
  createStudioJob,
  getStudioJob,
  listStudioEvents,
  listStudioJobs,
  reconcileStudioJob,
  type StudioClientError,
  type StudioDisplay,
  type StudioJobView,
  type StudioSource,
} from '../../../../../../lib/frame-studio-api.ts'
import type { AttachmentFailure } from '../../../../../../lib/frame-studio-attachments.ts'
import { buildStudioJobBody, newStudioIntentKey } from '../../../../../../lib/frame-studio-job.ts'
import type { FrameMapping, FrameMediaTime } from '../../../../../../lib/frame-studio-rational.ts'
import type { StudioAttachmentActions } from './frame-studio-attachment-actions.ts'
import { TERMINAL_STATUSES, type SourceSelection } from './frame-studio-workspace-model.ts'
import type {
  StudioJobState,
  StudioNoticeState,
  StudioPlayerState,
  StudioSourceState,
} from './frame-studio-workspace-state.ts'

export type JobActionDeps = {
  readonly base: string
  readonly projectRevision: number
  readonly source: StudioSourceState
  readonly player: StudioPlayerState
  readonly attachments: StudioAttachmentActions
  readonly jobs: StudioJobState
  readonly notice: StudioNoticeState
  readonly attachmentValidation: AttachmentFailure | undefined
  readonly submitDisabledReason: string
}

function mergeHistory(previous: readonly StudioJobView[], latest: StudioJobView): StudioJobView[] {
  const found = previous.find((entry) => entry.jobId === latest.jobId)
  const merged = previous.map((entry) => (entry.jobId === latest.jobId ? latest : entry))
  return found ? merged : [latest, ...previous]
}

function completedNotice(jobId: string, latest: StudioJobView): string {
  if (latest.status === 'succeeded') return `取帧任务 ${jobId} 已完成：已验图、登记并结算；历史归原版本。`
  if (latest.status === 'failed') return `取帧任务 ${jobId} 失败：不发布、不登记、不结算，预留已释放。`
  return `取帧任务 ${jobId} 状态 ${latest.status}`
}

async function pollUntilTerminal(deps: JobActionDeps, jobId: string): Promise<StudioJobView | null> {
  let latest: StudioJobView | null = null
  for (let attempt = 0; attempt < 120; attempt += 1) {
    const result = await reconcileStudioJob(deps.base, jobId)
    if (!result.ok) break
    latest = result.data.job
    if (deps.jobs.activeJobIdRef.current === jobId) deps.jobs.setActiveJob(latest)
    if (TERMINAL_STATUSES.has(latest.status)) break
    await new Promise((resolve) => setTimeout(resolve, 120))
  }
  return latest
}

export async function pollJob(deps: JobActionDeps, jobId: string): Promise<void> {
  const latest = await pollUntilTerminal(deps, jobId)
  if (!latest) return
  deps.jobs.setHistory((previous) => mergeHistory(previous, latest))
  const historyList = await listStudioJobs(deps.base)
  if (historyList.ok) deps.jobs.setHistory(historyList.data)
  const ev = await listStudioEvents(deps.base, jobId)
  if (ev.ok && deps.jobs.activeJobIdRef.current === jobId) deps.jobs.setEvents(ev.data)
  if (deps.jobs.activeJobIdRef.current === jobId) {
    deps.notice.setNoticeSafe(completedNotice(jobId, latest))
  }
}

export async function refreshHistory(deps: JobActionDeps): Promise<void> {
  deps.jobs.setHistoryBusy(true)
  const result = await listStudioJobs(deps.base)
  deps.jobs.setHistoryBusy(false)
  if (result.ok) deps.jobs.setHistory(result.data)
  else deps.notice.setActionError(result.error)
}

function submissionBlocked(deps: JobActionDeps): StudioClientError | null {
  if (deps.submitDisabledReason.length > 0) {
    return { status: 400, code: 'SUBMIT_BLOCKED', message: deps.submitDisabledReason, network: false }
  }
  const validation = deps.attachmentValidation
  if (validation) {
    return { status: 400, code: validation.code, message: validation.message, network: false }
  }
  return null
}

type SubmissionInput = {
  readonly selectedSource: SourceSelection
  readonly source: StudioSource
  readonly display: StudioDisplay
  readonly mapping: FrameMapping
  readonly point: FrameMediaTime
}

function readinessPartsOf(readiness: StudioSourceState['readiness']): {
  source: StudioSource | null
  display: StudioDisplay | null
} {
  return {
    source: readiness?.source ?? null,
    display: readiness?.display ?? readiness?.readiness.display ?? null,
  }
}

function submissionInputOf(deps: JobActionDeps): SubmissionInput | null {
  const selectedSource = deps.source.selectedSource
  if (!selectedSource) return null
  const { source, display } = readinessPartsOf(deps.source.readiness)
  const mapping = deps.player.mapping
  const point = deps.player.point
  if (!source || !display || !mapping || !point) return null
  return { selectedSource, source, display, mapping, point }
}

export async function handleSubmit(deps: JobActionDeps): Promise<void> {
  const blocked = submissionBlocked(deps)
  if (blocked) {
    deps.notice.setActionError(blocked)
    return
  }
  const input = submissionInputOf(deps)
  if (!input) return
  deps.jobs.setSubmitBusy(true)
  deps.notice.setActionError(null)
  const body = buildStudioJobBody({
    intentKey: newStudioIntentKey(),
    projectRevision: deps.projectRevision,
    source: input.source,
    sourceKind: deps.source.sourceKind,
    display: input.display,
    mapping: input.mapping,
    point: input.point,
    attachments: deps.attachments.attachmentState.items,
  })
  const result = await createStudioJob(deps.base, body)
  deps.jobs.setSubmitBusy(false)
  if (!result.ok) {
    deps.notice.setActionError(result.error)
    return
  }
  const created = result.data.job
  deps.jobs.activeJobIdRef.current = created.jobId
  deps.jobs.setActiveJob(created)
  deps.jobs.setEvents([])
  deps.jobs.setPreview(null)
  deps.jobs.setHistory((previous) => [created, ...previous.filter((entry) => entry.jobId !== created.jobId)])
  deps.notice.setNoticeSafe(
    `已提交取帧任务 ${created.jobId}（${result.data.replayed ? '按业务号找回原单' : '新单'}）`,
  )
  void pollJob(deps, created.jobId)
}

export async function handleOpenHistory(deps: JobActionDeps, jobId: string): Promise<void> {
  deps.jobs.setHistoryBusy(true)
  const result = await getStudioJob(deps.base, jobId)
  deps.jobs.setHistoryBusy(false)
  if (!result.ok) {
    deps.notice.setActionError(result.error)
    return
  }
  deps.jobs.activeJobIdRef.current = jobId
  deps.jobs.setActiveJob(result.data.job)
  deps.jobs.setPreview(null)
  const ev = await listStudioEvents(deps.base, jobId)
  deps.jobs.setEvents(ev.ok ? ev.data : [])
  deps.notice.setNoticeSafe(`已按原单权限打开历史任务 ${jobId}；当前播放版本与附图不被历史结果覆盖。`)
}

export function useStudioJobActions(deps: JobActionDeps) {
  return {
    pollJob: (jobId: string) => pollJob(deps, jobId),
    refreshHistory: () => refreshHistory(deps),
    handleSubmit: () => handleSubmit(deps),
    handleOpenHistory: (jobId: string) => handleOpenHistory(deps, jobId),
  }
}

export type StudioJobActions = ReturnType<typeof useStudioJobActions>
