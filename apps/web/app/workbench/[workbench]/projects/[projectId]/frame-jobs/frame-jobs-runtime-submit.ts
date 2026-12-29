import {
  createFrameJobRequest,
  reconcileFrameJobRequest,
  type FrameClientError,
} from '../../../../../../lib/frame-jobs-client.ts'
import type { FrameDraft } from '../../../../../../lib/frame-jobs-draft.ts'
import {
  attachBlockMessage,
  attachBlockReason,
  buildFrameJobBody,
  newFrameIntentKey,
} from '../../../../../../lib/frame-jobs-model.ts'
import type { FrameJobView } from '../../../../../../lib/frame-jobs-types.ts'
import { localError } from './frame-jobs-controller-utils.ts'
import type { FrameAttemptView } from './frame-jobs-controller-types.ts'
import type { FrameRuntimeCore } from './frame-jobs-runtime-core.ts'
import type { FrameRecoveryOps } from './frame-jobs-runtime-recovery.ts'
import type { FrameStreamOps } from './frame-jobs-runtime-stream.ts'

function blockedErrorOf(draft: FrameDraft, canWrite: boolean): FrameClientError | undefined {
  const reason = attachBlockReason({
    attachmentsCount: draft.attachments.length,
    authorizationValid: draft.authorizationValid,
    canWrite,
  })
  if (reason === 'none') return undefined
  return localError(attachBlockMessage(reason), reason.toUpperCase())
}

export class FrameSubmitOps {
  private readonly core: FrameRuntimeCore
  private readonly stream: FrameStreamOps
  private readonly recovery: FrameRecoveryOps

  constructor(core: FrameRuntimeCore, stream: FrameStreamOps, recovery: FrameRecoveryOps) {
    this.core = core
    this.stream = stream
    this.recovery = recovery
  }

  private prepareAttempt(): { attempt: FrameAttemptView; body: Record<string, unknown> } {
    const core = this.core
    const draft = core.getDraft()
    const existing = core.attemptRef
    const reuse =
      existing !== null && existing.operationId === draft.operationId && existing.state === 'unknown'
    const intentKey = reuse ? existing.intentKey : newFrameIntentKey()
    const body =
      (reuse ? core.attemptBodyRef : null) ??
      buildFrameJobBody({
        intentKey,
        projectRevision: core.options.projectRevision,
        versionKey: draft.versionKey,
        authorizationExpiresAt: draft.authorizationExpiresAt,
        attachmentsBefore: draft.attachments.length,
      })
    core.attemptBodyRef = body
    const attempt: FrameAttemptView = { operationId: draft.operationId, intentKey, state: 'unknown' }
    core.attemptRef = attempt
    core.patch({ attempt: null, actionError: null, notice: '' })
    return { attempt, body }
  }

  private handleFailure(attempt: FrameAttemptView, error: FrameClientError): void {
    const core = this.core
    if (error.network || error.status >= 500) {
      const pending: FrameAttemptView = {
        ...attempt,
        message: '网络中断或响应丢失，结果待核对；可按同一业务号重试或找回原单。',
      }
      core.setAttempt(pending)
    } else {
      core.clearAttempt()
    }
    core.patch({ busy: null, actionError: error })
  }

  private handleSuccess = async (
    data: {
      readonly job: FrameJobView
      readonly replayed: boolean
    },
    scopeEpoch: number,
    submitBusyToken: number,
  ): Promise<void> => {
    const core = this.core
    const created = data.job
    core.clearAttempt()
    core.dispatchDraftRaw({
      type: 'attach_current',
      attachment: { id: `current-${created.jobId}`, label: '当前帧 750 ms（合成）', kind: 'current' },
    })
    const message = data.replayed
      ? `已按业务号找回原单 ${created.jobId}，未重复创建。`
      : `已提交取帧任务 ${created.jobId}。`
    this.recovery.activateJob(created, data.replayed, message)
    core.endBusy('submit', submitBusyToken)
    const reconcileToken = core.beginBusy('reconcile')
    let reconciled: Awaited<ReturnType<typeof reconcileFrameJobRequest>>
    try {
      reconciled = await reconcileFrameJobRequest(core.options.base, created.jobId)
    } catch {
      if (core.isCurrent(scopeEpoch)) {
        core.endBusy('reconcile', reconcileToken)
        core.patch({
          actionError: localError('任务已创建，但进度核对暂不可用，请稍后查单。', 'RECONCILE_FAILED'),
        })
      }
      return
    }
    if (!core.isCurrent(scopeEpoch)) return
    core.endBusy('reconcile', reconcileToken)
    if (core.jobRef?.jobId !== created.jobId) return
    if (!reconciled.ok) {
      core.patch({ actionError: reconciled.error })
      return
    }
    core.applyJob(reconciled.data.job)
    this.stream.afterReconciledJob(reconciled.data.job)
  }

  submit = async (): Promise<void> => {
    const core = this.core
    if (core.inFlightSubmitRef) return
    const blocked = blockedErrorOf(core.getDraft(), core.options.canWrite)
    if (blocked) {
      core.patch({ actionError: blocked })
      return
    }
    core.inFlightSubmitRef = true
    const scopeEpoch = core.scopeEpoch
    const busyToken = core.beginBusy('submit')
    let attempt: FrameAttemptView | null = null
    try {
      const prepared = this.prepareAttempt()
      attempt = prepared.attempt
      const result = await createFrameJobRequest(core.options.base, prepared.body)
      if (!core.isCurrent(scopeEpoch)) return
      if (!result.ok) {
        this.handleFailure(attempt, result.error)
        return
      }
      await this.handleSuccess(result.data, scopeEpoch, busyToken)
    } catch {
      if (attempt && core.isCurrent(scopeEpoch)) {
        core.setAttempt({
          ...attempt,
          message: '网络中断或响应丢失，结果待核对；可按同一业务号重试或找回原单。',
        })
        core.patch({
          actionError: localError('取帧任务提交暂不可用，请按原请求重试或找回原单。', 'SUBMIT_FAILED'),
        })
      }
    } finally {
      core.inFlightSubmitRef = false
      core.endBusy('submit', busyToken)
    }
  }
}
