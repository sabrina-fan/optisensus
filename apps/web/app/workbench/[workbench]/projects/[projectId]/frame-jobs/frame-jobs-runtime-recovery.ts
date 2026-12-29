import {
  getFrameJobRequest,
  listFrameJobsRequest,
  reconcileFrameJobRequest,
} from '../../../../../../lib/frame-jobs-client.ts'
import { isTerminalStatus, type FrameJobView } from '../../../../../../lib/frame-jobs-types.ts'
import { localError, replaceJobQuery, writeLastJobId } from './frame-jobs-controller-utils.ts'
import type { FrameRuntimeCore } from './frame-jobs-runtime-core.ts'
import type { FrameStreamOps } from './frame-jobs-runtime-stream.ts'

export class FrameRecoveryOps {
  private readonly core: FrameRuntimeCore
  private readonly stream: FrameStreamOps

  constructor(core: FrameRuntimeCore, stream: FrameStreamOps) {
    this.core = core
    this.stream = stream
  }

  activateJob = (next: FrameJobView, replayedValue: boolean, message: string): void => {
    const core = this.core
    core.stopStream()
    core.hydratedTerminalRef = ''
    core.activationRef = `act-${Date.now()}-${Math.random()}`
    core.resetEvents([], 0)
    core.patch({
      replayed: replayedValue,
      notice: message,
      actionError: null,
      streamStatus: 'idle',
      streamError: '',
    })
    core.applyJob(next, replayedValue)
    writeLastJobId(core.options.projectId, next.jobId)
    replaceJobQuery(next.jobId)
    void this.stream.hydrateAndStream(next.jobId)
  }

  private reconcileAfterRecover = async (
    jobId: string,
    job: FrameJobView,
    scopeEpoch: number,
    activationRef: string,
  ): Promise<void> => {
    const core = this.core
    if (!core.options.canWrite || isTerminalStatus(job.status)) return
    const reconcileToken = core.beginBusy('reconcile')
    const reconciled = await reconcileFrameJobRequest(core.options.base, jobId)
    if (core.isCurrent(scopeEpoch)) core.endBusy('reconcile', reconcileToken)
    if (!core.isCurrent(scopeEpoch) || core.activationRef !== activationRef || core.jobRef?.jobId !== jobId)
      return
    if (!reconciled.ok) return
    core.applyJob(reconciled.data.job)
    this.stream.afterReconciledJob(reconciled.data.job)
  }

  private loadJobByIdWithToken = async (
    jobId: string,
    autoReconcile: boolean,
    token: number,
  ): Promise<void> => {
    const core = this.core
    const scopeEpoch = core.scopeEpoch
    const busyToken = core.beginBusy('load')
    core.patch({ actionError: null })
    const result = await getFrameJobRequest(core.options.base, jobId)
    if (!core.isCurrent(scopeEpoch) || token !== core.jobRequestRef) {
      core.endBusy('load', busyToken)
      return
    }
    core.endBusy('load', busyToken)
    if (!result.ok) {
      const error =
        result.error.status === 404
          ? localError('未找到该取帧任务，可能不属于当前项目或已不可见。', 'TASK_NOT_FOUND')
          : result.error
      core.patch({ actionError: error })
      return
    }
    this.activateJob(result.data.job, false, `已找回取帧任务 ${jobId}。`)
    if (autoReconcile) {
      await this.reconcileAfterRecover(jobId, result.data.job, scopeEpoch, core.activationRef)
    }
  }

  loadJobById = async (jobId: string, autoReconcile: boolean): Promise<void> => {
    await this.loadJobByIdWithToken(jobId, autoReconcile, this.core.nextJobRequest())
  }

  private findByIntentKey = async (value: string, token: number): Promise<FrameJobView | undefined> => {
    const core = this.core
    const scopeEpoch = core.scopeEpoch
    const busyToken = core.beginBusy('load')
    core.patch({ actionError: null })
    const listed = await listFrameJobsRequest(core.options.base)
    if (!core.isCurrent(scopeEpoch) || token !== core.jobRequestRef) {
      core.endBusy('load', busyToken)
      return undefined
    }
    core.endBusy('load', busyToken)
    if (!listed.ok) {
      core.patch({ actionError: listed.error })
      return undefined
    }
    core.nextHistoryRequest()
    core.patch({ history: listed.data.slice(0, 20) })
    const found = listed.data.find((entry) => entry.intentKey === value)
    if (!found) {
      core.patch({ actionError: localError('未找到任务，请核对业务号或任务号。', 'NOT_FOUND') })
      return undefined
    }
    return found
  }

  recover = async (query: string): Promise<void> => {
    const value = query.trim()
    if (value.length === 0) {
      this.core.patch({ actionError: localError('请输入业务号或任务号。', 'INVALID_INPUT') })
      return
    }
    const token = this.core.nextJobRequest()
    if (value.startsWith('tsk_')) {
      await this.loadJobByIdWithToken(value, true, token)
      return
    }
    const found = await this.findByIntentKey(value, token)
    if (!found) return
    if (!this.core.isCurrent(this.core.scopeEpoch) || token !== this.core.jobRequestRef) return
    this.activateJob(found, true, `已按业务号 ${value} 找回原单 ${found.jobId}。`)
    await this.reconcileAfterRecover(found.jobId, found, this.core.scopeEpoch, this.core.activationRef)
  }

  loadHistory = async (): Promise<void> => {
    const core = this.core
    const scopeEpoch = core.scopeEpoch
    const token = core.nextHistoryRequest()
    const busyToken = core.beginBusyIfIdle('history')
    const result = await listFrameJobsRequest(core.options.base)
    if (!core.isCurrent(scopeEpoch) || token !== core.historyRequestRef) {
      if (busyToken !== null) core.endBusy('history', busyToken)
      return
    }
    if (busyToken !== null) core.endBusy('history', busyToken)
    if (result.ok) core.patch({ history: result.data.slice(0, 20) })
    else if (!result.error.network) core.patch({ actionError: result.error })
  }
}
