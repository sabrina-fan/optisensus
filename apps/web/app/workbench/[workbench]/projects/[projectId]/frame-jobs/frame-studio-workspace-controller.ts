'use client'

import {
  useStudioAttachmentActions,
  type StudioAttachmentActions,
} from './frame-studio-attachment-actions.ts'
import { useStudioJobActions, type StudioJobActions } from './frame-studio-job-actions.ts'
import { useStudioLifecycleActions, type StudioLifecycleActions } from './frame-studio-lifecycle-actions.ts'
import {
  useStudioLocateActions,
  useStudioObservationEffect,
  useStudioProofEffect,
  type LocateActionDeps,
  type StudioLocateActions,
} from './frame-studio-locate-actions.ts'
import { useStudioPreviewActions, type StudioPreviewActions } from './frame-studio-preview-actions.ts'
import { useStudioSourceActions, type StudioSourceActions } from './frame-studio-source-actions.ts'
import { useStudioUploadActions, type StudioUploadActions } from './frame-studio-upload-actions.ts'
import { useStudioMountEffect } from './frame-studio-workspace-effects.ts'
import { kindLabel, probeDisplayOf } from './frame-studio-workspace-model.ts'
import { attachDisabledReasonOf, submitDisabledReasonOf } from './frame-studio-workspace-rules.ts'
import {
  useStudioAttachmentState,
  useStudioJobState,
  useStudioNoticeState,
  useStudioPlayerState,
  useStudioSourceState,
} from './frame-studio-workspace-state.ts'
import { validationFailureOf } from '../../../../../../lib/frame-studio-attachments.ts'

export function useStudioStateParts() {
  const notice = useStudioNoticeState()
  const source = useStudioSourceState()
  const player = useStudioPlayerState()
  const attachments = useStudioAttachmentState()
  const jobs = useStudioJobState()
  return { notice, source, player, attachments, jobs }
}

export type StudioStateParts = ReturnType<typeof useStudioStateParts>

export function useStudioDerived(parts: StudioStateParts, canWrite: boolean) {
  const { probe, display } = probeDisplayOf(parts.source.readiness)
  const currentSource = parts.source.selectedSource
  const attachmentValidation = validationFailureOf(parts.attachments.attachmentState.items)
  const hasCurrent = parts.attachments.attachmentState.items.some((entry) => entry.kind === 'current')
  const processing = parts.source.sourceBusy || parts.player.locatingBusy || parts.jobs.submitBusy
  const busy = processing || parts.source.uploadFlow?.status === 'completing'
  const attachDisabledReason = attachDisabledReasonOf({
    canWrite,
    attachmentCount: parts.attachments.attachmentState.items.length,
    selectedSource: currentSource,
    readiness: parts.source.readiness,
    mapping: parts.player.mapping,
    point: parts.player.point,
    proof: parts.player.proof,
  })
  const submitDisabledReason = submitDisabledReasonOf({
    canWrite,
    processing,
    selectedSource: currentSource,
    readiness: parts.source.readiness,
    source: parts.source.readiness?.source ?? null,
    display,
    mapping: parts.player.mapping,
    point: parts.player.point,
    attachmentValidation,
    hasCurrent,
    proof: parts.player.proof,
  })
  return {
    probe,
    display,
    currentSource,
    sourceKindLabel: kindLabel(parts.source.sourceKind),
    versionId: currentSource?.versionId,
    attachmentValidation,
    hasCurrent,
    processing,
    busy,
    attachDisabledReason,
    submitDisabledReason,
  }
}

export type StudioDerived = ReturnType<typeof useStudioDerived>

export type StudioWorkspaceEnv = {
  readonly base: string
  readonly workspaceId: string
  readonly projectId: string
  readonly projectRevision: number
  readonly canWrite: boolean
}

type HandlerInput = {
  readonly parts: StudioStateParts
  readonly derived: StudioDerived
  readonly attachmentActions: StudioAttachmentActions
  readonly locateActions: StudioLocateActions
  readonly sourceActions: StudioSourceActions
  readonly uploadActions: StudioUploadActions
  readonly jobActions: StudioJobActions
  readonly lifecycleActions: StudioLifecycleActions
  readonly previewActions: StudioPreviewActions
}

function buildHandlers(input: HandlerInput) {
  const { parts, derived, attachmentActions, locateActions, jobActions, lifecycleActions, previewActions } =
    input
  return {
    attachCurrent: () =>
      void attachmentActions.attachCurrent({
        videoRef: parts.player.videoRef,
        selectedSource: derived.currentSource,
        display: derived.display,
        point: parts.player.point,
        sourceFirstPts: derived.probe?.firstPts ?? 0,
        proof: parts.player.proof,
        mapping: parts.player.mapping,
      }),
    addStaticFiles: (files: readonly File[]) =>
      void attachmentActions.addStaticFiles(
        files,
        derived.currentSource,
        parts.player.point,
        derived.probe?.firstPts ?? 0,
      ),
    paste: (event: Parameters<StudioAttachmentActions['handlePaste']>[0]) =>
      attachmentActions.handlePaste(
        event,
        derived.currentSource,
        parts.player.point,
        derived.probe?.firstPts ?? 0,
      ),
    locate: () => void locateActions.locateAt(parts.player.pointInput),
    checkAsset: () => void input.sourceActions.handleCheckAsset(),
    startUpload: () => void input.uploadActions.handleStartUpload(),
    resumeUpload: () => void input.uploadActions.handleResumeUpload(),
    submit: () => void jobActions.handleSubmit(),
    renew: () => lifecycleActions.handleRenew(),
    cancel: () => lifecycleActions.handleCancel(),
    retry: () => lifecycleActions.handleRetry(),
    issuePreview: () => void previewActions.handleIssuePreview('issue'),
    refreshPreview: () => void previewActions.handleIssuePreview('refresh'),
    reloadPreview: () => void previewActions.handleReloadPreview(),
    revokePreview: () => void previewActions.handleRevokePreview(),
    refreshHistory: () => void jobActions.refreshHistory(),
    openHistory: (jobId: string) => void jobActions.handleOpenHistory(jobId),
  }
}

export function useStudioCoreActions(parts: StudioStateParts, env: StudioWorkspaceEnv) {
  const attachmentActions = useStudioAttachmentActions(
    parts.attachments,
    parts.notice.setNoticeSafe,
    () => parts.source.selectedSourceRef.current,
  )
  const locateDeps: LocateActionDeps = {
    base: env.base,
    source: parts.source,
    player: parts.player,
    attachments: attachmentActions,
    notice: parts.notice,
  }
  const locateActions = useStudioLocateActions(locateDeps)
  const sourceActions = useStudioSourceActions({
    base: env.base,
    source: parts.source,
    player: parts.player,
    attachments: attachmentActions,
    jobs: parts.jobs,
    notice: parts.notice,
  })
  const uploadActions = useStudioUploadActions({
    base: env.base,
    workspaceId: env.workspaceId,
    projectId: env.projectId,
    source: parts.source,
    notice: parts.notice,
    sourceActions,
  })
  return { attachmentActions, locateDeps, locateActions, sourceActions, uploadActions }
}

export type StudioCoreActions = ReturnType<typeof useStudioCoreActions>

export function useStudioFlowActions(
  parts: StudioStateParts,
  derived: StudioDerived,
  env: StudioWorkspaceEnv,
  core: StudioCoreActions,
) {
  const jobActions = useStudioJobActions({
    base: env.base,
    projectRevision: env.projectRevision,
    source: parts.source,
    player: parts.player,
    attachments: core.attachmentActions,
    jobs: parts.jobs,
    notice: parts.notice,
    attachmentValidation: derived.attachmentValidation,
    submitDisabledReason: derived.submitDisabledReason,
  })
  const lifecycleActions = useStudioLifecycleActions({
    base: env.base,
    canWrite: env.canWrite,
    jobs: parts.jobs,
    notice: parts.notice,
    pollJob: jobActions.pollJob,
  })
  const previewActions = useStudioPreviewActions({ base: env.base, jobs: parts.jobs, notice: parts.notice })
  const handlers = buildHandlers({
    parts,
    derived,
    ...core,
    jobActions,
    lifecycleActions,
    previewActions,
  })
  return { jobActions, lifecycleActions, previewActions, handlers }
}

export type StudioFlowActions = ReturnType<typeof useStudioFlowActions>

export function useStudioEffects(
  parts: StudioStateParts,
  derived: StudioDerived,
  core: StudioCoreActions,
  flow: StudioFlowActions,
  env: StudioWorkspaceEnv,
) {
  useStudioObservationEffect(parts.player, derived.versionId)
  useStudioProofEffect({
    deps: core.locateDeps,
    videoReadyVersionId: derived.versionId,
    mapping: parts.player.mapping,
    point: parts.player.point,
    probe: derived.probe,
    readinessState: parts.source.readiness?.readiness.state,
  })
  useStudioMountEffect({
    scopeKey: `${env.base}|${env.workspaceId}|${env.projectId}`,
    refreshAssets: () => core.sourceActions.refreshAssets(),
    refreshHistory: () => flow.jobActions.refreshHistory(),
    restorePending: (isMounted: () => boolean) => core.uploadActions.restorePending(isMounted),
  })
}
