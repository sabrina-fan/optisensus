'use client'

import { useEffect, useReducer, useRef, useState } from 'react'
import { frameDraftReducer, createFrameDraft } from '../../../../../../lib/frame-jobs-draft.ts'
import { attachBlockMessage, attachBlockReason } from '../../../../../../lib/frame-jobs-model.ts'
import {
  INITIAL_FRAME_VIEW,
  type FrameControllerOptions,
  type FrameViewState,
} from './frame-jobs-controller-types.ts'
import { readLastJobId } from './frame-jobs-controller-utils.ts'
import { createFrameJobsRuntime, type FrameJobsRuntime } from './frame-jobs-runtime.ts'

export type { FrameAttemptView, FrameStreamStatus } from './frame-jobs-controller-types.ts'

function useFrameJobsLifecycle(
  runtime: FrameJobsRuntime,
  options: FrameControllerOptions,
  scopeKey: string,
  draftOperationId: string,
) {
  const lastScopeRef = useRef(scopeKey)
  useEffect(() => {
    const currentAttempt = runtime.core.attemptRef
    if (currentAttempt && currentAttempt.operationId !== draftOperationId) runtime.core.clearAttempt()
  }, [draftOperationId, runtime])
  useEffect(() => {
    const scopeChanged = lastScopeRef.current !== scopeKey
    lastScopeRef.current = scopeKey
    runtime.core.mount()
    if (scopeChanged) runtime.core.resetForScope()
    void runtime.recovery.loadHistory()
    const targetJobId = options.initialJobId || readLastJobId(options.projectId)
    if (targetJobId) void runtime.recovery.loadJobById(targetJobId, true)
    return () => runtime.core.unmount()
  }, [options.initialJobId, options.projectId, runtime, scopeKey])
}

export function useFrameJobsController(options: FrameControllerOptions) {
  const [draft, dispatchDraftRaw] = useReducer(frameDraftReducer, options.initialVersion, createFrameDraft)
  const [state, setState] = useState<FrameViewState>(INITIAL_FRAME_VIEW)
  const draftRef = useRef(draft)
  draftRef.current = draft
  const runtimeRef = useRef<FrameJobsRuntime | null>(null)
  if (runtimeRef.current === null) {
    runtimeRef.current = createFrameJobsRuntime(options, {
      getDraft: () => draftRef.current,
      dispatchDraftRaw,
      setState,
    })
  } else {
    runtimeRef.current.core.updateOptions(options)
  }
  const runtime = runtimeRef.current
  const { base, projectId } = options
  const scopeKey = `${base}|${projectId}`
  useFrameJobsLifecycle(runtime, options, scopeKey, draft.operationId)

  const attachReason = attachBlockReason({
    attachmentsCount: draft.attachments.length,
    authorizationValid: draft.authorizationValid,
    canWrite: options.canWrite,
  })

  return {
    draft,
    dispatchDraft: runtime.core.dispatchDraft,
    job: state.job,
    events: state.events,
    history: state.history,
    replayed: state.replayed,
    notice: state.notice,
    actionError: state.actionError,
    busy: state.busy,
    attempt: state.attempt,
    streamStatus: state.streamStatus,
    streamError: state.streamError,
    attachReason,
    attachMessage: attachBlockMessage(attachReason),
    submit: runtime.submit.submit,
    reconcile: runtime.stream.reconcileCurrent,
    loadHistory: runtime.recovery.loadHistory,
    loadJobById: (jobId: string) => runtime.recovery.loadJobById(jobId, true),
    recover: runtime.recovery.recover,
  }
}
