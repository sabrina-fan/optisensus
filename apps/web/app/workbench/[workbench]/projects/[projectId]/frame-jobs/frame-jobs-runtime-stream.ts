import {
  FrameStreamError as StreamError,
  consumeFrameStream,
  getFrameJobRequest,
  listFrameEventsRequest,
  parseEventFrameData,
  reconcileFrameJobRequest,
  type FrameClientResult,
} from '../../../../../../lib/frame-jobs-client.ts'
import { reduceFrameEvents } from '../../../../../../lib/frame-jobs-events.ts'
import {
  isTerminalStatus,
  streamShouldStop,
  type FrameJobEvent,
  type FrameJobView,
} from '../../../../../../lib/frame-jobs-types.ts'
import { isJobStale, localError, wait } from './frame-jobs-controller-utils.ts'
import type { FrameRuntimeCore } from './frame-jobs-runtime-core.ts'

type SseFrameInput = { readonly event?: string; readonly data?: string }

export class FrameStreamOps {
  private readonly core: FrameRuntimeCore

  constructor(core: FrameRuntimeCore) {
    this.core = core
  }

  private stopStream = (): void => {
    this.core.stopStream()
  }

  private resetEvents = (nextEvents: FrameJobEvent[], nextAfter: number): void => {
    this.core.resetEvents(nextEvents, nextAfter)
  }

  private refreshTerminalView = async (jobId: string, token: number): Promise<void> => {
    const core = this.core
    if (core.hydratedTerminalRef === jobId || token !== core.streamTokenRef) return
    core.hydratedTerminalRef = jobId
    const result = await getFrameJobRequest(core.options.base, jobId)
    if (!result.ok || token !== core.streamTokenRef || core.jobRef?.jobId !== jobId) return
    core.applyJob(result.data.job)
  }

  private handleFrame = (jobId: string, frame: SseFrameInput, token: number): void => {
    const core = this.core
    if (token !== core.streamTokenRef || core.jobRef?.jobId !== jobId || frame.event === 'end') return
    const event = parseEventFrameData(frame)
    const current = core.jobRef
    if (!event || !current) return
    const state = reduceFrameEvents(
      { job: current, events: core.eventsRef, lastSeq: core.lastSeqRef, added: [] },
      [event],
    )
    if (state.added.length === 0) return
    core.eventsRef = state.events
    core.lastSeqRef = state.lastSeq
    core.patch({ events: state.events })
    core.applyJob(state.job)
  }

  private shouldContinue(jobId: string, token: number): boolean {
    const core = this.core
    const current = core.jobRef
    if (!core.mountedRef || token !== core.streamTokenRef) return false
    if (isJobStale(jobId, current)) return false
    return !streamShouldStop(current!.status)
  }

  private consumeOnce = async (jobId: string, token: number): Promise<'retry' | 'stop'> => {
    const core = this.core
    const controller = new AbortController()
    core.streamAbortRef = controller
    core.patch({
      streamStatus: core.lastSeqRef > 0 ? 'reconnecting' : 'connecting',
      streamError: '',
    })
    try {
      await consumeFrameStream({
        base: core.options.base,
        jobId,
        after: core.lastSeqRef,
        signal: controller.signal,
        onOpen: () => {
          if (token === core.streamTokenRef) core.patch({ streamStatus: 'open' })
        },
        onFrame: (frame) => this.handleFrame(jobId, frame, token),
      })
      if (token !== core.streamTokenRef) return 'stop'
      const latest = core.jobRef
      if (isJobStale(jobId, latest) || streamShouldStop(latest!.status)) return 'stop'
      core.patch({ streamStatus: 'reconnecting' })
      return 'retry'
    } catch (error) {
      if (token !== core.streamTokenRef) return 'stop'
      return this.handleStreamError(error)
    }
  }

  private handleStreamError(error: unknown): 'retry' | 'stop' {
    const core = this.core
    if (error instanceof StreamError && error.status === 401) {
      window.location.assign('/login')
      return 'stop'
    }
    if (error instanceof StreamError && (error.status === 403 || error.status === 404)) {
      core.patch({ streamStatus: 'error', streamError: error.message })
      return 'stop'
    }
    core.patch({
      streamStatus: 'reconnecting',
      streamError: error instanceof Error ? error.message : '连接已中断，正在同步任务进度',
    })
    return 'retry'
  }

  private finishStream(jobId: string, token: number): void {
    const core = this.core
    if (token !== core.streamTokenRef) return
    core.streamRunningRef = false
    core.streamJobRef = ''
    core.streamAbortRef = null
    const latest = core.jobRef
    if (!latest || latest.jobId !== jobId || !streamShouldStop(latest.status)) return
    core.patch({ streamStatus: 'ended' })
    void this.refreshTerminalView(jobId, token)
  }

  private streamLoop = async (jobId: string, token: number): Promise<void> => {
    const retryController = new AbortController()
    this.core.streamRetryAbortRef = retryController
    while (this.shouldContinue(jobId, token)) {
      const outcome = await this.consumeOnce(jobId, token)
      if (outcome === 'stop') break
      await wait(350, retryController.signal)
    }
    if (this.core.streamRetryAbortRef === retryController) {
      this.core.streamRetryAbortRef = null
    }
    this.finishStream(jobId, token)
  }

  startStream = (jobId: string): void => {
    const core = this.core
    if (core.streamRunningRef && core.streamJobRef === jobId) return
    this.stopStream()
    const token = core.streamTokenRef
    core.streamRunningRef = true
    core.streamJobRef = jobId
    void this.streamLoop(jobId, token)
  }

  private activationCurrent(token: string, jobId: string): boolean {
    const core = this.core
    return core.mountedRef && token === core.activationRef && core.jobRef?.jobId === jobId
  }

  private finishResting(job: FrameJobView): void {
    const core = this.core
    core.patch({ streamStatus: 'ended' })
    if (isTerminalStatus(job.status)) void this.refreshTerminalView(job.jobId, core.streamTokenRef)
  }

  hydrateAndStream = async (jobId: string): Promise<void> => {
    const core = this.core
    const token = core.activationRef
    const historyResult = await listFrameEventsRequest(core.options.base, jobId, 0)
    if (!this.activationCurrent(token, jobId)) return
    if (historyResult.ok) {
      const nextAfter = historyResult.data.events.at(-1)?.seq ?? 0
      this.resetEvents(historyResult.data.events, Math.max(nextAfter, historyResult.data.nextAfter))
    }
    const latest = core.jobRef
    if (!latest) return
    if (streamShouldStop(latest.status)) {
      this.finishResting(latest)
      return
    }
    this.startStream(jobId)
  }

  afterReconciledJob = (job: FrameJobView): void => {
    const core = this.core
    if (streamShouldStop(job.status)) {
      this.stopStream()
      core.patch({ streamStatus: 'ended' })
      if (isTerminalStatus(job.status)) core.hydratedTerminalRef = job.jobId
      return
    }
    this.startStream(job.jobId)
  }

  reconcileCurrent = async (): Promise<void> => {
    const core = this.core
    const current = core.jobRef
    if (!current) return
    if (!core.options.canWrite) {
      core.patch({ actionError: localError('只读成员不能执行查单操作。', 'READ_ONLY') })
      return
    }
    const scopeEpoch = core.scopeEpoch
    const activationRef = core.activationRef
    const reconcileToken = core.nextReconcileRequest()
    const busyToken = core.beginBusy('reconcile')
    core.patch({ actionError: null })
    const result: FrameClientResult<{ job: FrameJobView }> = await reconcileFrameJobRequest(
      core.options.base,
      current.jobId,
    )
    if (
      !core.isCurrent(scopeEpoch) ||
      activationRef !== core.activationRef ||
      reconcileToken !== core.reconcileRequestRef ||
      core.jobRef?.jobId !== current.jobId
    ) {
      core.endBusy('reconcile', busyToken)
      return
    }
    core.endBusy('reconcile', busyToken)
    if (!result.ok) {
      core.patch({ actionError: result.error })
      return
    }
    core.applyJob(result.data.job)
    this.afterReconciledJob(result.data.job)
  }
}
