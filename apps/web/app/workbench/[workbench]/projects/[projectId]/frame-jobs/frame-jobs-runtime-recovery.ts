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

  private reconcileAfterRecover = async (jobId: string, job: FrameJobView): Promise<void> => {
    const core = this.core
    if (!core.options.canWrite || isTerminalStatus(job.status)) return
    core.patch({ busy: 'reconcile' })
    const reconciled = await reconcileFrameJobRequest(core.options.base, jobId)
    if (!core.mountedRef) return
    core.patch({ busy: null })
    if (!reconciled.ok) return
    core.applyJob(reconciled.data.job)
    this.stream.afterReconciledJob(reconciled.data.job)
  }

  loadJobById = async (jobId: string, autoReconcile: boolean): Promise<void> => {
    const core = this.core
    core.patch({ busy: 'load', actionError: null })
    const result = await getFrameJobRequest(core.options.base, jobId)
    if (!core.mountedRef) return
    core.patch({ busy: null })
    if (!result.ok) {
      const error =
        result.error.status === 404
          ? localError('未找到该取帧任务，可能不属于当前项目或已不可见。', 'TASK_NOT_FOUND')
          : result.error
      core.patch({ actionError: error })
      return
    }
    this.activateJob(result.data.job, false, `已找回取帧任务 ${jobId}。`)
    if (autoReconcile) await this.reconcileAfterRecover(jobId, result.data.job)
  }

  private findByIntentKey = async (value: string): Promise<FrameJobView | undefined> => {
    const core = this.core
    core.patch({ busy: 'load', actionError: null })
    const listed = await listFrameJobsRequest(core.options.base)
    if (!core.mountedRef) return undefined
    core.patch({ busy: null })
    if (!listed.ok) {
      core.patch({ actionError: listed.error })
      return undefined
    }
    core.patch({ history: listed.data.slice(0, 20) })
    const found = listed.data.find((entry) => entry.intentKey === value)
    if (!found) {
      core.patch({ actionError: localError('未找到该业务号对应的原单，请确认业务号或 jobId。', 'NOT_FOUND') })
      return undefined
    }
    return found
  }

  recover = async (query: string): Promise<void> => {
    const value = query.trim()
    if (value.length === 0) {
      this.core.patch({ actionError: localError('请输入业务号或 jobId。', 'INVALID_INPUT') })
      return
    }
    if (value.startsWith('tsk_')) {
      await this.loadJobById(value, true)
      return
    }
    const found = await this.findByIntentKey(value)
    if (!found) return
    this.activateJob(found, true, `已按业务号 ${value} 找回原单 ${found.jobId}。`)
    await this.reconcileAfterRecover(found.jobId, found)
  }

  loadHistory = async (): Promise<void> => {
    const core = this.core
    core.update((previous) => (previous.busy === null ? { ...previous, busy: 'history' } : previous))
    const result = await listFrameJobsRequest(core.options.base)
    if (!core.mountedRef) return
    core.update((previous) => (previous.busy === 'history' ? { ...previous, busy: null } : previous))
    if (result.ok) core.patch({ history: result.data.slice(0, 20) })
    else if (!result.error.network) core.patch({ actionError: result.error })
  }
}
