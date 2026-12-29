'use client'

import {
  createStudioJob,
  type StudioClientError,
  type StudioDisplay,
  type StudioSource,
} from '../../../../../../lib/frame-studio-api.ts'
import { buildStudioJobBody, newStudioIntentKey } from '../../../../../../lib/frame-studio-job.ts'
import type { FrameMapping, FrameMediaTime } from '../../../../../../lib/frame-studio-rational.ts'
import { mergeStudioHistory, type SourceSelection } from './frame-studio-workspace-model.ts'
import { useStudioRequestGuard, type StudioRequestGuard } from './frame-studio-request-control.ts'
import type { JobActionDeps } from './frame-studio-job-types.ts'
import { useStudioJobPolling } from './frame-studio-job-polling.ts'
import { useStudioJobHistory } from './frame-studio-job-history.ts'
import type { StudioSourceState } from './frame-studio-workspace-state.ts'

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

async function submitJob(input: {
  readonly deps: JobActionDeps
  readonly guard: StudioRequestGuard
  readonly pollJob: (jobId: string) => Promise<void>
}): Promise<void> {
  const { deps, guard, pollJob } = input
  const blocked = submissionBlocked(deps)
  if (blocked) {
    deps.notice.setActionError(blocked)
    return
  }
  const submission = submissionInputOf(deps)
  if (!submission) return
  const lease = guard.begin('submit')
  if (!lease) return
  deps.jobs.setSubmitBusy(true)
  deps.notice.setActionError(null)
  try {
    const body = buildStudioJobBody({
      intentKey: newStudioIntentKey(),
      projectRevision: deps.projectRevision,
      source: submission.source,
      sourceKind: deps.source.sourceKind,
      display: submission.display,
      mapping: submission.mapping,
      point: submission.point,
      attachments: deps.attachments.attachmentState.items,
    })
    const result = await createStudioJob(deps.base, body)
    if (!guard.isCurrent(lease)) return
    if (!result.ok) {
      deps.notice.setActionError(result.error)
      return
    }
    const created = result.data.job
    deps.jobs.activeJobIdRef.current = created.jobId
    deps.jobs.setActiveJob(created)
    deps.jobs.setEvents([])
    deps.jobs.setPreview(null)
    deps.jobs.setHistory((previous) => mergeStudioHistory(previous, created))
    deps.notice.setNoticeSafe(
      `已提交取帧任务 ${created.jobId}（${result.data.replayed ? '按业务号找回原单' : '新单'}）`,
    )
    void pollJob(created.jobId)
  } catch {
    if (guard.isCurrent(lease)) {
      deps.notice.setActionError({
        status: 0,
        message: '取帧任务提交暂不可用，请稍后重试。',
        network: true,
      })
    }
  } finally {
    if (guard.isCurrent(lease)) {
      deps.jobs.setSubmitBusy(false)
      guard.finish(lease)
    }
  }
}

export function useStudioJobActions(deps: JobActionDeps) {
  const scopeKey = `${deps.base}|${deps.projectRevision}`
  const guard = useStudioRequestGuard(scopeKey)
  const pollJob = useStudioJobPolling(deps, guard)
  const history = useStudioJobHistory(deps, guard, scopeKey)
  return {
    pollJob,
    ...history,
    handleSubmit: () => submitJob({ deps, guard, pollJob }),
  }
}

export type StudioJobActions = ReturnType<typeof useStudioJobActions>
